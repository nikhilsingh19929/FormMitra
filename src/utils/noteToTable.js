/**
 * Local Note / Quotation / Bill -> Structured Table Extractor
 * Runs 100% client-side by default using pure-JS projection profiling + Tesseract.js.
 * Optional AI handwriting mode is strictly opt-in and uses a user-supplied Gemini API key.
 */

import { prepareDocumentAsync } from './docPrep.js';
import { getWarmOcrWorker } from './aadhaarOcr.js';

export const TABLE_UNITS =
  /(?<![A-Za-z0-9\u0900-\u097F])(SFT|SQ\.?\s*FT|RFT|L\/S|LS|NOS?|NAG|PCS?|KG|GM|LTR|BOX|SET|नग|फुट|मीटर)(?![A-Za-z0-9\u0900-\u097F])/i;

/**
 * Parses a single quotation / bill row line into `{ sr, item, unit, qty, rateMin, rateMax, amount, flag, flagReason }`.
 */
export function parseQuotationRow(rawText, fallbackSr = 1) {
  const t = String(rawText || '')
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

  if (rangeMatch) {
    rateMin = Number(rangeMatch[1]);
    rateMax = Number(rangeMatch[2]);
  } else {
    // Collect numeric tokens at/near end for qty, rate, amount (bills) or single rate (quotations)
    const numMatches = Array.from(body.matchAll(/\b(\d{1,7}(?:\.\d{1,2})?)\b/g)).map((m) => Number(m[1]));
    if (numMatches.length >= 3) {
      qty = numMatches[numMatches.length - 3];
      rateMin = numMatches[numMatches.length - 2];
      rateMax = rateMin;
      amount = numMatches[numMatches.length - 1];
    } else if (numMatches.length === 2) {
      qty = numMatches[0];
      rateMin = numMatches[1];
      rateMax = rateMin;
    } else if (numMatches.length === 1) {
      rateMin = numMatches[0];
      rateMax = rateMin;
    }
  }

  // Strip unit and trailing numbers/ranges to isolate the item description (preserving Unicode Hindi/Devanagari)
  let item = body;
  if (unitMatch) item = item.replace(unitMatch[0], ' ');
  if (rangeMatch) {
    item = item.replace(rangeMatch[0], ' ');
  } else {
    item = item.replace(/(?:\s+\d{1,7}(?:\.\d{1,2})?){1,3}\s*$/g, '');
  }
  item = item.replace(/[-–]+/g, ' ').replace(/\s+/g, ' ').trim();

  const reasons = [];
  if (!item || item.length < 2) reasons.push('Missing item name');
  if (rateMin == null || !Number.isFinite(rateMin)) reasons.push('Missing rate');
  if (rateMin != null && rateMax != null && rateMax < rateMin) reasons.push('Rate max < rate min');
  if (qty != null && rateMin != null && amount != null && Math.abs(qty * rateMin - amount) > 1.5) {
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
 * Validates grand total against sum of row amounts (or rateMin when amount isn't printed).
 */
export function validateTableTotals(rows = [], footer = {}) {
  const gt = footer?.grandTotal;
  if (gt == null || !Number.isFinite(Number(gt))) return { grandTotalMismatch: false, computedSum: null };

  const hasAmounts = rows.some((r) => r.amount != null && Number.isFinite(Number(r.amount)));
  const computedSum = rows.reduce((sum, r) => {
    const val = hasAmounts ? Number(r.amount || 0) : Number(r.rateMin || 0);
    return sum + (Number.isFinite(val) ? val : 0);
  }, 0);

  return {
    grandTotalMismatch: Math.abs(computedSum - Number(gt)) > 2.0,
    computedSum: Number(computedSum.toFixed(2)),
  };
}

/**
 * Extracts document header (title, date) and footer (phone, grand total) lines outside table rows.
 */
export function extractHeaderAndFooterMeta(lines = []) {
  const clean = (lines || []).map((l) => String(l || '').trim()).filter(Boolean);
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
    header: { title: title || 'Quotation / Bill', date },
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

  // Detect ruled table horizontal lines (dark spans >= 68% of width, thin <= 6px stroke)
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

  // Blank-gap horizontal projection splitting (for handwritten notes & unruled bills)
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

async function runOptInAiTableReader(cleanCanvas, userApiKey) {
  const dataUrl = cleanCanvas.toDataURL('image/jpeg', 0.90);
  const base64 = dataUrl.split(',')[1] || '';
  const prompt = [
    'Extract this handwritten or printed quotation/bill into strict JSON:',
    '{"header":{"title":"","date":""},"rows":[{"sr":1,"item":"","unit":"","qty":null,"rateMin":null,"rateMax":null,"amount":null}],"footer":{"phone":"","grandTotal":null}}',
    'Preserve Hindi/Devanagari item names in Unicode Devanagari script. Return JSON only.',
  ].join('\n');

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(userApiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: base64 } }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    }
  );
  if (!resp.ok) throw new Error(`AI request failed (${resp.status})`);
  const json = await resp.json();
  const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = JSON.parse(txt);
  return {
    header: { title: parsed?.header?.title || 'Quotation / Bill', date: parsed?.header?.date || '' },
    rows: (parsed?.rows || []).map((r, i) => ({
      sr: Number(r.sr) || i + 1,
      item: String(r.item || '').trim(),
      unit: String(r.unit || '').trim(),
      qty: r.qty != null ? Number(r.qty) : null,
      rateMin: r.rateMin != null ? Number(r.rateMin) : null,
      rateMax: r.rateMax != null ? Number(r.rateMax) : (r.rateMin != null ? Number(r.rateMin) : null),
      amount: r.amount != null ? Number(r.amount) : null,
      flag: !r.item || r.rateMin == null,
      flagReason: !r.item ? 'Missing item name' : r.rateMin == null ? 'Missing rate' : '',
    })),
    footer: {
      phone: parsed?.footer?.phone || '',
      grandTotal: parsed?.footer?.grandTotal != null ? Number(parsed.footer.grandTotal) : null,
    },
  };
}

/**
 * Full browser pipeline for Note / Quotation / Bill -> Editable Table.
 * Crops, flattens shadows, splits rows via horizontal projection, attaches each row's image crop,
 * runs local per-cell OCR (numbers whitelisted, text in hin+eng), and validates totals.
 */
export async function extractNoteOrBillTable(sourceCanvas, options = {}) {
  const { ocrLang = 'eng+hin', useAi = false, userApiKey = '', onProgress = null } = options;

  onProgress?.('Cropping & cleaning shadows…');
  const prep = await prepareDocumentAsync(sourceCanvas, 'document-page', {
    scanMode: 'magic-color',
    enhanceOptions: { gentleSharpen: true },
  });
  const cleanCanvas = prep.canvas || sourceCanvas;
  const croppedPreviewUrl = cleanCanvas.toDataURL('image/jpeg', 0.88);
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

  if (useAi && userApiKey?.trim()) {
    onProgress?.('Reading handwriting with your AI key…');
    try {
      const aiRes = await runOptInAiTableReader(cleanCanvas, userApiKey.trim());
      const rowsWithCrops = aiRes.rows.map((r, i) => ({
        ...r,
        id: `row-${i + 1}`,
        cropUrl: rowCrops[i]?.cropUrl || '',
      }));
      const totals = validateTableTotals(rowsWithCrops, aiRes.footer);
      return { ...aiRes, rows: rowsWithCrops, ...totals, croppedPreviewUrl, usedAi: true };
    } finally {
      if (cleanCanvas !== sourceCanvas) {
        cleanCanvas.width = 0;
        cleanCanvas.height = 0;
      }
    }
  }

  onProgress?.('Loading local OCR…');
  const worker = await getWarmOcrWorker(ocrLang);
  const rawLines = [];
  const parsedRows = [];

  try {
    for (let i = 0; i < rowCrops.length; i++) {
      onProgress?.(`Reading row ${i + 1}/${rowCrops.length}…`);
      const band = rowCrops[i];
      const cells = splitRowCellsByXGaps(rgba, w, h, band.y0, band.y1);

      let lineText = '';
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
          if (res?.data?.text) parts.push(res.data.text.replace(/\s+/g, ' ').trim());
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
      rawLines.push(lineText);

      // Treat rows containing serial prefix, unit, or rate numbers as table items; otherwise keep for header/footer
      const looksLikeItemRow =
        /^\(?\d{1,3}[\).:\-\s]/.test(lineText) ||
        TABLE_UNITS.test(lineText) ||
        /\d{2,6}\s*(?:TO|T0|-|–)\s*\d{2,6}/i.test(lineText);

      if (looksLikeItemRow && !/\b(?:grand\s*total|total\s*amount|कुल\s*राशि)\b/i.test(lineText)) {
        const parsed = parseQuotationRow(lineText, parsedRows.length + 1);
        parsedRows.push({
          ...parsed,
          id: `row-${parsedRows.length + 1}`,
          rawText: lineText,
          cropUrl: band.cropUrl,
        });
      }
    }
  } finally {
    await worker.setParameters({ tessedit_char_whitelist: '' }).catch(() => {});
    if (cleanCanvas !== sourceCanvas) {
      cleanCanvas.width = 0;
      cleanCanvas.height = 0;
    }
  }

  const meta = extractHeaderAndFooterMeta(rawLines);
  const totals = validateTableTotals(parsedRows, meta.footer);

  return {
    header: meta.header,
    rows: parsedRows,
    footer: meta.footer,
    ...totals,
    croppedPreviewUrl,
    usedAi: false,
  };
}
