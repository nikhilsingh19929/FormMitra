import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('browser never handles AI provider keys; it only calls the FormMitra proxy', () => {
  const client = readFileSync(new URL('../../src/utils/noteToTable.js', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('../../src/components/NoteExcelTool.jsx', import.meta.url), 'utf8');
  for (const src of [client, ui]) {
    assert.doesNotMatch(src, /x-goog-api-key|userApiKey|fm_user_gemini_key|generativelanguage|api\.openai\.com|api\.groq\.com/);
  }
  assert.match(client, /\/api\/read-note/);
});
