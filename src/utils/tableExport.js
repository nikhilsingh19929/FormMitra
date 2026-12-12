/**
 * Separated Exporters:
 * - Excel (.xlsx): Numeric qty/rate/amount cells (`t: 'n'`) + optional formulas, while keeping phone/ID/date strings strictly as text (`t: 's'`, `z: '@'`).
 * - Word (.docx): Real editable paragraphs, headings, lists, and inline tables when `docBlocks` / `mode === 'word'` is used, plus structured quotation table export for backward compatibility.
 * - PDF (.pdf): Unicode Devanagari-safe PDF (`NotoSansDevanagari-Regular.ttf` via `@pdf-lib/fontkit` + `StandardFonts.Helvetica`) supporting both Word blocks and Excel tables.
 */

import 'regenerator-runtime/runtime.js';
import {
  AlignmentType,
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
import { computeTotals, groupRowsBySection, itemWithMeasure, labelsFor, noteDetailsLine, noteHeadingLines, rangeUpper, totalLine } from './noteMeta.js';
import { renderPagesToJpeg } from './pdfCanvas.js';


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
        children: [new TextRun({ text: String(text ?? ''), font: 'Nirmala UI', size: 20, bold: bold || header })],
      }),
    ],
  });
}

function docxTable(matrix) {
  const cols = Math.max(...matrix.map((r) => r.length), 1);
  const widths = cols === 6
    ? QUOTE_COL_WIDTHS
    : cols === 9
      ? [500, 1100, 2300, 1000, 700, 700, 900, 800, 1000]
      : Array.from({ length: cols }, () => Math.floor(9000 / cols));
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

/** Quotation table rows for Word / PDF, with each section's title and sub-total when the note has sections. */
function sectionedMatrix(rows, lang) {
  const L = labelsFor(lang);
  const out = [[L.sr, L.item, L.unit, L.qty, L.rate, L.amount]];
  let n = 0;
  for (const g of groupRowsBySection(rows, lang)) {
    if (g.title) out.push(['', g.title, '', '', '', '']);
    for (const r of g.rows) {
      n += 1;
      out.push([r.sr ?? n, itemWithMeasure(r.item, r.measure), r.unit || '', r.qty ?? '', formatRateCell(r), r.amount ?? '']);
    }
    if (g.title && g.subtotal != null) out.push(['', L.subtotal, '', '', '', g.subtotal]);
  }
  return out;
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
export async function exportTableToXlsx({ header = {}, rows = [], footer = {}, docBlocks = [], businessSummary = null, includeFormulas = false, lang = 'en' }) {
  const L = labelsFor(lang);
  // Loaded on demand so the Excel library is only downloaded when someone exports.
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  let sheetName = (header.title || '').replace(/[\\/?*\[\]:]/g, '').slice(0, 31).replace(/^['\s]+|['\s]+$/g, '') || L.sheet;
  if (sheetName.toLowerCase() === 'history') sheetName = L.sheet; // reserved by Excel
  const ws = wb.addWorksheet(sheetName, { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const widths = [6, 44, 10, 10, 12, 12, 14];
  ws.columns = widths.map((width) => ({ width }));

  const thin = { style: 'thin', color: { argb: 'FF94A3B8' } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };

  // Blessing line, seller details, heading, sub-heading, customer info, then date and phone: merged across A:G.
  const topLines = noteHeadingLines(header, lang);
  const details = noteDetailsLine(header, footer, lang);
  if (details) topLines.push({ kind: 'details', text: details });
  topLines.forEach((line, i) => {
    const rowNum = i + 1;
    ws.mergeCells(rowNum, 1, rowNum, 7);
    const cell = ws.getCell(rowNum, 1);
    const isTitle = line.kind === 'title';
    cell.value = line.text;
    cell.font = {
      bold: line.kind !== 'customer',
      size: isTitle ? 15 : line.kind === 'subtitle' || line.kind === 'seller' ? 12 : 11,
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    // Excel does not auto-fit merged cells, so give a long line extra height.
    ws.getRow(rowNum).height = (isTitle ? 22 : 18) * Math.max(1, Math.ceil(line.text.length / 75));
  });

  const headerRowNum = topLines.length ? topLines.length + 2 : 1;
  [L.sr, L.item, L.unit, L.qty, L.rateFrom, L.rateTo, L.amount].forEach((label, c) => {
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
  const groups = groupRowsBySection(rows, lang);
  const hasSections = groups.some((g) => g.title);
  const ranges = []; // [firstRow, lastRow] of every block of real data rows (headings / sub-totals excluded)
  let cursor = firstDataRow;
  let n = 0;
  for (const g of groups) {
    if (g.title) {
      ws.mergeCells(cursor, 1, cursor, 7);
      const cell = ws.getCell(cursor, 1);
      cell.value = g.title;
      cell.font = { bold: true, size: 12 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDE9FE' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.border = border;
      cursor += 1;
    }
    const groupStart = cursor;
    for (const r of g.rows) {
      const rowNum = cursor;
      const srVal = toFiniteNumOrEmpty(r.sr ?? n + 1);
      const qtyVal = toFiniteNumOrEmpty(r.qty);
      const rateMinVal = toFiniteNumOrEmpty(r.rateMin);
      const amtVal = toFiniteNumOrEmpty(r.amount);
      let amount = amtVal;
      if (includeFormulas && r.pricingMode !== 'fixed' && qtyVal !== '' && rateMinVal !== '' && (amtVal === '' || Math.abs(qtyVal * rateMinVal - amtVal) < 0.01)) {
        amount = { formula: `D${rowNum}*E${rowNum}`, result: amtVal !== '' ? amtVal : Number((qtyVal * rateMinVal).toFixed(2)) };
      }
      writeRow(rowNum, [
        srVal === '' ? n + 1 : srVal,
        itemWithMeasure(r.item, r.measure),
        String(r.unit || ''),
        qtyVal,
        rateMinVal,
        toFiniteNumOrEmpty(rangeUpper(r.rateMin, r.rateMax)),
        amount,
      ]);
      cursor += 1;
      n += 1;
    }
    if (g.rows.length) ranges.push([groupStart, cursor - 1]);
    if (g.title && g.subtotal != null) {
      const value = includeFormulas ? { formula: `SUM(G${groupStart}:G${cursor - 1})`, result: g.subtotal } : g.subtotal;
      writeRow(cursor, ['', L.subtotal, '', '', '', '', value], { bold: true });
      cursor += 1;
    }
  }

  const lastDataRow = cursor - 1;
  const totals = computeTotals(rows, footer);
  if (totals) {
    const rowNum = cursor;
    const refs = (col) => ranges.map(([a, b]) => `${col}${a}:${col}${b}`);
    const sum = (col, result) => (rows.length ? { formula: `SUM(${refs(col).join(',')})`, result } : result);
    if (totals.kind === 'rates') {
      // Rate To is blank for single rates, so the upper total adds Rate From wherever Rate To is empty.
      const upper = {
        formula: ranges.map(([a, b]) => `SUM(F${a}:F${b})+SUMIF(F${a}:F${b},"",E${a}:E${b})`).join('+'),
        result: totals.high,
      };
      writeRow(rowNum, ['', L.rateTotal, '', '', sum('E', totals.low), upper, ''], { bold: true });
    } else {
      const value = includeFormulas && totals.kind === 'amount' ? sum('G', totals.amount) : totals.amount;
      writeRow(rowNum, ['', L.grandTotal, '', '', '', '', value], { bold: true });
    }
  }

  ws.views = [{ state: 'frozen', ySplit: headerRowNum }];
  // Free text, terms, discounts, GST, and payments belong below the table; never repeat Grand Total when unchanged.
  const skipRedundantTotal = Boolean(
    totals && totals.kind !== 'rates'
    && !businessSummary?.discount && !businessSummary?.taxTotal && !(businessSummary?.paid > 0)
    && Number(totals.amount) === Number(businessSummary?.total)
  );
  const extras = docBlocks.filter((block) =>
    block.type !== 'table'
    && String(block.text || '').trim()
    && !(skipRedundantTotal && block.role === 'grand_total')
  );
  for (const block of extras) {
    cursor += 1;
    ws.mergeCells(cursor, 1, cursor, 7);
    const extraCell = ws.getCell(cursor, 1);
    extraCell.value = String(block.text);
    if (block.type === 'heading') extraCell.font = { bold: true };
    extraCell.alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(cursor).height = 18 * Math.max(1, String(block.text).split('\n').length, Math.ceil(String(block.text).length / 85));
  }
  // Merged section rows break filtering / sorting, so the filter is only added for notes without sections.
  if (!hasSections) ws.autoFilter = `A${headerRowNum}:G${Math.max(lastDataRow, firstDataRow)}`;
  ws.pageSetup.printTitlesRow = `${headerRowNum}:${headerRowNum}`;

  const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  return {
    bytes,
    blob: new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  };
}

function headingParagraphs(makeRun, header, footer, lang) {
  const out = noteHeadingLines(header, lang).map((l) => new Paragraph({
    heading: l.kind === 'title' ? HeadingLevel.HEADING_1 : undefined,
    alignment: AlignmentType.CENTER,
    children: [makeRun(l.text, { bold: l.kind !== 'customer', size: l.kind === 'title' ? 30 : l.kind === 'subtitle' || l.kind === 'seller' ? 24 : 22 })],
  }));
  const details = noteDetailsLine(header, footer, lang);
  if (details) out.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [makeRun(details, { size: 20 })] }));
  return out;
}

/** The table the AI reader builds has app-made column names, so they follow the download language. */
function localizedRows(blk, lang) {
  if (!String(blk.id || '').endsWith('-ai-table')) return blk.rows;
  const L = labelsFor(lang);
  return [[L.sr, L.item, L.unit, L.qty, L.rate, L.amount], ...blk.rows.slice(1)];
}

/**
 * Exports `{ header, docBlocks, footer }` to a real editable Word `.docx` document
 * preserving headings, body paragraphs, bullet lists, and inline detected tables.
 */
export async function exportDocumentToDocx({ header = {}, docBlocks = [], footer = {}, rows = [], businessSummary = null, lang = 'en' }) {
  const makeRun = (text, opts = {}) =>
    new TextRun({
      text: String(text ?? ''),
      font: 'Nirmala UI',
      size: opts.size || 22,
      bold: Boolean(opts.bold),
    });

  const makeCell = (text, bold = false) =>
    new TableCell({
      children: [new Paragraph({ children: [makeRun(text, { bold, size: 20 })] })],
    });

  const children = headingParagraphs(makeRun, header, footer, lang);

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
      children.push(docxTable(localizedRows(blk, lang)));
      children.push(new Paragraph({ children: [] }));
    } else if (blk.text) {
      children.push(new Paragraph({ children: [makeRun(blk.text, { size: 22 })] }));
    }
  }

  const total = businessSummary ? '' : totalLine(rows, footer, lang);
  if (total) children.push(new Paragraph({ children: [makeRun(total, { bold: true, size: 22 })] }));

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
export async function exportTableToDocx({ header = {}, rows = [], docBlocks = [], footer = {}, businessSummary = null, mode = 'excel', lang = 'en' }) {
  const L = labelsFor(lang);
  if (mode === 'word' || docBlocks.some(block => block.sourceRows) || (docBlocks?.length && !rows?.length)) {
    return exportDocumentToDocx({ header, docBlocks, footer, rows, businessSummary, lang });
  }
  const makeRun = (text, opts = {}) =>
    new TextRun({
      text: String(text ?? ''),
      font: 'Nirmala UI',
      size: opts.size || 22,
      bold: Boolean(opts.bold),
    });

  const makeCell = (text, bold = false) =>
    new TableCell({
      children: [new Paragraph({ children: [makeRun(text, { bold, size: 20 })] })],
    });

  const matrix = sectionedMatrix(rows, lang);

  const children = headingParagraphs(makeRun, header, footer, lang);
  children.push(docxTable(matrix));
  const total = businessSummary ? '' : totalLine(rows, footer, lang);
  if (total) children.push(new Paragraph({ children: [makeRun(total, { bold: true, size: 22 })] }));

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
export async function exportTableToPdf({ header = {}, rows = [], docBlocks = [], footer = {}, businessSummary = null, mode = 'excel', lang = 'en' }, providedFontBytes = null) {
  if (docBlocks.some(block => block.sourceRows)) mode = 'word';
  const fontBytes = providedFontBytes || (await loadDevanagariFontBytes());
  const pdfDoc = await PDFDocument.create();
  if (header.title) pdfDoc.setTitle(String(header.title), { showInWindowTitleBar: true });
  if (typeof document !== 'undefined') {
    for (const url of await renderPagesToJpeg(pdfBlocks({ header, rows, docBlocks, footer, businessSummary, mode, lang }), fontBytes)) {
      const image = await pdfDoc.embedJpg(url);
      pdfDoc.addPage([595.28, 841.89]).drawImage(image, { x: 0, y: 0, width: 595.28, height: 841.89 });
    }
    return pdfResult(await pdfDoc.save());
  }
  // Without a canvas (Node tests) fall back to plain PDF text.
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

  for (const line of noteHeadingLines(header, lang)) {
    drawTextLine(line.text, 40, 12);
    y -= 18;
  }
  const details = noteDetailsLine(header, footer, lang);
  if (details) {
    drawTextLine(details, 40, 10, rgb(0.28, 0.33, 0.41));
    y -= 18;
  }

  if (mode === 'word' && docBlocks?.length) {
    for (const blk of docBlocks) {
      if (blk.type === 'table' && blk.rows?.length) {
        for (const r of blk.rows) {
          const text = r.join('  |  ');
          for (let start = 0; start < text.length; start += 85) {
            drawTextLine(text.slice(start, start + 85), 46, 10); y -= 16;
          }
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
      const item = itemWithMeasure(r.item, r.measure);
      const lines = item.split('\n').flatMap(line => line.match(/.{1,40}/gu) || ['']);
      const firstY = y;
      for (const line of lines) { drawTextLine(line, 70, 10); y -= 15; }
      const endY = y;
      y = firstY;
      drawTextLine(String(r.unit || ''), 310, 10);
      drawTextLine(r.qty != null ? String(r.qty) : '', 365, 10);
      drawTextLine(formatRateCell(r), 415, 10);
      drawTextLine(r.amount != null ? String(r.amount) : '', 505, 10);
      y = Math.min(firstY - 18, endY - 3);
    }
  }

  y -= 8;
  const total = businessSummary ? '' : totalLine(rows, footer, lang);
  if (total) drawTextLine(total, 40, 12);

  return pdfResult(await pdfDoc.save());
}

function pdfResult(bytes) {
  return { bytes, blob: new Blob([bytes], { type: 'application/pdf' }) };
}

function pdfBlocks({ header, rows, docBlocks, footer, businessSummary = null, mode, lang }) {
  const L = labelsFor(lang);
  const out = noteHeadingLines(header, lang).map((l) => ({ type: 'text', text: l.text, bold: l.kind !== 'customer', align: 'center', size: l.kind === 'title' ? 16 : l.kind === 'subtitle' || l.kind === 'seller' ? 13 : 11 }));
  const details = noteDetailsLine(header, footer, lang);
  if (details) out.push({ type: 'text', text: details.replace(/ {4}/g, '  |  '), align: 'center', size: 10 });
  const total = businessSummary ? '' : totalLine(rows, footer, lang);
  const widths = [6, 34, 9, 8, 19, 12];
  const wideWidths = [5, 11, 24, 10, 7, 7, 9, 8, 11];
  if (mode === 'word' && docBlocks?.length) {
    for (const blk of docBlocks) {
      if (blk.type === 'table' && blk.rows?.length) {
        const cols = blk.rows[0]?.length || 6;
        out.push({ type: 'table', rows: localizedRows(blk, lang), widths: cols === 9 ? wideWidths : widths });
      } else out.push({ type: 'text', text: `${blk.type === 'list_item' ? '• ' : ''}${blk.text || ''}`, bold: blk.type === 'heading', size: blk.type === 'heading' ? 13 : 11 });
    }
  } else {
    out.push({
      type: 'table',
      widths,
      rows: sectionedMatrix(rows, lang),
    });
  }
  if (total) out.push({ type: 'text', text: total, bold: true, size: 12 });
  return out;
}
