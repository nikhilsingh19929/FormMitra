import test from 'node:test';
import assert from 'node:assert/strict';
import { handleReadNote, resetRotationState } from '../../server/ai-rotation.mjs';

const good = { kind: 'table', rows: [{ item: 'Synthetic work', rateMin: 100 }] };
const reply = { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(good) } }] }) };
const request = { method: 'POST', origin: 'https://app.example', ip: 'test', body: { images: ['AAAA'], mime: 'image/jpeg' } };
const env = { FORMMITRA_APP_ORIGIN: request.origin, AI_HEDGE_MS: '0' };

test('note reader uses currently supported Groq and SambaNova vision defaults', async () => {
  for (const [provider, keyName, expectedModel] of [
    ['groq', 'GROQ_API_KEY', 'qwen/qwen3.8-27b'],
    ['sambanova', 'SAMBANOVA_API_KEY', 'gemma-4-31B-it'],
    ['openrouter', 'OPENROUTER_API_KEY', 'google/gemini-3.8-flash'],
  ]) {
    resetRotationState();
    const sent = [];
    const result = await handleReadNote(request, { ...env, AI_PROVIDER_ORDER: provider, [keyName]: 'synthetic-key' }, async (_, options) => {
      sent.push(JSON.parse(options.body));
      return reply;
    });
    assert.equal(result.status, 200);
    assert.equal(sent[0].model, expectedModel);
    if (provider === 'groq') assert.equal(sent[0].reasoning_effort, 'none');
  }
});

test('four-page notes skip a provider that accepts only three images', async () => {
  resetRotationState();
  const urls = [];
  const result = await handleReadNote({ ...request, body: { ...request.body, images: ['AAAA', 'AAAA', 'AAAA', 'AAAA'] } }, {
    ...env, AI_PROVIDER_ORDER: 'groq,openrouter', GROQ_API_KEY: 'synthetic-key', OPENROUTER_API_KEY: 'synthetic-key',
  }, async (url) => { urls.push(url); return reply; });
  assert.equal(result.status, 200);
  assert.equal(result.json.provider, 'openrouter');
  assert.equal(urls.length, 1);
});

test('an overloaded Gemini model can fall back to its lighter model', async () => {
  resetRotationState();
  const urls = [];
  const result = await handleReadNote(request, { ...env, AI_PROVIDER_ORDER: 'gemini', GEMINI_API_KEY: 'synthetic-key' }, async (url) => {
    urls.push(url);
    return url.includes('gemini-3.8-flash')
      ? { ok: false, status: 503, headers: new Headers(), text: async () => 'Model overloaded' }
      : { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(good) }] } }] }) };
  });
  assert.equal(result.status, 200);
  assert.ok(urls[1].includes('gemini-3.5-flash-lite'));
});

for (const status of [404, 410]) {
  test(`retired configured model HTTP ${status} falls back to current default within one attempt budget`, async () => {
    resetRotationState();
    const models = [];
    const result = await handleReadNote(request, {
      ...env, AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'synthetic-key',
      GROQ_MODEL: 'old-retired-model', AI_MAX_ATTEMPTS: '1',
    }, async (_, options) => {
      const model = JSON.parse(options.body).model;
      models.push(model);
      return model === 'old-retired-model'
        ? { ok: false, status, headers: new Headers(), text: async () => 'Model retired' }
        : reply;
    });
    assert.equal(result.status, 200);
    assert.deepEqual(models, ['old-retired-model', 'qwen/qwen3.8-27b']);
  });
}

test('a healthy configured model stays first and does not call fallbacks', async () => {
  resetRotationState();
  const models = [];
  const result = await handleReadNote(request, { ...env, AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'synthetic-key', GROQ_MODEL: 'my-working-model' }, async (_, options) => {
    models.push(JSON.parse(options.body).model);
    return reply;
  });
  assert.equal(result.status, 200);
  assert.deepEqual(models, ['my-working-model']);
});

test('a retired hedged attempt cannot overwrite another provider that is still running', async () => {
  resetRotationState();
  let retireFirst;
  const result = await handleReadNote(request, {
    ...env, AI_HEDGE_MS: '5', AI_MAX_ATTEMPTS: '3', AI_PROVIDER_ORDER: 'gemini,groq',
    GEMINI_API_KEY: 'synthetic-key', GROQ_API_KEY: 'synthetic-key',
  }, async (url) => {
    if (url.includes('groq.com')) {
      setTimeout(() => retireFirst({ ok: false, status: 404, headers: new Headers(), text: async () => 'Retired model' }), 0);
      await new Promise(resolve => setTimeout(resolve, 35));
      return reply;
    }
    if (url.includes('gemini-3.8-flash')) {
      return new Promise(resolve => { retireFirst = resolve; });
    }
    return { ok: false, status: 400, headers: new Headers(), text: async () => 'Unsupported test model' };
  });
  assert.equal(result.status, 200);
  assert.equal(result.json.provider, 'groq');
});
