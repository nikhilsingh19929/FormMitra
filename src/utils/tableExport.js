/**
 * Separated Exporters:
 * - Excel (.xlsx): Numeric qty/rate/amount cells (`t: 'n'`) + optional formulas, while keeping phone/ID/date strings strictly as text (`t: 's'`, `z: '@'`).
 * - Word (.docx): Real editable paragraphs, headings, lists, and inline tables when `docBlocks` / `mode === 'word'` is used, plus structured quotation table export for backward compatibility.
 * - PDF (.pdf): Unicode Devanagari-safe PDF (`NotoSansDevanagari-Regular.ttf` via `@pdf-lib/fontkit` + `StandardFonts.Helvetica`) supporting both Word blocks and Excel tables.
 */

import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  ShadingType,
  TextRun,
  WidthType,
} from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { noteDetailsLine, rangeUpper } from './noteMeta.js';


const DOCX_BORDER = { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' };
const DOCX_TABLE_BORDERS = {
  top: DOCX_BORDER, bottom: DOCX_BORDER, left: DOCX_BORDER, right: DOCX_BORDER,
  insideHorizontal: DOCX_BORDER, insideVertical: DOCX_BORDER,
};
// A4 with default margins leaves ~9000 twips. 6-column quotation layout: # / Item / Unit / Qty / Rate / Amount.
const QUOTE_COL_WIDTHS = [600, 3700, 900, 900, 1700, 1200];

function docxCell(text, { bold = false, width, header = false } = {}) {
  return new TableCell({
    width: width ? { size: width, type: WidthType.DXA } : undefined,
    shading: header ? { type: ShadingType.CLEAR, fill: 'E2E8F0', color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [
      new Paragraph({
        children: [new TextRun({ text: String(text ?? ''), font: 'Noto Sans Devanagari', size: 20, bold: bold || header })],
      }),
    ],
  });
}

function docxTable(matrix) {
  const cols = Math.max(...matrix.map((r) => r.length), 1);
  const widths = cols === 6 ? QUOTE_COL_WIDTHS : Array.from({ length: cols }, () => Math.floor(9000 / cols));
  return new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    borders: DOCX_TABLE_BORDERS,
    rows: matrix.map(
      (row, rIdx) =>
        new TableRow({
          tableHeader: rIdx === 0,
          cantSplit: true,
          children: widths.map((w, c) => docxCell(row?.[c] ?? '', { width: w, header: rIdx === 0 })),
        })
    ),
  });
}

function formatRateCell(r) {
  if (r.rateMin == null || r.rateMin === '') return '';
  if (r.rateMax != null && r.rateMax !== '' && Number(r.rateMax) !== Number(r.rateMin)) {
    return `${r.rateMin} - ${r.rateMax}`;
  }
  return String(r.rateMin);
}

function toFiniteNumOrEmpty(val) {
  if (val === '' || val == null) return '';
  const n = Number(val);
  return Number.isFinite(n) ? n : '';
}

/**
 * Exports `{ header, rows, footer }` to an Excel `.xlsx` buffer & Blob (ExcelJS):
 * bold merged heading, bold shaded column row, frozen top rows, wrapped text and column widths.
 * Quantities, rates, and amounts become true numeric cells; phones and identifiers stay text.
 */
