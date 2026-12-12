/**
 * Local Note / Quotation / Bill / Document -> Structured Word & Excel Extractor
 * Runs 100% client-side by default using digital PDF text extraction (`pdfjs-dist`),
 * pure-JS projection profiling, column X-coordinate geometry, and Tesseract.js.
 * Optional AI handwriting mode is opt-in and calls FormMitra's own /api/read-note proxy (keys live server-side).
 */

import { prepareDocumentAsync, prepareCamScannerPage } from './docPrep.js';
import { enhanceDocumentCanvas } from './docEnhancer.js';
import { getWarmOcrWorker } from './aadhaarOcr.js';
import { cleanDate, cleanUnit, ensureHeaderEnglish, englishFields, mergePageMeta, rangeUpper, rowAmount, splitInvocation, splitItemMeasure, aiTableRows, stitchSections } from './noteMeta.js';
import { normalizeIndicDigits, reconstructEditableWordBlocks } from './docLayout.js';
import { isFlagOn } from '../config/flags.js';
import { validateExtractionV2 } from '../validation/validate.js';
import { getAnonymousAiCredentials, notifyProAccessRequired } from './documentReader.js';
import { getApiEndpoint } from '../config/domains.js';
import { noteRowPricingMode } from '../core/noteDocument.js';

export const TABLE_UNITS =
  /(?<![A-Za-z0-9\u0900-\u097F])(SFT|SQ\.?\s*FT|RFT|L\/S|LS|NOS?|NAG|PCS?|KG|GM|LTR|BOX|SET|नग|फुट|मीटर)(?![A-Za-z0-9\u0900-\u097F])/i;

function isRowMathInvalid(qty, rateMin, rateMax, amount) {
  if (qty == null || rateMin == null || amount == null) return false;
  if (rateMax != null && rateMax > rateMin) {
    return amount < qty * rateMin - 1.5 || amount > qty * rateMax + 1.5;
  }
  return Math.abs(qty * rateMin - amount) > 1.5;
}

/**
 * Parses a single quotation / bill row line (or positioned column cells)
 * into `{ sr, item, unit, qty, rateMin, rateMax, amount, flag, flagReason }`.
 * Normalizes Devanagari digits (०–९ -> 0–9) first and uses X-column positions when supplied.
 */
export function parseQuotationRow(rawText, fallbackSr = 1, positionedCells = null, pageWidth = 1000) {
  const normCells = Array.isArray(positionedCells)
    ? positionedCells
        .map((c) => ({
          ...c,
          text: normalizeIndicDigits(typeof c === 'string' ? c : c?.text || '').replace(/\s+/g, ' ').trim(),
        }))
        .filter((c) => c.text.length > 0)
    : null;

  // Column-aware extraction when distinct X-separated cells exist (Item 6: preserve column positions!)
  if (normCells && normCells.length >= 3) {
    let idx = 0;
    let sr = fallbackSr;
    if (/^\(?(\d{1,3})[\).:\-]?$/.test(normCells[0].text)) {
      sr = Number(normCells[0].text.match(/\d{1,3}/)[0]);
      idx = 1;
    }

    const tail = normCells.slice(idx);
    // Find unit cell if standalone
    let unit = '';
    const textParts = [];
    const numCols = [];

    for (let i = 0; i < tail.length; i++) {
      const cell = tail[i];
      const txt = cell.text.replace(/\/-$/g, '').trim();
      const rangeM = txt.match(/^(\d{1,6}(?:\.\d{1,2})?)\s*(?:(?:TO|T0|to)\s*[-–]?|[-–])\s*(\d{1,6}(?:\.\d{1,2})?)$/);
      const numM = txt.match(/^\d{1,7}(?:\.\d{1,2})?$/);
      const exactUnit = TABLE_UNITS.test(txt) && txt.replace(TABLE_UNITS, '').trim().length <= 2;
      const xCenter = typeof cell.x0 === 'number' && typeof cell.x1 === 'number' ? (cell.x0 + cell.x1) / (2 * Math.max(1, pageWidth)) : 0.6;

      if (rangeM && i > 0) {
        numCols.push({ kind: 'range', rateMin: Number(rangeM[1]), rateMax: Number(rangeM[2]), xCenter });
      } else if (exactUnit && i > 0) {
        unit = txt.match(TABLE_UNITS)[1].toUpperCase().replace(/\s+/g, '');
      } else if (numM && (i > 0 || xCenter > 0.35)) {
        numCols.push({ kind: 'num', val: Number(numM[0]), xCenter });
      } else {
        const inlineUnit = !unit ? txt.match(TABLE_UNITS) : null;
        if (inlineUnit && i === 0) {
          unit = inlineUnit[1].toUpperCase().replace(/\s+/g, '');
          textParts.push(txt.replace(inlineUnit[0], ' ').replace(/\s+/g, ' ').trim());
        } else {
          textParts.push(txt);
        }
      }
    }

    const item = textParts.join(' ').replace(/\s+/g, ' ').trim();
    let qty = null;
    let rateMin = null;
    let rateMax = null;
    let amount = null;
    let extraNumeric = false;

    const rangeIdx = numCols.findIndex((c) => c.kind === 'range');
    if (rangeIdx >= 0) {
      rateMin = numCols[rangeIdx].rateMin;
      rateMax = numCols[rangeIdx].rateMax;
      const extraRanges = numCols.filter((c, i) => i !== rangeIdx && c.kind === 'range');
      const beforeNums = numCols.slice(0, rangeIdx).filter((c) => c.kind === 'num').map((c) => c.val);
      const afterNums = numCols.slice(rangeIdx + 1).filter((c) => c.kind === 'num').map((c) => c.val);
      if (beforeNums.length > 0) qty = beforeNums[beforeNums.length - 1];
      if (afterNums.length > 0) amount = afterNums[afterNums.length - 1];
      if (extraRanges.length > 0 || beforeNums.length > 1 || afterNums.length > 1) extraNumeric = true;
    } else {
      const nums = numCols.filter((c) => c.kind === 'num').map((c) => c.val);
      if (nums.length >= 3) {
        qty = nums[nums.length - 3];
        rateMin = nums[nums.length - 2];
        amount = nums[nums.length - 1];
        if (nums.length > 3) extraNumeric = true;
      } else if (nums.length === 2) {
        if (numCols[1].xCenter >= 0.72 && numCols[0].xCenter < 0.72) {
          rateMin = nums[0];
          amount = nums[1];
        } else {
          qty = nums[0];
          rateMin = nums[1];
        }
      } else if (nums.length === 1) {
        rateMin = nums[0];
      }
    }

    const reasons = [];
    if (!item || item.length < 2) reasons.push('Missing item name');
    if ((rateMin == null || !Number.isFinite(rateMin)) && (amount == null || !Number.isFinite(amount))) reasons.push('Missing rate');
    if (rateMin != null && rateMax != null && rateMax < rateMin) reasons.push('Rate max < rate min');
    if (extraNumeric) reasons.push('Unassigned numeric column');
    if (isRowMathInvalid(qty, rateMin, rateMax, amount)) {
      reasons.push('Qty x Rate != Amount');
    }

    return {
      sr,
      item,
      unit,
      qty,
      rateMin,
      rateMax,
      amount,
      flag: reasons.length > 0,
      flagReason: reasons.join('; '),
    };
  }

  const t = normalizeIndicDigits(String(rawText || ''))
    .replace(/[|_]/g, ' ')
    .replace(/\s*\/-\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const srMatch = t.match(/^[\(\[]?(\d{1,3})[\)\].:\-]?\s+/);
  const sr = srMatch ? Number(srMatch[1]) : fallbackSr;
  const body = srMatch ? t.slice(srMatch[0].length).trim() : t;

  const unitMatch = body.match(TABLE_UNITS);
  const unit = unitMatch ? unitMatch[1].toUpperCase().replace(/\s+/g, '') : '';

  // Match rate range like "550 TO 650" / "550 TO - 650" / "550 - 650" / "550 T0 650"
  const rangeMatch = body.match(/(\d{1,6}(?:\.\d{1,2})?)\s*(?:(?:TO|T0|to)\s*[-–]?|[-–])\s*(\d{1,6}(?:\.\d{1,2})?)/);
  let rateMin = null;
  let rateMax = null;
  let qty = null;
  let amount = null;
  let extraNumeric = false;

  if (rangeMatch) {
    rateMin = Number(rangeMatch[1]);
    rateMax = Number(rangeMatch[2]);
    const beforeRange = body.slice(0, rangeMatch.index);
    const afterRange = body.slice(rangeMatch.index + rangeMatch[0].length);
    const hasUnitBeforeRange = Boolean(unitMatch && unitMatch.index < rangeMatch.index);
    const qtyPoolText = hasUnitBeforeRange
      ? body.slice(unitMatch.index + unitMatch[0].length, rangeMatch.index)
      : beforeRange;
    const beforeNums = hasUnitBeforeRange
      ? Array.from(qtyPoolText.matchAll(/\b(\d{1,7}(?:\.\d{1,2})?)\b/g)).map((m) => Number(m[1]))
      : (() => {
          const trail = qtyPoolText.match(/\b(\d{1,7}(?:\.\d{1,2})?)\s*$/);
          return trail ? [Number(trail[1])] : [];
        })();
    const afterNums = Array.from(afterRange.matchAll(/\b(\d{1,7}(?:\.\d{1,2})?)\b/g)).map((m) => Number(m[1]));
    if (beforeNums.length > 0) qty = beforeNums[beforeNums.length - 1];
    if (afterNums.length > 0) amount = afterNums[afterNums.length - 1];
    if (beforeNums.length > 1 || afterNums.length > 1) extraNumeric = true;
  } else {
    const numMatches = Array.from(body.matchAll(/\b(\d{1,7}(?:\.\d{1,2})?)\b/g)).map((m) => Number(m[1]));
    if (numMatches.length >= 3) {
      qty = numMatches[numMatches.length - 3];
      rateMin = numMatches[numMatches.length - 2];
      amount = numMatches[numMatches.length - 1];
    } else if (numMatches.length === 2) {
      qty = numMatches[0];
      rateMin = numMatches[1];
    } else if (numMatches.length === 1) {
      rateMin = numMatches[0];
    }
  }

  let item;
  if (rangeMatch) {
    let beforePart = body.slice(0, rangeMatch.index);
    if (unitMatch && unitMatch.index < rangeMatch.index) beforePart = beforePart.replace(unitMatch[0], ' ');
    if (qty != null) beforePart = beforePart.replace(/\b\d{1,7}(?:\.\d{1,2})?\s*$/, ' ');
    item = beforePart;
  } else {
    item = body;
    if (unitMatch) item = item.replace(unitMatch[0], ' ');
    item = item.replace(/(?:\s+\d{1,7}(?:\.\d{1,2})?){1,3}\s*$/g, '');
  }
  item = item.replace(/[-–]+/g, ' ').replace(/\s+/g, ' ').trim();

  const reasons = [];
  if (!item || item.length < 2) reasons.push('Missing item name');
  if ((rateMin == null || !Number.isFinite(rateMin)) && (amount == null || !Number.isFinite(amount))) reasons.push('Missing rate');
  if (rateMin != null && rateMax != null && rateMax < rateMin) reasons.push('Rate max < rate min');
  if (extraNumeric) reasons.push('Unassigned numeric column');
  if (isRowMathInvalid(qty, rateMin, rateMax, amount)) {
    reasons.push('Qty x Rate != Amount');
  }

  return {
    sr,
    item,
    unit,
    qty,
    rateMin,
    rateMax,
    amount,
    flag: reasons.length > 0,
    flagReason: reasons.join('; '),
  };
}

/**
 * Validates grand total against sum of row amounts (or qty x rate / rateMin when amount isn't printed).
 */
export function validateTableTotals(rows = [], footer = {}) {
  const gtRaw = footer?.grandTotal;
  const gt = gtRaw == null || gtRaw === '' ? null : Number(normalizeIndicDigits(gtRaw));
  if (gt == null || !Number.isFinite(gt)) return { grandTotalMismatch: false, computedSum: null };

  const hasAmounts = rows.some((r) => rowAmount(r) != null);
  const computedSum = rows.reduce((sum, r) => {
    const val = hasAmounts ? Number(rowAmount(r) || 0) : Number(r.rateMin || 0);
    return sum + (Number.isFinite(val) ? val : 0);
  }, 0);

  return {
    grandTotalMismatch: Math.abs(computedSum - gt) > 2.0,
    computedSum: Number(computedSum.toFixed(2)),
  };
}

/**
 * Extracts document header (title, date) and footer (phone, grand total) lines outside table rows.
 */
export function extractHeaderAndFooterMeta(lines = []) {
  const clean = (lines || []).map((l) => normalizeIndicDigits(String(l || '')).trim()).filter(Boolean);
  let date = '';
  let phone = '';
  let title = '';
  let grandTotal = null;

  for (let i = 0; i < clean.length; i++) {
    const ln = clean[i];
    if (!date) {
      const dm = ln.match(/\b(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})\b/);
      if (dm) date = dm[1];
    }
    const pm = ln.match(/(?:\+91[\s-]?)?([6-9]\d{9})\b/);
    if (pm) phone = pm[1];

    if (/(?<![A-Za-z0-9\u0900-\u097F])(?:grand\s*total|total\s*amount|net\s*amount|कुल\s*राशि|योग)(?![A-Za-z0-9\u0900-\u097F])/i.test(ln)) {
      const tm = ln.match(/(\d{1,8}(?:\.\d{1,2})?)\s*$/);
      if (tm) grandTotal = Number(tm[1]);
    }

    if (!title && i < 3 && !TABLE_UNITS.test(ln) && !/^\d{1,2}[\)\].]/.test(ln)) {
      const stripped = ln.replace(/\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/, '').trim();
      if (stripped.length >= 4) title = stripped;
    }
  }

  return {
    header: { invocation: '', title, subtitle: '', date },
    footer: { phone, grandTotal },
  };
}

