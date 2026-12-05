/**
 * Pure-JS Document Layout Reconstruction & Normalization helpers
 * Used cleanly across PDF vector text reuse, Editable Word (.docx) extraction,
 * and Devanagari numeral normalization.
 */

const DEVANAGARI_DIGITS = '०१२३४५६७८९';

/**
 * Converts Devanagari digits (०–९) and Arabic-Indic variants to ASCII 0–9 cleanly.
 */
export function normalizeIndicDigits(text) {
  if (text == null) return '';
  return String(text).replace(/[०-९]/g, (ch) => {
    const idx = DEVANAGARI_DIGITS.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
}

/**
 * Reconstructs structured Editable Word blocks (heading, list_item, paragraph, table)
 * from positioned lines `{ text, x0, y0, x1, y1, height, pageNum, cropUrl }` produced by
 * either digital PDF text extraction OR local OCR line boxes.
 * Note: Does NOT claim pixel-exact desktop publishing replication on arbitrary artwork;
 * prioritizes clean editable structure alongside preserved original pages.
 */
export function reconstructEditableWordBlocks(lines = [], options = {}) {
  const pageWidth = Math.max(1, options.pageWidth || 1000);
  const pageHeight = Math.max(1, options.pageHeight || 1400);
  const clean = (lines || [])
    .map((ln) => ({
      ...ln,
      text: String(ln?.text || '').replace(/\s+/g, ' ').trim(),
      x0: Number(ln?.x0 ?? 0),
      y0: Number(ln?.y0 ?? 0),
      x1: Number(ln?.x1 ?? pageWidth),
      y1: Number(ln?.y1 ?? (Number(ln?.y0 ?? 0) + 18)),
      height: Math.max(8, Number(ln?.height || (ln?.y1 ?? 18) - (ln?.y0 ?? 0) || 16)),
      pageNum: Number(ln?.pageNum || 1),
    }))
    .filter((ln) => ln.text.length > 0);

  if (!clean.length) return [];

  // Median line height to detect headings reliably
  const heights = clean.map((l) => l.height).sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] || 16;

  const blocks = [];
  let paraBuf = [];
  let paraPage = clean[0].pageNum;
  let paraBbox = null;

  const flushParagraph = () => {
    if (!paraBuf.length) return;
    const joined = paraBuf.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim();
    if (joined) {
      blocks.push({
        id: `blk-${blocks.length + 1}`,
        type: 'paragraph',
        text: joined,
        pageNum: paraPage,
        bbox: paraBbox,
        cropUrl: paraBuf[0]?.cropUrl || '',
      });
    }
    paraBuf = [];
    paraBbox = null;
  };

  for (let i = 0; i < clean.length; i++) {
    const ln = clean[i];
    const prev = i > 0 ? clean[i - 1] : null;
    const normBbox = {
      x0: Math.max(0, Math.min(1, ln.x0 / pageWidth)),
      y0: Math.max(0, Math.min(1, ln.y0 / pageHeight)),
      x1: Math.max(0, Math.min(1, ln.x1 / pageWidth)),
      y1: Math.max(0, Math.min(1, ln.y1 / pageHeight)),
    };

    const isBullet =
      /^(?:[•●◦▪\-*]|(?:\(?[0-9०-९]{1,3}|[a-zA-Z])[\).:\-]\s)/.test(ln.text) &&
      ln.text.length > 3;

    const looksCentered =
      ln.x0 > pageWidth * 0.14 &&
      ln.x1 < pageWidth * 0.86 &&
      Math.abs(ln.x0 - (pageWidth - ln.x1)) < pageWidth * 0.14 &&
      ln.text.length <= 72;

    const isHeading =
      (ln.height >= medianH * 1.24 || looksCentered || (i === 0 && ln.text.length <= 70 && !/[.,;]$/.test(ln.text))) &&
      !isBullet;

    const isTabSeparatedRow = Array.isArray(ln.cells) && ln.cells.length >= 2;

    if (isTabSeparatedRow) {
      flushParagraph();
      const lastBlk = blocks[blocks.length - 1];
      if (lastBlk?.type === 'table' && lastBlk.pageNum === ln.pageNum && ln.cells.length === lastBlk.rows[0]?.length) {
        lastBlk.rows.push(ln.cells);
        lastBlk.bbox = {
          x0: Math.min(lastBlk.bbox.x0, normBbox.x0),
          y0: Math.min(lastBlk.bbox.y0, normBbox.y0),
          x1: Math.max(lastBlk.bbox.x1, normBbox.x1),
          y1: Math.max(lastBlk.bbox.y1, normBbox.y1),
        };
      } else {
        blocks.push({
          id: `blk-${blocks.length + 1}`,
          type: 'table',
          rows: [ln.cells],
          text: ln.cells.join(' | '),
          pageNum: ln.pageNum,
          bbox: normBbox,
          cropUrl: ln.cropUrl || '',
        });
      }
      continue;
    }

    if (isHeading) {
      flushParagraph();
      blocks.push({
        id: `blk-${blocks.length + 1}`,
        type: 'heading',
        level: ln.height >= medianH * 1.4 ? 1 : 2,
        text: ln.text,
        pageNum: ln.pageNum,
        bbox: normBbox,
        cropUrl: ln.cropUrl || '',
      });
      continue;
    }

    if (isBullet) {
      flushParagraph();
      blocks.push({
        id: `blk-${blocks.length + 1}`,
        type: 'list_item',
        text: ln.text.replace(/^[•●◦▪\-*]\s*/, '').trim(),
        pageNum: ln.pageNum,
        bbox: normBbox,
        cropUrl: ln.cropUrl || '',
      });
      continue;
    }

    const verticalGap = prev && prev.pageNum === ln.pageNum ? ln.y0 - prev.y1 : medianH * 2;
    const sameParagraph =
      prev &&
      prev.pageNum === ln.pageNum &&
      paraBuf.length > 0 &&
      verticalGap < medianH * 1.35 &&
      !/[.:?!।]$/.test(prev.text);

    if (!sameParagraph) {
      flushParagraph();
    }

    paraPage = ln.pageNum;
    paraBuf.push(ln);
    paraBbox = paraBbox
      ? {
          x0: Math.min(paraBbox.x0, normBbox.x0),
          y0: Math.min(paraBbox.y0, normBbox.y0),
          x1: Math.max(paraBbox.x1, normBbox.x1),
          y1: Math.max(paraBbox.y1, normBbox.y1),
        }
      : normBbox;
  }

  flushParagraph();
  return blocks;
}

/**
 * Infers the single best FormMitra action for newly uploaded files so the UI can suggest an action
 * cleanly without forcing the operator to guess.
 */
export function inferSuggestedToolForFiles(files = []) {
  const list = Array.from(files || []).filter(Boolean);
  if (!list.length) return { toolId: 'aadhaar', mode: null, reason: '' };
  const names = list.map((f) => String(f.name || '').toLowerCase()).join(' ');
  const hasPdf = list.some((f) => f.isPdf || f.file?.type === 'application/pdf');

  if (/\b(bill|invoice|quote|quotation|estimate|rate|note|ledger|hisab|khata)\b/i.test(names)) {
    return { toolId: 'note_excel', mode: 'excel', reason: 'Looks like a bill / quotation table' };
  }
  if (/\b(letter|notice|affidavit|application|agreement|contract|resume|word|doc)\b/i.test(names)) {
    return { toolId: 'note_excel', mode: 'word', reason: 'Looks like an editable Word document' };
  }
  if (/\b(aadhaar|aadhar|pan|passport|voter|birth|passing|marksheet|id)\b/i.test(names)) {
    return { toolId: 'aadhaar', mode: null, reason: 'ID / certificate ready to extract & autofill' };
  }
  if (hasPdf && list.length === 1) {
    return { toolId: 'pdf', mode: null, reason: 'PDF ready to scan, shrink, or convert' };
  }
  if (list.length >= 2) {
    return { toolId: 'scanner', mode: null, reason: 'Multi-page batch ready to scan & clean' };
  }
  return { toolId: 'aadhaar', mode: null, reason: 'Ready for ID extraction or conversion' };
}