export async function exportTableToXlsx({ header = {}, rows = [], footer = {}, includeFormulas = false }) {
  // Loaded on demand so the Excel library is only downloaded when someone exports.
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  let sheetName = (header.title || '').replace(/[\\/?*\[\]:]/g, '').slice(0, 31).replace(/^['\s]+|['\s]+$/g, '') || 'Quotation';
  if (sheetName.toLowerCase() === 'history') sheetName = 'Quotation'; // reserved by Excel
  const ws = wb.addWorksheet(sheetName, { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const widths = [6, 44, 10, 10, 12, 12, 14];
  ws.columns = widths.map((width) => ({ width }));

  const thin = { style: 'thin', color: { argb: 'FF94A3B8' } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };

  // Heading, then date and phone, each merged across A:G at the top of the sheet.
  const topLines = [header.title, noteDetailsLine(header, footer)].filter(Boolean);
  topLines.forEach((line, i) => {
    const rowNum = i + 1;
    ws.mergeCells(rowNum, 1, rowNum, 7);
    const cell = ws.getCell(rowNum, 1);
    const isTitle = Boolean(header.title) && i === 0;
    cell.value = String(line);
    cell.font = { bold: true, size: isTitle ? 14 : 11 };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    // Excel does not auto-fit merged cells, so give a long heading extra height.
    if (isTitle) ws.getRow(rowNum).height = 22 * Math.max(1, Math.ceil(String(line).length / 75));
  });

  const headerRowNum = topLines.length ? 3 : 1;
  ['#', 'Item', 'Unit', 'Qty', 'Rate From', 'Rate To', 'Amount'].forEach((label, c) => {
    const cell = ws.getCell(headerRowNum, c + 1);
    cell.value = label;
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    cell.border = border;
  });

  const writeRow = (rowNum, values, { bold = false } = {}) => {
    values.forEach((value, c) => {
      const cell = ws.getCell(rowNum, c + 1);
      if (value !== '') cell.value = value;
      const num = typeof value === 'number' ? value : value?.result;
      if (typeof num === 'number') cell.numFmt = Number.isInteger(num) ? '#,##0' : '#,##0.00';
      cell.alignment = { vertical: 'top', wrapText: true };
      cell.border = border;
      if (bold) cell.font = { bold: true };
    });
  };

  const firstDataRow = headerRowNum + 1;
  rows.forEach((r, i) => {
    const rowNum = firstDataRow + i;
    const srVal = toFiniteNumOrEmpty(r.sr ?? i + 1);
    const qtyVal = toFiniteNumOrEmpty(r.qty);
    const rateMinVal = toFiniteNumOrEmpty(r.rateMin);
    const amtVal = toFiniteNumOrEmpty(r.amount);
    let amount = amtVal;
    if (includeFormulas && qtyVal !== '' && rateMinVal !== '') {
      amount = { formula: `D${rowNum}*E${rowNum}`, result: amtVal !== '' ? amtVal : Number((qtyVal * rateMinVal).toFixed(2)) };
    }
    writeRow(rowNum, [
      srVal === '' ? i + 1 : srVal,
      String(r.item || ''),
      String(r.unit || ''),
      qtyVal,
      rateMinVal,
      toFiniteNumOrEmpty(rangeUpper(r.rateMin, r.rateMax)),
      amount,
    ]);
  });

  const lastDataRow = firstDataRow + Math.max(0, rows.length - 1);
  if (footer.grandTotal != null && footer.grandTotal !== '') {
    const gtVal = toFiniteNumOrEmpty(footer.grandTotal);
    const total = includeFormulas && rows.length > 0
      ? { formula: `SUM(G${firstDataRow}:G${lastDataRow})`, result: typeof gtVal === 'number' ? gtVal : 0 }
      : gtVal;
    writeRow(firstDataRow + rows.length, ['', 'Grand Total', '', '', '', 'Total', total], { bold: true });
  }

  ws.views = [{ state: 'frozen', ySplit: headerRowNum }];
  ws.autoFilter = `A${headerRowNum}:G${Math.max(lastDataRow, firstDataRow)}`;
  ws.pageSetup.printTitlesRow = `${headerRowNum}:${headerRowNum}`;

  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  return {
    bytes,
    blob: new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  };
}

/**
 * Exports `{ header, docBlocks, footer }` to a real editable Word `.docx` document
 * preserving headings, body paragraphs, bullet lists, and inline detected tables.
 */
export async function exportDocumentToDocx({ header = {}, docBlocks = [], footer = {} }) {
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

  const children = [];
  if (header.title) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [makeRun(header.title, { bold: true, size: 30 })] }));
  }
  const details = noteDetailsLine(header, footer);
  if (details) {
    children.push(new Paragraph({ children: [makeRun(details, { size: 20 })] }));
  }

  for (const blk of docBlocks || []) {
    if (blk.type === 'heading') {
      children.push(
        new Paragraph({
          heading: blk.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
          children: [makeRun(blk.text, { bold: true, size: blk.level === 1 ? 26 : 24 })],
        })
      );
    } else if (blk.type === 'list_item') {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          children: [makeRun(blk.text, { size: 22 })],
        })
      );
    } else if (blk.type === 'table' && Array.isArray(blk.rows) && blk.rows.length) {
      children.push(docxTable(blk.rows));
      children.push(new Paragraph({ children: [] }));
    } else if (blk.text) {
      children.push(new Paragraph({ children: [makeRun(blk.text, { size: 22 })] }));
    }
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

