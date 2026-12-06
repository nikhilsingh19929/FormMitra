import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_DOCUMENT_KINDS,
  CLASSIFIER_THRESHOLDS,
  CLASSIFIER_WEIGHTS,
  classifyDocument,
} from '../../src/utils/classifyDocument.js';

const SYNTHETIC_FIXTURES = [
  {
    name: '1a. Aadhaar English text',
    input: {
      text: [
        'Government of India',
        'Unique Identification Authority of India',
        'Sample Person',
        'DOB: 01/01/1990',
        'Male',
        '1234 5678 9012',
      ].join('\n'),
      ocrConfidence: 88,
    },
    expectedKind: 'aadhaar',
    expectedFamily: 'id',
    expectedNeedsAi: false,
  },
  {
    name: '1b. Aadhaar Hindi keywords',
    input: {
      text: [
        'भारत सरकार',
        'आधार - आम आदमी का अधिकार',
        'राम कुमार',
        'जन्म तिथि: 01/01/1990',
        'पुरुष',
        '1234 5678 9012',
      ].join('\n'),
      ocrConfidence: 82,
    },
    expectedKind: 'aadhaar',
    expectedFamily: 'id',
    expectedNeedsAi: false,
  },
  {
    name: '1c. Aadhaar with QR flag',
    input: {
      text: 'Partial noisy scan',
      qr: { sourceType: 'qr', aadhaarLast4: '9012', name: 'SAMPLE PERSON' },
      ocrConfidence: 40,
    },
    expectedKind: 'aadhaar',
    expectedFamily: 'id',
    expectedNeedsAi: false,
  },
  {
    name: '2a. PAN with Income Tax Department keyword',
    input: {
      text: [
        'INCOME TAX DEPARTMENT',
        'GOVT. OF INDIA',
        'Permanent Account Number',
        'ABCDE1234F',
        'SAMPLE HOLDER',
        'SAMPLE FATHER',
        '01/01/1990',
      ].join('\n'),
      ocrConfidence: 85,
    },
    expectedKind: 'pan',
    expectedFamily: 'id',
    expectedNeedsAi: false,
  },
  {
    name: '2b. Bare PAN-format token inside GST invoice must NOT become PAN',
    input: {
      text: [
        'TAX INVOICE',
        'Invoice No: INV-2026-44',
        'GSTIN: 27ABCDE1234F1Z5',
        'Supplier Code: ABCDE1234F',
        'Item | Qty | Rate | Amount',
        'Plywood Sheet | 10 | 500 | 5000',
        'CGST 9% | 1 | 450 | 450',
        'Grand Total | 5450',
      ].join('\n'),
      ocrConfidence: 86,
    },
    expectedKind: 'bill',
    expectedFamily: 'note_excel',
    expectedNeedsAi: false,
  },
  {
    name: '3. Passport MRZ lines',
    input: {
      text: [
        'REPUBLIC OF INDIA',
        'PASSPORT',
        'P<INDSAMPLE<<PERSON<<<<<<<<<<<<<<<<<<<<<<<<<',
        'Z123456789IND9001011M3001015<<<<<<<<<<<<<<<4',
      ].join('\n'),
      ocrConfidence: 85,
    },
    expectedKind: 'passport',
    expectedFamily: 'id',
    expectedNeedsAi: false,
  },
  {
    name: '4. GST invoice with items, qty, rate, amount, totals',
    input: {
      text: [
        'TAX INVOICE',
        'Bill No: B-104',
        'GSTIN: 27AAAAA0000A1Z5',
        'HSN: 4412',
        'Description | Qty | Rate | Amount',
        'Laminate Sheet | 10 | 600 | 6000',
        'Adhesive | 4 | 250 | 1000',
        'CGST 9% | 630',
        'SGST 9% | 630',
        'Grand Total: 8260',
      ].join('\n'),
      ocrConfidence: 88,
    },
    expectedKind: 'bill',
    expectedFamily: 'note_excel',
    expectedNeedsAi: false,
  },
  {
    name: '5. Quotation / estimate with validity and terms',
    input: {
      text: [
        'QUOTATION / ESTIMATE',
        'Kitchen Cabinet SFT 20 600 12000',
        'Wardrobe SFT 30 550 16500',
        'Subtotal: 28500',
        'Valid until 30 days from date of quote.',
        'Terms and Conditions: 50% advance.',
      ].join('\n'),
      ocrConfidence: 84,
    },
    expectedKind: 'quotation',
    expectedFamily: 'note_excel',
    expectedNeedsAi: false,
  },
  {
    name: '6. Formal letter with salutation, subject, paragraphs, closing',
    input: {
      text: [
        'To,',
        'The Branch Manager',
        'Subject: Application for updating registered mobile number in savings account.',
        'Dear Sir/Madam,',
        'I am a long-standing customer at your branch and request an update to my contact details.',
        'Please find attached copies of my identity proof for verification and needful action.',
        'Thanking you,',
        'Yours faithfully,',
        'Sample Applicant',
      ].join('\n'),
      ocrConfidence: 89,
    },
    expectedKind: 'letter',
    expectedFamily: 'note_excel',
    expectedNeedsAi: false,
  },
  {
    name: '7. Low-confidence handwritten-note-like text -> needsAi',
    input: {
      text: 'x 40\npani\nramesh 2\nchabi',
      ocrConfidence: 34,
      imageStats: { isRuled: true, handwritingScore: 0.8 },
    },
    expectedKind: 'note',
    expectedFamily: 'note_excel',
    expectedNeedsAi: true,
  },
  {
    name: '8. Numeric table with no keywords -> table_other',
    input: {
      text: [
        '101   12   450   5400',
        '102    8   300   2400',
        '103   15   200   3000',
        '104    5   600   3000',
      ].join('\n'),
      words: [
        { text: '12', bbox: { x0: 420, y0: 40 } }, { text: '450', bbox: { x0: 560, y0: 40 } }, { text: '5400', bbox: { x0: 740, y0: 40 } },
        { text: '8', bbox: { x0: 420, y0: 80 } }, { text: '300', bbox: { x0: 560, y0: 80 } }, { text: '2400', bbox: { x0: 740, y0: 80 } },
        { text: '15', bbox: { x0: 420, y0: 120 } }, { text: '200', bbox: { x0: 560, y0: 120 } }, { text: '3000', bbox: { x0: 740, y0: 120 } },
      ],
      ocrConfidence: 84,
    },
    expectedKind: 'table_other',
    expectedFamily: 'note_excel',
    expectedNeedsAi: false,
  },
  {
    name: '9. Invoice containing a 12-digit number must NOT become Aadhaar',
    input: {
      text: [
        'TAX INVOICE',
        'Account / Ref: 998877665544',
        'GSTIN: 27ZZZZZ0000Z1Z5',
        'Qty: 5 Rate: 200 Amount: 1000',
        'Grand Total: 1000',
      ].join('\n'),
      ocrConfidence: 88,
    },
    expectedKind: 'bill',
    expectedFamily: 'note_excel',
    expectedNeedsAi: false,
  },
  {
    name: '10. Mixed ambiguous page -> needsAi true',
    input: {
      text: [
        'Subject: Pending Quotation Details',
        'Invoice Amount: 4500',
        'Thanking you',
      ].join('\n'),
      ocrConfidence: 65,
    },
    expectedKind: null,
    expectedFamily: null,
    expectedNeedsAi: true,
  },
  {
    name: '11. Empty / missing inputs -> unknown, no exception',
    input: {},
    expectedKind: 'unknown',
    expectedFamily: 'unknown',
    expectedNeedsAi: true,
  },
];

