import test from 'node:test';
import assert from 'node:assert/strict';
import { stitchSections, sectionTotalMismatches, groupRowsBySection, aiTableRows } from '../../src/utils/noteMeta.js';

const rows = [
  { pageNum: 1, section: 'Master', item: 'a', amount: 100 },
  { pageNum: 1, section: '', item: 'b', amount: 50 },
  { pageNum: 2, section: '', item: 'c', amount: 10 },
  { pageNum: 2, section: 'Kitchen', item: 'd', amount: 20 },
  { pageNum: 2, section: '', item: 'e', amount: 30 },
];

test('a continuation page keeps the last section of the previous page', () => {
  assert.deepEqual(stitchSections(rows).map((r) => r.section), ['Master', 'Master', 'Master', 'Kitchen', 'Kitchen']);
});

test('written section totals that differ from the rows are reported', () => {
  const out = stitchSections(rows);
  assert.deepEqual(sectionTotalMismatches(out, [{ section: 'Master', total: 200 }, { section: 'Kitchen', total: 50 }]), [{ section: 'Master', written: 200, computed: 160 }]);
});

test('word table shows section titles and sub-totals only when sections exist', () => {
  const t = aiTableRows(stitchSections(rows), 'en');
  assert.equal(t[1][1], 'Master');
  assert.ok(t.some((r) => r[1] === 'Sub-total' && r[5] === 160));
  assert.equal(aiTableRows([{ item: 'x', amount: 1 }], 'en').length, 2);
  assert.equal(groupRowsBySection([{ item: 'x' }])[0].subtotal, null);
});
