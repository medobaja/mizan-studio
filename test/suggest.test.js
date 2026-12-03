import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { RequestError } from '../accounts.js';
import { presets } from '../public/kit.js';
import { createStudioServer } from '../server.js';
import { geminiModel, suggestPalettes } from '../suggest.js';

const input = { brief: 'A calm tea shop by the sea', nameAr: 'واحة', nameEn: 'Oasis' };
const good = name => ({ name, ...presets[name], reason: `${name} fits.` });
const lowContrast = { name: 'Fog', paper: '#FFFFFF', ink: '#999999', accent: '#AAAAAA', reason: 'Soft.' };
const shortHex = { name: 'Short', paper: '#fff', ink: '#000000', accent: '#000000', reason: 'Bad format.' };

// A scripted model: each call returns the next reply and records what it was sent.
function scripted(...replies) {
  const calls = [];
  const generate = async request => {
    calls.push(structuredClone(request));
    return replies[Math.min(calls.length, replies.length) - 1];
  };
  return { generate, calls };
}

test('keeps three passing palettes from a single round', async () => {
  const { generate, calls } = scripted({ palettes: ['oasis', 'ember', 'cobalt'].map(good) });
  const result = await suggestPalettes(input, generate);
  assert.equal(result.rounds, 1);
  assert.equal(result.rejected, 0);
  assert.deepEqual(result.palettes.map(palette => [palette.name, palette.round]), [['oasis', 1], ['ember', 1], ['cobalt', 1]]);
  assert.ok(result.palettes.every(palette => palette.checks.ink.pass && palette.checks.accent.pass));
  assert.equal(calls.length, 1);
  assert.match(calls[0].messages[0].text, /Oasis/);
  assert.match(calls[0].system, /4\.5:1/);
});

test('sends rejected palettes back with the measured ratios and keeps only passing ones', async () => {
  const { generate, calls } = scripted(
    { palettes: [good('oasis'), lowContrast, shortHex] },
    { palettes: [good('ember'), good('cobalt')] },
  );
  const result = await suggestPalettes(input, generate);
  assert.equal(result.rounds, 2);
  assert.equal(result.rejected, 2);
  assert.deepEqual(result.palettes.map(palette => palette.round), [1, 2, 2]);
  const [modelTurn, feedback] = calls[1].messages.slice(-2);
  assert.equal(modelTurn.role, 'model');
  assert.equal(feedback.role, 'user');
  assert.match(feedback.text, /"Fog": ink \d+\.\d\d:1 and accent \d+\.\d\d:1 against paper; both need 4\.5:1\./);
  assert.match(feedback.text, /"Short": paper must be a color in #RRGGBB format\./);
  assert.match(feedback.text, /Reply with 2 new palettes/);
});

test('never returns a failing palette, even when the model keeps failing', async () => {
  const { generate, calls } = scripted({ palettes: [lowContrast, shortHex, { ...lowContrast, ink: '#888888' }] });
  const result = await suggestPalettes(input, generate);
  assert.deepEqual(result.palettes, []);
  assert.equal(result.rounds, 3);
  assert.equal(result.rejected, 9);
  assert.equal(calls.length, 3);
});

test('recovers from malformed replies and repeated palettes', async () => {
  const { generate } = scripted(
    null,
    { palettes: 'not a list' },
    { palettes: [good('oasis'), good('oasis'), good('ember')] },
  );
  const result = await suggestPalettes(input, generate);
  assert.equal(result.rounds, 3);
  assert.equal(result.rejected, 1);
  assert.deepEqual(result.palettes.map(palette => palette.name), ['oasis', 'ember']);
});

test('cleans model text before it reaches the editor', async () => {
  const override = String.fromCodePoint(0x202e);
  const { generate } = scripted({ palettes: [
    { ...good('oasis'), name: `Sea${override} breeze`, reason: 'x'.repeat(300) },
    good('ember'), good('cobalt'),
  ] });
  const [first] = (await suggestPalettes(input, generate)).palettes;
  assert.equal(first.name, 'Sea breeze');
  assert.equal(first.reason.length, 160);
});

test('rejects bad input before calling the model', async () => {
  const { generate, calls } = scripted({ palettes: [] });
  for (const bad of [
    null, [], { brief: 'x' }, { ...input, extra: 1 }, { ...input, brief: '   ' },
    { ...input, brief: 'x'.repeat(401) }, { ...input, brief: `one${String.fromCodePoint(0x2028)}two` },
    { ...input, nameEn: '' }, { ...input, brief: 42 },
  ]) {
    await assert.rejects(suggestPalettes(bad, generate), TypeError);
  }
  assert.equal(calls.length, 0);
  assert.equal((await suggestPalettes({ ...input, brief: 'line one\nline two' }, scripted({ palettes: [] }).generate)).rounds, 3);
});

function fakeFetch(...responses) {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, ...options, body: JSON.parse(options.body) });
    const { status = 200, text } = responses[requests.length - 1];
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status });
  };
  return { fetchImpl, requests };
}

