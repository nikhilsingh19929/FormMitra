import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPool, handleReadDocument, handleReadNote, parseDocumentJson, parseModelJson, parseUnifiedDocumentJson, readDocumentWithRotation, resetRotationState } from '../../server/ai-rotation.mjs';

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

test('document endpoint validates images, rotates providers including Gemini, and returns the document JSON directly', async () => {
  resetRotationState();
  const doc = JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F' });
  const ok = async (url) => url.includes('generativelanguage')
    ? { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: doc }] } }] }) }
    : { ok: true, json: async () => ({ choices: [{ message: { content: doc } }] }) };
  const img = 'data:image/jpeg;base64,AAAA';
  const base = { method: 'POST', origin: 'https://app.example', ip: '2.2.2.2' };
  assert.equal((await handleReadDocument({ ...base, body: { images: [] } }, ENV, ok)).status, 400);
  assert.equal((await handleReadDocument({ ...base, body: { images: ['http://x'] } }, ENV, ok)).status, 400);
  assert.equal((await handleReadDocument({ ...base, origin: 'https://evil.example', body: { images: [img] } }, ENV, ok)).status, 403);
  const r = await handleReadDocument({ ...base, body: { images: [img, img] } }, ENV, ok);
  assert.equal(r.status, 200);
  assert.equal(r.json.docType, 'pan');
  assert.equal(r.json.provider, 'gemini');
});

