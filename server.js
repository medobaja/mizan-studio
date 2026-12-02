import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { compileKit } from './public/kit.js';

const maxBodyBytes = 4096;
const publicRoot = new URL('./public/', import.meta.url);
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/kit.js', ['kit.js', 'text/javascript']],
]);

const headers = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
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

async function handleApi(request, response) {
  if (request.method !== 'POST') {
    return reply(response, 405, { error: 'POST is required.' }, { Allow: 'POST' });
  }
  const origin = request.headers.origin;
  if (origin && origin !== `http://${request.headers.host}`) {
    return reply(response, 403, { error: 'Use a same-origin request.' });
  }
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply(response, 415, { error: 'Use application/json.' });
  }
  if (Number(request.headers['content-length']) > maxBodyBytes) {
    request.resume();
    return reply(response, 413, { error: 'Request body is too large.' }, { Connection: 'close' });
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      request.resume();
      return reply(response, 413, { error: 'Request body is too large.' }, { Connection: 'close' });
    }
    chunks.push(chunk);
  }
  let data;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    data = JSON.parse(text);
  } catch {
    return reply(response, 400, { error: 'Provide valid UTF-8 JSON.' });
  }
  try {
    return reply(response, 200, compileKit(data));
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return reply(response, 422, { error: error.message });
  }
}

async function handleRequest(request, response) {
  for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
  if (!/^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(request.headers.host ?? '')) {
    return reply(response, 403, { error: 'Use the loopback address.' });
  }
  const pathname = request.url.split('?')[0];
  if (pathname === '/api/kit') return handleApi(request, response);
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

export function createStudioServer() {
  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (request, response) => {
    handleRequest(request, response).catch(() => {
      if (!response.headersSent && !response.destroyed) {
        reply(response, 500, { error: 'The request could not be completed.' });
      } else {
        response.end();
      }
    });
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT.');
  const server = createStudioServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`Mizan Studio is running at http://127.0.0.1:${server.address().port}/`);
  });
}
