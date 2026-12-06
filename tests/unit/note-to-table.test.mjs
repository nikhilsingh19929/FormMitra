import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import ExcelJS from 'exceljs';
import {
  appendPageExtractionResult,
  extractHeaderAndFooterMeta,
  extractNoteOrBillTable,
  extractStructuredDocumentFromFiles,
  measureToFeet,
  parseQuotationRow,
  rowCheckReasons,
  shouldRejectAiFallbackLocalRead,
  splitRowCellsByXGaps,
  splitRowsByHorizontalProjection,
  validateTableTotals,
} from '../../src/utils/noteToTable.js';
import { exportDocumentToDocx, exportTableToDocx, exportTableToPdf, exportTableToXlsx } from '../../src/utils/tableExport.js';
import { inferSuggestedToolForFiles, normalizeIndicDigits, reconstructEditableWordBlocks } from '../../src/utils/docLayout.js';
import { buildOcrCacheKey, computeContentSha256 } from '../../src/utils/whatsappBatchStore.js';

test('parseQuotationRow handles quotation rate ranges, units, Devanagari digits, column geometry, and flags', () => {
  const rangeRow = parseQuotationRow('1. Modular Kitchen Acrylic SFT 550 TO - 650/-', 1);
  assert.equal(rangeRow.sr, 1);
  assert.equal(rangeRow.unit, 'SFT');
  assert.equal(rangeRow.rateMin, 550);
  assert.equal(rangeRow.rateMax, 650);
  assert.match(rangeRow.item, /Modular Kitchen Acrylic/i);
  assert.equal(rangeRow.flag, false);

  const lsRow = parseQuotationRow('2) Chimney Wiring L/S 2500', 2);
  assert.equal(lsRow.sr, 2);
  assert.equal(lsRow.unit, 'L/S');
  assert.equal(lsRow.rateMin, 2500);
  assert.equal(lsRow.rateMax, null);
  assert.equal(lsRow.flag, false);

  const hindiNumRow = parseQuotationRow('३. प्लाईवुड दरवाजा नग ४ १२०० ४८००', 3);
  assert.equal(hindiNumRow.sr, 3);
  assert.equal(hindiNumRow.unit, 'नग');
  assert.equal(hindiNumRow.qty, 4);
  assert.equal(hindiNumRow.rateMin, 1200);
  assert.equal(hindiNumRow.amount, 4800);
  assert.equal(hindiNumRow.flag, false);

  // Preserve positioned columns so number-heavy item descriptions don't collide with Qty/Rate/Amount
  const positioned = parseQuotationRow(
    '',
    1,
    [
      { text: '2', x0: 20, x1: 45 },
      { text: '12mm Toughened Glass 304 Grade', x0: 70, x1: 420 },
      { text: 'SFT', x0: 440, x1: 500 },
      { text: '15', x0: 540, x1: 600 },
      { text: '400', x0: 650, x1: 730 },
      { text: '6000', x0: 800, x1: 920 },
    ],
    1000
  );
  assert.equal(positioned.sr, 2);
  assert.match(positioned.item, /12mm Toughened Glass 304 Grade/);
  assert.equal(positioned.unit, 'SFT');
  assert.equal(positioned.qty, 15);
  assert.equal(positioned.rateMin, 400);
  assert.equal(positioned.amount, 6000);
  assert.equal(positioned.flag, false);

  const badMath = parseQuotationRow('4. Glass Partition RFT 10 200 2500', 4);
  assert.equal(badMath.flag, true);
  assert.match(badMath.flagReason, /Qty x Rate != Amount/);

  const badRange = parseQuotationRow('5. Wardrobe SFT 800 - 500', 5);
  assert.equal(badRange.flag, true);
  assert.match(badRange.flagReason, /Rate max < rate min/);
});

