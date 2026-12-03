import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compileKit } from './public/kit.js';
import { createAccounts, RequestError } from './accounts.js';
import { geminiModel, suggestPalettes } from './suggest.js';

const maxBodyBytes = 4096;
const publicRoot = new URL('./public/', import.meta.url);
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/kit.js', ['kit.js', 'text/javascript']],
  ['/welcome.js', ['welcome.js', 'text/javascript']],
  ['/welcome.css', ['welcome.css', 'text/css']],
  ['/ai.js', ['ai.js', 'text/javascript']],
]);

const apiMethods = new Map([
  ['/api/kit', 'POST'], ['/api/session', 'GET'], ['/api/signup', 'POST'],
  ['/api/login', 'POST'], ['/api/logout', 'POST'], ['/api/saved-kit', 'PUT'],
  ['/api/suggest', 'POST'],
]);

const headers = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

function reply(response, status, body, extraHeaders = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Use application/json.');
  }
  if (Number(request.headers['content-length']) > maxBodyBytes) {
    request.resume();
    throw new RequestError(413, 'Request body is too large.', { Connection: 'close' });
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      request.resume();
      throw new RequestError(413, 'Request body is too large.', { Connection: 'close' });
    }
    chunks.push(chunk);
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return JSON.parse(text);
  } catch {
    throw new RequestError(400, 'Provide valid UTF-8 JSON.');
  }
}

async function handleApi(request, response, pathname, accounts, suggest) {
  const method = apiMethods.get(pathname);
  if (request.method !== method) {
    return reply(response, 405, { error: method + ' is required.' }, { Allow: method });
  }
  const origin = request.headers.origin;
  if ((origin && origin !== `http://${request.headers.host}`) || request.headers['sec-fetch-site'] === 'cross-site') {
    return reply(response, 403, { error: 'Use a same-origin request.' });
  }
  if (pathname === '/api/session') return reply(response, 200, accounts.session(request));
  try {
    const data = await readJson(request);
    if (pathname === '/api/kit') return reply(response, 200, compileKit(data));
    if (pathname === '/api/suggest') return reply(response, 200, await suggest(data));
    if (pathname === '/api/saved-kit') return reply(response, 200, accounts.saveKit(request, data));
    if (pathname === '/api/logout') return reply(response, 200, accounts.logout(request, response));
    const signup = pathname === '/api/signup';
    const result = await accounts.authenticate(request, response, data, signup);
    return reply(response, signup ? 201 : 200, result);
  } catch (error) {
    if (error instanceof RequestError) return reply(response, error.status, { error: error.message }, error.headers);
    if (!(error instanceof TypeError)) throw error;
    return reply(response, 422, { error: error.message });
  }
}

async function handleRequest(request, response, accounts, suggest) {
  for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
  if (!/^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(request.headers.host ?? '')) {
    return reply(response, 403, { error: 'Use the loopback address.' });
  }
  const pathname = request.url.split('?')[0];
  if (apiMethods.has(pathname)) return handleApi(request, response, pathname, accounts, suggest);
  const asset = assets.get(pathname);
  if (!asset) return reply(response, 404, { error: 'Unknown resource.' });
  if (!['GET', 'HEAD'].includes(request.method)) {
    return reply(response, 405, { error: 'Use GET or HEAD.' }, { Allow: 'GET, HEAD' });
  }
  const [file, type] = asset;
  let body = await readFile(new URL(file, publicRoot), 'utf8');
  if (file === 'index.html') {
    body = body.replace('</head>', '<meta name="kit-api" content="./api/kit">\n</head>');
  }
  response.writeHead(200, {
    'Content-Type': `${type}; charset=utf-8`,
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

export function createStudioServer({ dbPath = ':memory:', now = Date.now, suggestModel = null } = {}) {
  const accounts = createAccounts(dbPath, now);
  let suggesting = false;
  // ponytail: one model call chain at a time is plenty for a loopback tool; queue if it ever has users.
  async function suggest(data) {
    if (!suggestModel) throw new RequestError(503, 'AI suggestions need GEMINI_API_KEY in .env on the local server.');
    if (suggesting) throw new RequestError(429, 'A suggestion is already running.', { 'Retry-After': '5' });
    suggesting = true;
    try {
      return await suggestPalettes(data, suggestModel);
    } finally {
      suggesting = false;
    }
  }
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (request, response) => {
    handleRequest(request, response, accounts, suggest).catch(() => {
      if (!response.headersSent && !response.destroyed) {
        reply(response, 500, { error: 'The request could not be completed.' });
      } else {
        response.end();
      }
    });
  });
  server.once('close', accounts.close);
  return server;
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT.');
  const localDir = new URL('./.local/', import.meta.url);
  await mkdir(localDir, { recursive: true, mode: 0o700 });
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || undefined;
  const server = createStudioServer({
    dbPath: fileURLToPath(new URL('accounts.sqlite', localDir)),
    suggestModel: apiKey ? geminiModel({ apiKey, model }) : null,
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Mizan Studio is running at http://127.0.0.1:${server.address().port}/`);
    console.log(apiKey ? `AI suggestions: on (${model ?? 'gemini-3.5-flash'})` : 'AI suggestions: off. Add GEMINI_API_KEY to .env to turn them on.');
  });
}
