import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

test('Gemini authentication is sent in a header and absent from the URL', async () => {
  const code = readFileSync(new URL('../../src/utils/noteToTable.js', import.meta.url), 'utf8');
  const start = code.indexOf('async function runOptInAiTableReader');
  const end = code.indexOf('\n}', start) + 2;
  const context = { normalizeIndicDigits: x => x, fetch: async (url, options) => {
    assert.equal(new URL(url).search, '');
    assert.equal(options.headers['x-goog-api-key'], 'private-key');
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"rows":[]}' }] } }] }) };
  } };
  vm.runInNewContext(code.slice(start, end), context);
  await context.runOptInAiTableReader({ toDataURL: () => 'data:image/jpeg;base64,AA==' }, 'private-key');
});