test('validateTableTotals, normalizeIndicDigits, and extractHeaderAndFooterMeta handle Hindi & English numerals', () => {
  assert.equal(normalizeIndicDigits('दिनांक १२/०३/२०२६ कुल ६२००'), 'दिनांक 12/03/2026 कुल 6200');

  const meta = extractHeaderAndFooterMeta([
    'SHREE GANESH INTERIOR 14/02/2026',
    '1. Kitchen SFT 10 500 5000',
    'Grand Total: ६२००',
    'Mob: +91 9820112233',
  ]);
  assert.equal(meta.header.title, 'SHREE GANESH INTERIOR');
  assert.equal(meta.header.date, '14/02/2026');
  assert.equal(meta.footer.grandTotal, 6200);
  assert.equal(meta.footer.phone, '9820112233');

  const ok = validateTableTotals([{ amount: 5000 }, { amount: 1200 }], { grandTotal: 6200 });
  assert.equal(ok.grandTotalMismatch, false);
  assert.equal(ok.computedSum, 6200);

  const mismatch = validateTableTotals([{ amount: 5000 }, { amount: 1000 }], { grandTotal: 6200 });
  assert.equal(mismatch.grandTotalMismatch, true);
  assert.equal(mismatch.computedSum, 6000);
});

test('reconstructEditableWordBlocks builds headings, paragraphs, lists, and inline tables for Word export', async () => {
  const blocks = reconstructEditableWordBlocks(
    [
      { text: 'OFFICIAL NOTICE', x0: 300, x1: 700, y0: 40, y1: 72, height: 32, pageNum: 1 },
      { text: 'This document verifies customer residency in Mumbai.', x0: 60, x1: 900, y0: 110, y1: 126, height: 16, pageNum: 1 },
      { text: '• Aadhaar Card verified', x0: 80, x1: 420, y0: 155, y1: 171, height: 16, pageNum: 1 },
      { text: 'Name | City | Pincode', x0: 60, x1: 900, y0: 210, y1: 226, height: 16, pageNum: 1, cells: ['Name', 'City', 'Pincode'] },
      { text: 'Nisha | Mumbai | 400097', x0: 60, x1: 900, y0: 235, y1: 251, height: 16, pageNum: 1, cells: ['Nisha', 'Mumbai', '400097'] },
    ],
    { pageWidth: 1000, pageHeight: 1400 }
  );

  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'list_item');
  assert.equal(blocks[3].type, 'table');
  assert.equal(blocks[3].rows.length, 2);

  const docx = await exportDocumentToDocx({ header: { title: 'Notice' }, docBlocks: blocks, footer: { phone: '9820112233' } });
  assert.ok(docx.bytes.length > 500);
  assert.equal(docx.bytes[0], 0x50);
  assert.equal(docx.bytes[1], 0x4b);
});

test('splitRowsByHorizontalProjection and splitRowCellsByXGaps slice synthetic image bands', () => {
  const w = 240;
  const h = 140;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const paintRect = (x0, y0, x1, y1) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = (y * w + x) * 4;
        rgba[p] = 20;
        rgba[p + 1] = 20;
        rgba[p + 2] = 20;
      }
    }
  };
  paintRect(10, 20, 24, 36);
  paintRect(60, 20, 105, 36);
  paintRect(175, 20, 198, 36);

  paintRect(10, 70, 24, 86);
  paintRect(60, 70, 105, 86);
  paintRect(175, 70, 198, 86);

  const rows = splitRowsByHorizontalProjection(rgba, w, h);
  assert.equal(rows.length, 2);
  const cells = splitRowCellsByXGaps(rgba, w, h, rows[0].y0, rows[0].y1);
  assert.equal(cells.length, 3);
});