/**
 * Pure-JS horizontal ink projection profile to split rows across blank gaps or ruled horizontal lines.
 * Returns array of `{ y0, y1 }` pixel row intervals.
 */
export function splitRowsByHorizontalProjection(rgba, width, height, options = {}) {
  if (!rgba || width < 16 || height < 16) return [];
  const rowDarkRatio = new Float32Array(height);
  const darkThresh = options.darkThresh ?? 175;
  const xStart = Math.floor(width * 0.03);
  const xEnd = Math.ceil(width * 0.97);
  const spanW = Math.max(1, xEnd - xStart);

  for (let y = 0; y < height; y++) {
    let dark = 0;
    const rowOff = y * width;
    for (let x = xStart; x < xEnd; x++) {
      const p = (rowOff + x) * 4;
      const lum = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
      if (lum < darkThresh) dark++;
    }
    rowDarkRatio[y] = dark / spanW;
  }

  const ruledLines = [];
  for (let y = 0; y < height; y++) {
    if (rowDarkRatio[y] >= 0.68) {
      if (!ruledLines.length || y - ruledLines[ruledLines.length - 1] > 8) {
        ruledLines.push(y);
      }
    }
  }
  if (ruledLines.length >= 4) {
    const ruledBands = [];
    for (let i = 0; i < ruledLines.length - 1; i++) {
      const y0 = ruledLines[i] + 2;
      const y1 = ruledLines[i + 1] - 2;
      if (y1 - y0 >= Math.max(10, height * 0.014)) {
        ruledBands.push({ y0, y1 });
      }
    }
    if (ruledBands.length >= 2) return ruledBands;
  }

  const activeThresh = options.activeThresh ?? 0.012;
  const minRowH = Math.max(8, Math.round(height * 0.012));
  const minGap = Math.max(3, Math.round(height * 0.004));

  const bands = [];
  let inBand = false;
  let bandStart = 0;
  let blankRun = 0;

  for (let y = 0; y < height; y++) {
    const isInk = rowDarkRatio[y] >= activeThresh && rowDarkRatio[y] < 0.68;
    if (isInk) {
      if (!inBand) {
        inBand = true;
        bandStart = y;
      }
      blankRun = 0;
    } else if (inBand) {
      blankRun++;
      if (blankRun >= minGap) {
        const endY = y - blankRun;
        if (endY - bandStart >= minRowH) {
          bands.push({ y0: Math.max(0, bandStart - 2), y1: Math.min(height - 1, endY + 2) });
        }
        inBand = false;
        blankRun = 0;
      }
    }
  }
  if (inBand && height - 1 - bandStart >= minRowH) {
    bands.push({ y0: Math.max(0, bandStart - 2), y1: height - 1 });
  }
  return bands;
}

/**
 * Vertical ink projection inside one row band `[y0..y1]` to cluster X-cell segments (`sr`, `desc`, `unit/rate`).
 */
