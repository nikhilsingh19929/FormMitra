import test from 'node:test';
import assert from 'node:assert/strict';
import { mergePageMeta, noteDetailsLine, noteFileName, rangeUpper } from '../../src/utils/noteMeta.js';

test('page headers and footers merge: first title/date/phone, last grand total', () => {
  const merged = mergePageMeta([
    { header: { title: '', date: '' }, footer: { phone: '', grandTotal: null } },
    { header: { title: 'रेसीडेन्स फिक्स फर्निचर वर्क लेबर कोटेशन', date: '08/04/2026' }, footer: { grandTotal: 100 } },
    { header: { title: 'Other', date: '09/04/2026' }, footer: { phone: '9619229020', grandTotal: 250 } },
  ]);
  assert.deepEqual(merged.header, { title: 'रेसीडेन्स फिक्स फर्निचर वर्क लेबर कोटेशन', date: '08/04/2026' });
  assert.deepEqual(merged.footer, { phone: '9619229020', grandTotal: 250 });
  assert.deepEqual(mergePageMeta([]).header, { title: '', date: '' });
});

test('upper rate only for real ranges; details line and file names use the note', () => {
  assert.equal(rangeUpper(600, 600), null);
  assert.equal(rangeUpper(550, 650), 650);
  assert.equal(rangeUpper(600, null), null);
  assert.equal(noteDetailsLine({ date: '08/04/2026' }, { phone: '9619229020' }), 'Date: 08/04/2026    Phone: 9619229020');
  assert.equal(noteFileName({ title: 'लेबर कोटेशन', date: '08/04/2026' }, 'xlsx'), 'लेबर-कोटेशन-08-04-2026.xlsx');
  assert.equal(noteFileName({}, 'pdf', 'Table', 5), 'FormMitra-Table-5.pdf');
});
