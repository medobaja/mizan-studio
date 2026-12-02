import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { compileKit, presets } from '../public/kit.js';
import { createStudioServer } from '../server.js';

const sample = { nameAr: 'ميزان', nameEn: 'Mizan', ...presets.oasis };
const server = createStudioServer();
let base;
before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(resolve => server.close(resolve)));

function post(body, options = {}) {
  return fetch(base + '/api/kit', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...options }, body,
  });
}

test('POST returns exactly the same kit as the offline engine', async () => {
  const response = await post(JSON.stringify(sample), { Origin: base });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), compileKit(sample));
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('returns dedicated statuses for format, media type, size and validation', async () => {
  assert.equal((await post('{')).status, 400);
  assert.equal((await post('{}', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post(JSON.stringify({ ...sample, nameEn: '' }))).status, 422);
  assert.equal((await post(' '.repeat(4097))).status, 413);
  assert.equal((await post('{}', { Origin: 'https://example.org' })).status, 403);
});

test('rejects oversized streamed requests without trusting Content-Length', async () => {
  const chunks = async function* () {
    yield ' '.repeat(2048);
    yield ' '.repeat(2049);
  };
  const response = await fetch(base + '/api/kit', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: chunks(), duplex: 'half',
  });
  assert.equal(response.status, 413);
});

test('serves only the public allowlist and advertises supported methods', async () => {
  const response = await fetch(base + '/kit.js');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/javascript/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
  assert.doesNotMatch(response.headers.get('content-security-policy'), /unsafe-inline/);
  assert.equal((await fetch(base + '/package.json')).status, 404);
  const staticMethod = await fetch(base + '/kit.js', { method: 'POST' });
  assert.equal(staticMethod.status, 405);
  assert.equal(staticMethod.headers.get('allow'), 'GET, HEAD');
  const readApi = await fetch(base + '/api/kit');
  assert.equal(readApi.status, 405);
  assert.equal(readApi.headers.get('allow'), 'POST');
});

test('only the server-hosted page advertises the backend', async () => {
  const marker = '<meta name="kit-api" content="./api/kit">';
  const staticPage = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(!staticPage.includes(marker));
  for (const path of ['/', '/index.html']) {
    const page = await fetch(base + path);
    assert.equal(page.status, 200);
    assert.ok((await page.text()).includes(marker));
    const head = await fetch(base + path, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
  }
});