export function splitRowCellsByXGaps(rgba, width, height, y0, y1) {
  const minGap = Math.max(10, Math.round(width * 0.025));
  const colDark = new Uint16Array(width);
  for (let x = 0; x < width; x++) {
    let cnt = 0;
    for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y++) {
      const p = (y * width + x) * 4;
      const lum = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
      if (lum < 175) cnt++;
    }
    colDark[x] = cnt;
  }

  const cells = [];
  let inCell = false;
  let cellStart = 0;
  let gap = 0;
  for (let x = 0; x < width; x++) {
    if (colDark[x] >= 2) {
      if (!inCell) {
        inCell = true;
        cellStart = x;
      }
      gap = 0;
    } else if (inCell) {
      gap++;
      if (gap >= minGap) {
        const endX = x - gap;
        if (endX - cellStart >= 6) {
          cells.push({ x0: Math.max(0, cellStart - 3), x1: Math.min(width - 1, endX + 3) });
        }
        inCell = false;
        gap = 0;
      }
    }
  }
  if (inCell && width - 1 - cellStart >= 6) {
    cells.push({ x0: Math.max(0, cellStart - 3), x1: width - 1 });
  }
  return cells;
}

function cropBandToCanvas(srcCanvas, x0, y0, x1, y1, upscaleMinH = 72) {
  const sw = Math.max(8, x1 - x0 + 1);
  const sh = Math.max(8, y1 - y0 + 1);
  const scale = sh < upscaleMinH ? Math.min(2.6, upscaleMinH / sh) : 1;
  const out = document.createElement('canvas');
  out.width = Math.round(sw * scale) + 16;
  out.height = Math.round(sh * scale) + 16;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, x0, y0, sw, sh, 8, 8, Math.round(sw * scale), Math.round(sh * scale));
  return out;
}

/**
 * Crops a photographed note to its handwriting/print region (works when corner detection fails
 * because of a second sheet, a hand, or a table in the frame). Returns a new canvas or null
 * when the frame is already tight (nothing worth cropping).
 */
export function cropToInkRegion(srcCanvas) {
  const sw = srcCanvas?.width || 0;
  const sh = srcCanvas?.height || 0;
  if (!sw || !sh || typeof document === 'undefined') return null;
  const scale = Math.min(1, 480 / Math.max(sw, sh));
  const w = Math.max(16, Math.round(sw * scale));
  const h = Math.max(16, Math.round(sh * scale));
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(srcCanvas, 0, 0, w, h);
  const d = sctx.getImageData(0, 0, w, h).data;
  small.width = 0;
  small.height = 0;

  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += gray[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum;
    }
  }
  const r = Math.max(4, Math.round(w / 40));
  const rowInk = new Float32Array(h);
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const g = gray[y * w + x];
      if (mean > 105 && g < mean * 0.78 && g < 160) {
        ink[y * w + x] = 1;
        rowInk[y]++;
      }
    }
  }

  const pickCluster = (counts, thresh, maxGap) => {
    let best = null;
    let cur = null;
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] < thresh) continue;
      if (cur && i - cur.end <= maxGap) {
        cur.end = i;
        cur.total += counts[i];
      } else {
        if (cur && (!best || cur.total > best.total)) best = cur;
        cur = { start: i, end: i, total: counts[i] };
      }
    }
    if (cur && (!best || cur.total > best.total)) best = cur;
    return best;
  };

  const rows = pickCluster(rowInk, Math.max(3, 0.03 * w), Math.round(h * 0.05));
  if (!rows || rows.total < 40) return null;
  const colInk = new Float32Array(w);
  for (let y = rows.start; y <= rows.end; y++) for (let x = 0; x < w; x++) colInk[x] += ink[y * w + x];
  const colThresh = Math.max(2, 0.02 * (rows.end - rows.start + 1));
  let cx0 = -1, cx1 = -1;
  for (let x = 0; x < w; x++) if (colInk[x] >= colThresh) { if (cx0 < 0) cx0 = x; cx1 = x; }
  if (cx0 < 0) return null;

  const padX = Math.round(w * 0.04), padY = Math.round(h * 0.03);
  const nx0 = Math.max(0, cx0 - padX) / w, nx1 = Math.min(w, cx1 + padX) / w;
  const ny0 = Math.max(0, rows.start - padY) / h, ny1 = Math.min(h, rows.end + padY) / h;
  if ((nx1 - nx0) * (ny1 - ny0) > 0.85 || (nx1 - nx0) < 0.15 || (ny1 - ny0) < 0.1) return null;

  const cw = Math.round((nx1 - nx0) * sw), ch = Math.round((ny1 - ny0) * sh);
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d').drawImage(srcCanvas, Math.round(nx0 * sw), Math.round(ny0 * sh), cw, ch, 0, 0, cw, ch);
  return out;
}

const AI_READER_URL = getApiEndpoint('/api/read-note', {
  overrideUrl: import.meta.env?.VITE_AI_PROXY_URL,
});

// Pages sent together as ONE request (the server accepts at most 4, and Vercel rejects bodies over ~4.5 MB).
const AI_PAGES_PER_REQUEST = 4;

function canvasToBase64Jpeg(canvas, longSide, quality) {
  const k = Math.min(1, longSide / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * k);
  c.height = Math.round(canvas.height * k);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  const b64 = c.toDataURL('image/jpeg', quality).split(',')[1] || '';
  c.width = 0;
  c.height = 0;
  return b64;
}

