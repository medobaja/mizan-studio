import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createStudioServer } from '../server.js';
import { presets } from '../public/kit.js';

const alice = { username: 'Studio_A', password: 'a long sample passphrase' };
const bob = { username: 'studio-b', password: 'another sample passphrase' };
const kit = { nameAr: 'ميزان', nameEn: 'Mizan', ...presets.oasis };
const guest = { user: null, kit: null };

async function openServer(options = {}) {
  const server = createStudioServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    close: () => new Promise(resolve => server.close(resolve)),
    async api(path, { data, method = data ? 'POST' : 'GET', cookie, origin = base, expectedUser } = {}) {
      const headers = { Origin: origin };
      if (cookie) headers.Cookie = cookie;
      if (expectedUser) headers['X-Mizan-User'] = expectedUser;
      if (data) headers['Content-Type'] = 'application/json';
      const response = await fetch(base + '/api/' + path, {
        method, headers, body: data ? JSON.stringify(data) : undefined,
      });
      return {
        status: response.status, data: await response.json(), headers: response.headers,
        cookie: response.headers.get('set-cookie')?.split(';')[0],
      };
    },
  };
}

test('accounts keep separate kits and revoke rotated and logged-out sessions', async t => {
  const { api, close } = await openServer();
  t.after(close);
  assert.deepEqual((await api('session')).data, guest);
  assert.equal((await api('saved-kit', { method: 'PUT', data: kit })).status, 401);
  const signup = await api('signup', { data: alice });
  assert.equal(signup.status, 201);
  assert.deepEqual(signup.data, { user: { username: 'studio_a' }, kit: null });
  assert.match(signup.headers.get('set-cookie'), /; HttpOnly; SameSite=Strict; Path=\//);
  assert.equal((await api('signup', { data: { ...alice, username: 'STUDIO_A' } })).status, 409);
  assert.deepEqual((await api('saved-kit', { method: 'PUT', data: kit, cookie: signup.cookie })).data, { kit });
  const other = await api('signup', { data: bob });
  assert.equal((await api('saved-kit', {
    method: 'PUT', data: kit, cookie: other.cookie, expectedUser: 'studio_a',
  })).status, 409);
  assert.equal((await api('session', { cookie: other.cookie })).data.kit, null);
  assert.equal((await api('saved-kit', { method: 'PUT', data: { ...kit, paper: '' }, cookie: signup.cookie })).status, 422);
  assert.equal((await api('login', { data: { ...alice, password: bob.password } })).status, 401);
  const login = await api('login', { data: alice, cookie: signup.cookie });
  assert.deepEqual(login.data, { user: { username: 'studio_a' }, kit });
  assert.notEqual(login.cookie, signup.cookie);
  assert.deepEqual((await api('session', { cookie: signup.cookie })).data, guest);
  assert.equal((await api('logout', { data: {}, cookie: login.cookie })).status, 200);
  assert.deepEqual((await api('session', { cookie: login.cookie })).data, guest);
});

test('signup validates credentials, requests honor origin, sessions expire', async t => {
  let currentTime = Date.now();
  const { api, close } = await openServer({ now: () => currentTime });
  t.after(close);
  assert.equal((await api('signup', { data: { ...alice, username: 'a b' } })).status, 422);
  assert.equal((await api('signup', { data: { ...alice, password: 'short' } })).status, 422);
  assert.equal((await api('signup', { data: alice, origin: 'https://example.com' })).status, 403);
  const signup = await api('signup', { data: alice });
  assert.equal(signup.status, 201);
  currentTime += 7 * 24 * 60 * 60 * 1000;
  assert.deepEqual((await api('session', { cookie: signup.cookie })).data, guest);
});

test('saved kits and password checks survive a local service restart', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'mizan-account-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const dbPath = join(folder, 'accounts.sqlite');
  const first = await openServer({ dbPath });
  try {
    const signup = await first.api('signup', { data: alice });
    assert.equal(signup.status, 201);
    assert.equal((await first.api('saved-kit', { cookie: signup.cookie, method: 'PUT', data: kit })).status, 200);
  } finally {
    await first.close();
  }
  const second = await openServer({ dbPath });
  try {
    const login = await second.api('login', { data: alice });
    assert.equal(login.status, 200);
    assert.deepEqual(login.data.kit, kit);
  } finally {
    await second.close();
  }
});
