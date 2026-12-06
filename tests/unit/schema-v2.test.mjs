import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeV2Document, normalizeBbox, SCHEMA_V2_KINDS } from '../../src/schema/v2/schemas.js';
import { v2ToLegacyNote } from '../../src/schema/v2/toLegacy.js';
import {
  SYNTHETIC_V2_NOTE_RESPONSE,
  SYNTHETIC_LETTER_NOC,
  SYNTHETIC_MARKSHEET,
} from '../fixtures/syntheticReplies.js';

test('schema v2 normalizes hierarchical estimate, bboxes, nulls, and struck-through rows', () => {
  const doc = normalizeV2Document({
    ...SYNTHETIC_V2_NOTE_RESPONSE,
    sections: [
      {
        ...SYNTHETIC_V2_NOTE_RESPONSE.sections[0],
        items: [
          ...SYNTHETIC_V2_NOTE_RESPONSE.sections[0].items,
          { page: 1, itemOriginal: 'Old Valve', itemNormalized: 'Old Valve', qty: 2, rate: 100, writtenAmount: 200, struckThrough: true },
        ],
      },
    ],
  });

  assert.equal(doc.schemaVersion, 2);
  assert.ok(SCHEMA_V2_KINDS.includes(doc.kind));
  assert.equal(doc.party.address, null);
  assert.deepEqual(doc.sections[0].items[0].bbox, [0.1, 0.2, 0.9, 0.26]);
  assert.equal(doc.sections[0].items[2].struckThrough, true);

  // Lossless legacy adapter excludes struck-through rows from active billing rows while keeping full v2 snapshot
  const legacy = v2ToLegacyNote(doc);
  assert.equal(legacy.rows.length, 2);
  assert.equal(legacy.struckThroughRows.length, 1);
  assert.equal(legacy.header.title, 'Sample Hardware Store');
  assert.equal(legacy.sectionTotals[0].total, 3400);
});

test('schema v2 adapts marksheet & letter blocks cleanly to legacy format', () => {
  const msV2 = normalizeV2Document(SYNTHETIC_MARKSHEET);
  assert.equal(msV2.kind, 'marksheet');
  assert.equal(msV2.subjects.length, 4);
  assert.equal(msV2.education.rollNo, 'R-2026-0042');
  const msLegacy = v2ToLegacyNote(msV2);
  assert.equal(msLegacy.rows.length, 4);
  assert.equal(msLegacy.rows[0].amount, 88);

  const letterV2 = normalizeV2Document(SYNTHETIC_LETTER_NOC);
  assert.equal(letterV2.kind, 'letter');
  const letterLegacy = v2ToLegacyNote(letterV2);
  assert.equal(letterLegacy.kind, 'letter');
  assert.equal(letterLegacy.docBlocks[0].type, 'heading');
  assert.equal(letterLegacy.docBlocks.some((b) => b.type === 'list_item'), true);

  assert.deepEqual(normalizeBbox({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }), [0.1, 0.2, 0.4, 0.6]);
});
