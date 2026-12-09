import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readDocument,
  normalizeVisionReading,
  confirmDisplayedFields,
  normalizeDate,
  hasUsableReading,
  readVisionDocument,
  readUnifiedVisionDocument,
  normalizeUnifiedKind,
  routeWithConfidenceGate,
  createExtractionCoordinator,
  isAiServiceError,
} from '../../src/utils/documentReader.js';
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

test('P1-1: createExtractionCoordinator cancels deferred in-flight reader cleanly on removal', async () => {
  const coordinator = createExtractionCoordinator();
  let resolveDeferred;
  let aborted = false;
  let committed = null;
  let errored = false;

  const job = coordinator.start();
  const pending = job.run(
    (signal) => new Promise((resolve) => {
      signal.addEventListener('abort', () => { aborted = true; }, { once: true });
      resolveDeferred = resolve;
    }),
    {
      onSuccess: (res) => { committed = res; },
      onError: () => { errored = true; },
    }
  );

  // User removes file while reader is still pending
  coordinator.cancel();
  assert.equal(aborted, true);
  assert.equal(job.isCurrent(), false);

  // Pending reader resolves late with stale person data
  resolveDeferred({ docType: 'aadhaar', name: 'REMOVED PERSON' });
  const out = await pending;
  assert.equal(out, null);
  assert.equal(committed, null);
  assert.equal(errored, false);
});

test('P1-3: normalizeVisionReading preserves explicit and derived identityConflict', () => {
  const explicit = normalizeVisionReading({
    docType: 'unknown',
    identityConflict: true,
    name: 'ALICE',
    issues: ['Aadhaar and PAN belong to two different applicants'],
  });
  assert.equal(explicit.identityConflict, true);
  assert.deepEqual(explicit.conflictReasons, ['Aadhaar and PAN belong to two different applicants']);

  const derived = normalizeVisionReading({
    docType: 'unknown',
    name: 'ALICE',
    issues: ['Front and back show mismatched names'],
  });
  assert.equal(derived.identityConflict, true);
  assert.deepEqual(derived.conflictReasons, ['Front and back show mismatched names']);

  const unreadable = normalizeVisionReading({ docType: 'unknown', issues: [] });
  assert.equal(unreadable.identityConflict, false);
  assert.deepEqual(unreadable.conflictReasons, []);

  const validSingle = normalizeVisionReading({ docType: 'aadhaar', name: 'ALICE', issues: ['Slight blur on corner'] });
  assert.equal(validSingle.identityConflict, false);
});

test('P2-4, P2-5, P2-8: readVisionDocument rejects empty fields, forwards timeoutMs, and supports forceFresh', async (t) => {
  const fakeCanvas = { width: 100, height: 100, toDataURL: () => 'data:image/jpeg;base64,AA==' };
  let fetchCalls = 0;
  let mode = 'empty';
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls++;
    if (mode === 'empty') {
      return { ok: true, json: async () => ({ docType: 'aadhaar' }) };
    }
    if (mode === 'invalid-only') {
      return { ok: true, json: async () => ({ docType: 'pan', dob: '31/02/2020', panNumber: 'BAD' }) };
    }
    return {
      ok: true,
      json: async () => ({ docType: 'pan', name: mode === 'fresh' ? 'FRESH PERSON' : 'CACHED PERSON', panNumber: 'ABCDE1234F' }),
    };
  });

  assert.equal(hasUsableReading({ docType: 'aadhaar', name: '' }), false);
  assert.equal(hasUsableReading({ docType: 'pan', panNumber: 'ABCDE1234F' }), true);

  // Empty-field response triggers fallback to local OCR via readDocument
  let localFallbackCalls = 0;
  const fallbackRes = await readDocument([fakeCanvas], {
    aiEnabled: true,
    readQr: async () => null,
    readVision: (pg) => readVisionDocument(pg, { endpoint: '/api/read-document', timeoutMs: 26_000 }),
    readLocal: async () => { localFallbackCalls++; return { docType: 'aadhaar', name: 'LOCAL FALLBACK' }; },
  });
  assert.equal(localFallbackCalls, 1);
  assert.equal(fallbackRes.name, 'LOCAL FALLBACK');
  assert.match(fallbackRes.readerNotice, /no usable fields/i);

  // Invalid-only fields also rejected by readVisionDocument
  mode = 'invalid-only';
  await assert.rejects(
    readVisionDocument([fakeCanvas], { endpoint: '/api/read-document', timeoutMs: 26_000 }),
    /no usable fields/i
  );

  // Cache hit vs forceFresh bypass
  const cache = new Map();
  mode = 'cached';
  const r1 = await readVisionDocument([fakeCanvas], { endpoint: '/api/read-document', cache, cacheKey: 'file-1', timeoutMs: 26_000 });
  assert.equal(r1.name, 'CACHED PERSON');
  const callsBeforeCacheHit = fetchCalls;
  const r2 = await readVisionDocument([fakeCanvas], { endpoint: '/api/read-document', cache, cacheKey: 'file-1', timeoutMs: 26_000 });
  assert.equal(r2.name, 'CACHED PERSON');
  assert.equal(fetchCalls, callsBeforeCacheHit);

  mode = 'fresh';
  const r3 = await readVisionDocument([fakeCanvas], { endpoint: '/api/read-document', cache, cacheKey: 'file-1', timeoutMs: 26_000, forceFresh: true });
  assert.equal(r3.name, 'FRESH PERSON');
  assert.equal(fetchCalls, callsBeforeCacheHit + 1);
  assert.equal(cache.get('file-1').name, 'FRESH PERSON');
});