test('Gemini client sends a JSON-schema request and parses the reply', async () => {
  const { fetchImpl, requests } = fakeFetch({ text: '{"palettes":[]}' });
  const generate = geminiModel({ apiKey: 'test-key', model: 'test-model', fetchImpl });
  const reply = await generate({ system: 'Be brief.', schema: { type: 'object' }, messages: [{ role: 'user', text: 'Hi' }] });
  assert.deepEqual(reply, { palettes: [] });
  const [request] = requests;
  assert.equal(request.url, 'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent');
  assert.equal(request.headers['x-goog-api-key'], 'test-key');
  assert.equal(request.body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(request.body.generationConfig.responseJsonSchema, { type: 'object' });
  assert.deepEqual(request.body.systemInstruction, { parts: [{ text: 'Be brief.' }] });
  assert.deepEqual(request.body.contents, [{ role: 'user', parts: [{ text: 'Hi' }] }]);
});

test('Gemini client retries rate limits, fails fast on other errors and survives non-JSON text', async () => {
  const waits = [];
  const wait = async ms => { waits.push(ms); };
  const retried = fakeFetch({ status: 429, text: '' }, { text: '{"ok":true}' });
  assert.deepEqual(await geminiModel({ apiKey: 'k', fetchImpl: retried.fetchImpl, wait })({ messages: [] }), { ok: true });
  assert.deepEqual(waits, [2000]);

  const refused = fakeFetch({ status: 400, text: '' });
  await assert.rejects(geminiModel({ apiKey: 'k', fetchImpl: refused.fetchImpl, wait })({ messages: [] }),
    error => error instanceof RequestError && error.status === 502);
  assert.equal(refused.requests.length, 1);

  const prose = fakeFetch({ text: 'Sure! Here are some palettes.' });
  assert.equal(await geminiModel({ apiKey: 'k', fetchImpl: prose.fetchImpl, wait })({ messages: [] }), null);
});

async function openServer(suggestModel) {
  const server = createStudioServer({ suggestModel });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = body => fetch(base + '/api/suggest', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(body),
  });
  return { base, post, close: () => new Promise(resolve => server.close(resolve)) };
}

test('the suggest endpoint needs a model, validates input and runs one request at a time', async t => {
  const off = await openServer(null);
  t.after(off.close);
  assert.equal((await off.post(input)).status, 503);
  assert.equal((await fetch(off.base + '/ai.js')).status, 200);

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const on = await openServer(async () => { await gate; return { palettes: ['oasis', 'ember', 'cobalt'].map(good) }; });
  t.after(on.close);
  assert.equal((await on.post({ ...input, brief: '' })).status, 422);
  const first = on.post(input);
  await new Promise(resolve => setTimeout(resolve, 50));
  const second = await on.post(input);
  assert.equal(second.status, 429);
  assert.equal(second.headers.get('retry-after'), '5');
  release();
  const done = await first;
  assert.equal(done.status, 200);
  assert.equal((await done.json()).palettes.length, 3);
});
