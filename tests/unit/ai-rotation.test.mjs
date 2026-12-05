import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPool, handleReadDocument, handleReadNote, parseModelJson, resetRotationState } from '../../server/ai-rotation.mjs';

const ENV = {
  FORMMITRA_APP_ORIGIN: 'https://app.example',
  FORMMITRA_EXTENSION_ID: 'abcdef',
  GEMINI_API_KEYS: 'g1,g2',
  GROQ_API_KEYS: 'q1',
  CLOUDFLARE_API_TOKENS: 'c1',
  AI_PROVIDER_ORDER: 'gemini,groq,cloudflare',
};
const good = JSON.stringify({ rows: [{ sr: 1, item: 'x', rateMin: 5 }] });
const geminiOk = { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: good }] } }] }) };
const chatOk = { ok: true, json: async () => ({ choices: [{ message: { content: '```json\n' + good + '\n```' } }] }) };
const req = (over = {}) => ({ method: 'POST', origin: 'https://app.example', ip: '1.1.1.1', body: { image: 'AAAA', mime: 'image/jpeg' }, ...over });

test('pool skips cloudflare without account id and expands multiple keys', () => {
  resetRotationState();
  assert.deepEqual(buildPool(ENV).map((e) => e.id), ['gemini#1', 'gemini#2', 'groq#1']);
  assert.equal(buildPool({ ...ENV, CLOUDFLARE_ACCOUNT_ID: 'acc' }).length, 4);
});

test('round robin rotates keys and fails over on 429 / bad output', async () => {
  resetRotationState();
  const used = [];
  const fetchImpl = async (url, opt) => {
    used.push(opt.headers['x-goog-api-key'] || opt.headers.Authorization);
    return used.length === 1 ? { ok: false, status: 429, headers: new Headers() } : url.includes('groq') ? chatOk : geminiOk;
  };
  const rr = { ...ENV, AI_ROTATION: 'round_robin' };
  const r1 = await handleReadNote(req(), rr, fetchImpl);
  assert.equal(r1.status, 200);
  assert.equal(used[0], 'g1');
  assert.equal(used[1], 'g2'); // g1 rate-limited -> next key
  const r2 = await handleReadNote(req(), rr, fetchImpl);
  assert.equal(r2.json.ok, true);
  assert.notEqual(used.at(-1), 'g1'); // g1 is cooling down
});

test('rejects unknown origins, bad images and unconfigured server; allows extension origin', async () => {
  resetRotationState();
  const never = async () => assert.fail('must not call providers');
  assert.equal((await handleReadNote(req({ origin: 'https://evil.example' }), ENV, never)).status, 403);
  assert.equal((await handleReadNote(req({ origin: undefined }), ENV, never)).status, 403);
  assert.equal((await handleReadNote(req({ body: { image: '<script>' } }), ENV, never)).status, 400);
  assert.equal((await handleReadNote(req(), { FORMMITRA_APP_ORIGIN: 'https://app.example' }, never)).status, 503);
  const ext = await handleReadNote(req({ origin: 'chrome-extension://abcdef' }), ENV, async () => geminiOk);
  assert.equal(ext.status, 200);
  assert.equal(ext.headers['Access-Control-Allow-Origin'], 'chrome-extension://abcdef');
});

test('per-IP hourly limit and tolerant JSON parsing', async () => {
  resetRotationState();
  const env = { ...ENV, AI_IP_LIMIT_PER_HOUR: '2' };
  const ok = async () => geminiOk;
  assert.equal((await handleReadNote(req(), env, ok)).status, 200);
  assert.equal((await handleReadNote(req(), env, ok)).status, 200);
  assert.equal((await handleReadNote(req(), env, ok)).status, 429);
  assert.equal(parseModelJson('Here: {"rows":[{"sr":1}]} done').rows.length, 1);
  assert.throws(() => parseModelJson('{"rows":[]}'));
});

test('document endpoint validates images, rotates, and returns the document JSON directly', async () => {
  resetRotationState();
  const doc = JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F' });
  const ok = async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: doc }] } }] }) });
  const img = 'data:image/jpeg;base64,AAAA';
  const base = { method: 'POST', origin: 'https://app.example', ip: '2.2.2.2' };
  assert.equal((await handleReadDocument({ ...base, body: { images: [] } }, ENV, ok)).status, 400);
  assert.equal((await handleReadDocument({ ...base, body: { images: ['http://x'] } }, ENV, ok)).status, 400);
  assert.equal((await handleReadDocument({ ...base, origin: 'https://evil.example', body: { images: [img] } }, ENV, ok)).status, 403);
  const r = await handleReadDocument({ ...base, body: { images: [img, img] } }, ENV, ok);
  assert.equal(r.status, 200);
  assert.equal(r.json.docType, 'pan');
});

