import test from 'node:test';
import assert from 'node:assert/strict';
import { createReaderServer } from '../../server/document-reader.mjs';

test('reader pins exact extension/app origins and checks optional bearer token before upstream', async t => {
  let calls = 0;
  const server = createReaderServer({ apiKey: 'test', extensionId: 'a'.repeat(32), appOrigin: 'http://localhost:5173', token: 'secret',
    fetchImpl: async () => { calls++; return { ok: true, json: async () => ({ output: [{ content: [{ type: 'output_text', text: '{}' }] }] }) }; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/read-document`;
  const post = (origin, authorization) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}), ...(authorization ? { Authorization: authorization } : {}) }, body: JSON.stringify({ images: ['data:image/jpeg;base64,AA=='] }) });
  for (const origin of [`chrome-extension://${'b'.repeat(32)}`, 'http://localhost:9999', 'http://127.0.0.1:5173', 'null', 'https://evil.example']) {
    assert.equal((await post(origin, 'Bearer secret')).status, 403, origin);
  }
  assert.equal((await post(`chrome-extension://${'a'.repeat(32)}`)).status, 401);
  assert.equal((await post('http://localhost:5173', 'Bearer wrong')).status, 401);
  assert.equal(calls, 0);
  assert.equal((await post(`chrome-extension://${'a'.repeat(32)}`, 'Bearer secret')).status, 200);
  assert.equal((await post('http://localhost:5173', 'Bearer secret')).status, 200);
  assert.equal((await post('', 'Bearer secret')).status, 200);
  const preflight = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Headers': 'authorization,content-type' } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/i);
});

test('unconfigured extension and originless browsers are denied by default', async t => {
  const server = createReaderServer({ apiKey: '', extensionId: '', appOrigin: 'http://localhost:5173', token: '' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/read-document`;
  for (const headers of [{ Origin: `chrome-extension://${'a'.repeat(32)}` }, {}]) {
    assert.equal((await fetch(url, { method: 'POST', headers, body: '{}' })).status, 403);
  }
});
