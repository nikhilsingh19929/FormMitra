import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  extractHeaderAndFooterMeta,
  parseQuotationRow,
  splitRowCellsByXGaps,
  splitRowsByHorizontalProjection,
  validateTableTotals,
} from '../../src/utils/noteToTable.js';
import { exportTableToDocx, exportTableToPdf, exportTableToXlsx } from '../../src/utils/tableExport.js';

test('parseQuotationRow handles quotation rate ranges, units, Devanagari, and flags', () => {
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
  assert.equal(lsRow.rateMax, 2500);
  assert.equal(lsRow.flag, false);

  const hindiRow = parseQuotationRow('3. प्लाईवुड दरवाजा नग 4 1200 4800', 3);
  assert.equal(hindiRow.sr, 3);
  assert.equal(hindiRow.unit, 'नग');
  assert.equal(hindiRow.qty, 4);
  assert.equal(hindiRow.rateMin, 1200);
  assert.equal(hindiRow.amount, 4800);
  assert.equal(hindiRow.flag, false);

  const badMath = parseQuotationRow('4. Glass Partition RFT 10 200 2500', 4);
  assert.equal(badMath.flag, true);
  assert.match(badMath.flagReason, /Qty x Rate != Amount/);

  const badRange = parseQuotationRow('5. Wardrobe SFT 800 - 500', 5);
  assert.equal(badRange.flag, true);
  assert.match(badRange.flagReason, /Rate max < rate min/);
});

test('validateTableTotals and extractHeaderAndFooterMeta detect mismatches and metadata', () => {
  const meta = extractHeaderAndFooterMeta([
    'SHREE GANESH INTERIOR 14/02/2026',
    '1. Kitchen SFT 10 500 5000',
    'Grand Total: 6200',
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
  // Paint 2 distinct horizontal rows each with 3 separated cell blocks (~36% row ink)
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

test('exportTableToXlsx, exportTableToDocx, and exportTableToPdf produce valid non-empty documents with Hindi text', async () => {
  const tableData = {
    header: { title: 'अनुमान बिल - Shree Ganesh', date: '14/02/2026' },
    rows: [
      { sr: 1, item: 'किचन ट्रॉली Acrylic', unit: 'SFT', qty: 10, rateMin: 550, rateMax: 650, amount: 6000 },
    ],
    footer: { grandTotal: 6000, phone: '9820112233' },
  };

  const xlsx = exportTableToXlsx(tableData);
  assert.ok(xlsx.bytes.length > 500);
  assert.equal(xlsx.bytes[0], 0x50); // 'P'
  assert.equal(xlsx.bytes[1], 0x4b); // 'K'

  const docx = await exportTableToDocx(tableData);
  assert.ok(docx.bytes.length > 500);
  assert.equal(docx.bytes[0], 0x50);
  assert.equal(docx.bytes[1], 0x4b);

  const fontBytes = readFileSync(join(process.cwd(), 'public', 'fonts', 'NotoSansDevanagari-Regular.ttf'));
  const pdf = await exportTableToPdf(tableData, fontBytes);
  assert.ok(pdf.bytes.length > 1000);
  assert.equal(new TextDecoder().decode(pdf.bytes.slice(0, 5)), '%PDF-');
});
