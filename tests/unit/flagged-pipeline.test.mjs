import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { formatPrecomputedAiNote } from '../../src/utils/noteToTable.js';
import { classifyPageV2 } from '../../src/pipeline/classifyV2.js';
import { isFlagOn, isServerFlagOn } from '../../src/config/flags.js';
import { STRINGS } from '../../src/i18n/strings.js';
import { readUnifiedVisionDocument } from '../../src/utils/documentReader.js';

test('flagged pipeline (D4): formatPrecomputedAiNote keeps legacy all-rows when FM_PERF_V2=0, filters per PDF page when FM_PERF_V2=1', () => {
  const preAi = {
    provider: 'gemini',
    kind: 'table',
    rows: [
      { page: 1, item: 'Item P1', qty: 2, rateMin: 100, amount: 200 },
      { page: 2, item: 'Item P2', qty: 3, rateMin: 50, amount: 150 },
    ],
    header: { title: 'Sample Hardware Store' },
    footer: { grandTotal: 350 },
  };

  // Flag OFF preserves legacy behavior (returns all rows)
  const offRes = formatPrecomputedAiNote(preAi, 2, '', { targetPdfPage: 2, flags: { FM_PERF_V2: false } });
  assert.equal(offRes.rows.length, 2);

  // Flag ON filters strictly to page 2 so page 2 does not duplicate page 1 items or trigger extra AI calls
  const onP1 = formatPrecomputedAiNote(preAi, 1, '', { targetPdfPage: 1, flags: { FM_PERF_V2: true } });
  const onP2 = formatPrecomputedAiNote(preAi, 2, '', { targetPdfPage: 2, flags: { FM_PERF_V2: true } });
  assert.equal(onP1.rows.length, 1);
  assert.equal(onP1.rows[0].item, 'Item P1');
  assert.equal(onP2.rows.length, 1);
  assert.equal(onP2.rows[0].item, 'Item P2');
});

test('flagged pipeline: V2 flags respect default ON state and explicit opt-out / server overrides cleanly', () => {
  assert.equal(isFlagOn('FM_PERF_V2'), true);
  assert.equal(isFlagOn('FM_PERF_V2', { FM_PERF_V2: false }), false);
  assert.equal(isFlagOn('FM_PERF_V2', { FM_PERF_V2: true }), true);
  assert.equal(isServerFlagOn('FM_AI_ROUTER_V2', { FM_AI_ROUTER_V2: '1' }), true);
  assert.equal(isServerFlagOn('FM_AI_ROUTER_V2', { FM_AI_ROUTER_V2: '0' }), false);

  const cls = classifyPageV2({ text: 'MARKSHEET Roll No R-101 Max Marks 100 Obtained Marks 85 Result PASS' });
  assert.equal(cls.docType, 'marksheet');
  assert.equal(cls.family, 'note');
});

test('flagged pipeline: new EN/HI i18n keys are non-empty flat strings on both locales', () => {
  const newKeys = ['validatorVerified', 'validatorWarning', 'validatorIncomplete', 'validatorUncertain', 'recoOutputPrefix'];
  for (const k of newKeys) {
    assert.equal(typeof STRINGS.en[k], 'string');
    assert.equal(typeof STRINGS.hi[k], 'string');
    assert.ok(STRINGS.en[k].trim().length > 0);
    assert.ok(STRINGS.hi[k].trim().length > 0);
  }
});

test('Note to Excel is 1st/default tool & Excel is default format; unified reader retries transient 503', async (t) => {
  const hubSrc = readFileSync(path.join(process.cwd(), 'src/components/HomeHub.jsx'), 'utf8');
  assert.ok(hubSrc.indexOf("id: 'note_excel'") < hubSrc.indexOf("id: 'aadhaar'"));

  const noteToolSrc = readFileSync(path.join(process.cwd(), 'src/components/NoteExcelTool.jsx'), 'utf8');
  assert.ok(noteToolSrc.includes("mode = 'excel'"));
  assert.ok(noteToolSrc.indexOf("updateMode('word')") < noteToolSrc.indexOf("updateMode('excel')"));

  const appSrc = readFileSync(path.join(process.cwd(), 'src/App.jsx'), 'utf8');
  assert.ok(appSrc.includes("initialRoute.tool || 'note_excel'"));
  assert.ok(appSrc.includes("const [converterMode, setConverterMode] = useState('excel')"));

  let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) {
      return { ok: false, status: 503, json: async () => ({ error: 'cold start' }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        kind: 'letter',
        family: 'note_excel',
        provider: 'gemini',
        note: { kind: 'letter', paragraphs: [{ page: 1, text: 'Dear Sir' }], rows: [] },
      }),
    };
  });
  const fakeCanvas = {
    width: 400,
    height: 300,
    getContext: () => ({ drawImage: () => {} }),
    toDataURL: () => 'data:image/jpeg;base64,AAAA',
  };
  globalThis.document = {
    createElement: () => ({ ...fakeCanvas }),
  };
  try {
    const out = await readUnifiedVisionDocument([fakeCanvas], { endpoint: '/api/read-document', retryTransient: true });
    assert.equal(fetchCalls, 2);
    assert.equal(out.kind, 'letter');
    assert.equal(out.family, 'note_excel');
  } finally {
    delete globalThis.document;
  }
});