test('AI gate: 0 fetch for local accepts, 1 combined fetch for ambiguous, invalid kind -> unknown, fallback & cache bypass', async (t) => {
  const fakeCanvas = { width: 100, height: 100, toDataURL: () => 'data:image/jpeg;base64,AA==' };
  let fetchCount = 0;
  let serverPayload = { kind: 'bogus_kind', document: { docType: 'pan', name: 'SAMPLE', panNumber: 'ABCDE1234F' } };
  let shouldFail = false;

  t.mock.method(globalThis, 'fetch', async (_url, opt) => {
    fetchCount++;
    const body = JSON.parse(opt.body);
    assert.equal(body.mode, 'auto');
    if (shouldFail) return { ok: false, status: 503, json: async () => ({ error: 'AI busy' }) };
    return { ok: true, json: async () => serverPayload };
  });

  // 1. Local accept (clear bill) -> 0 fetch calls
  const classCache = new Map();
  const localOut = await routeWithConfidenceGate({
    classifyInput: { text: 'TAX INVOICE\nGSTIN: 27AAAAA0000A1Z5\nQty 5 Rate 200 Amount 1000\nGrand Total: 1000', ocrConfidence: 90 },
    classificationCache: classCache,
    cacheKey: 'hash-bill',
    aiEnabled: true,
    canvases: [fakeCanvas],
    readUnified: (pg) => readUnifiedVisionDocument(pg, { endpoint: '/api/read-document' }),
  });
  assert.equal(localOut.classification.kind, 'bill');
  assert.equal(localOut.usedAi, false);
  assert.equal(fetchCount, 0);

  // 2. Cache hit without forceFresh -> still 0 fetch; forceFresh -> re-classifies
  const cachedHit = await routeWithConfidenceGate({
    classifyInput: { text: 'ambiguous text' }, // ignored because cache hits
    classificationCache: classCache,
    cacheKey: 'hash-bill',
    aiEnabled: true,
    canvases: [fakeCanvas],
    readUnified: (pg) => readUnifiedVisionDocument(pg, { endpoint: '/api/read-document' }),
  });
  assert.equal(cachedHit.classification.kind, 'bill');
  assert.equal(fetchCount, 0);

  // 3. Ambiguous input -> exactly 1 fetch; invalid kind validated to 'unknown'
  assert.equal(normalizeUnifiedKind('made_up_kind'), 'unknown');
  const ambOut = await routeWithConfidenceGate({
    classifyInput: { text: 'unclear scan', ocrConfidence: 35 },
    classificationCache: classCache,
    cacheKey: 'hash-amb',
    aiEnabled: true,
    canvases: [fakeCanvas],
    readUnified: (pg) => readUnifiedVisionDocument(pg, { endpoint: '/api/read-document' }),
  });
  assert.equal(fetchCount, 1);
  assert.equal(ambOut.usedAi, true);
  assert.equal(ambOut.unified.kind, 'unknown');
  assert.equal(ambOut.unified.document.panNumber, 'ABCDE1234F');

  // 4. forceFresh bypasses classificationCache and AI failure falls back safely
  shouldFail = true;
  const failOut = await routeWithConfidenceGate({
    classifyInput: { text: 'unclear scan', ocrConfidence: 35 },
    classificationCache: classCache,
    cacheKey: 'hash-amb',
    forceFresh: true,
    aiEnabled: true,
    canvases: [fakeCanvas],
    readUnified: (pg) => readUnifiedVisionDocument(pg, { endpoint: '/api/read-document' }),
  });
  assert.equal(fetchCount, 2);
  assert.equal(failOut.usedAi, false);
  assert.equal(failOut.unified, null);
  assert.match(failOut.readerNotice, /AI busy/);

  // 5. Low-confidence ID routes to readIdVision (fast ID providers) instead of readUnified (Gemini Notes)
  let fastIdCalled = 0;
  const idGate = await routeWithConfidenceGate({
    classifyInput: { text: 'Government of India Aadhaar VID: XXXX XXXX 9012 DOB 01/01/1990 Male', ocrConfidence: 50 },
    aiEnabled: true,
    canvases: [fakeCanvas],
    readUnified: () => assert.fail('ID must not call readUnified/Gemini'),
    readIdVision: async () => {
      fastIdCalled += 1;
      return { docType: 'pan', name: 'FAST ID', panNumber: 'ABCDE1234F', provider: 'groq' };
    },
  });
  assert.equal(fastIdCalled, 1);
  assert.equal(idGate.usedAi, true);
  assert.equal(idGate.unified.family, 'id');
  assert.equal(idGate.unified.document.name, 'FAST ID');
});