test('default is failover from the first key, with Gemini left at its normal thinking level and available for documents', async () => {
  resetRotationState();
  const sent = [];
  const fetchImpl = async (url, opt) => {
    sent.push({ url, key: opt.headers['x-goog-api-key'], body: JSON.parse(opt.body) });
    return url.includes('generativelanguage')
      ? { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F', rows: [{ sr: 1, item: 'x', rateMin: 5 }] }) }] } }] }) }
      : { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F' }) } }] }) };
  };
  await handleReadNote(req(), ENV, fetchImpl);
  await handleReadNote(req(), ENV, fetchImpl);
  assert.deepEqual(sent.map((s) => s.key), ['g1', 'g1']);
  assert.equal(sent[0].body.generationConfig.thinkingConfig, undefined);
  await handleReadDocument({ method: 'POST', origin: 'https://app.example', ip: '3.3.3.3', body: { images: ['data:image/jpeg;base64,AAAA'] } }, { ...ENV, OPENAI_API_KEYS: 'o1', OPENROUTER_API_KEYS: 'or1' }, fetchImpl);
  assert.equal(sent[2].url.includes('generativelanguage'), true);
});

test('each failed attempt is logged with provider and error, without the key', async (t) => {
  resetRotationState();
  const lines = [];
  t.mock.method(console, 'warn', (m) => lines.push(m));
  const env = { ...ENV, GROQ_API_KEYS: 'secretkey123', SAMBANOVA_API_KEYS: 's1', AI_PROVIDER_ORDER: 'groq,sambanova' };
  const docChatOk = { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F' }) } }] }) };
  const fetchImpl = async (url) => (url.includes('sambanova') ? docChatOk : { ok: false, status: 429, headers: new Headers(), text: async () => 'quota for secretkey123' });
  assert.equal((await handleReadDocument({ method: 'POST', origin: 'https://app.example', ip: '3.3.3.4', body: { images: ['data:image/jpeg;base64,AAAA'] } }, env, fetchImpl)).json.provider, 'sambanova');
  assert.match(lines[0], /groq#1 .* failed after \d+ms: HTTP 429 quota for \[key\]/);
});

test('a retired model name falls through to the next model of the SAME key instead of killing the provider', async () => {
  resetRotationState();
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    return url.includes('gemini-3.8-flash') ? { ok: false, status: 404, headers: new Headers(), text: async () => 'model not found' } : geminiOk;
  };
  const r = await handleReadNote(req(), { ...ENV, GEMINI_MODEL: 'gemini-3.8-flash,gemini-2.5-flash' }, fetchImpl);
  assert.equal(r.status, 200);
  assert.equal(r.json.provider, 'gemini');
  assert.ok(seen[0].includes('gemini-3.8-flash') && seen[1].includes('gemini-2.5-flash'));
});

test('hedging: a slow first provider is raced by the next one and the faster answer wins on document reader', async () => {
  resetRotationState();
  const docReply = { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F' }) } }] }) };
  const env = { ...ENV, AI_PROVIDER_ORDER: 'groq,sambanova', SAMBANOVA_API_KEYS: 's1', AI_HEDGE_MS: '20' };
  const fetchImpl = (url, opt) =>
    url.includes('sambanova')
      ? Promise.resolve(docReply)
      : new Promise((resolve, reject) => opt.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const r = await handleReadDocument({ method: 'POST', origin: 'https://app.example', ip: '3.3.3.5', body: { images: ['data:image/jpeg;base64,AAAA'] } }, env, fetchImpl);
  assert.equal(r.status, 200);
  assert.equal(r.json.provider, 'sambanova');
});

test('Notes and unified endpoints try Gemini first, allow OpenRouter/OpenAI fallback, and NEVER call groq/sambanova/cloudflare', async () => {
  resetRotationState();
  const hit = [];
  const fetchImpl = async (url) => {
    hit.push(url);
    return { ok: false, status: 429, headers: new Headers(), text: async () => 'quota' };
  };
  const mixedEnv = {
    ...ENV,
    AI_PROVIDER_ORDER: 'groq,openrouter,openai,nvidia,sambanova,cloudflare,gemini',
    OPENROUTER_API_KEYS: 'or1',
    OPENAI_API_KEYS: 'o1',
    NVIDIA_API_KEYS: 'n1',
    SAMBANOVA_API_KEYS: 's1',
    CLOUDFLARE_ACCOUNT_ID: 'acc',
    GROQ_API_KEYS: 'q1',
  };
  const rNote = await handleReadNote(req(), mixedEnv, fetchImpl);
  assert.equal(rNote.status, 503);
  assert.ok(hit.length >= 1);
  assert.equal(hit[0].includes('generativelanguage.googleapis.com'), true);
  assert.equal(hit.some((u) => u.includes('groq.com') || u.includes('sambanova.ai') || u.includes('cloudflare.com') || u.includes('nvidia.com')), false);

  resetRotationState();
  hit.length = 0;
  const rAuto = await handleReadDocument({ method: 'POST', origin: 'https://app.example', ip: '3.3.3.6', body: { images: ['data:image/jpeg;base64,AAAA'], mode: 'auto' } }, mixedEnv, fetchImpl);
  assert.equal(rAuto.status, 503);
  assert.ok(hit.length >= 1);
  assert.equal(hit[0].includes('generativelanguage.googleapis.com'), true);
  assert.equal(hit.some((u) => u.includes('groq.com') || u.includes('sambanova.ai') || u.includes('cloudflare.com') || u.includes('nvidia.com')), false);
});

test('single-key Gemini 429 on 2.5-flash falls back to 2.5-flash-lite and never bricks warm container on transient cooldown', async () => {
  resetRotationState();
  let calls = 0;
  const fetchImpl = async (url) => {
    calls++;
    if (url.includes('gemini-2.5-flash') && !url.includes('lite')) {
      return { ok: false, status: 429, headers: new Headers(), text: async () => 'quota' };
    }
    return geminiOk;
  };
  const singleEnv = { ...ENV, GEMINI_API_KEYS: 'g1' };
  const r1 = await handleReadNote(req(), singleEnv, fetchImpl);
  assert.equal(r1.status, 200);
  assert.equal(r1.json.provider, 'gemini');
  assert.equal(calls, 2);

  // Even if both models transiently 429, the next request still probes Gemini instead of 14ms cooldown bricking
  resetRotationState();
  let failAll = true;
  const probeUrls = [];
  const probeFetch = async (url) => {
    probeUrls.push(url);
    return failAll ? { ok: false, status: 429, headers: new Headers(), text: async () => 'quota' } : geminiOk;
  };
  const rFail = await handleReadNote(req(), singleEnv, probeFetch);
  assert.equal(rFail.status, 503);
  failAll = false;
  const before = probeUrls.length;
  const rRecover = await handleReadNote(req(), singleEnv, probeFetch);
  assert.equal(rRecover.status, 200);
  assert.ok(probeUrls.length > before);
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

test('P1-3 & P2-5: parseDocumentJson normalizes identityConflict and rejects empty/invalid-only document replies', async () => {
  resetRotationState();
  assert.throws(() => parseDocumentJson('{"docType":"aadhaar"}'), /no usable fields/i);
  assert.throws(() => parseDocumentJson('{"docType":"pan","dob":"31/02/2020","panNumber":"BAD"}'), /no usable fields/i);

  const conflictDoc = parseDocumentJson(JSON.stringify({
    docType: 'unknown',
    identityConflict: true,
    issues: ['Two different people in batch'],
  }));
  assert.equal(conflictDoc.identityConflict, true);

  // Empty-field provider reply fails over to next fast provider cleanly (without calling Gemini)
  let tries = 0;
  const fetchImpl = async (url) => {
    tries++;
    const txt = url.includes('groq')
      ? JSON.stringify({ docType: 'aadhaar' })
      : JSON.stringify({ docType: 'aadhaar', name: 'VALID PERSON', aadhaarNumber: '216239391515' });
    return { ok: true, json: async () => ({ choices: [{ message: { content: txt } }] }) };
  };
  const res = await handleReadDocument(
    { method: 'POST', origin: 'https://app.example', ip: '9.9.9.9', body: { images: ['data:image/jpeg;base64,AAAA'] } },
    { ...ENV, AI_PROVIDER_ORDER: 'groq,sambanova', SAMBANOVA_API_KEYS: 's1', CLOUDFLARE_API_TOKENS: '' },
    fetchImpl
  );
  assert.equal(res.status, 200);
  assert.equal(res.json.name, 'VALID PERSON');
  assert.ok(tries >= 2);
});

test('P2-4: readDocumentWithRotation bounds total time with aligned deadline and hedge', async () => {
  resetRotationState();
  const seenPrompts = [];
  const fetchImpl = async (url, opt) => {
    const body = JSON.parse(opt.body);
    seenPrompts.push(body?.messages?.[0]?.content?.[0]?.text || '');
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F', identityConflict: false }) } }],
      }),
    };
  };
  const out = await readDocumentWithRotation(
    [{ mime: 'image/jpeg', data: 'AAAA' }],
    { ...ENV, AI_PROVIDER_ORDER: 'groq', CLOUDFLARE_API_TOKENS: '' },
    fetchImpl
  );
  assert.equal(out.ok, true);
  assert.equal(out.data.identityConflict, false);
  assert.match(seenPrompts[0], /identityConflict \(boolean\)/);
});

test('Unified mode (mode=auto): classifies and extracts in ONE call, validates kind enum, rejects empty replies', async () => {
  resetRotationState();
  // Invalid kind falls back to 'unknown' while preserving valid note payload
  const badEnum = parseUnifiedDocumentJson(JSON.stringify({
    kind: 'invalid_category',
    note: { kind: 'table', rows: [{ sr: 1, item: 'Door', rateMin: 1200 }] },
  }));
  assert.equal(badEnum.kind, 'unknown');
  assert.equal(badEnum.note.rows.length, 1);

  assert.throws(() => parseUnifiedDocumentJson('{"kind":"bill","note":{"rows":[],"paragraphs":[]}}'), /no rows or text/);

  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return {
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                kind: 'quotation',
                document: null,
                note: { kind: 'table', rows: [{ sr: 1, item: 'Kitchen', unit: 'SFT', qty: 10, rateMin: 600, amount: 6000 }], paragraphs: [] },
              }),
            }],
          },
        }],
      }),
    };
  };
  const r = await handleReadDocument(
    { method: 'POST', origin: 'https://app.example', ip: '8.8.8.8', body: { images: ['data:image/jpeg;base64,AAAA'], mode: 'auto' } },
    { ...ENV, CLOUDFLARE_API_TOKENS: '' },
    fetchImpl
  );
  assert.equal(r.status, 200);
  assert.equal(calls, 1);
  assert.equal(r.json.kind, 'quotation');
  assert.equal(r.json.family, 'note_excel');
  assert.equal(r.json.note.rows[0].item, 'Kitchen');
});