/**
 * Exports `{ header, rows, footer }` to a structured Word `.docx` table (and delegates cleanly to `exportDocumentToDocx` when `mode === 'word'`).
 */
export async function exportTableToDocx({ header = {}, rows = [], docBlocks = [], footer = {}, mode = 'excel' }) {
  if (mode === 'word' || (docBlocks?.length && !rows?.length)) {
    return exportDocumentToDocx({ header, docBlocks, footer });
  }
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

  const matrix = [
    ['#', 'Item', 'Unit', 'Qty', 'Rate', 'Amount'],
    ...rows.map((r, i) => [String(r.sr ?? i + 1), r.item || '', r.unit || '', r.qty != null ? String(r.qty) : '', formatRateCell(r), r.amount != null ? String(r.amount) : '']),
  ];

  const children = [];
  if (header.title) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [makeRun(header.title, { bold: true, size: 28 })] }));
  }
  const details = noteDetailsLine(header, footer);
  if (details) {
    children.push(new Paragraph({ children: [makeRun(details, { size: 20 })] }));
  }
  children.push(docxTable(matrix));
  if (footer.grandTotal != null && footer.grandTotal !== '') {
    children.push(new Paragraph({ children: [makeRun(`Grand Total: ${footer.grandTotal}`, { bold: true, size: 22 })] }));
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
 * Exports `{ header, rows, docBlocks, footer, mode }` to a PDF via `pdf-lib` + `@pdf-lib/fontkit`
 * embedding Noto Sans Devanagari + Helvetica so Hindi & English Unicode both render cleanly.
 */
export async function exportTableToPdf({ header = {}, rows = [], docBlocks = [], footer = {}, mode = 'excel' }, providedFontBytes = null) {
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

  if (header.title) {
    pdfDoc.setTitle(String(header.title), { showInWindowTitleBar: true });
    // Shrink a long heading so it stays on the page.
    const titleWidth = devFont.widthOfTextAtSize(String(header.title).replace(/[^\x20-\x7E\u0900-\u097F]/g, ' '), 16);
    drawTextLine(header.title, 40, Math.min(16, (16 * (pageW - 80)) / Math.max(1, titleWidth)));
    y -= 20;
  }
  const details = noteDetailsLine(header, footer);
  if (details) {
    drawTextLine(details, 40, 10, rgb(0.28, 0.33, 0.41));
    y -= 18;
  }

  if (mode === 'word' && docBlocks?.length) {
    for (const blk of docBlocks) {
      if (blk.type === 'table' && blk.rows?.length) {
        for (const r of blk.rows) {
          drawTextLine(r.join('  |  ').slice(0, 92), 46, 10);
          y -= 16;
        }
        y -= 6;
      } else {
        const prefix = blk.type === 'list_item' ? '• ' : '';
        const txt = `${prefix}${blk.text || ''}`.trim();
        // Wrap at ~78 chars cleanly
        for (let off = 0; off < txt.length; off += 78) {
          drawTextLine(txt.slice(off, off + 78), blk.type === 'list_item' ? 50 : 40, blk.type === 'heading' ? 13 : 10.5);
          y -= blk.type === 'heading' ? 19 : 15;
        }
        y -= 4;
      }
    }
  } else {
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
  }

  y -= 8;
  if (footer.grandTotal != null && footer.grandTotal !== '') {
    drawTextLine(`Grand Total: ${footer.grandTotal}`, 40, 12);
  }

  const bytes = await pdfDoc.save();
  return {
    bytes,
    blob: new Blob([bytes], { type: 'application/pdf' }),
  };
}