test('exportTableToXlsx emits true numeric cells, text phones/codes, formulas, and Hindi PDF embeds Devanagari font', async () => {
  const tableData = {
    header: { title: 'अनुमान बिल - Shree Ganesh', date: '14/02/2026' },
    rows: [
      { sr: 1, item: 'किचन ट्रॉली Acrylic', unit: 'SFT', qty: 10, rateMin: 550, rateMax: 650, amount: 5500 },
    ],
    footer: { grandTotal: 5500, phone: '9820112233' },
    includeFormulas: true,
  };

  const xlsx = await exportTableToXlsx(tableData);
  assert.ok(xlsx.bytes.length > 500);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(xlsx.bytes));
  const ws = wb.worksheets[0];
  // Rows: heading, date/phone, blank, column names, data
  assert.equal(ws.getCell('A1').value, 'अनुमान बिल - Shree Ganesh');
  assert.equal(ws.getCell('A1').font.bold, true);
  assert.equal(ws.getCell('G1').master.address, 'A1');
  // Phone stays text under the heading, so it never turns into scientific notation
  assert.match(ws.getCell('A2').value, /14\/02\/2026.*9820112233/);
  assert.equal(ws.getCell('A4').font.bold, true);
  assert.equal(ws.views[0].ySplit, 4);
  assert.equal(ws.getCell('D5').value, 10);
  assert.equal(ws.getCell('F5').value, 650);
  assert.equal(ws.getCell('G5').value.formula, 'D5*E5');

  const docx = await exportTableToDocx(tableData);
  assert.ok(docx.bytes.length > 500);

  const fontBytes = readFileSync(join(process.cwd(), 'public', 'fonts', 'NotoSansDevanagari-Regular.ttf'));
  const pdf = await exportTableToPdf(tableData, fontBytes);
  assert.ok(pdf.bytes.length > 1000);
  assert.equal(new TextDecoder().decode(pdf.bytes.slice(0, 5)), '%PDF-');
});

test('content-hash OCR keys, intent inference, chunked SW/WA guards are wired cleanly', async () => {
  const h1 = await computeContentSha256(new Uint8Array([1, 2, 3, 4]));
  const h2 = await computeContentSha256(new Uint8Array([1, 2, 3, 5]));
  assert.notEqual(h1, h2);
  const k1 = buildOcrCacheKey({ contentHash: h1, pageIndex: 1, lang: 'eng+hin', mode: 'local', kind: 'doc' });
  const k2 = buildOcrCacheKey({ contentHash: h2, pageIndex: 1, lang: 'eng+hin', mode: 'local', kind: 'doc' });
  assert.notEqual(k1, k2);

  assert.equal(inferSuggestedToolForFiles([{ name: 'hardware-quotation.jpg' }]).mode, 'excel');
  assert.equal(inferSuggestedToolForFiles([{ name: 'rent-agreement-notice.pdf', isPdf: true }]).mode, 'word');

  const swCode = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8');
  assert.ok(swCode.includes('__FM_BUILD_VERSION__'));
  assert.ok(swCode.includes('status: 503'));
  assert.ok(!readFileSync(join(process.cwd(), 'src/components/ScannerTool.jsx'), 'utf8').includes('scannerImportTrayBtn'));
});

// duplicate import removed

test('feet-inches sizes become decimal feet / square feet', () => {
  assert.equal(measureToFeet(`58'-6"`), 58.5);
  assert.equal(measureToFeet(`9'-6" x 2'-6"`), 23.75);
  assert.equal(measureToFeet(`7' x 2'-9"`), 19.25);
  assert.equal(measureToFeet(`5'x4'`), 20);
  assert.equal(measureToFeet('600'), null);
  assert.equal(measureToFeet(''), null);
});

test('row check flags wrong amounts and size/qty disagreement, accepts rate ranges', () => {
  assert.deepEqual(rowCheckReasons({ item: 'wardrobe', measure: `58'-6"`, qty: 58.5, rateMin: 600, amount: 35100 }), []);
  assert.deepEqual(rowCheckReasons({ item: 'a', qty: 23.75, rateMin: 550, amount: 13000 }), []); // rounded by the writer
  assert.match(rowCheckReasons({ item: 'a', qty: 23.75, rateMin: 550, amount: 15000 })[0], /Written 15000, but 23.75 x 550 = 13063/);
  assert.equal(rowCheckReasons({ item: 'a', qty: 10, rateMin: 500, rateMax: 600, amount: 5500 }).length, 0);
  assert.match(rowCheckReasons({ item: 'a', measure: `9'-6" x 9'`, qty: 9, rateMin: 600, amount: 5400 })[0], /Size/);
  assert.deepEqual(rowCheckReasons({ item: '', qty: null, rateMin: null }), ['Missing item name', 'Missing rate']);
});

