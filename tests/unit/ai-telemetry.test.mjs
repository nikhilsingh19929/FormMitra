import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRecord, emit, telemetryEnabled } from '../../server/ai-telemetry.mjs';
import { handleReadDocument, handleReadNote, resetRotationState } from '../../server/ai-rotation.mjs';

const ENV = {
  FORMMITRA_APP_ORIGIN: 'https://app.example',
  GEMINI_API_KEYS: 'secretgeminikey',
  GROQ_API_KEYS: 'secretgroqkey',
  SAMBANOVA_API_KEYS: 'secretsambanovakey',
  AI_PROVIDER_ORDER: 'groq,sambanova',
};
const good = JSON.stringify({ rows: [{ sr: 1, item: 'x', rateMin: 5 }] });
const goodDoc = JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F' });
const geminiOk = { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: good }] } }] }) };
const docChatOk = { ok: true, json: async () => ({ choices: [{ message: { content: goodDoc } }] }) };
const req = () => ({ method: 'POST', origin: 'https://app.example', ip: '9.9.9.9', body: { image: 'AAAA', mime: 'image/jpeg' } });
const docReq = () => ({ method: 'POST', origin: 'https://app.example', ip: '9.9.9.9', body: { images: ['data:image/jpeg;base64,AAAA'] } });
const telemetryLines = (lines) => lines.filter((l) => String(l).startsWith('[ai-telemetry] ')).map((l) => JSON.parse(String(l).slice('[ai-telemetry] '.length)));

test('telemetry is off unless AI_TELEMETRY is set', () => {
  assert.equal(telemetryEnabled({}), false);
  assert.equal(telemetryEnabled({ AI_TELEMETRY: '0' }), false);
  assert.equal(telemetryEnabled({ AI_TELEMETRY: '1' }), true);
  const sink = () => assert.fail('must not emit when disabled');
  assert.equal(emit('attempt', { provider: 'groq' }, {}, sink), null);
});

test('records have a fixed shape and drop unknown fields such as prompts, images, keys and IPs', () => {
  const rec = buildRecord('attempt', {
    task: 'note', provider: 'groq', model: 'm', keyId: 'groq#1', ok: false, ms: 12.6, status: 429, reason: 'HTTP 429',
    prompt: 'SECRET PROMPT', images: 2, imageChars: 1000, key: 'sk-secret', ip: '1.2.3.4', data: 'base64',
  });
  const json = JSON.stringify(rec);
  for (const leak of ['SECRET PROMPT', 'sk-secret', '1.2.3.4', 'base64']) assert.ok(!json.includes(leak), leak);
  assert.equal(rec.ms, 13);
  assert.equal(rec.status, 429);
});

test('a broken sink never throws into the request path', () => {
  assert.doesNotThrow(() => emit('attempt', { provider: 'x' }, { AI_TELEMETRY: '1' }, () => { throw new Error('boom'); }));
});

test('router emits per-attempt and per-request records without leaking keys, and still answers', async (t) => {
  resetRotationState();
  const lines = [];
  t.mock.method(console, 'log', (m) => lines.push(m));
  t.mock.method(console, 'warn', (m) => lines.push(m));
  const fetchImpl = async (url) => (url.includes('sambanova') ? docChatOk : { ok: false, status: 429, headers: new Headers(), text: async () => 'quota' });
  const r = await handleReadDocument(docReq(), { ...ENV, AI_TELEMETRY: '1' }, fetchImpl);
  assert.equal(r.status, 200);
  assert.equal(r.json.provider, 'sambanova');

  const recs = telemetryLines(lines);
  const attempts = recs.filter((x) => x.type === 'attempt');
  assert.deepEqual(attempts.map((a) => [a.provider, a.ok]), [['groq', false], ['sambanova', true]]);
  assert.equal(attempts[0].status, 429);
  assert.equal(attempts[0].keyId, 'groq#1');
  const request = recs.find((x) => x.type === 'request');
  assert.equal(request.ok, true);
  assert.equal(request.provider, 'sambanova');
  assert.equal(request.attemptsLaunched, 2);
  const all = lines.map(String).join('\n');
  assert.ok(!all.includes('secretgeminikey') && !all.includes('secretgroqkey') && !all.includes('secretsambanovakey'));
});

test('failed request is recorded as ok:false', async (t) => {
  resetRotationState();
  const lines = [];
  t.mock.method(console, 'log', (m) => lines.push(m));
  t.mock.method(console, 'warn', () => {});
  const fetchImpl = async () => ({ ok: false, status: 500, headers: new Headers(), text: async () => 'down' });
  const r = await handleReadNote(req(), { ...ENV, AI_PROVIDER_ORDER: 'gemini', AI_TELEMETRY: '1' }, fetchImpl);
  assert.equal(r.status, 503);
  const request = telemetryLines(lines).find((x) => x.type === 'request');
  assert.equal(request.ok, false);
  assert.ok(request.attemptsLaunched >= 1);
});

test('with telemetry off the router output and logs are exactly as before (no telemetry lines)', async (t) => {
  resetRotationState();
  const lines = [];
  t.mock.method(console, 'log', (m) => lines.push(m));
  const r = await handleReadNote(req(), { ...ENV, AI_PROVIDER_ORDER: 'gemini' }, async () => geminiOk);
  assert.equal(r.status, 200);
  assert.equal(r.json.provider, 'gemini');
  assert.equal(telemetryLines(lines).length, 0);
  assert.ok(lines.some((l) => String(l).includes('[ai-rotation]')));
});