test('default is failover from the first key, with Gemini left at its normal thinking level', async () => {
  resetRotationState();
  const sent = [];
  const fetchImpl = async (url, opt) => { sent.push({ key: opt.headers['x-goog-api-key'], body: JSON.parse(opt.body) }); return geminiOk; };
  await handleReadNote(req(), ENV, fetchImpl);
  await handleReadNote(req(), ENV, fetchImpl);
  assert.deepEqual(sent.map((s) => s.key), ['g1', 'g1']);
  assert.equal(sent[0].body.generationConfig.thinkingConfig, undefined);
  await handleReadDocument({ method: 'POST', origin: 'https://app.example', ip: '3.3.3.3', body: { images: ['data:image/jpeg;base64,AAAA'] } }, ENV, fetchImpl);
  assert.equal(sent[2].body.generationConfig.thinkingConfig, undefined);
});

test('each failed attempt is logged with provider and error, without the key', async (t) => {
  resetRotationState();
  const lines = [];
  t.mock.method(console, 'warn', (m) => lines.push(m));
  const env = { ...ENV, GEMINI_API_KEYS: 'secretkey123' };
  const fetchImpl = async (url) => (url.includes('groq') ? chatOk : { ok: false, status: 429, headers: new Headers(), text: async () => 'quota for secretkey123' });
  assert.equal((await handleReadNote(req(), env, fetchImpl)).json.provider, 'groq');
  assert.match(lines[0], /gemini#1 .* failed after \d+ms: HTTP 429 quota for \[key\]/);
});

test('a retired model name falls through to the next model of the SAME key instead of killing the provider', async () => {
  resetRotationState();
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    return url.includes('gemini-3.8-flash') ? { ok: false, status: 404, headers: new Headers(), text: async () => 'model not found' } : geminiOk;
  };
  const r = await handleReadNote(req(), ENV, fetchImpl);
  assert.equal(r.status, 200);
  assert.equal(r.json.provider, 'gemini');
  assert.ok(seen[0].includes('gemini-3.8-flash') && seen[1].includes('gemini-2.5-flash'));
});

test('hedging: a slow first provider is raced by the next one and the faster answer wins', async () => {
  resetRotationState();
  const env = { ...ENV, AI_PROVIDER_ORDER: 'gemini,groq', AI_HEDGE_MS: '20' };
  const fetchImpl = (url, opt) =>
    url.includes('groq')
      ? Promise.resolve(chatOk)
      : new Promise((resolve, reject) => opt.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const r = await handleReadNote(req(), env, fetchImpl);
  assert.equal(r.status, 200);
  assert.equal(r.json.provider, 'groq');
});

test('when every provider fails the reply lists what failed, without keys', async () => {
  resetRotationState();
  const fetchImpl = async () => ({ ok: false, status: 429, headers: new Headers(), text: async () => 'quota' });
  const r = await handleReadNote(req(), { ...ENV, GEMINI_API_KEYS: 'g1', CLOUDFLARE_API_TOKENS: '' }, fetchImpl);
  assert.equal(r.status, 503);
  assert.ok(r.json.attempts.length >= 1);
  assert.deepEqual(Object.keys(r.json.attempts[0]).sort(), ['model', 'provider', 'reason']);
  assert.equal(JSON.stringify(r.json).includes('g1'), false);
});

test('a letter (NOC) reply with text and no rows is accepted, and the prompt no longer forces a quotation', async () => {
  const { buildNotePrompt, parseModelJson } = await import('../../server/ai-rotation.mjs');
  const obj = parseModelJson(JSON.stringify({ kind: 'letter', rows: [], paragraphs: [{ page: 1, text: 'मैं अनापत्ति देता हूँ' }] }));
  assert.equal(obj.kind, 'letter');
  assert.match(buildNotePrompt(1), /kind = "letter"/);
  assert.throws(() => parseModelJson('{"rows":[],"paragraphs":[{"text":" "}]}'));
});