test('404 dead model across multiple keys does not burn AI_MAX_ATTEMPTS and still reaches fallback provider', async () => {
  resetRotationState();
  const urls = [];
  const docChatOk = { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ docType: 'pan', name: 'A B', panNumber: 'ABCDE1234F' }) } }] }) };
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.includes('groq')) return { ok: false, status: 404, headers: new Headers(), text: async () => 'model not found' };
    return docChatOk;
  };
  const r = await handleReadDocument(
    { method: 'POST', origin: 'https://app.example', ip: '8.8.8.9', body: { images: ['data:image/jpeg;base64,AAAA'] } },
    { ...ENV, AI_MAX_ATTEMPTS: '2', GROQ_API_KEYS: 'q1,q2', SAMBANOVA_API_KEYS: 's1', AI_PROVIDER_ORDER: 'groq,sambanova', CLOUDFLARE_API_TOKENS: '' },
    fetchImpl
  );
  assert.equal(r.status, 200);
  assert.equal(r.json.provider, 'sambanova');
  // Dead 401/402 keys do not burn attempts and still reach Gemini on Read & Fill
  resetRotationState();
  const docUrls = [];
  const geminiDocOk = { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ docType: 'pan', name: 'GEMINI DOC', panNumber: 'ABCDE1234F' }) }] } }] }) };
  const docRes = await handleReadDocument(
    { method: 'POST', origin: 'https://app.example', ip: '8.8.8.10', body: { images: ['data:image/jpeg;base64,AAAA'] } },
    {
      ...ENV,
      AI_MAX_ATTEMPTS: '3',
      AI_PROVIDER_ORDER: 'groq,sambanova,cloudflare,gemini',
      GROQ_API_KEYS: 'q1',
      SAMBANOVA_API_KEYS: 's1',
      CLOUDFLARE_ACCOUNT_ID: 'acc',
      CLOUDFLARE_API_TOKENS: 'c1,c2,c3,c4,c5,c6',
      GEMINI_API_KEYS: 'g1',
    },
    async (url) => {
      docUrls.push(url);
      if (url.includes('groq.com')) return { ok: false, status: 429, headers: new Headers(), text: async () => 'rate limit' };
      if (url.includes('sambanova.ai')) return { ok: false, status: 402, headers: new Headers(), text: async () => 'payment required' };
      if (url.includes('cloudflare.com')) return { ok: false, status: 401, headers: new Headers(), text: async () => 'auth error' };
      return geminiDocOk;
    }
  );
  assert.equal(docRes.status, 200);
  assert.equal(docRes.json.provider, 'gemini');
  assert.equal(docRes.json.name, 'GEMINI DOC');
});
