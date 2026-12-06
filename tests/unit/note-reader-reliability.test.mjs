import test from 'node:test';
import assert from 'node:assert/strict';
import { handleReadDocument, handleReadNote, resetRotationState } from '../../server/ai-rotation.mjs';

const good = { kind: 'table', rows: [{ item: 'Synthetic work', rateMin: 100 }] };
const goodDoc = { docType: 'pan', name: 'Synthetic Person', panNumber: 'ABCDE1234F' };
const docReply = { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(goodDoc) } }] }) };
const request = { method: 'POST', origin: 'https://app.example', ip: 'test', body: { images: ['AAAA'], mime: 'image/jpeg' } };
const docRequest = { method: 'POST', origin: 'https://app.example', ip: 'test', body: { images: ['data:image/jpeg;base64,AAAA'] } };
const env = { FORMMITRA_APP_ORIGIN: request.origin, AI_HEDGE_MS: '0' };

test('document reader uses fast Groq, SambaNova, and Cloudflare defaults and never calls Gemini or OpenRouter', async () => {
  for (const [provider, keyName, expectedModel] of [
    ['groq', 'GROQ_API_KEY', 'qwen/qwen3.8-27b'],
    ['sambanova', 'SAMBANOVA_API_KEY', 'gemma-4-31B-it'],
    ['cloudflare', 'CLOUDFLARE_API_TOKEN', '@cf/meta/llama-3.2-11b-vision-instruct'],
  ]) {
    resetRotationState();
    const sent = [];
    const result = await handleReadDocument(docRequest, {
      ...env,
      AI_PROVIDER_ORDER: `gemini,openrouter,${provider}`,
      GEMINI_API_KEY: 'unused-gemini',
      OPENROUTER_API_KEY: 'unused-openrouter',
      CLOUDFLARE_ACCOUNT_ID: 'acc-1',
      [keyName]: 'synthetic-key',
    }, async (url, options) => {
      assert.equal(url.includes('generativelanguage') || url.includes('openrouter'), false);
      sent.push(JSON.parse(options.body));
      return docReply;
    });
    assert.equal(result.status, 200);
    assert.equal(sent[0].model, expectedModel);
    if (provider === 'groq') assert.equal(sent[0].reasoning_effort, 'none');
  }
});

test('four-page documents skip a provider that accepts only three images', async () => {
  resetRotationState();
  const urls = [];
  const img = 'data:image/jpeg;base64,AAAA';
  const result = await handleReadDocument({ ...docRequest, body: { images: [img, img, img, img] } }, {
    ...env, AI_PROVIDER_ORDER: 'groq,sambanova', GROQ_API_KEY: 'synthetic-key', SAMBANOVA_API_KEY: 'synthetic-key',
  }, async (url) => { urls.push(url); return docReply; });
  assert.equal(result.status, 200);
  assert.equal(result.json.provider, 'sambanova');
  assert.equal(urls.length, 1);
});

test('an overloaded Gemini model can fall back to its lighter model on notes', async () => {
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
    const result = await handleReadDocument(docRequest, {
      ...env, AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'synthetic-key',
      GROQ_MODEL: 'old-retired-model', AI_MAX_ATTEMPTS: '1',
    }, async (_, options) => {
      const model = JSON.parse(options.body).model;
      models.push(model);
      return model === 'old-retired-model'
        ? { ok: false, status, headers: new Headers(), text: async () => 'Model retired' }
        : docReply;
    });
    assert.equal(result.status, 200);
    assert.deepEqual(models, ['old-retired-model', 'qwen/qwen3.8-27b']);
  });
}

test('a healthy configured model stays first and does not call fallbacks', async () => {
  resetRotationState();
  const models = [];
  const result = await handleReadDocument(docRequest, { ...env, AI_PROVIDER_ORDER: 'groq', GROQ_API_KEY: 'synthetic-key', GROQ_MODEL: 'my-working-model' }, async (_, options) => {
    models.push(JSON.parse(options.body).model);
    return docReply;
  });
  assert.equal(result.status, 200);
  assert.deepEqual(models, ['my-working-model']);
});

test('a retired hedged attempt cannot overwrite another provider that is still running', async () => {
  resetRotationState();
  let retireFirst;
  const result = await handleReadDocument(docRequest, {
    ...env, AI_HEDGE_MS: '5', AI_MAX_ATTEMPTS: '3', AI_PROVIDER_ORDER: 'groq,sambanova',
    GROQ_API_KEY: 'synthetic-key', SAMBANOVA_API_KEY: 'synthetic-key',
  }, async (url) => {
    if (url.includes('sambanova')) {
      setTimeout(() => retireFirst({ ok: false, status: 404, headers: new Headers(), text: async () => 'Retired model' }), 0);
      await new Promise(resolve => setTimeout(resolve, 35));
      return docReply;
    }
    if (url.includes('groq.com')) {
      return new Promise(resolve => { retireFirst = resolve; });
    }
    return { ok: false, status: 400, headers: new Headers(), text: async () => 'Unsupported test model' };
  });
  assert.equal(result.status, 200);
  assert.equal(result.json.provider, 'sambanova');
});
