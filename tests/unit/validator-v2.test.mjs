import test from 'node:test';
import assert from 'node:assert/strict';

import { VALIDATION_STATUS, validateExtractionV2, computeDeterministicMath } from '../../src/validation/validate.js';
import {
  SYNTHETIC_HINDI_ESTIMATE_NOTE,
  SYNTHETIC_ESTIMATE_MISMATCH,
  SYNTHETIC_ESTIMATE_INCOMPLETE,
  SYNTHETIC_GST_INVOICE,
  SYNTHETIC_LETTER_NOC,
  SYNTHETIC_MARKSHEET,
  SYNTHETIC_V2_NOTE_RESPONSE,
} from '../fixtures/syntheticReplies.js';

test('validator v2 marks accurate multi-page estimate as Verified', () => {
  const res = validateExtractionV2(SYNTHETIC_HINDI_ESTIMATE_NOTE);
  assert.equal(res.status, VALIDATION_STATUS.VERIFIED);
  assert.equal(res.ok, true);
  assert.equal(res.summary.computedGrandTotal, 8100);
  assert.equal(res.summary.grandTotalDiff, 0);
  assert.equal(res.issues.length, 0);
});

test('validator v2 detects row arithmetic mismatch & grand total mismatch as Warning', () => {
  const res = validateExtractionV2(SYNTHETIC_ESTIMATE_MISMATCH);
  assert.equal(res.status, VALIDATION_STATUS.WARNING);
  assert.equal(res.ok, false);
  assert.equal(res.summary.rowMismatches, 1);
  assert.ok(res.issues.some((i) => i.code === 'row_arithmetic_mismatch' && i.expected === 2000 && i.actual === 2200));
  assert.ok(res.issues.some((i) => i.code === 'grand_total_mismatch'));
});

test('validator v2 NEVER flags grand_total_mismatch when a row or page is missing/unreadable (marks Incomplete)', () => {
  const res = validateExtractionV2(SYNTHETIC_ESTIMATE_INCOMPLETE);
  assert.equal(res.status, VALIDATION_STATUS.INCOMPLETE);
  assert.equal(res.summary.completenessGap, true);
  assert.equal(res.issues.some((i) => i.code === 'grand_total_mismatch'), false);
  assert.equal(res.issues.some((i) => i.code === 'page_unreadable'), true);
});

test('validator v2 verifies GST invoice with tax, marksheets, letters, duplicates, and v2 hierarchical schemas', () => {
  const gst = validateExtractionV2(SYNTHETIC_GST_INVOICE);
  assert.equal(gst.status, VALIDATION_STATUS.VERIFIED);
  assert.equal(gst.summary.computedGrandTotal, 2006);

  const ms = validateExtractionV2(SYNTHETIC_MARKSHEET);
  assert.equal(ms.status, VALIDATION_STATUS.VERIFIED);
  assert.equal(ms.summary.computedGrandTotal, 340);

  const letter = validateExtractionV2(SYNTHETIC_LETTER_NOC);
  assert.equal(letter.status, VALIDATION_STATUS.VERIFIED);

  const v2 = validateExtractionV2(SYNTHETIC_V2_NOTE_RESPONSE);
  assert.equal(v2.status, VALIDATION_STATUS.VERIFIED);
  assert.equal(v2.summary.computedGrandTotal, 3400);

  const dup = validateExtractionV2({
    kind: 'estimate',
    rows: [
      { item: 'Bolt', qty: 5, rate: 10, amount: 50 },
      { item: 'Bolt', qty: 5, rate: 10, amount: 50 },
    ],
    grandTotal: 100,
  });
  assert.equal(dup.status, VALIDATION_STATUS.WARNING);
  assert.equal(dup.summary.duplicateCount, 1);

  const unknown = validateExtractionV2({ kind: 'unknown' });
  assert.equal(unknown.status, VALIDATION_STATUS.UNCERTAIN);

  // Struck-through rows do not count toward deterministic sum
  const math = computeDeterministicMath([
    { item: 'Cancelled Item', qty: 10, rate: 100, amount: 1000, struckThrough: true },
    { item: 'Active Item', qty: 2, rate: 100, amount: 200 },
  ]);
  assert.equal(math.struckRows, 1);
  assert.equal(math.computedGrandTotal, 200);
});
