import test from 'node:test';
import assert from 'node:assert/strict';
import { localizeNote, hasUntranslated, computeTotals, mergePageMeta, splitInvocation, totalLine, noteDetailsLine, noteFileName, rangeUpper, cleanUnit, devanagariToLatin, ensureHeaderEnglish, splitItemMeasure, cleanDate } from '../../src/utils/noteMeta.js';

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

test('English download uses the English text and file name; Hindi stays as written', () => {
  const note = {
    header: { title: 'लेबर कोटेशन', titleEn: 'Labour Quotation', date: '' },
    rows: [{ sr: 1, item: 'मेन डोर', itemEn: 'Main door', unit: 'नग', rateMin: 7000, pageNum: 1 }],
    docBlocks: [{ id: 'p1-ai-table', type: 'table', pageNum: 1, rows: [['#'], ['old']] }],
  };
  const en = localizeNote(note, 'en');
  assert.equal(en.header.title, 'Labour Quotation');
  assert.deepEqual(en.docBlocks[0].rows[1], ['1', 'Main door', 'NOS', '', '7000', '']);
  assert.equal(noteFileName(en.header, 'pdf'), 'Labour-Quotation.pdf');
  assert.equal(hasUntranslated(en), false);
  assert.equal(localizeNote(note, 'hi').rows[0].item, 'मेन डोर');
  assert.equal(hasUntranslated(localizeNote({ rows: [{ item: 'जाली डोर' }] }, 'en')), true);
  assert.equal(noteFileName({ title: 'लेबर कोटेशन', date: '08/04/2026' }, 'xlsx', 'Table', 5, 'en'), 'FormMitra-Table-08-04-2026.xlsx');
  assert.equal(noteFileName({ title: 'लेबर कोटेशन', titleEn: 'Infinity Fincorp Nanded', date: '2-12-2026' }, 'xlsx', 'Table', 5, 'en'), 'Infinity-Fincorp-Nanded-2-12-2026.xlsx');
  assert.equal(cleanUnit('4'), '');
  assert.equal(cleanUnit('नग'), 'नग');
  const letterEn = localizeNote({ docBlocks: [{ id: 'p1-ai-text-0', type: 'paragraph', text: 'मैं अनापत्ति देता हूँ', textEn: 'I give no objection' }] }, 'en');
  assert.equal(letterEn.docBlocks[0].text, 'I give no objection');
  const headingEn = localizeNote({ docBlocks: [{ id: 'p1-ai-text-1', type: 'heading', text: 'अनापत्ति प्रमाण पत्र', textEn: 'No Objection Certificate' }] }, 'en');
  assert.equal(headingEn.docBlocks[0].text, 'No Objection Certificate');
  assert.equal(hasUntranslated(localizeNote({ header: { customerName: 'आशा अमीन', customerAddress: 'साईट महालक्ष्मी' }, rows: [] }, 'en')), true);
  assert.equal(hasUntranslated(localizeNote({ header: { customerName: 'आशा अमीन', customerNameEn: 'Asha Amin', customerAddress: 'साईट महालक्ष्मी', customerAddressEn: 'Site Mahalaxmi' }, rows: [] }, 'en')), false);
  assert.equal(cleanDate('11-12-26.'), '11-12-26');
  assert.equal(noteFileName({ customerName: 'आशा यशवन्त अमीन', customerNameEn: 'Asha Yashwant Amin', date: '11-12-26' }, 'pdf', 'Table', 5, 'en'), 'Asha-Yashwant-Amin-11-12-26.pdf');
  const enHeader = ensureHeaderEnglish({ invocation: 'श्री गणेशाय नमः', customerName: 'आशा यशवन्त अमीन', customerAddress: 'साईट फार्चून 502 वेस्ट' });
  assert.equal(/[ऀ-ॿ]/.test(`${enHeader.invocationEn} ${enHeader.customerNameEn} ${enHeader.customerAddressEn}`), false);
  assert.match(devanagariToLatin('आशा यशवन्त अमीन'), /Asha/i);
  assert.deepEqual(splitItemMeasure(`Children wardrobe cupboard 7'-0"x6'-0"`, ''), { item: 'Children wardrobe cupboard', measure: `7'-0"x6'-0"` });
});
