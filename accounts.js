import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { compileKit } from './public/kit.js';

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const sessionSeconds = 7 * 24 * 60 * 60;
const cookieName = 'mizan_session';
const cookieFlags = '; HttpOnly; SameSite=Strict; Path=/';
const guest = { user: null, kit: null };

export class RequestError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

function credentials(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== 2 ||
      typeof data.username !== 'string' || typeof data.password !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/.test(data.username) ||
      !data.password.isWellFormed() || [...data.password].length < 12 || [...data.password].length > 128) {
    throw new RequestError(422, 'Enter a valid username and a password of 12 to 128 characters.');
  }
  return { username: data.username.toLowerCase(), password: data.password };
}

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function cookieDigest(request) {
  const cookie = request.headers.cookie?.split(';').map(item => item.trim())
    .find(item => item.startsWith(cookieName + '='));
  const token = cookie?.slice(cookieName.length + 1);
  return token && /^[0-9a-f]{64}$/.test(token) ? tokenHash(token) : '';
}

function snapshot(account) {
  return account ? { user: { username: account.username }, kit: JSON.parse(account.kit) } : guest;
}

export function createAccounts(dbPath, now) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt BLOB NOT NULL,
      password_hash BLOB NOT NULL, kit TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS session_expiration ON sessions(expires);
  `);
  const accountByName = db.prepare('SELECT * FROM accounts WHERE username = ?');
  const sessionOwner = db.prepare(`SELECT accounts.id, accounts.username, accounts.kit
    FROM sessions JOIN accounts ON accounts.id = sessions.account_id
    WHERE digest = ? AND expires > ?`);
  const register = db.prepare(`INSERT INTO accounts(username,salt,password_hash) VALUES (?,?,?)
    ON CONFLICT(username) DO NOTHING`);
  const insertSession = db.prepare('INSERT INTO sessions(digest,account_id,expires) VALUES (?,?,?)');
  const removeSession = db.prepare('DELETE FROM sessions WHERE digest = ?');
  const expire = db.prepare('DELETE FROM sessions WHERE expires <= ?');
  const updateKit = db.prepare('UPDATE accounts SET kit = ? WHERE id = ?');
  const dummySalt = randomBytes(16);
  const dummyHash = randomBytes(32);
  let attempts = 0;
  let windowEnds = 0;
  let deriving = 0;

  function current(request) {
    return sessionOwner.get(cookieDigest(request), now());
  }

  async function authenticate(request, response, data, signup) {
    const { username, password } = credentials(data);
    if (now() >= windowEnds) {
      attempts = 0;
      windowEnds = now() + 60000;
    }
    // This service is loopback-only: bound both guesses per minute and concurrent KDF memory.
    if (attempts >= 20 || deriving >= 2) {
      const retry = deriving >= 2 ? 1 : Math.max(1, Math.ceil((windowEnds - now()) / 1000));
      throw new RequestError(429, 'Try again shortly.', { 'Retry-After': String(retry) });
    }
    attempts++;
    deriving++;
    try {
      let account = accountByName.get(username);
      const salt = signup ? randomBytes(16) : (account?.salt ?? dummySalt);
      const hash = await deriveKey(password, salt, 32, scryptOptions);
      if (!signup && (!timingSafeEqual(hash, account?.password_hash ?? dummyHash) || !account)) {
        throw new RequestError(401, 'Incorrect username or password.');
      }
      const token = randomBytes(32).toString('hex');
      db.exec('BEGIN IMMEDIATE');
      try {
        if (signup) {
          if (register.run(username, salt, hash).changes === 0) {
            throw new RequestError(409, 'This username is unavailable.');
          }
        }
        account = accountByName.get(username);
        expire.run(now());
        removeSession.run(cookieDigest(request));
        insertSession.run(tokenHash(token), account.id, now() + sessionSeconds * 1000);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      response.setHeader('Set-Cookie', cookieName + '=' + token + cookieFlags + '; Max-Age=' + sessionSeconds);
      return snapshot(account);
    } finally {
      deriving--;
    }
  }

  function logout(request, response) {
    removeSession.run(cookieDigest(request));
    response.setHeader('Set-Cookie', cookieName + '=' + cookieFlags + '; Max-Age=0');
    return guest;
  }

  function saveKit(request, data) {
    const owner = current(request);
    if (!owner) throw new RequestError(401, 'Please sign in.');
    const expectedUser = request.headers['x-mizan-user'];
    if (expectedUser !== undefined && expectedUser !== owner.username) {
      throw new RequestError(409, 'The active account has changed. Reopen the account to continue.');
    }
    const { nameAr, nameEn, paper, ink, accent } = compileKit(data);
    const kit = { nameAr, nameEn, paper, ink, accent };
    updateKit.run(JSON.stringify(kit), owner.id);
    return { kit };
  }

  return {
    authenticate, logout, saveKit,
    session: request => snapshot(current(request)),
    close: () => db.close(),
  };
}