test('P2-6: parseQuotationRow handles qty + rate range + amount and flags out-of-range or extra numeric cols', () => {
  const okPositioned = parseQuotationRow(
    '',
    1,
    [
      { text: '1', x0: 10, x1: 40 },
      { text: 'Work', x0: 60, x1: 300 },
      { text: 'SFT', x0: 320, x1: 380 },
      { text: '10', x0: 420, x1: 480 },
      { text: '550 TO 650', x0: 520, x1: 680 },
      { text: '6000', x0: 740, x1: 860 },
    ],
    1000
  );
  assert.equal(okPositioned.qty, 10);
  assert.equal(okPositioned.rateMin, 550);
  assert.equal(okPositioned.rateMax, 650);
  assert.equal(okPositioned.amount, 6000);
  assert.equal(okPositioned.flag, false);

  const badPositioned = parseQuotationRow(
    '',
    1,
    [
      { text: '1', x0: 10, x1: 40 },
      { text: 'Work', x0: 60, x1: 300 },
      { text: 'SFT', x0: 320, x1: 380 },
      { text: '10', x0: 420, x1: 480 },
      { text: '550 TO 650', x0: 520, x1: 680 },
      { text: '7500', x0: 740, x1: 860 },
    ],
    1000
  );
  assert.equal(badPositioned.flag, true);
  assert.match(badPositioned.flagReason, /Qty x Rate != Amount/);

  const extraNumCol = parseQuotationRow(
    '',
    1,
    [
      { text: '1', x0: 10, x1: 40 },
      { text: 'Work', x0: 60, x1: 300 },
      { text: 'SFT', x0: 320, x1: 380 },
      { text: '99', x0: 390, x1: 410 },
      { text: '10', x0: 420, x1: 480 },
      { text: '550 TO 650', x0: 520, x1: 680 },
      { text: '6000', x0: 740, x1: 860 },
    ],
    1000
  );
  assert.equal(extraNumCol.flag, true);
  assert.match(extraNumCol.flagReason, /Unassigned numeric column/);

  const okTextRange = parseQuotationRow('1. Work SFT 10 550 TO 650 6000', 1);
  assert.equal(okTextRange.qty, 10);
  assert.equal(okTextRange.rateMin, 550);
  assert.equal(okTextRange.rateMax, 650);
  assert.equal(okTextRange.amount, 6000);
  assert.equal(okTextRange.flag, false);
});

test('P2-7: AI fallback gate accepts readable letters and rejects partial/garbage output', () => {
  assert.equal(
    shouldRejectAiFallbackLocalRead({
      rows: [],
      docBlocks: [{ type: 'paragraph', text: 'To the Manager, please grant no objection certificate for meter transfer.' }],
      rawLines: ['To the Manager, please grant no objection certificate for meter transfer.'],
    }),
    false
  );
  assert.equal(
    shouldRejectAiFallbackLocalRead({
      rows: [{ item: 'x', flag: false }],
      docBlocks: [{ type: 'paragraph', text: 'Short partial table should still fail threshold.' }],
    }),
    true
  );
  assert.equal(
    shouldRejectAiFallbackLocalRead({
      rows: [],
      docBlocks: [{ type: 'paragraph', text: 'Noise 12' }],
      rawLines: ['Noise 12'],
    }),
    true
  );
});

