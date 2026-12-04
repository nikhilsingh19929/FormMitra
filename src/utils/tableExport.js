/**
 * Exporters for Note / Bill -> Excel (.xlsx), Word (.docx), and Unicode Hindi PDF (.pdf).
 */

import * as XLSX from 'xlsx';
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

function formatRateCell(r) {
  if (r.rateMin == null) return '';
  if (r.rateMax != null && r.rateMax !== r.rateMin) return `${r.rateMin} - ${r.rateMax}`;
  return String(r.rateMin);
}

/**
 * Exports `{ header, rows, footer }` to an Excel `.xlsx` buffer & Blob.
 */
export function exportTableToXlsx({ header = {}, rows = [], footer = {} }) {
  const sheetRows = rows.map((r, i) => ({
    '#': r.sr ?? i + 1,
    Item: r.item || '',
    Unit: r.unit || '',
    Qty: r.qty ?? '',
    'Rate From': r.rateMin ?? '',
    'Rate To': r.rateMax ?? '',
    Amount: r.amount ?? '',
  }));

  if (footer.grandTotal != null || footer.phone) {
    sheetRows.push({
      '#': '',
      Item: footer.phone ? `Phone: ${footer.phone}` : 'Grand Total',
      Unit: '',
      Qty: '',
      'Rate From': '',
      'Rate To': '',
      Amount: footer.grandTotal ?? '',
    });
  }

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  const sheetName = (header.title || 'Quotation').replace(/[\\/?*\[\]:]/g, '').slice(0, 31) || 'Quotation';
  XLSX.utils.book_append_sheet(wb, ws, sheetName);

  const arrayOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const bytes = new Uint8Array(arrayOut);
  return {
    bytes,
    blob: new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  };
}

/**
 * Exports `{ header, rows, footer }` to a Word `.docx` document with Devanagari-safe font runs.
 */
export async function exportTableToDocx({ header = {}, rows = [], footer = {} }) {
  const makeRun = (text, opts = {}) =>
    new TextRun({
      text: String(text ?? ''),
      font: 'Noto Sans Devanagari',
      size: opts.size || 22,
      bold: Boolean(opts.bold),
    });

  const makeCell = (text, bold = false) =>
    new TableCell({
      children: [new Paragraph({ children: [makeRun(text, { bold, size: 20 })] })],
    });

  const headerRow = new TableRow({
    children: ['#', 'Item', 'Unit', 'Qty', 'Rate', 'Amount'].map((h) => makeCell(h, true)),
  });

  const dataRows = rows.map(
    (r, i) =>
      new TableRow({
        children: [
          makeCell(String(r.sr ?? i + 1)),
          makeCell(r.item || ''),
          makeCell(r.unit || ''),
          makeCell(r.qty != null ? String(r.qty) : ''),
          makeCell(formatRateCell(r)),
          makeCell(r.amount != null ? String(r.amount) : ''),
        ],
      })
  );

  const children = [
    new Paragraph({ children: [makeRun(header.title || 'Quotation / Bill', { bold: true, size: 28 })] }),
  ];
  if (header.date) {
    children.push(new Paragraph({ children: [makeRun(`Date: ${header.date}`, { size: 20 })] }));
  }
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [headerRow, ...dataRows],
    })
  );
  if (footer.grandTotal != null) {
    children.push(new Paragraph({ children: [makeRun(`Grand Total: ${footer.grandTotal}`, { bold: true, size: 22 })] }));
  }
  if (footer.phone) {
    children.push(new Paragraph({ children: [makeRun(`Phone: ${footer.phone}`, { size: 20 })] }));
  }

  const doc = new Document({ sections: [{ children }] });
  const ab = await Packer.toArrayBuffer(doc);
  const bytes = new Uint8Array(ab);
  return {
    bytes,
    blob: new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
  };
}

async function loadDevanagariFontBytes() {
  const isExt = typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
  const url = isExt ? chrome.runtime.getURL('fonts/NotoSansDevanagari-Regular.ttf') : '/fonts/NotoSansDevanagari-Regular.ttf';
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('NotoSansDevanagari-Regular.ttf not available');
  return new Uint8Array(await resp.arrayBuffer());
}

/**
 * Exports `{ header, rows, footer }` to a PDF via `pdf-lib` + `@pdf-lib/fontkit`
 * embedding Noto Sans Devanagari so Hindi Unicode renders cleanly.
 */
export async function exportTableToPdf({ header = {}, rows = [], footer = {} }, providedFontBytes = null) {
  const fontBytes = providedFontBytes || (await loadDevanagariFontBytes());
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const devFont = await pdfDoc.embedFont(fontBytes);
  const latinFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const pageW = 595.28;
  const pageH = 841.89;
  let page = pdfDoc.addPage([pageW, pageH]);
  let y = pageH - 48;

  const drawTextLine = (txt, x, size = 11, color = rgb(0.06, 0.09, 0.16)) => {
    if (y < 52) {
      page = pdfDoc.addPage([pageW, pageH]);
      y = pageH - 48;
    }
    const clean = String(txt || '').replace(/[^\x20-\x7E\u0900-\u097F]/g, ' ');
    const segments = clean.split(/([\u0900-\u097F]+)/).filter(Boolean);
    let cursorX = x;
    for (const seg of segments) {
      const f = /[\u0900-\u097F]/.test(seg) ? devFont : latinFont;
      page.drawText(seg, { x: cursorX, y, size, font: f, color });
      cursorX += f.widthOfTextAtSize(seg, size);
    }
  };

  drawTextLine(header.title || 'Quotation / Bill', 40, 16);
  y -= 20;
  if (header.date) {
    drawTextLine(`Date: ${header.date}`, 40, 10, rgb(0.28, 0.33, 0.41));
    y -= 18;
  }

  // Column header
  drawTextLine('#', 40, 10);
  drawTextLine('Item', 70, 10);
  drawTextLine('Unit', 310, 10);
  drawTextLine('Qty', 365, 10);
  drawTextLine('Rate', 415, 10);
  drawTextLine('Amount', 505, 10);
  y -= 10;
  page.drawLine({ start: { x: 40, y }, end: { x: pageW - 40, y }, thickness: 0.7, color: rgb(0.75, 0.8, 0.86) });
  y -= 16;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (y < 60) {
      page = pdfDoc.addPage([pageW, pageH]);
      y = pageH - 48;
    }
    drawTextLine(String(r.sr ?? i + 1), 40, 10);
    drawTextLine(String(r.item || '').slice(0, 42), 70, 10);
    drawTextLine(String(r.unit || ''), 310, 10);
    drawTextLine(r.qty != null ? String(r.qty) : '', 365, 10);
    drawTextLine(formatRateCell(r), 415, 10);
    drawTextLine(r.amount != null ? String(r.amount) : '', 505, 10);
    y -= 18;
  }

  y -= 8;
  if (footer.grandTotal != null) {
    drawTextLine(`Grand Total: ${footer.grandTotal}`, 40, 12);
    y -= 16;
  }
  if (footer.phone) {
    drawTextLine(`Phone: ${footer.phone}`, 40, 10, rgb(0.28, 0.33, 0.41));
  }

  const bytes = await pdfDoc.save();
  return {
    bytes,
    blob: new Blob([bytes], { type: 'application/pdf' }),
  };
}
