import test from 'node:test';
import assert from 'node:assert/strict';
import { readDocument, normalizeVisionReading, confirmDisplayedFields, normalizeDate } from '../../src/utils/documentReader.js';
import { createReaderServer, makeVisionRequest } from '../../server/document-reader.mjs';

test('readable QR bypasses both paid reading and OCR', async () => {
  let calls = 0;
  const qr = { name: 'SAMPLE PERSON', sourceType: 'qr' };
  const result = await readDocument([], { readQr: async () => qr, readLocal: () => { calls++; }, readVision: () => { calls++; }, aiEnabled: true });
  assert.equal(result, qr); assert.equal(calls, 0);
});

test('opted-in vision reads front and back together and avoids local OCR', async () => {
  const pages = [{ side: 'front' }, { side: 'back' }];
  const result = await readDocument(pages, { readQr: async () => null, aiEnabled: true, readVision: async input => { assert.equal(input, pages); return { name: 'SAMPLE PERSON' }; }, readLocal: () => assert.fail('unnecessary OCR') });
  assert.equal(result.name, 'SAMPLE PERSON');
});

test('AI failure falls back once with visible explanation; disabled AI never sends images', async () => {
  let local = 0;
  const options = { readQr: async () => null, readLocal: async () => { local++; return { name: 'LOCAL' }; }, readVision: async () => { throw new Error('Reader unavailable'); } };
  const result = await readDocument([], { ...options, aiEnabled: true });
  assert.equal(local, 1); assert.match(result.readerNotice, /Reader unavailable/);
  await readDocument([], { ...options, aiEnabled: false, readVision: () => assert.fail('not opted in') });
  assert.equal(local, 2);
});

test('cancelled AI request never falls back to OCR', async () => {
  const controller = new AbortController();
  await assert.rejects(readDocument([], { readQr: async () => null, aiEnabled: true, signal: controller.signal, readVision: async () => { controller.abort(); throw new DOMException('Aborted', 'AbortError'); }, readLocal: () => assert.fail('cancelled job restarted') }), /abort/i);
});

test('normalization validates dates, IDs and relationships without inventing names', () => {
  const r = normalizeVisionReading({ docType: 'aadhaar', name: ' SAMPLE PERSON ', dob: '1959-01-01', pincode: '400097', careOf: 'OTHER PERSON', relationship: 'unknown', panNumber: 'bad', gender: 'male', uncertainFields: ['name'] });
  assert.equal(r.dob, '01-01-1959'); assert.equal(r.name, 'SAMPLE PERSON');
  assert.equal(r.sourceType, 'vision'); assert.equal(r.fieldStatus.name, 'check');
  assert.equal(r.fieldStatus.gender, 'check'); assert.equal(r.panNumber, '');
  assert.equal(r.fatherName, ''); assert.equal(r.careOfRaw, 'C/O');
  assert.equal(r.givenName, ''); assert.equal(r.surname, '');
  assert.equal(normalizeDate('31/02/2020'), ''); assert.equal(normalizeDate('1959'), '');
  assert.equal(normalizeVisionReading({ docType: 'pan', dob: '31/02/2020' }).dob, '');
});

test('single final action confirms displayed nonempty values but preserves missing fields and source', () => {
  const original = { sourceType: 'vision', name: 'SAMPLE', dob: '', fieldStatus: { name: 'check', dob: 'missing' } };
  const reviewed = confirmDisplayedFields(original);
  assert.equal(reviewed.fieldStatus.name, 'verified'); assert.equal(reviewed.fieldStatus.dob, 'missing');
  assert.equal(reviewed.sourceType, 'vision'); assert.equal(original.fieldStatus.name, 'check');
});

test('API request uses one image batch, strict JSON and no response storage', () => {
  const req = makeVisionRequest(['data:image/jpeg;base64,AA==', 'data:image/jpeg;base64,AQ=='], 'gpt-4.1-mini');
  assert.equal(req.store, false); assert.equal(req.text.format.strict, true);
  assert.equal(req.input[0].content.filter(x => x.type === 'input_image').length, 2);
});

test('reader service handles missing key, bounded input and synthetic API extraction', async t => {
  let apiCalls = 0;
  const server = createReaderServer({ apiKey: 'synthetic-test-key', fetchImpl: async (_url, options) => {
    apiCalls++; const req = JSON.parse(options.body); assert.equal(req.store, false);
    return { ok: true, json: async () => ({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ docType: 'aadhaar', name: 'SAMPLE PERSON', dob: '2000-02-29', pincode: '400097' }) }] }] }) };
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/api/read-document`;
  const post = images => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ images }) });
  assert.equal((await post([])).status, 400);
  assert.equal((await post(['https://arbitrary.example/image'])).status, 400);
  const response = await post(['data:image/jpeg;base64,AA==']);
  assert.equal(response.status, 200); assert.equal((await response.json()).name, 'SAMPLE PERSON'); assert.equal(apiCalls, 1);
  const missing = createReaderServer({ apiKey: '' });
  await new Promise(resolve => missing.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => missing.close(resolve)));
  const noKey = await fetch(`http://127.0.0.1:${missing.address().port}/api/read-document`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ images: ['data:image/jpeg;base64,AA=='] }) });
  assert.equal(noKey.status, 503);
});
