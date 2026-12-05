import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTotals, mergePageMeta, splitInvocation, totalLine, noteDetailsLine, noteFileName, rangeUpper } from '../../src/utils/noteMeta.js';

test('page headers and footers merge: first title/date/phone, last grand total', () => {
  const merged = mergePageMeta([
    { header: { title: '', date: '' }, footer: { phone: '', grandTotal: null } },
    { header: { title: 'रेसीडेन्स फिक्स फर्निचर वर्क लेबर कोटेशन', date: '08/04/2026' }, footer: { grandTotal: 100 } },
    { header: { title: 'Other', date: '09/04/2026' }, footer: { phone: '9619229020', grandTotal: 250 } },
  ]);
  assert.deepEqual(merged.header, { invocation: '', title: 'रेसीडेन्स फिक्स फर्निचर वर्क लेबर कोटेशन', subtitle: '', date: '08/04/2026' });
  assert.deepEqual(merged.footer, { phone: '9619229020', grandTotal: 250 });
  assert.deepEqual(mergePageMeta([]).header, { invocation: '', title: '', subtitle: '', date: '' });
});

test('upper rate only for real ranges; details line and file names use the note', () => {
  assert.equal(rangeUpper(600, 600), null);
  assert.equal(rangeUpper(550, 650), 650);
  assert.equal(rangeUpper(600, null), null);
  assert.equal(noteDetailsLine({ date: '08/04/2026' }, { phone: '9619229020' }), 'Date: 08/04/2026    Phone: 9619229020');
  assert.equal(noteFileName({ title: 'लेबर कोटेशन', date: '08/04/2026' }, 'xlsx'), 'लेबर-कोटेशन-08-04-2026.xlsx');
  assert.equal(noteFileName({}, 'pdf', 'Table', 5), 'FormMitra-Table-5.pdf');
});

test('blessing lines are separated from the title', () => {
  const h = splitInvocation({ title: 'श्री गणेशायनमःश्री गणेशाय नमःरेसीडेन्स वूडन फर्निचर वर्क' });
  assert.equal(h.title, 'रेसीडेन्स वूडन फर्निचर वर्क');
  assert.match(h.invocation, /^श्री गणेशाय ?नमः$/);
  assert.equal(splitInvocation({ title: '॥ श्री अंबा माता प्रसन्न ॥ बिल' }).title, 'बिल');
  assert.equal(splitInvocation({ title: 'श्री गणेश फर्निचर' }).title, 'श्री गणेश फर्निचर'); // a shop name stays
});

test('totals: written wins, then amounts, otherwise rates are added and labelled', () => {
  assert.deepEqual(computeTotals([{ rateMin: 5 }], { grandTotal: 9 }), { kind: 'written', amount: 9 });
  assert.deepEqual(computeTotals([{ qty: 2, rateMin: 5 }, { amount: 7 }]), { kind: 'amount', amount: 17 });
  assert.deepEqual(computeTotals([{ rateMin: 550, rateMax: 650 }, { rateMin: 600 }]), { kind: 'rates', low: 1150, high: 1250 });
  assert.equal(totalLine([{ rateMin: 600 }], {}, 'hi'), 'दरों का योग: 600');
  assert.equal(computeTotals([]), null);
});