test('classifyDocument classifies all synthetic fixtures accurately and respects thresholds', () => {
  assert.ok(CLASSIFIER_WEIGHTS && typeof CLASSIFIER_WEIGHTS === 'object');
  assert.equal(CLASSIFIER_THRESHOLDS.minConfidence, 0.70);
  assert.equal(CLASSIFIER_THRESHOLDS.minMargin, 0.20);

  let aiCount = 0;
  for (const fx of SYNTHETIC_FIXTURES) {
    const res = classifyDocument(fx.input);
    assert.ok(ALLOWED_DOCUMENT_KINDS.includes(res.kind), `${fx.name}: allowed kind`);
    assert.ok(res.confidence >= 0 && res.confidence <= 1, `${fx.name}: confidence in 0..1`);
    assert.ok(res.margin >= 0 && res.margin <= 1, `${fx.name}: margin in 0..1`);
    assert.ok(Array.isArray(res.evidence), `${fx.name}: evidence array`);
    if (fx.expectedKind) assert.equal(res.kind, fx.expectedKind, `${fx.name}: kind`);
    if (fx.expectedFamily) assert.equal(res.family, fx.expectedFamily, `${fx.name}: family`);
    assert.equal(res.needsAi, fx.expectedNeedsAi, `${fx.name}: needsAi`);
    if (res.needsAi) aiCount++;

    // Privacy: evidence never contains raw personal text or numbers from input
    const evStr = res.evidence.join(' ');
    assert.equal(/\d{6,}/.test(evStr), false, `${fx.name}: no long numbers in evidence`);
    assert.equal(/SAMPLE|RAMESH|ABCDE1234F/i.test(evStr), false, `${fx.name}: no names/tokens in evidence`);
  }

  // Only the ambiguous / empty minority needed AI (3 / 14 = 21.4%)
  assert.ok(aiCount <= 4, `Expected minority needing AI, got ${aiCount}/${SYNTHETIC_FIXTURES.length}`);
});

test('ID-protective bias prevents clear IDs with table-like rows from routing to Note -> Excel', () => {
  const idWithTable = classifyDocument({
    text: [
      'Government of India',
      'UIDAI',
      'Aadhaar No: 1234 5678 9012',
      'Item | Qty | Rate | Amount',
      '10   500   5000',
      '20   300   6000',
    ].join('\n'),
    ocrConfidence: 85,
  });
  assert.equal(idWithTable.family, 'id');
  assert.equal(idWithTable.kind, 'aadhaar');
  assert.equal(idWithTable.needsAi, false);

  const softIdWithTable = classifyDocument({
    text: [
      'INCOME TAX DEPARTMENT',
      'Permanent Account Number',
      'Qty Rate Amount Total',
      '10 200 2000',
    ].join('\n'),
    ocrConfidence: 82,
  });
  assert.equal(softIdWithTable.family, 'id');
});

test('classifyDocument executes well under 20 ms per typical page in Node', () => {
  const sample = SYNTHETIC_FIXTURES[6].input;
  // Warm up JIT
  for (let i = 0; i < 10; i++) classifyDocument(sample);

  const iterations = 100;
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) classifyDocument(sample);
  const perPageMs = (performance.now() - t0) / iterations;
  assert.ok(perPageMs < 20, `Expected < 20ms per page, measured ${perPageMs.toFixed(3)}ms`);
});
