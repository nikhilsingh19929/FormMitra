import test from 'node:test';
import assert from 'node:assert/strict';

import { routeAiRequest, handleReadV2 } from '../../server/ai-router/index.mjs';
import { createMemoryHealthStore } from '../../server/ai-router/healthStore.mjs';
import { selectPromptForRequest } from '../../server/ai-router/prompts.mjs';
import {
  createFakeFetch,
  createFakeRouterEnv,
  wrapGeminiPayload,
  wrapOpenAiPayload,
} from '../sim/fakeProvider.js';
import { SYNTHETIC_V2_NOTE_RESPONSE, SYNTHETIC_MARKSHEET } from '../fixtures/syntheticReplies.js';

const FAKE_IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD=';

test('ai-router v2 succeeds on primary Gemini response and preserves zero-arithmetic schema', async () => {
  const fetchImpl = createFakeFetch([
    { status: 200, body: wrapGeminiPayload(SYNTHETIC_V2_NOTE_RESPONSE) },
  ]);
  const res = await routeAiRequest({
    mode: 'note',
    docKind: 'estimate',
    images: [FAKE_IMG],
    env: createFakeRouterEnv(),
    fetchImpl,
    healthStore: createMemoryHealthStore(),
  });
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'gemini');
  assert.equal(res.attemptCount, 1);
  assert.equal(res.data.schemaVersion, 2);
  assert.equal(res.data.totals.statedGrandTotal, 3400);
});

test('ai-router v2 performs 1 primary + 1 targeted cross-provider fallback on 429 rate limit for document mode (no Gemini) and keeps note mode Gemini-only', async () => {
  const store = createMemoryHealthStore();
  const fetchImpl = createFakeFetch([
    { status: 429, body: { error: 'rate limit' } },
    { status: 200, body: wrapOpenAiPayload(SYNTHETIC_MARKSHEET) },
  ]);
  const res = await routeAiRequest({
    mode: 'document',
    docKind: 'marksheet',
    images: [FAKE_IMG],
    env: createFakeRouterEnv({ SAMBANOVA_API_KEYS: 'fake-sambanova-key-1', AI_PROVIDER_ORDER: 'gemini,groq,sambanova,openrouter' }),
    fetchImpl,
    healthStore: store,
  });

  assert.equal(res.ok, true);
  assert.equal(res.provider, 'sambanova');
  assert.equal(res.attemptCount, 2);
  assert.equal(res.data.kind, 'marksheet');
  assert.equal(fetchImpl.calls.some((c) => c.url.includes('generativelanguage.googleapis.com')), false);
  assert.equal(store.isAvailable('groq#1'), false);

  // Note mode MUST only call Gemini (never groq)
  const noteFetch = createFakeFetch([
    { status: 429, body: { error: 'rate limit' } },
    { status: 200, body: wrapGeminiPayload(SYNTHETIC_V2_NOTE_RESPONSE) },
  ]);
  const noteRes = await routeAiRequest({
    mode: 'note',
    docKind: 'estimate',
    images: [FAKE_IMG],
    env: createFakeRouterEnv(),
    fetchImpl: noteFetch,
    healthStore: createMemoryHealthStore(),
  });
  assert.equal(noteRes.ok, true);
  assert.equal(noteRes.provider, 'gemini');
  assert.equal(noteFetch.calls.every((c) => c.url.includes('generativelanguage.googleapis.com')), true);
});

test('ai-router v2 never loops indefinitely when all attempts return bad/empty output', async () => {
  const fetchImpl = createFakeFetch([
    { status: 200, body: wrapGeminiPayload({ kind: 'estimate', sections: [] }) },
    { status: 200, body: wrapOpenAiPayload({ kind: 'estimate', sections: [] }) },
    { status: 200, body: wrapOpenAiPayload(SYNTHETIC_V2_NOTE_RESPONSE) }, // must NEVER be reached (capped at 2!)
  ]);
  const res = await routeAiRequest({
    mode: 'note',
    docKind: 'estimate',
    images: [FAKE_IMG],
    env: createFakeRouterEnv(),
    fetchImpl,
    healthStore: createMemoryHealthStore(),
  });

  assert.equal(res.ok, false);
  assert.equal(res.attemptCount, 2);
  assert.equal(fetchImpl.calls.length, 2);
  assert.equal(res.errorCode, 'bad_output');
});

test('prompts enforce anti-arithmetic & struck-through preservation and handleReadV2 enforces IP limits', async () => {
  const prompt = selectPromptForRequest({ mode: 'note', docKind: 'estimate' });
  assert.match(prompt, /NEVER compute/i);
  assert.match(prompt, /struckThrough/i);

  const store = createMemoryHealthStore();
  const env = createFakeRouterEnv({ AI_IP_LIMIT_PER_HOUR: '1' });
  const fetchImpl = createFakeFetch([{ status: 200, body: wrapGeminiPayload(SYNTHETIC_V2_NOTE_RESPONSE) }]);

  const mkRes = () => {
    const out = { statusCode: 0, body: null };
    return {
      out,
      writeHead(code) { out.statusCode = code; },
      end(str) { out.body = str ? JSON.parse(str) : null; },
    };
  };

  const r1 = mkRes();
  await handleReadV2({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.7' }, body: { images: [FAKE_IMG] } }, r1, { env, fetchImpl, healthStore: store });
  assert.equal(r1.out.statusCode, 200);

  const r2 = mkRes();
  await handleReadV2({ method: 'POST', headers: { 'x-forwarded-for': '198.51.100.7' }, body: { images: [FAKE_IMG] } }, r2, { env, fetchImpl, healthStore: store });
  assert.equal(r2.out.statusCode, 429);
});
