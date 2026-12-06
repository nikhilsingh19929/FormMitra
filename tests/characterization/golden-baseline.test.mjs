import test from 'node:test';
import assert from 'node:assert/strict';

import { FLAG_NAMES, isFlagOn, isServerFlagOn, getActiveFlags } from '../../src/config/flags.js';
import { classifyDocument } from '../../src/utils/classifyDocument.js';
import { validateTableTotals } from '../../src/utils/noteToTable.js';
import { computeTotals, stitchSections } from '../../src/utils/noteMeta.js';
import { exportTableToXlsx, exportDocumentToDocx } from '../../src/utils/tableExport.js';
import {
  SYNTHETIC_HINDI_ESTIMATE_NOTE,
  SYNTHETIC_LETTER_NOC,
  SYNTHETIC_ID_AADHAAR,
} from '../fixtures/syntheticReplies.js';

test('golden baseline: recommended V2 flags default ON on client while server/shadow flags stay OFF and can all be rolled back via overrides', () => {
  assert.equal(FLAG_NAMES.length, 9);
  const expectedClientDefaults = {
    FM_CLASSIFIER_V2: true,
    FM_VALIDATOR_V2: true,
    FM_PREPROCESS_V2: true,
    FM_PERF_V2: true,
    FM_CACHE_V2: true,
    FM_OUTPUT_RECO: true,
    FM_AI_ROUTER_V2: false,
    FM_SCHEMA_V2: false,
    FM_SHADOW: false,
  };
  for (const name of FLAG_NAMES) {
    assert.equal(isFlagOn(name, {}), expectedClientDefaults[name], `${name} default mismatch`);
    assert.equal(isFlagOn(name, { [name]: false }), false, `${name} must honor explicit kill-switch`);
    assert.equal(isServerFlagOn(name, {}), expectedClientDefaults[name], `${name} server default mismatch`);
  }
  const active = getActiveFlags({});
  assert.equal(active.FM_SHADOW, false);
});

test('golden baseline: classifyDocument keeps stable flag-off family classification', () => {
  const idRes = classifyDocument({
    text: 'Government of India Unique Identification Authority 0000 1111 2222 DOB 01/01/1995 Male',
  });
  assert.equal(idRes.family, 'id');
  assert.equal(idRes.kind, 'aadhaar');
  assert.equal(idRes.needsAi, false);

  const estRes = classifyDocument({
    text: 'Kacha Estimate\n1. PVC Pipe 10 pcs 250 2500\n2. Elbow 20 pcs 45 900\nGrand Total 3400',
  });
  assert.equal(estRes.family, 'note_excel');

  const letterRes = classifyDocument({
    text: 'NO OBJECTION CERTIFICATE\nSubject: Temporary permission for site inspection\nTo, The Municipal Officer\nI hereby state that we have no objection.\nYours faithfully',
  });
  assert.equal(letterRes.family, 'note_excel');
  assert.equal(letterRes.kind, 'letter');
});

test('golden baseline: stitchSections, computeTotals & validateTableTotals pin existing quotation math', () => {
  const rows = stitchSections(SYNTHETIC_HINDI_ESTIMATE_NOTE.rows);
  assert.equal(rows.length, 4);
  const totals = computeTotals(rows, { grandTotal: 8100 });
  assert.equal(totals.amount, 8100);
  assert.equal(totals.kind, 'written');

  const check = validateTableTotals(rows, { grandTotal: 8100 });
  assert.equal(check.grandTotalMismatch, false);
  assert.equal(check.computedSum, 8100);
});

test('golden baseline: Excel & Word exporters produce valid non-empty buffers for synthetic fixtures', async () => {
  const xlsx = await exportTableToXlsx({
    header: { title: SYNTHETIC_HINDI_ESTIMATE_NOTE.title, date: SYNTHETIC_HINDI_ESTIMATE_NOTE.date },
    rows: SYNTHETIC_HINDI_ESTIMATE_NOTE.rows,
    footer: { total: SYNTHETIC_HINDI_ESTIMATE_NOTE.grandTotal },
    lang: 'en',
  });
  assert.ok(xlsx?.bytes?.length > 1000, 'xlsx bytes should be non-empty');

  const docx = await exportDocumentToDocx({
    header: { title: SYNTHETIC_LETTER_NOC.title, date: SYNTHETIC_LETTER_NOC.date },
    docBlocks: SYNTHETIC_LETTER_NOC.docBlocks,
    rows: [],
    footer: {},
    lang: 'en',
  });
  assert.ok(docx?.bytes?.length > 1000, 'docx bytes should be non-empty');
  assert.equal(SYNTHETIC_ID_AADHAAR.document.docType, 'aadhaar');
});