function parseFtIn(part) {
  const t = String(part || '').trim();
  if (!/['"]/.test(t)) return null; // a bare number is not a size
  const m = t.match(/^(\d+(?:\.\d+)?)\s*'?\s*(?:-?\s*(\d+(?:\.\d+)?)\s*"?)?$/);
  if (!m) return null;
  return Number(m[1]) + (m[2] ? Number(m[2]) / 12 : 0);
}

/** `9'-6" x 2'-6"` -> 23.75 (sq ft), `58'-6"` -> 58.5 (ft). null when the text is not a feet-inches size. */
export function measureToFeet(measure) {
  const s = String(measure || '').replace(/[‘’′`´]/g, "'").replace(/[“”″]/g, '"');
  const parts = s.split(/\s*[x×X*]\s*/).filter((x) => x.trim() !== '');
  if (!parts.length || parts.length > 3) return null;
  const vals = parts.map(parseFtIn);
  if (vals.some((v) => v == null)) return null;
  return Math.round(vals.reduce((a, v) => a * v, 1) * 100) / 100;
}

/** Why a quotation row should be double-checked by a person (empty array = row looks consistent). */
export function rowCheckReasons({ item, measure, qty, rateMin, rateMax, amount, pricingMode }) {
  const reasons = [];
  if (!String(item || '').trim()) reasons.push('Missing item name');
  if (pricingMode !== 'description' && (rateMin == null || rateMin === '' || !Number.isFinite(Number(rateMin))) && (amount == null || amount === '' || !Number.isFinite(Number(amount)))) reasons.push('Missing rate');
  if (qty != null && rateMin != null && amount != null) {
    const lo = Math.round(qty * rateMin);
    const hi = rateMax != null ? Math.round(qty * rateMax) : lo;
    // Contractors round amounts (13062 is written as 13000), so only clear differences are flagged.
    const tol = Math.max(100, Math.abs(amount) * 0.02);
    const ok = Math.abs(lo - amount) <= tol || (rateMax != null && amount >= lo - tol && amount <= hi + tol);
    if (!ok) reasons.push(`Written ${amount}, but ${qty} x ${rateMin}${rateMax != null ? `-${rateMax}` : ''} = ${lo}${rateMax != null ? `-${hi}` : ''}`);
  }
  const fromSize = measureToFeet(measure);
  if (fromSize != null && qty != null && Math.abs(fromSize - qty) > Math.max(0.3, fromSize * 0.03)) {
    reasons.push(`Size ${measure} = ${fromSize}, but qty is ${qty}`);
  }
  return reasons;
}

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(id); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
  });

function withTimeout(signal, ms) {
  const timeout = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : null;
  if (signal && timeout && typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);
  return signal || timeout || undefined;
}

async function callAiReaderOnce(images, signal, lastSection, translateToEnglish = true) {
  const credentials = getAnonymousAiCredentials({ createIfMissing: true });
  let resp;
  try {
    resp = await fetch(AI_READER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: withTimeout(signal, 70_000),
      body: JSON.stringify({
        images,
        mime: 'image/jpeg',
        lastSection,
        translateToEnglish,
        trialId: credentials.trialId,
        accessKey: credentials.accessKey,
      }),
    });
  } catch (err) {
    if (err?.name === 'AbortError' && signal?.aborted) throw err;
    const e = new Error(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'AI reader timed out' : 'No internet / AI server unreachable');
    e.status = 0;
    throw e;
  }
  if (!resp.ok) {
    let body = {};
    try { body = await resp.json(); } catch { /* non-JSON error page (e.g. Vercel protection) */ }
    if (resp.status === 402 && body?.accessRequired) {
      notifyProAccessRequired(body?.error || 'Free AI trial scans finished. Enter a Pro access key to continue.');
    }
    const e = new Error(body?.error || `Document reader busy (HTTP ${resp.status})`);
    e.status = resp.status;
    e.limited = resp.status === 429;
    throw e;
  }
  return resp.json();
}

/**
 * Reads one or more consecutive pages of the SAME note in a single AI request, so a continuation page
 * (no title, section heading missing) is understood in the context of the page before it.
 * Transient failures (busy server, timeout, network blip) are retried up to 3 times; the server itself already
 * rotates across providers / keys / models.
 * `rows[].pageIdx` is the 0-based position in `canvases`.
 */
async function runOptInAiTableReader(canvases, signal, lastSection = '', readerOpts = {}) {
  const list = Array.isArray(canvases) ? canvases : [canvases];
  let images = list.map((c) => canvasToBase64Jpeg(c, 1500, 0.84));
  if (images.reduce((n, x) => n + x.length, 0) > 3_800_000) images = list.map((c) => canvasToBase64Jpeg(c, 1250, 0.78));

  const maxAttempts = 2;
  let reply = null;
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts && !reply; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const r = await callAiReaderOnce(images, signal, lastSection, readerOpts.translateToEnglish !== false);
      const d = r?.data;
      const hasText = Array.isArray(d?.paragraphs) && d.paragraphs.some((x) => String(x?.text ?? x ?? '').trim());
      if (!d || (!Array.isArray(d.rows) && !hasText)) throw Object.assign(new Error('AI reader returned no table'), { status: 502 });
      reply = r;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      lastErr = err;
      // Our own hourly cap or a rejected request will not get better by retrying.
      if (err.limited || err.status === 400 || err.status === 402 || err.status === 403) break;
      if (attempt + 1 < maxAttempts) await wait(1500 * (attempt + 1), signal);
    }
  }
  if (!reply) throw lastErr || new Error('AI reader failed');

  const parsed = reply.data;
  const lastIdx = list.length - 1;
  const paragraphs = (Array.isArray(parsed.paragraphs) ? parsed.paragraphs : [])
    .map((x) => ({ pageIdx: Math.min(lastIdx, Math.max(0, (Number(x?.page) || 1) - 1)), text: String(x?.text ?? x ?? '').trim(), ...(String(x?.textEn || '').trim() ? { textEn: String(x.textEn).trim() } : {}) }))
    .filter((x) => x.text);
  // A letter (NOC, application...) is plain text. Any rows the model still invented for it are dropped.
  const isLetter = parsed.kind === 'letter' || (paragraphs.length > 0 && !(parsed.rows || []).length);
  return {
    provider: String(reply?.provider || ''),
    uncertainFields: Array.isArray(parsed?.uncertainFields) ? parsed.uncertainFields.filter(field => typeof field === 'string') : [],
    kind: isLetter ? 'letter' : 'table',
    paragraphs: isLetter ? paragraphs : [],
    header: splitInvocation({
      ...Object.fromEntries(Object.entries(parsed?.header || {}).filter(([key]) => key.startsWith('customer'))),
      ...englishFields(parsed?.header),
      invocation: parsed?.header?.invocation,
      title: parsed?.header?.title,
      subtitle: parsed?.header?.subtitle,
      date: cleanDate(normalizeIndicDigits(parsed?.header?.date || '')),
    }),
    rows: (isLetter ? [] : parsed?.rows || []).map((r, i) => {
      const splitOrig = splitItemMeasure(r.item, r.measure);
      const splitEn = splitItemMeasure(r.itemEn, splitOrig.measure);
      const measure = splitOrig.measure || splitEn.measure;
      const item = splitOrig.item;
      const cleanItemEn = measure && r.itemEn ? splitItemMeasure(r.itemEn, '').item : String(r.itemEn || '').trim();
      const rateMin = r.rateMin != null && r.rateMin !== '' && Number.isFinite(Number(r.rateMin)) ? Number(r.rateMin) : null;
      const rateMax = rangeUpper(r.rateMin, r.rateMax);
      const qty = r.qty != null && r.qty !== '' && Number.isFinite(Number(r.qty)) ? Number(r.qty) : null;
      const amount = r.amount != null && r.amount !== '' && Number.isFinite(Number(r.amount)) ? Number(r.amount) : null;
      const pricingMode = noteRowPricingMode(r, parsed.rows || []);
      const reasons = rowCheckReasons({ item, measure, qty, rateMin, rateMax, amount, pricingMode });
      return {
        pageIdx: Math.min(lastIdx, Math.max(0, (Number(r.page) || 1) - 1)),
        sr: Number(r.sr) || i + 1,
        item,
        ...(cleanItemEn ? { itemEn: cleanItemEn } : {}),
        section: String(r.section || '').trim(),
        ...(String(r.sectionEn || '').trim() ? { sectionEn: String(r.sectionEn).trim() } : {}),
        measure,
        unit: cleanUnit(r.unit),
        qty,
        rateMin,
        rateMax,
        amount,
        pricingMode,
        flag: reasons.length > 0,
        flagReason: reasons.join('; '),
      };
    }),
    sectionTotals: (Array.isArray(parsed?.sectionTotals) ? parsed.sectionTotals : [])
      .map((t) => ({ section: String(t?.section || '').trim(), total: t?.total != null && Number.isFinite(Number(t.total)) ? Number(t.total) : null }))
      .filter((t) => t.section && t.total != null),
    footer: {
      phone: normalizeIndicDigits(parsed?.footer?.phone || ''),
      grandTotal: parsed?.footer?.grandTotal != null && Number.isFinite(Number(parsed.footer.grandTotal)) ? Number(parsed.footer.grandTotal) : null,
    },
  };
}

function linesToTableAndBlocks(positionedLines, pageNum, pageWidth, pageHeight) {
  const rows = [];
  const rawLines = [];
  for (const ln of positionedLines || []) {
    const cleanText = normalizeIndicDigits(ln.text || '').replace(/\s+/g, ' ').trim();
    if (!cleanText) continue;
    rawLines.push(cleanText);

    const looksLikeItemRow =
      /^\(?\d{1,3}[\).:\-\s]/.test(cleanText) ||
      TABLE_UNITS.test(cleanText) ||
      /\d{2,6}\s*(?:TO|T0|-|–)\s*\d{2,6}/i.test(cleanText) ||
      (Array.isArray(ln.positionedCells) && ln.positionedCells.length >= 3 && /\d/.test(cleanText));

    if (
      looksLikeItemRow &&
      !/(?<![A-Za-z0-9\u0900-\u097F])(?:grand\s*total|total\s*amount|net\s*amount|कुल\s*राशि)(?![A-Za-z0-9\u0900-\u097F])/i.test(cleanText)
    ) {
      const parsed = parseQuotationRow(cleanText, rows.length + 1, ln.positionedCells, pageWidth);
      rows.push({
        ...parsed,
        id: `p${pageNum}-row-${rows.length + 1}`,
        rawText: cleanText,
        cropUrl: ln.cropUrl || '',
        pageNum,
        bbox: {
          x0: Math.max(0, Math.min(1, (ln.x0 ?? 0) / Math.max(1, pageWidth))),
          y0: Math.max(0, Math.min(1, (ln.y0 ?? 0) / Math.max(1, pageHeight))),
          x1: Math.max(0, Math.min(1, (ln.x1 ?? pageWidth) / Math.max(1, pageWidth))),
          y1: Math.max(0, Math.min(1, (ln.y1 ?? pageHeight) / Math.max(1, pageHeight))),
        },
      });
    }
  }
  const docBlocks = reconstructEditableWordBlocks(positionedLines, { pageWidth, pageHeight });
  return { rows, docBlocks, rawLines };
}

export function shouldRejectAiFallbackLocalRead({ rows = [], docBlocks = [], rawLines = [] } = {}) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const safeBlocks = Array.isArray(docBlocks) ? docBlocks : [];
  const safeLines = Array.isArray(rawLines) ? rawLines : [];

  const hasUsableTable =
    safeRows.length >= 3 &&
    safeRows.filter((r) => r?.flag).length / safeRows.length <= 0.5;
  if (hasUsableTable) return false;

  const textBlocks = safeBlocks.filter(
    (b) => b && (b.type === 'paragraph' || b.type === 'heading' || b.type === 'list_item') && String(b.text || '').trim().length > 0
  );
  const blockText = textBlocks.map((b) => String(b.text || '')).join(' ');
  const fallbackLineText = textBlocks.length === 0 ? safeLines.join(' ') : '';
  const meaningfulChars = ((blockText || fallbackLineText).match(/[A-Za-z0-9\u0900-\u097F]/g) || []).length;
  const hasReadableLetterText = safeRows.length === 0 && (textBlocks.length >= 1 || safeLines.length >= 1) && meaningfulChars >= 20;

  return !hasReadableLetterText;
}

export function appendPageExtractionResult(acc, res) {
  if (!res) return acc;
  if (res.usedAi) acc.usedAiAny = true;
  acc.allRows.push(...(res.rows || []));
  acc.allBlocks.push(...(res.docBlocks || []));
  acc.pageMetas.push({ header: res.header, footer: res.footer });
  acc.sectionTotals.push(...(res.sectionTotals || []));
  acc.uncertainFields = [...new Set([...(acc.uncertainFields || []), ...(res.uncertainFields || [])])];
  return acc;
}

function buildPositionedLinesFromPrecomputedOcr(precomputedOcr, pageNum, pageWidth, pageHeight) {
  const lines = Array.isArray(precomputedOcr?.lines) ? precomputedOcr.lines : [];
  const gapThresh = Math.max(18, pageWidth * 0.035);
  const out = [];

  for (const ln of lines) {
    const text = String(ln?.text || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const words = Array.isArray(ln?.words) ? ln.words.filter((w) => w?.text && w?.bbox) : [];
    let x0 = ln?.x0 ?? 0;
    let y0 = ln?.y0 ?? 0;
    let x1 = ln?.x1 ?? pageWidth;
    let y1 = ln?.y1 ?? 0;
    const positionedCells = [];

    if (words.length >= 2) {
      x0 = Math.min(...words.map((w) => w.bbox.x0 ?? 0));
      y0 = Math.min(...words.map((w) => w.bbox.y0 ?? 0));
      x1 = Math.max(...words.map((w) => w.bbox.x1 ?? x0));
      y1 = Math.max(...words.map((w) => w.bbox.y1 ?? y0));

      const sorted = [...words].sort((a, b) => (a.bbox.x0 ?? 0) - (b.bbox.x0 ?? 0));
      let cur = { texts: [sorted[0].text], x0: sorted[0].bbox.x0 ?? 0, x1: sorted[0].bbox.x1 ?? 0 };
      for (let i = 1; i < sorted.length; i++) {
        const w = sorted[i];
        const wx0 = w.bbox.x0 ?? 0;
        const wx1 = w.bbox.x1 ?? wx0;
        if (wx0 - cur.x1 > gapThresh) {
          positionedCells.push({ text: cur.texts.join(' '), x0: cur.x0, x1: cur.x1 });
          cur = { texts: [w.text], x0: wx0, x1: wx1 };
        } else {
          cur.texts.push(w.text);
          cur.x1 = Math.max(cur.x1, wx1);
        }
      }
      positionedCells.push({ text: cur.texts.join(' '), x0: cur.x0, x1: cur.x1 });
    }

    out.push({
      text,
      x0,
      x1,
      y0,
      y1,
      height: Math.max(12, y1 - y0),
      pageNum,
      cropUrl: ln?.cropUrl || '',
      positionedCells: positionedCells.length >= 2 ? positionedCells : null,
      cells: positionedCells.length >= 2 ? positionedCells.map((c) => c.text) : null,
    });
  }

  if (!out.length && typeof precomputedOcr?.text === 'string') {
    for (const lineText of precomputedOcr.text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
      out.push({ text: lineText, x0: 0, x1: pageWidth, y0: 0, y1: 16, height: 16, pageNum, cropUrl: '', positionedCells: null, cells: null });
    }
  }
  return out;
}

export function formatPrecomputedAiNote(aiRes, pageNum = 1, croppedPreviewUrl = '', opts = {}) {
  const perfV2 = isFlagOn('FM_PERF_V2', opts?.flags);
  const targetPage = opts?.targetPdfPage != null ? Number(opts.targetPdfPage) : null;
  const rowsAll = Array.isArray(aiRes?.rows) ? aiRes.rows : [];
  const paragraphsAll = (Array.isArray(aiRes?.paragraphs) ? aiRes.paragraphs : [])
    .map((x) => ({ pageIdx: 0, page: Number(x?.page) || 1, text: String(x?.text ?? x ?? '').trim(), ...(String(x?.textEn || '').trim() ? { textEn: String(x.textEn).trim() } : {}) }))
    .filter((x) => x.text);

  const rowsRaw = perfV2 && targetPage != null
    ? rowsAll.filter((r) => Number(r?.page || 1) === targetPage)
    : rowsAll;
  const paragraphs = perfV2 && targetPage != null
    ? paragraphsAll.filter((p) => p.page === targetPage)
    : paragraphsAll;

  const isLetter = aiRes?.kind === 'letter' || (paragraphsAll.length > 0 && !rowsAll.length);

  const rowsWithCrops = stitchSections(
    (isLetter ? [] : rowsRaw).map((r, i) => {
      const splitOrig = splitItemMeasure(r.item, r.measure);
      const splitEn = splitItemMeasure(r.itemEn, splitOrig.measure);
      const measure = splitOrig.measure || splitEn.measure;
      const item = splitOrig.item;
      const cleanItemEn = measure && r.itemEn ? splitItemMeasure(r.itemEn, '').item : String(r.itemEn || '').trim();
      const rateMin = r.rateMin != null && r.rateMin !== '' && Number.isFinite(Number(r.rateMin)) ? Number(r.rateMin) : null;
      const rateMax = rangeUpper(r.rateMin, r.rateMax);
      const qty = r.qty != null && r.qty !== '' && Number.isFinite(Number(r.qty)) ? Number(r.qty) : null;
      const amount = r.amount != null && r.amount !== '' && Number.isFinite(Number(r.amount)) ? Number(r.amount) : null;
      const pricingMode = noteRowPricingMode(r, rowsRaw);
      const reasons = rowCheckReasons({ item, measure, qty, rateMin, rateMax, amount, pricingMode });
      return {
        id: `p${pageNum}-row-${i + 1}`,
        sr: Number(r.sr) || i + 1,
        item,
        ...(cleanItemEn ? { itemEn: cleanItemEn } : {}),
        section: String(r.section || '').trim(),
        ...(String(r.sectionEn || '').trim() ? { sectionEn: String(r.sectionEn).trim() } : {}),
        measure,
        unit: cleanUnit(r.unit),
        qty,
        rateMin,
        rateMax,
        amount,
        pricingMode,
        flag: reasons.length > 0,
        flagReason: reasons.join('; '),
        pageNum,
        cropUrl: '',
        bbox: null,
      };
    })
  );

  const docBlocks = isLetter
    ? paragraphs.map((x, i) => ({ id: `p${pageNum}-ai-text-${i}`, type: 'paragraph', text: x.text, ...(x.textEn ? { textEn: x.textEn } : {}), pageNum }))
    : [{ id: `p${pageNum}-ai-table`, type: 'table', pageNum, rows: aiTableRows(rowsWithCrops, 'en') }];

  const header = splitInvocation({
    ...Object.fromEntries(Object.entries(aiRes?.header || {}).filter(([key]) => key.startsWith('customer'))),
    ...englishFields(aiRes?.header),
    invocation: aiRes?.header?.invocation,
    title: aiRes?.header?.title,
    subtitle: aiRes?.header?.subtitle,
    date: cleanDate(normalizeIndicDigits(aiRes?.header?.date || '')),
  });
  const sectionTotals = (Array.isArray(aiRes?.sectionTotals) ? aiRes.sectionTotals : [])
    .map((t) => ({ section: String(t?.section || '').trim(), total: t?.total != null && Number.isFinite(Number(t.total)) ? Number(t.total) : null }))
    .filter((t) => t.section && t.total != null);
  const footer = {
    phone: normalizeIndicDigits(aiRes?.footer?.phone || ''),
    grandTotal: aiRes?.footer?.grandTotal != null && Number.isFinite(Number(aiRes.footer.grandTotal)) ? Number(aiRes.footer.grandTotal) : null,
  };
  const totals = validateTableTotals(rowsWithCrops, footer);
  return {
    provider: String(aiRes?.provider || ''),
    uncertainFields: Array.isArray(aiRes?.uncertainFields) ? aiRes.uncertainFields.filter(field => typeof field === 'string') : [],
    kind: isLetter ? 'letter' : 'table',
    paragraphs: isLetter ? paragraphs : [],
    header,
    rows: rowsWithCrops,
    docBlocks,
    sectionTotals,
    footer,
    ...totals,
    croppedPreviewUrl,
    usedAi: true,
    aiNote: '',
    pageNum,
  };
}

/**
 * Full single-canvas pipeline (kept compatible with callers passing one canvas).
 */
export async function extractNoteOrBillTable(sourceCanvas, options = {}) {
  const { ocrLang = 'eng+hin', useAi = false, onProgress = null, signal = null, pageNum = 1, precomputedOcr = null, precomputedAi = null, aiNote: passedAiNote = '', croppedPreviewUrl: passedPreviewUrl = '', targetPdfPage = null, flags = null, translateToEnglish = true } = options;

  if (precomputedAi) {
    return formatPrecomputedAiNote(precomputedAi, pageNum, passedPreviewUrl || precomputedOcr?.cropPreviewUrl || '', { targetPdfPage, flags });
  }

  if (precomputedOcr) {
    const w = precomputedOcr.pageWidth || sourceCanvas?.width || 1000;
    const h = precomputedOcr.pageHeight || sourceCanvas?.height || 1400;
    const positionedLines = buildPositionedLinesFromPrecomputedOcr(precomputedOcr, pageNum, w, h);
    const { rows, docBlocks, rawLines } = linesToTableAndBlocks(positionedLines, pageNum, w, h);
    const meta = extractHeaderAndFooterMeta(rawLines);
    const totals = validateTableTotals(rows, meta.footer);
    if (passedAiNote && shouldRejectAiFallbackLocalRead({ rows, docBlocks, rawLines })) {
      throw new Error(`${passedAiNote} Offline reading cannot read this page, so nothing is shown. Press Re-Scan in a moment.`);
    }
    return {
      header: meta.header,
      rows,
      docBlocks,
      footer: meta.footer,
      ...totals,
      croppedPreviewUrl: passedPreviewUrl || precomputedOcr.cropPreviewUrl || '',
      usedAi: false,
      aiNote: passedAiNote || '',
      pageNum,
      rawLines,
    };
  }

  const canUseAi = Boolean(useAi);
  let aiNote = '';
  // Run fast CamScanner crop + deshadowing so previews and AI both receive crisp, shadow-free pages.
  const readWithAi = async (aiCanvas, previewUrl) => {
    onProgress?.(`Page ${pageNum}: reading with AI…`);
    try {
      const aiRes = await runOptInAiTableReader(aiCanvas, signal, '', { flags, translateToEnglish });
      const rowsWithCrops = stitchSections(aiRes.rows.map((r, i) => ({
        ...r,
        id: `p${pageNum}-row-${i + 1}`,
        pageNum,
        cropUrl: '', // the AI does not say where a row is on the page, so no photo strip is guessed
        bbox: null,
      })));
      const docBlocks = aiRes.kind === 'letter'
        ? aiRes.paragraphs.map((x, i) => ({ id: `p${pageNum}-ai-text-${i}`, type: 'paragraph', text: x.text, ...(x.textEn ? { textEn: x.textEn } : {}), pageNum }))
        : [
            {
              id: `p${pageNum}-ai-table`,
              type: 'table',
              pageNum,
              rows: aiTableRows(rowsWithCrops, 'en'),
            },
          ];
      const totals = validateTableTotals(rowsWithCrops, aiRes.footer);
      return { ...aiRes, rows: rowsWithCrops, docBlocks, ...totals, croppedPreviewUrl: previewUrl, usedAi: true, pageNum };
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      console.error('[FormMitra] Reader failed:', AI_READER_URL, err);
      aiNote = 'Automatic reading unavailable.';
      return null;
    }
  };

  if (canUseAi) {
    const camPrep = await prepareNotePageForAi(sourceCanvas, pageNum, onProgress);
    try {
      const aiFirst = await readWithAi(camPrep.canvas, camPrep.previewUrl);
      if (aiFirst) {
        return { ...aiFirst, aiNote: '' };
      }
    } finally {
      camPrep.release();
    }
  }

  onProgress?.(`Page ${pageNum}: cropping & cleaning shadows…`);
  const prep = await prepareDocumentAsync(sourceCanvas, 'document-page', {
    scanMode: 'magic-color',
    enhanceOptions: { gentleSharpen: true },
  });
  let cleanCanvas = prep.canvas || sourceCanvas;
  // Corner detection often fails on photos with a hand / second sheet / table; crop to the writing instead.
  if (!['neural-docaligner-lcnet100', 'manual'].includes(prep.detector)) {
    const inkCrop = cropToInkRegion(sourceCanvas);
    if (inkCrop) {
      if (cleanCanvas !== sourceCanvas) {
        cleanCanvas.width = 0;
        cleanCanvas.height = 0;
      }
      const enhanced = enhanceDocumentCanvas(inkCrop, 'magic-color', { gentleSharpen: true });
      cleanCanvas = enhanced?.canvas || inkCrop;
    }
  }
  const croppedPreviewUrl = cleanCanvas.toDataURL('image/jpeg', 0.88);
  const releaseCanvas = () => {
    if (cleanCanvas !== sourceCanvas) {
      cleanCanvas.width = 0;
      cleanCanvas.height = 0;
    }
  };

  const w = cleanCanvas.width;
  const h = cleanCanvas.height;
  const rgba = cleanCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;

  const bands = splitRowsByHorizontalProjection(rgba, w, h);
  const rowCrops = bands.map((b) => {
    const rc = cropBandToCanvas(cleanCanvas, 0, b.y0, w - 1, b.y1, 54);
    const url = rc.toDataURL('image/jpeg', 0.84);
    rc.width = 0;
    rc.height = 0;
    return { ...b, cropUrl: url };
  });

  onProgress?.(`Page ${pageNum}: loading local OCR…`);
  const worker = await getWarmOcrWorker(ocrLang);
  const positionedLines = [];

  try {
    for (let i = 0; i < rowCrops.length; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      onProgress?.(`Page ${pageNum}: reading row ${i + 1}/${rowCrops.length}…`);
      const band = rowCrops[i];
      const cells = splitRowCellsByXGaps(rgba, w, h, band.y0, band.y1);

      let lineText = '';
      const positionedCells = [];
      if (cells.length >= 2) {
        const parts = [];
        for (let cIdx = 0; cIdx < cells.length; cIdx++) {
          const cell = cells[cIdx];
          const isNumericRightCell = cIdx === cells.length - 1 && cell.x0 > w * 0.55;
          const cellCanvas = cropBandToCanvas(cleanCanvas, cell.x0, band.y0, cell.x1, band.y1, 68);
          await worker.setParameters({
            tessedit_char_whitelist: isNumericRightCell ? '0123456789-./ ' : '',
          });
          const res = await worker.recognize(cellCanvas);
          cellCanvas.width = 0;
          cellCanvas.height = 0;
          const cellTxt = (res?.data?.text || '').replace(/\s+/g, ' ').trim();
          if (cellTxt) {
            parts.push(cellTxt);
            positionedCells.push({ text: cellTxt, x0: cell.x0, x1: cell.x1 });
          }
        }
        await worker.setParameters({ tessedit_char_whitelist: '' });
        lineText = parts.join(' ').trim();
      } else {
        const rowCanvas = cropBandToCanvas(cleanCanvas, 0, band.y0, w - 1, band.y1, 68);
        const res = await worker.recognize(rowCanvas);
        rowCanvas.width = 0;
        rowCanvas.height = 0;
        lineText = (res?.data?.text || '').replace(/\s+/g, ' ').trim();
      }

      if (!lineText) continue;
      positionedLines.push({
        text: lineText,
        x0: cells[0]?.x0 ?? 0,
        x1: cells[cells.length - 1]?.x1 ?? w,
        y0: band.y0,
        y1: band.y1,
        height: band.y1 - band.y0,
        pageNum,
        cropUrl: band.cropUrl,
        positionedCells: positionedCells.length >= 2 ? positionedCells : null,
        cells: positionedCells.length >= 2 ? positionedCells.map((c) => c.text) : null,
      });
    }
  } catch (err) {
    releaseCanvas();
    throw err;
  } finally {
    await worker.setParameters({ tessedit_char_whitelist: '' }).catch(() => {});
  }

  const { rows, docBlocks, rawLines } = linesToTableAndBlocks(positionedLines, pageNum, w, h);
  const meta = extractHeaderAndFooterMeta(rawLines);
  const totals = validateTableTotals(rows, meta.footer);

  // The AI already had its turn. If it failed AND offline reading produced mostly garbage (typical for
  // handwriting), say so instead of silently showing wrong text.
  if (canUseAi && aiNote && shouldRejectAiFallbackLocalRead({ rows, docBlocks, rawLines })) {
    releaseCanvas();
    throw new Error(`${aiNote} Offline reading cannot read this page, so nothing is shown. Press Re-Scan in a moment.`);
  }
  releaseCanvas();

  return {
    header: meta.header,
    rows,
    docBlocks,
    footer: meta.footer,
    ...totals,
    croppedPreviewUrl,
    usedAi: false,
    aiNote,
    pageNum,
    rawLines,
  };
}

/**
 * Prepares (crops / cleans) one photo for the AI reader without running any local OCR.
 * Returns { canvas, previewUrl, release }.
 */
async function prepareNotePageForAi(sourceCanvas, pageNum, onProgress) {
  onProgress?.(`Page ${pageNum}: CamScanner crop & deshadowing…`);
  const prep = await prepareCamScannerPage(sourceCanvas, 'document-page', { maxDim: 2048 });
  const clean = prep.canvas || sourceCanvas;
  return {
    canvas: clean,
    previewUrl: clean.toDataURL('image/jpeg', 0.88),
    release: prep.release,
  };
}

/**
 * Several photos of ONE note: every page goes to the AI together (in groups of 4), so a continuation page is
 * read in the context of the page before it. Returns null when the AI is unavailable so the caller can fall
 * back to reading each page on its own.
 * Result: { pages: [{ rows, previewUrl }], header, footer, sectionTotals, provider }
 */
async function readImagePagesTogether(entries, { signal, onProgress, loadImageFn, translateToEnglish = true }) {
  const prepared = [];
  try {
    for (let i = 0; i < entries.length; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const src = await loadImageFn(entries[i].file, 2048);
      const cam = await prepareNotePageForAi(src, i + 1, onProgress);
      prepared.push({
        canvas: cam.canvas,
        previewUrl: cam.previewUrl,
        release: () => {
          cam.release();
          src.width = 0;
          src.height = 0;
        },
      });
    }
    const allRows = [];
    let header = null;
    let footer = null;
    const sectionTotals = [];
    const allParagraphs = [];
    let provider = '';
    let lastSection = '';
    for (let from = 0; from < prepared.length; from += AI_PAGES_PER_REQUEST) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const group = prepared.slice(from, from + AI_PAGES_PER_REQUEST);
      onProgress?.(`Reading pages ${from + 1}-${from + group.length} together with AI…`);
      const res = await runOptInAiTableReader(group.map((g) => g.canvas), signal, lastSection, { translateToEnglish });
      provider = res.provider || provider;
      if (!header) {
        header = { ...res.header };
      } else {
        for (const [k, v] of Object.entries(res.header || {})) {
          if (!header[k] && v) header[k] = v;
        }
      }
      if (!footer || (!footer.phone && res.footer.phone)) footer = { ...(footer || {}), ...res.footer, phone: res.footer.phone || footer?.phone || '' };
      if (res.footer.grandTotal != null) footer = { ...footer, grandTotal: res.footer.grandTotal };
      sectionTotals.push(...res.sectionTotals);
      for (const r of res.rows) allRows.push({ ...r, pageIdx: from + r.pageIdx });
      for (const x of res.paragraphs || []) allParagraphs.push({ ...x, pageIdx: from + x.pageIdx });
      const lastWithSection = [...res.rows].reverse().find((r) => r.section);
      if (lastWithSection) lastSection = lastWithSection.section;
    }
    return {
      pages: prepared.map((g) => ({ previewUrl: g.previewUrl })),
      rows: allRows,
      paragraphs: allParagraphs,
      header: header || { title: '', date: '' },
      footer: footer || { phone: '', grandTotal: null },
      sectionTotals,
      provider,
    };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    console.error('[FormMitra] multi-page AI read failed, reading pages one by one:', err);
    return null;
  } finally {
    prepared.forEach((g) => g.release());
  }
}

/**
 * Multi-file, multi-page hybrid extractor for Images + PDFs.
 * - Reuses `pdfjs-dist` digital vector text + coordinates before falling back to OCR.
 * - Tracks every page explicitly in `pageReports` (including blank/locked/unsupported/error).
 * - Returns both Excel `rows` and Word `docBlocks` + per-page preview URLs so UI shows evidence boxes.
 */
export async function extractStructuredDocumentFromFiles(fileEntries = [], options = {}) {
  const { ocrLang = 'eng+hin', useAi = false, signal = null, onProgress = null, loadImageFn = null, precomputedByEntryId = {}, translateToEnglish = true } = options;

  const pageAcc = {
    allRows: [],
    allBlocks: [],
    pageMetas: [], // one { header, footer } per page, in page order
    sectionTotals: [],
    usedAiAny: false,
  };
  const { allRows, allBlocks, pageMetas, sectionTotals } = pageAcc;
  const pageReports = [];
  const pagePreviews = {}; // pageNum (global 1..N) -> dataUrl
  let globalPage = 0;
  let batchMetaPushed = false;

  // Two or more photos are pages of one note: read them together so continuation pages keep their section.
  // Skip batching entries that already have precomputed single-pass OCR or unified AI results.
  const imageEntries = (fileEntries || []).filter(
    (e) => e?.file &&
      !precomputedByEntryId?.[e.id]?.precomputedOcr &&
      !precomputedByEntryId?.[e.id]?.precomputedAi &&
      !precomputedByEntryId?.[e.id]?.aiError &&
      !(e.isPdf || e.file.type === 'application/pdf' || /\.pdf$/i.test(e.name || '')) &&
      (e.file.type?.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(e.name || ''))
  );
  let batch = null;
  const batchIndexById = new Map();
  if (useAi && loadImageFn && imageEntries.length >= 2) {
    batch = await readImagePagesTogether(imageEntries, { signal, onProgress, loadImageFn, translateToEnglish });
    if (batch) imageEntries.forEach((e, i) => batchIndexById.set(e.id ?? e, i));
  }

  for (const entry of fileEntries || []) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!entry?.file) continue;

    const isPdf = Boolean(entry.isPdf || entry.file.type === 'application/pdf' || /\.pdf$/i.test(entry.name || ''));
    const isImage = !isPdf && (entry.file.type?.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(entry.name || ''));

    if (!isPdf && !isImage) {
      globalPage += 1;
      pageReports.push({
        fileName: entry.name || 'file',
        pageNum: globalPage,
        status: 'unsupported',
        message: 'Unsupported file format (use PNG, JPG, WebP, or PDF).',
      });
      continue;
    }

    if (isPdf) {
      try {
        onProgress?.(`Opening PDF: ${entry.name}…`);
        const { openPdfDocument, renderSinglePdfPage, extractDigitalPdfStructuredPages } = await import('./pdfRenderer.js');
        const opened = await openPdfDocument(entry.file, entry.password || '');
        if (opened.needsPassword) {
          globalPage += 1;
          pageReports.push({
            fileName: entry.name,
            pageNum: globalPage,
            status: 'locked',
            message: 'Password-protected PDF (unlock first to extract).',
          });
          continue;
        }

        const digitalPages = await extractDigitalPdfStructuredPages(opened.pdf, opened.totalPages);
        for (const dp of digitalPages) {
          if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
          globalPage += 1;
          const previewCanvas = await renderSinglePdfPage(opened.pdf, dp.pageNum, 1.5);
          pagePreviews[globalPage] = previewCanvas.toDataURL('image/jpeg', 0.84);

          if (dp.hasDigitalText) {
            previewCanvas.width = 0;
            previewCanvas.height = 0;
            const { rows, docBlocks, rawLines } = linesToTableAndBlocks(dp.lines, globalPage, dp.width, dp.height);
            allRows.push(...rows);
            allBlocks.push(...docBlocks);
            pageMetas.push(extractHeaderAndFooterMeta(rawLines));
            pageReports.push({
              fileName: entry.name,
              pageNum: globalPage,
              pdfPage: dp.pageNum,
              status: rows.length || docBlocks.length ? 'digital-pdf' : 'blank',
              message: rows.length || docBlocks.length ? 'Reused digital PDF text directly (no OCR needed).' : 'Page contained minimal text.',
            });
          } else {
            const entryPre = precomputedByEntryId?.[entry.id];
            const pagePreOcr = entryPre?.pages?.[dp.pageNum - 1] || (dp.pageNum === 1 ? entryPre?.precomputedOcr : null);
            const perfV2 = isFlagOn('FM_PERF_V2', options?.flags);
            const hasMultiPageUnified = Boolean(perfV2 && entryPre?.precomputedAi && dp.pageNum <= 4);
            const pagePreAi = (dp.pageNum === 1 || hasMultiPageUnified) ? entryPre?.precomputedAi : null;
            let res;
            if (entryPre?.aiError && dp.pageNum === 1) {
              previewCanvas.width = 0;
              previewCanvas.height = 0;
              pageReports.push({
                fileName: entry.name,
                pageNum: globalPage,
                pdfPage: dp.pageNum,
                status: 'error',
                message: entryPre.aiError,
              });
              continue;
            }
            if (pagePreAi || pagePreOcr) {
              previewCanvas.width = 0;
              previewCanvas.height = 0;
              res = await extractNoteOrBillTable(null, {
                ocrLang,
                useAi: false,
                signal,
                onProgress,
                pageNum: globalPage,
                precomputedOcr: pagePreOcr || null,
                precomputedAi: pagePreAi || null,
                aiNote: entryPre?.aiNote || '',
                targetPdfPage: perfV2 ? dp.pageNum : null,
                flags: options?.flags || null,
                croppedPreviewUrl: entryPre?.croppedPreviewUrl || pagePreviews[globalPage] || '',
              });
            } else {
              const hiCanvas = await renderSinglePdfPage(opened.pdf, dp.pageNum, 2.1);
              previewCanvas.width = 0;
              previewCanvas.height = 0;
              res = await extractNoteOrBillTable(hiCanvas, {
                ocrLang,
                useAi,
                signal,
                onProgress,
                pageNum: globalPage,
                translateToEnglish,
              });
              hiCanvas.width = 0;
              hiCanvas.height = 0;
            }
            if (res.croppedPreviewUrl) pagePreviews[globalPage] = res.croppedPreviewUrl;
            appendPageExtractionResult(pageAcc, res);
            pageReports.push({
              fileName: entry.name,
              pageNum: globalPage,
              pdfPage: dp.pageNum,
              status: res.rows?.length || res.docBlocks?.length ? 'ocr' : 'blank',
              aiProvider: res.provider || '',
              aiNote: res.aiNote || '',
              message:
                res.rows?.length || res.docBlocks?.length
                  ? 'Page ready.'
                  : 'No readable text found on this scanned page.',
            });
          }
        }
        await opened.pdf.destroy?.();
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        globalPage += 1;
        pageReports.push({
          fileName: entry.name,
          pageNum: globalPage,
          status: 'error',
          message: err?.message || 'Could not decode PDF page.',
        });
      }
      continue;
    }

    if (batch && batchIndexById.has(entry.id ?? entry)) {
      const pageIdx = batchIndexById.get(entry.id ?? entry);
      globalPage += 1;
      if (batch.pages[pageIdx]?.previewUrl) pagePreviews[globalPage] = batch.pages[pageIdx].previewUrl;
      const pageRows = batch.rows
        .filter((r) => r.pageIdx === pageIdx)
        .map(({ pageIdx: _unused, ...r }, i) => ({ ...r, id: `p${globalPage}-row-${i + 1}`, pageNum: globalPage, cropUrl: '', bbox: null }));
      allRows.push(...pageRows);
      const pageText = (batch.paragraphs || []).filter((x) => x.pageIdx === pageIdx);
      if (pageText.length) {
        pageText.forEach((x, i) => allBlocks.push({ id: `p${globalPage}-ai-text-${i}`, type: 'paragraph', text: x.text, ...(x.textEn ? { textEn: x.textEn } : {}), pageNum: globalPage }));
      } else {
        allBlocks.push({ id: `p${globalPage}-ai-table`, type: 'table', pageNum: globalPage, rows: aiTableRows(pageRows, 'en') });
      }
      if (!batchMetaPushed) {
        pageMetas.push({ header: batch.header, footer: batch.footer });
        sectionTotals.push(...batch.sectionTotals);
        pageAcc.uncertainFields = [...new Set([...(pageAcc.uncertainFields || []), ...(batch.uncertainFields || [])])];
        batchMetaPushed = true;
      }
      pageAcc.usedAiAny = true;
      pageReports.push({
        fileName: entry.name,
        pageNum: globalPage,
        status: pageRows.length || pageText.length ? 'ocr' : 'blank',
        aiProvider: batch.provider || '',
        message: pageRows.length || pageText.length ? 'Pages processed together.' : 'No rows found on this page.',
      });
      continue;
    }

    // Image file
    globalPage += 1;
    try {
      const entryPre = precomputedByEntryId?.[entry.id];
      if (entryPre?.aiError) {
        if (entryPre.croppedPreviewUrl) pagePreviews[globalPage] = entryPre.croppedPreviewUrl;
        pageReports.push({
          fileName: entry.name,
          pageNum: globalPage,
          status: 'error',
          message: entryPre.aiError,
        });
        continue;
      }
      let res;
      if (entryPre?.precomputedAi || entryPre?.precomputedOcr) {
        res = await extractNoteOrBillTable(null, {
          ocrLang,
          useAi: false,
          signal,
          onProgress,
          pageNum: globalPage,
          precomputedOcr: entryPre.precomputedOcr || null,
          precomputedAi: entryPre.precomputedAi || null,
          aiNote: entryPre.aiNote || '',
          targetPdfPage: entryPre.batchPageNum || null,
          flags: options?.flags || null,
          croppedPreviewUrl: entryPre.croppedPreviewUrl || '',
        });
      } else {
        if (!loadImageFn) throw new Error('Image loader unavailable');
        const canvas = await loadImageFn(entry.file, 2200);
        res = await extractNoteOrBillTable(canvas, {
          ocrLang,
          useAi,
          signal,
          onProgress,
          pageNum: globalPage,
          translateToEnglish,
        });
        canvas.width = 0;
        canvas.height = 0;
      }
      if (res.croppedPreviewUrl) pagePreviews[globalPage] = res.croppedPreviewUrl;
      appendPageExtractionResult(pageAcc, res);
      pageReports.push({
        fileName: entry.name,
        pageNum: globalPage,
        status: res.rows?.length || res.docBlocks?.length ? 'ocr' : 'blank',
        aiProvider: res.provider || '',
        aiNote: res.aiNote || '',
        message:
          res.rows?.length || res.docBlocks?.length
            ? 'Page ready.'
            : 'No readable text detected on image.',
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      pageReports.push({
        fileName: entry.name,
        pageNum: globalPage,
        status: 'error',
        message: err?.message || 'Failed to read image.',
      });
    }
  }

  const renumberedRows = stitchSections(allRows).map((r, i) => ({ ...r, sr: r.sr ?? i + 1 }));
  const meta = mergePageMeta(pageMetas);
  const header = pageAcc.usedAiAny && translateToEnglish !== false
    ? ensureHeaderEnglish(meta.header)
    : meta.header;
  const totals = validateTableTotals(renumberedRows, meta.footer);
  const docKind = renumberedRows.length === 0 && allBlocks.some((b) => b.type === 'paragraph') ? 'letter' : 'table';
  const out = {
    header,
    rows: renumberedRows,
    docBlocks: allBlocks,
    footer: meta.footer,
    ...totals,
    pageReports,
    pagePreviews,
    sectionTotals,
    croppedPreviewUrl: pagePreviews[1] || '',
    usedAi: pageAcc.usedAiAny,
    uncertainFields: pageAcc.uncertainFields || [],
    kind: docKind,
  };
  if (isFlagOn('FM_VALIDATOR_V2', options?.flags)) {
    out.validationV2 = validateExtractionV2({
      header: out.header,
      rows: out.rows,
      docBlocks: out.docBlocks,
      footer: out.footer,
      sectionTotals: out.sectionTotals,
      pageReports: out.pageReports,
      kind: out.kind,
    });
  }
  return out;
}