test('P2-9: appendPageExtractionResult propagates sectionTotals from scanned PDFs and images', () => {
  const acc = { allRows: [], allBlocks: [], pageMetas: [], sectionTotals: [], usedAiAny: false };
  appendPageExtractionResult(acc, {
    rows: [{ item: 'Kitchen', amount: 5000 }],
    docBlocks: [{ type: 'table', rows: [] }],
    header: { title: 'Estimate' },
    footer: { grandTotal: 5000 },
    sectionTotals: [{ section: 'Kitchen', total: 5000 }],
    usedAi: true,
  });
  assert.equal(acc.usedAiAny, true);
  assert.deepEqual(acc.sectionTotals, [{ section: 'Kitchen', total: 5000 }]);
});

test('Single-OCR & Unified-AI reuse: extractNoteOrBillTable & extractStructuredDocumentFromFiles reuse precomputed results with 0 extra OCR/AI calls', async () => {
  const precomputedOcr = {
    pageWidth: 1000,
    pageHeight: 1400,
    cropPreviewUrl: 'data:image/jpeg;base64,PRE',
    lines: [
      { text: 'TAX INVOICE 14/02/2026', words: [{ text: 'TAX', bbox: { x0: 50, y0: 30, x1: 120, y1: 50 } }] },
      {
        text: '1. Laminate Sheet SFT 10 600 6000',
        words: [
          { text: '1.', bbox: { x0: 20, y0: 100, x1: 45, y1: 120 } },
          { text: 'Laminate Sheet', bbox: { x0: 70, y0: 100, x1: 300, y1: 120 } },
          { text: 'SFT', bbox: { x0: 380, y0: 100, x1: 440, y1: 120 } },
          { text: '10', bbox: { x0: 500, y0: 100, x1: 550, y1: 120 } },
          { text: '600', bbox: { x0: 620, y0: 100, x1: 700, y1: 120 } },
          { text: '6000', bbox: { x0: 800, y0: 100, x1: 900, y1: 120 } },
        ],
      },
      { text: 'Grand Total: 6000', words: [{ text: 'Grand', bbox: { x0: 50, y0: 200, x1: 140, y1: 220 } }] },
    ],
  };

  const reused = await extractNoteOrBillTable(null, { precomputedOcr, pageNum: 1 });
  assert.equal(reused.usedAi, false);
  assert.equal(reused.rows.length, 1);
  assert.equal(reused.rows[0].amount, 6000);
  assert.equal(reused.footer.grandTotal, 6000);
  assert.equal(reused.croppedPreviewUrl, 'data:image/jpeg;base64,PRE');

  // extractStructuredDocumentFromFiles skips loadImageFn / AI when precomputedByEntryId has entry
  const fakeEntry = { id: 'f1', name: 'bill.jpg', file: { type: 'image/jpeg', name: 'bill.jpg' } };
  const batchRes = await extractStructuredDocumentFromFiles([fakeEntry], {
    useAi: true,
    loadImageFn: () => { throw new Error('must not re-decode image'); },
    precomputedByEntryId: { f1: { precomputedOcr, croppedPreviewUrl: 'data:image/jpeg;base64,PRE' } },
  });
  assert.equal(batchRes.rows.length, 1);
  assert.equal(batchRes.rows[0].qty, 10);
  assert.equal(batchRes.usedAi, false);

  const aiEntry = { id: 'f2', name: 'note.jpg', file: { type: 'image/jpeg', name: 'note.jpg' } };
  const aiBatch = await extractStructuredDocumentFromFiles([aiEntry], {
    useAi: true,
    loadImageFn: () => { throw new Error('must not re-decode image'); },
    precomputedByEntryId: {
      f2: {
        precomputedAi: {
          provider: 'gemini',
          kind: 'letter',
          paragraphs: [{ page: 1, text: 'Please grant NOC for connection transfer.' }],
          rows: [],
          header: { title: 'NOC Application' },
          sectionTotals: [],
          footer: {},
        },
        croppedPreviewUrl: 'data:image/jpeg;base64,AI',
      },
    },
  });
  assert.equal(aiBatch.kind, 'letter');
  assert.equal(aiBatch.usedAi, true);
  assert.equal(aiBatch.docBlocks[0].text, 'Please grant NOC for connection transfer.');
});