test('Mixed batch per-file classification and cancellation on removal', async () => {
  const coordinator = createExtractionCoordinator();
  const classCache = new Map();

  // Mixed batch: entry 1 = Aadhaar, entry 2 = GST Bill -> each preserves own family/kind
  const res1 = await routeWithConfidenceGate({
    classifyInput: { text: 'Government of India\nUIDAI\n1234 5678 9012', ocrConfidence: 88 },
    classificationCache: classCache,
    cacheKey: 'hash-id',
    aiEnabled: true,
  });
  const res2 = await routeWithConfidenceGate({
    classifyInput: { text: 'TAX INVOICE\nGSTIN: 27AAAAA0000A1Z5\nQty 2 Rate 500 Amount 1000\nGrand Total: 1000', ocrConfidence: 88 },
    classificationCache: classCache,
    cacheKey: 'hash-bill',
    aiEnabled: true,
  });
  assert.equal(res1.classification.family, 'id');
  assert.equal(res2.classification.family, 'note_excel');

  // Removal invalidates pending classification
  let resolveSlow;
  let committedClass = null;
  const job = coordinator.start();
  const pending = job.run(
    (signal) => routeWithConfidenceGate({
      classifyInput: { text: 'noisy', ocrConfidence: 30 },
      aiEnabled: true,
      canvases: [{ width: 10, height: 10 }],
      signal,
      readUnified: () => new Promise((resolve) => { resolveSlow = resolve; }),
    }),
    { onSuccess: (r) => { committedClass = r; } }
  );
  coordinator.cancel();
  resolveSlow?.({ kind: 'bill', family: 'note_excel', note: { rows: [{ item: 'x', rateMin: 1 }] } });
  const out = await pending;
  assert.equal(out, null);
  assert.equal(committedClass, null);
});

test('in-flight deduplication coalesces concurrent AI calls for the same cacheKey', async (t) => {
  const fakeCanvas = { width: 100, height: 100, toDataURL: () => 'data:image/jpeg;base64,AA==' };
  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return {
      ok: true,
      json: async () => ({ docType: 'pan', name: 'DEDUPED PERSON', panNumber: 'ABCDE1234F' }),
    };
  });
  const cache = new Map();
  const [a, b] = await Promise.all([
    readVisionDocument([fakeCanvas], { endpoint: '/api/read-document', cache, cacheKey: 'same-hash' }),
    readVisionDocument([fakeCanvas], { endpoint: '/api/read-document', cache, cacheKey: 'same-hash' }),
  ]);
  assert.equal(fetchCalls, 1);
  assert.equal(a.name, 'DEDUPED PERSON');
  assert.equal(b.name, 'DEDUPED PERSON');
});

test('isAiServiceError surfaces only AI unavailability and demo-expired errors', () => {
  assert.equal(isAiServiceError({ status: 402, accessRequired: true }), true);
  assert.equal(isAiServiceError({ status: 503, message: 'AI reader unavailable' }), true);
  assert.equal(isAiServiceError('Free AI trial scans finished. Enter a Pro access key to continue.'), true);
  assert.equal(isAiServiceError('No internet / AI server unreachable'), true);
  assert.equal(isAiServiceError('Could not auto-read text. Enter missing fields below (×):'), false);
  assert.equal(isAiServiceError('Failed to read image.'), false);
  assert.equal(isAiServiceError(''), false);
});
