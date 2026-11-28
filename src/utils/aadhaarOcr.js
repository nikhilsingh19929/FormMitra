import { createWorker } from 'tesseract.js';
import { proposeCardCorners, warpPerspectiveCanvas, computeTargetQuadDimensions } from './docPrep.js';

const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka',
  'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Delhi', 'New Delhi', 'Jammu and Kashmir', 'Ladakh', 'Chandigarh',
  'Puducherry', 'Dadra and Nagar Haveli', 'Daman and Diu', 'Lakshadweep',
];

// Persistent warm singleton OCR worker across repeated customer scans
let warmWorkerPromise = null;
let currentProgressCb = null;

async function getWarmWorker() {
  if (!warmWorkerPromise) {
    const isExt = typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
    const base = isExt ? chrome.runtime.getURL('tesseract/') : '/tesseract/';

    warmWorkerPromise = createWorker('eng', 1, {
      workerPath: `${base}worker.min.js`,
      corePath: `${base}tesseract-core-lstm.wasm.js`,
      workerBlobURL: false,
      logger: (m) => {
        if (m.status === 'recognizing text' && currentProgressCb) {
          currentProgressCb(Math.round((m.progress || 0) * 100));
        }
      },
    }).catch((err) => {
      warmWorkerPromise = null;
      throw err;
    });
  }
  return warmWorkerPromise;
}

/**
 * Detects the rectangular ID/document card bounds against table/floor background,
 * crops out clutter, and fine-deskews tilted smartphone photos (-6° to +6°).
 */
export function isolateAndDeskewCard(sourceCanvas) {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  if (!sw || !sh) return { canvas: sourceCanvas, previewUrl: '', wasCropped: false, skewDeg: 0 };

  // Downsample for fast structural boundary analysis (~280px wide)
  const scale = Math.min(1, 280 / sw);
  const aw = Math.max(40, Math.round(sw * scale));
  const ah = Math.max(40, Math.round(sh * scale));
  const tmp = document.createElement('canvas');
  tmp.width = aw;
  tmp.height = ah;
  const tctx = tmp.getContext('2d', { willReadFrequently: true });
  tctx.drawImage(sourceCanvas, 0, 0, aw, ah);
  const data = tctx.getImageData(0, 0, aw, ah).data;

  // Score 20x20 grid blocks for high-frequency ink/border edges + chroma saturation
  const cols = 20;
  const rows = 20;
  const bw = aw / cols;
  const bh = ah / rows;
  const blockScores = new Float32Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor(r * bh);
    const y1 = Math.min(ah - 2, Math.floor((r + 1) * bh));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor(c * bw);
      const x1 = Math.min(aw - 2, Math.floor((c + 1) * bw));
      let edgeSum = 0;
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * aw + x) * 4;
          const ir = (y * aw + x + 1) * 4;
          const id = ((y + 1) * aw + x) * 4;
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          const lumR = 0.299 * data[ir] + 0.587 * data[ir + 1] + 0.114 * data[ir + 2];
          const lumD = 0.299 * data[id] + 0.587 * data[id + 1] + 0.114 * data[id + 2];
          const gx = Math.abs(lum - lumR);
          const gy = Math.abs(lum - lumD);
          if (gx + gy > 18) edgeSum += gx + gy;
          count++;
        }
      }
      blockScores[r * cols + c] = count ? edgeSum / count : 0;
    }
  }

  // Only keep dense edge blocks above 38% of peak activity (filters smooth floors/ceilings)
  const sorted = Array.from(blockScores).sort((a, b) => a - b);
  const peak = sorted[Math.floor(sorted.length * 0.92)] || 1;
  const thresh = Math.max(4.5, peak * 0.28);

  let minC = cols, maxC = -1, minR = rows, maxR = -1;
  let activeBlocks = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (blockScores[r * cols + c] >= thresh) {
        activeBlocks++;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
      }
    }
  }

  let cropX = 0, cropY = 0, cropW = sw, cropH = sh;
  let wasCropped = false;

  if (activeBlocks >= 8) {
    const padC = 1;
    const padR = 1;
    const c0 = Math.max(0, minC - padC);
    let c1 = Math.min(cols, maxC + 1 + padC + 1); // Extra 1-col right buffer protects against hologram glare clip
    const r0 = Math.max(0, minR - padR);
    const r1 = Math.min(rows, maxR + 1 + padR);

    // Ensure aspect covers landscape card width extending rightward from left card edge (without pulling in left clutter)
    const bandH = ((r1 - r0) / rows) * sh;
    const minCardCols = Math.ceil((Math.min(sw, bandH * 1.62) / sw) * cols);
    if (c1 - c0 < minCardCols) {
      c1 = Math.min(cols, c0 + minCardCols);
    }

    const areaFrac = ((c1 - c0) * (r1 - r0)) / (cols * rows);
    if (areaFrac >= 0.14 && areaFrac <= 0.88) {
      cropX = Math.round((c0 / cols) * sw);
      cropY = Math.round((r0 / rows) * sh);
      cropW = Math.round(((c1 - c0) / cols) * sw);
      cropH = Math.round(((r1 - r0) / rows) * sh);
      wasCropped = true;
    }
  }

  const cropped = document.createElement('canvas');
  cropped.width = cropW;
  cropped.height = cropH;
  const cctx = cropped.getContext('2d', { willReadFrequently: true });
  cctx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  // Fine deskew check (-6° to +6° in 1.5° increments) using row-projection sharpness
  const dw = Math.min(200, cropW);
  const dh = Math.max(40, Math.round((cropH / cropW) * dw));
  const dCanvas = document.createElement('canvas');
  dCanvas.width = dw;
  dCanvas.height = dh;
  const dctx = dCanvas.getContext('2d', { willReadFrequently: true });

  let bestAngle = 0;
  let bestScore = -1;
  for (let deg = -6; deg <= 6; deg += 1.5) {
    dctx.fillStyle = '#FFFFFF';
    dctx.fillRect(0, 0, dw, dh);
    dctx.save();
    dctx.translate(dw / 2, dh / 2);
    dctx.rotate((deg * Math.PI) / 180);
    dctx.drawImage(cropped, -dw / 2, -dh / 2, dw, dh);
    dctx.restore();

    const pData = dctx.getImageData(0, 0, dw, dh).data;
    let score = 0;
    let prevMean = 0;
    for (let y = 0; y < dh; y += 2) {
      let rowSum = 0;
      for (let x = 0; x < dw; x += 2) {
        const idx = (y * dw + x) * 4;
        rowSum += 0.299 * pData[idx] + 0.587 * pData[idx + 1] + 0.114 * pData[idx + 2];
      }
      const mean = rowSum / (dw / 2);
      if (y > 0) {
        const diff = mean - prevMean;
        score += diff * diff;
      }
      prevMean = mean;
    }
    if (score > bestScore) {
      bestScore = score;
      bestAngle = deg;
    }
  }

  let finalCanvas = cropped;
  if (Math.abs(bestAngle) >= 1.5) {
    const rot = document.createElement('canvas');
    rot.width = cropW;
    rot.height = cropH;
    const rctx = rot.getContext('2d');
    rctx.fillStyle = '#FFFFFF';
    rctx.fillRect(0, 0, cropW, cropH);
    rctx.translate(cropW / 2, cropH / 2);
    rctx.rotate((bestAngle * Math.PI) / 180);
    rctx.drawImage(cropped, -cropW / 2, -cropH / 2);
    cropped.width = 0;
    cropped.height = 0;
    finalCanvas = rot;
  }

  // Generate compact preview thumbnail URL for side-by-side operator verification
  const pScale = Math.min(1, 640 / finalCanvas.width);
  const pCanvas = document.createElement('canvas');
  pCanvas.width = Math.round(finalCanvas.width * pScale);
  pCanvas.height = Math.round(finalCanvas.height * pScale);
  pCanvas.getContext('2d').drawImage(finalCanvas, 0, 0, pCanvas.width, pCanvas.height);
  const previewUrl = pCanvas.toDataURL('image/jpeg', 0.78);
  pCanvas.width = 0;
  pCanvas.height = 0;
  tmp.width = 0;
  dCanvas.width = 0;

  return { canvas: finalCanvas, previewUrl, wasCropped, skewDeg: bestAngle };
}

/**
 * Local grid illumination + contrast normalization so laminate reflections & gradients
 * don't crush ink on adjacent parts of the card.
 */
export function preprocessForXeroxOcr(sourceCanvas) {
  const minWidth = 1500;
  const maxWidth = 2400;
  const rawScale = sourceCanvas.width < minWidth ? minWidth / sourceCanvas.width : 1;
  const cappedW = Math.min(maxWidth, Math.round(sourceCanvas.width * rawScale));
  const scale = cappedW / sourceCanvas.width;

  const out = document.createElement('canvas');
  out.width = cappedW;
  out.height = Math.round(sourceCanvas.height * scale);
  const ctx = out.getContext('2d', { willReadFrequently: true });

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, out.width, out.height);

  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;
  const w = out.width;
  const h = out.height;

  // Compute local 8x6 background/ink percentiles so glare patches stay isolated
  const gx = 8;
  const gy = 6;
  const cellW = w / gx;
  const cellH = h / gy;
  const localBlack = new Float32Array(gx * gy);
  const localWhite = new Float32Array(gx * gy);

  for (let cy = 0; cy < gy; cy++) {
    const y0 = Math.floor(cy * cellH);
    const y1 = Math.min(h, Math.floor((cy + 1) * cellH));
    for (let cx = 0; cx < gx; cx++) {
      const x0 = Math.floor(cx * cellW);
      const x1 = Math.min(w, Math.floor((cx + 1) * cellW));
      const samples = [];
      for (let y = y0; y < y1; y += 4) {
        for (let x = x0; x < x1; x += 4) {
          const i = (y * w + x) * 4;
          samples.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        }
      }
      samples.sort((a, b) => a - b);
      const idx = cy * gx + cx;
      localBlack[idx] = samples[Math.floor(samples.length * 0.05)] ?? 35;
      localWhite[idx] = samples[Math.floor(samples.length * 0.78)] ?? 205;
    }
  }

  for (let y = 0; y < h; y++) {
    const fy = Math.min(gy - 1.001, Math.max(0, (y / cellH) - 0.5));
    const iy0 = Math.floor(fy);
    const iy1 = Math.min(gy - 1, iy0 + 1);
    const ty = fy - iy0;

    for (let x = 0; x < w; x++) {
      const fx = Math.min(gx - 1.001, Math.max(0, (x / cellW) - 0.5));
      const ix0 = Math.floor(fx);
      const ix1 = Math.min(gx - 1, ix0 + 1);
      const tx = fx - ix0;

      const b00 = localBlack[iy0 * gx + ix0], b10 = localBlack[iy0 * gx + ix1];
      const b01 = localBlack[iy1 * gx + ix0], b11 = localBlack[iy1 * gx + ix1];
      const blackPt = (b00 * (1 - tx) + b10 * tx) * (1 - ty) + (b01 * (1 - tx) + b11 * tx) * ty;

      const w00 = localWhite[iy0 * gx + ix0], w10 = localWhite[iy0 * gx + ix1];
      const w01 = localWhite[iy1 * gx + ix0], w11 = localWhite[iy1 * gx + ix1];
      const whitePt = (w00 * (1 - tx) + w10 * tx) * (1 - ty) + (w01 * (1 - tx) + w11 * tx) * ty;

      const range = Math.max(45, whitePt - blackPt);
      const i = (y * w + x) * 4;
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let norm = ((lum - blackPt) / range) * 255;
      if (norm > 215) norm = 255;
      if (norm < 0) norm = 0;
      d[i] = d[i + 1] = d[i + 2] = norm;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

const LETTER_TO_DIGIT = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6' };
const DIGIT_TO_LETTER = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 6: 'G', 8: 'B' };

function normalizePanToken(raw) {
  const token = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (token.length !== 10) return '';
  let fixed = '';
  for (let i = 0; i < 10; i++) {
    const ch = token[i];
    if (i < 5 || i === 9) {
      fixed += /[A-Z]/.test(ch) ? ch : (DIGIT_TO_LETTER[ch] || '');
    } else {
      fixed += /\d/.test(ch) ? ch : (LETTER_TO_DIGIT[ch] || '');
    }
  }
  return /^[A-Z]{5}\d{4}[A-Z]$/.test(fixed) ? fixed : '';
}

function tryRepair11CharPan(raw) {
  const token = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (token.length !== 11) return '';
  // Try dropping a doubled/border-noise char (start i=0, doubled end-1 i=9, or end i=10, e.g. BOCPS71378B -> BOCPS7137B)
  for (const dropIdx of [9, 10, 0]) {
    const cand10 = token.slice(0, dropIdx) + token.slice(dropIdx + 1);
    const norm = normalizePanToken(cand10);
    if (norm) return norm;
  }
  return '';
}

function icaoCharValue(ch) {
  if (ch === '<') return 0;
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48;
  if (ch >= 'A' && ch <= 'Z') return ch.charCodeAt(0) - 55;
  return 0;
}

export function verifyIcaoCheckDigit(field, expectedDigitChar) {
  if (!/^\d$/.test(expectedDigitChar || '')) return false;
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < field.length; i++) {
    sum += icaoCharValue(field[i]) * weights[i % 3];
  }
  return String(sum % 10) === expectedDigitChar;
}

function parseMrzYYMMDD(yymmdd, isExpiry = false) {
  if (!/^\d{6}$/.test(yymmdd || '')) return '';
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const currentYY = new Date().getFullYear() % 100;
  let yyyy;
  if (isExpiry) {
    yyyy = yy >= 70 ? 1900 + yy : 2000 + yy;
  } else {
    yyyy = yy <= currentYY ? 2000 + yy : 1900 + yy;
  }
  return `${dd}-${mm}-${yyyy}`;
}

function normalizeMrzChars(line) {
  return line.toUpperCase().replace(/[^A-Z0-9<]/g, '');
}

function cleanLeadingBorderArtifact(s) {
  return (s || '').replace(/^(?:[a-z\]\|\[\(\)\.\-]{1,2}\s+)+(?=[A-Z])/g, '').trim();
}

function cleanTrailingNoiseToken(nameStr) {
  const s = cleanLeadingBorderArtifact(nameStr);
  if (!s) return '';
  // Remove stray 1-char vertical/hologram border noise at end after a >=3-letter surname (e.g. "SINGH I" -> "SINGH")
  const m = s.match(/^(.*\b[A-Za-z]{3,})\s+([IlJ1|\/])$/);
  if (m) return m[1].trim();
  return s;
}

function matchIndianStateFuzzy(text) {
  const norm = (text || '').toLowerCase();
  for (const st of INDIAN_STATES) {
    if (new RegExp(`\\b${st.toLowerCase()}\\b`, 'i').test(norm)) return st;
  }
  const fuzzyAliases = [
    [/maharas[ht][a-z]{1,4}/i, 'Maharashtra'],
    [/karnatak[a-z]?/i, 'Karnataka'],
    [/guj[au]rat/i, 'Gujarat'],
    [/tel[ae]ngan[a-z]?/i, 'Telangana'],
    [/utter\s*pradesh|uttar\s*prad[a-z]+/i, 'Uttar Pradesh'],
    [/madhya\s*prad[a-z]+/i, 'Madhya Pradesh'],
    [/west\s*beng[a-z]+/i, 'West Bengal'],
    [/tamil\s*nad[a-z]?/i, 'Tamil Nadu'],
    [/rajasth[a-z]+/i, 'Rajasthan'],
    [/jharkh[a-z]+/i, 'Jharkhand'],
    [/chhattisg[a-z]+/i, 'Chhattisgarh'],
  ];
  for (const [re, canonical] of fuzzyAliases) {
    if (re.test(norm)) return canonical;
  }
  return '';
}

function isReadableAddressLine(line, lineConf = null) {
  const s = (line || '').trim();
  if (s.length < 4) return false;
  if (lineConf !== null && lineConf < 28) return false;
  const words = s.split(/\s+/).filter(Boolean);
  // Reject QR-checkerboard lines dominated by 1-2 char random uppercase/lowercase noise ("o Bt x 59 be Sg FEE 3", "Nt TE Mit i To PT")
  const shortNoise = words.filter((w) => w.length <= 2 && !/^(PO|NO|AT|RD|ST)$/i.test(w)).length;
  if (words.length >= 4 && shortNoise / words.length >= 0.55) return false;
  const allUpperShort = words.filter((w) => /^[A-Z]{2,5}$/.test(w) && !/^(PO|DIST|VID|PIN|ROAD|MARG|EAST|WEST|NAGAR|PADA|COLONY)$/i.test(w)).length;
  if (words.length >= 3 && allUpperShort >= 3 && lineConf !== null && lineConf < 55) return false;
  return true;
}

function sanitizeAddressLineWithWords(lineText, ocrLines, pincode) {
  const cleanText = lineText
    .replace(/^address\s*[:\-]?\s*/i, '')
    .replace(/(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g, '')
    .trim();

  // Match corresponding OCR line to drop right-half QR column words (bbox.x0 > 0.56 * imgWidth) or ultra-low-conf QR noise
  const normLine = lineText.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const matchedOcr = (ocrLines || []).find((ln) => {
    const nt = (ln.text || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    return nt && (nt === normLine || (normLine.length >= 8 && nt.includes(normLine.slice(0, 12))));
  });

  let working = cleanText;
  if (matchedOcr && Array.isArray(matchedOcr.words) && matchedOcr.words.length && matchedOcr.imgWidth) {
    const qrSplitX = matchedOcr.imgWidth * 0.57;
    const keptWords = [];
    for (const w of matchedOcr.words) {
      const wt = (w.text || '').trim();
      if (!wt) continue;
      if (/^address[:\-]?$/i.test(wt) || /^[a-z\]\|]{1,2}$/.test(wt) && keptWords.length === 0) continue;
      // Drop words sitting cleanly inside the right QR box with weak confidence
      if (w.bbox && w.bbox.x0 > qrSplitX && (w.confidence < 62 || /^[A-Za-z]{1,4}$/.test(wt))) {
        continue;
      }
      if (w.confidence < 32 && keptWords.length > 0) continue;
      keptWords.push(wt);
      if (pincode && wt.includes(pincode)) break;
    }
    if (keptWords.length >= 2) {
      working = keptWords.join(' ');
    }
  }

  // Trim anything trailing after a valid 6-digit pincode (removes QR dots on the same bottom line!)
  if (pincode && working.includes(pincode)) {
    const idx = working.indexOf(pincode);
    working = working.slice(0, idx + pincode.length);
  }
  return cleanLeadingBorderArtifact(working)
    .replace(/^address\s*[:\-]?\s*/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function findLineConfidence(value, ocrLines) {
  if (!value || !Array.isArray(ocrLines) || !ocrLines.length) return null;
  const normVal = value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!normVal) return null;
  let best = null;
  for (const ln of ocrLines) {
    const normLn = (ln.text || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!normLn) continue;
    if (normLn.includes(normVal) || (normVal.length >= 6 && normVal.includes(normLn))) {
      let effConf = typeof ln.confidence === 'number' ? ln.confidence : 0;
      if (Array.isArray(ln.words) && ln.words.length) {
        const valWords = value.toUpperCase().split(/\s+/).filter((w) => w.length >= 2);
        let minWordConf = Infinity;
        for (const wObj of ln.words) {
          const wt = (wObj.text || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
          if (wt.length >= 2 && (valWords.some((vw) => vw.includes(wt) || wt.includes(vw)))) {
            if (typeof wObj.confidence === 'number') {
              minWordConf = Math.min(minWordConf, wObj.confidence);
            }
          }
        }
        if (minWordConf !== Infinity && minWordConf < 65) {
          effConf = Math.min(effConf, minWordConf);
        }
      }
      best = best == null ? effConf : Math.max(best, effConf);
    }
  }
  return best;
}

export function looksLikeGibberishName(name) {
  const s = (name || '').trim();
  if (!s) return false;
  if (/\d/.test(s)) return true;
  const onlyLetters = s.replace(/[^A-Za-z]/g, '');
  if (onlyLetters.length < 3) return true;

  // Reject severe repeated-character texture hallucination like "EE EE EEEEEIEIRE"
  const counts = {};
  for (const ch of onlyLetters.toUpperCase()) {
    counts[ch] = (counts[ch] || 0) + 1;
  }
  const maxFreq = Math.max(...Object.values(counts));
  if (onlyLetters.length >= 6 && maxFreq / onlyLetters.length > 0.44) return true;

  const words = s.split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  let shortNoiseTokens = 0;
  let allLowerTokens = 0;
  for (const w of words) {
    const letters = w.replace(/[^A-Za-z]/g, '');
    if (!letters) return true;
    if (letters.length <= 2 && /^[a-z]{1,2}$/.test(letters)) shortNoiseTokens++;
    if (letters === letters.toLowerCase()) allLowerTokens++;
    if (/[bcdfghjklmnpqrstvwxyz]{5,}/i.test(letters)) return true;
  }
  if (shortNoiseTokens >= 1 || allLowerTokens >= 1) return true;
  const mixedTokens = words.filter((w) => /[A-Z].*[a-z].*[A-Z]/.test(w));
  if (mixedTokens.length > 0) return true;
  return false;
}

function isValidDateStr(d) {
  const m = (d || '').match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!m) return false;
  const dd = Number(m[1]), mm = Number(m[2]), yyyy = Number(m[3]);
  return dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12 && yyyy >= 1910 && yyyy <= 2050;
}

function buildFieldStatuses(res, ocrLines, flags = {}) {
  const st = {};
  const isVerifiedChecksum = res.sourceType === 'qr' || (res.docType === 'passport' && res.mrzVerified);

  // Honest review rule: Raw camera/Xerox OCR NEVER marks human names/dates/addresses green ✓ automatically!
  // Only QR digital signature, verified Passport MRZ checksums, or explicit user confirmation turn green ✓.
  const markOcrTextField = (key, val) => {
    const v = (val || '').trim();
    if (!v) st[key] = 'missing';
    else st[key] = isVerifiedChecksum && !looksLikeGibberishName(v) ? 'verified' : 'check';
  };

  markOcrTextField('name', res.name);
  if ('fatherName' in res) markOcrTextField('fatherName', res.fatherName);
  if ('motherName' in res) markOcrTextField('motherName', res.motherName);
  if ('careOf' in res) markOcrTextField('careOf', res.careOf);

  if (!res.dob) st.dob = 'missing';
  else st.dob = isVerifiedChecksum && isValidDateStr(res.dob) ? 'verified' : 'check';

  if (res.docType === 'pan') {
    if (!res.panNumber) st.panNumber = 'missing';
    else {
      const pConf = findLineConfidence(res.panNumber, ocrLines);
      st.panNumber =
        /^[A-Z]{5}\d{4}[A-Z]$/.test(res.panNumber) && !flags.panNormalized && pConf !== null && pConf >= 85
          ? 'verified'
          : 'check';
    }
  } else if (res.docType === 'passport') {
    st.passportNumber = !res.passportNumber ? 'missing' : res.mrzVerified ? 'verified' : 'check';
    st.passportExpiry = !res.passportExpiry ? 'missing' : res.mrzVerified ? 'verified' : 'check';
    st.gender = !res.gender ? 'missing' : res.mrzVerified ? 'verified' : 'check';
    st.nationality = !res.nationality ? 'missing' : res.mrzVerified ? 'verified' : 'check';
  } else if (res.docType === 'aadhaar') {
    st.gender = !res.gender ? 'missing' : isVerifiedChecksum ? 'verified' : 'check';
    st.pincode = !res.pincode ? 'missing' : isVerifiedChecksum ? 'verified' : 'check';
    st.fullAddress = !res.fullAddress ? 'missing' : isVerifiedChecksum ? 'verified' : 'check';
    st.district = !res.district ? 'missing' : isVerifiedChecksum ? 'verified' : 'check';
    st.state = !res.state ? 'missing' : isVerifiedChecksum ? 'verified' : 'check';
  }
  return st;
}

function parsePanCardText(lines, joined, ocrLines = []) {
  let panNumber = '';
  let panNormalized = false;
  const exactPan = joined.match(/\b([A-Z]{5}\d{4}[A-Z])\b/);
  if (exactPan) {
    panNumber = exactPan[1];
  } else {
    // Handle space-split OCR like "BOCPS 7137B" or single-char O/0/B/8 confusion
    const spacedPan = joined.match(/\b([A-Z]{4,5})\s+(\d{3,4}[A-Z]?)\b/);
    if (spacedPan) {
      const cand = normalizePanToken(spacedPan[1] + spacedPan[2]);
      if (cand) {
        panNumber = cand;
        panNormalized = true;
      }
    }
  }
  if (!panNumber) {
    for (const l of lines) {
      const toks = l.split(/\s+/);
      for (let k = 0; k < toks.length; k++) {
        const cand = normalizePanToken(toks[k]) || tryRepair11CharPan(toks[k]);
        if (cand) {
          panNumber = cand;
          panNormalized = true;
          break;
        }
        if (k + 1 < toks.length && /\d{2}/.test(toks[k + 1])) {
          const pair = normalizePanToken(toks[k] + toks[k + 1]);
          if (pair) {
            panNumber = pair;
            panNormalized = true;
            break;
          }
        }
      }
      if (panNumber) break;
    }
  }

  let dob = '';
  let dobLineIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/\b(\d{2}[\/\-\.]\d{2}[\/\-\.]\d{4})\b/);
    if (m) {
      dob = m[1].replace(/[\.\-\/]/g, '-');
      dobLineIdx = i;
      break;
    }
  }

  let name = '';
  let fatherName = '';

  const nameLabelIdx = lines.findIndex((l) => /^(?:name|holder\s*name)\b/i.test(l) && !/father|account|mother/i.test(l));
  const fatherLabelIdx = lines.findIndex((l) => /father'?s?\s*name/i.test(l));

  if (nameLabelIdx !== -1 && lines[nameLabelIdx + 1]) {
    name = lines[nameLabelIdx + 1].replace(/[^A-Za-z\s\.]/g, '').trim();
  }
  if (fatherLabelIdx !== -1 && lines[fatherLabelIdx + 1]) {
    fatherName = lines[fatherLabelIdx + 1].replace(/[^A-Za-z\s\.]/g, '').trim();
  }

  const panNoise = /(income\s*tax|department|govt|government|india|permanent|account|number|signature|date\s*of\s*birth|dob|father|e-?pan|card|bharat|sarkar|aykar)/i;
  let nameIsFallback = false;
  if (!name || !fatherName) {
    const searchEnd = dobLineIdx > 0 ? dobLineIdx : lines.length;
    const candidates = [];
    for (let i = 0; i < searchEnd; i++) {
      const cleaned = lines[i].replace(/[^A-Za-z\s\.]/g, '').replace(/\s+/g, ' ').trim();
      if (
        cleaned.length >= 3 &&
        /[A-Za-z]{2,}/.test(cleaned) &&
        !panNoise.test(cleaned) &&
        cleaned !== panNumber
      ) {
        candidates.push(cleaned);
      }
    }
    if (candidates.length >= 2) {
      if (!name) name = cleanTrailingNoiseToken(candidates[candidates.length - 2]);
      if (!fatherName) fatherName = cleanTrailingNoiseToken(candidates[candidates.length - 1]);
    } else if (candidates.length === 1 && !name) {
      name = cleanTrailingNoiseToken(candidates[0]);
      nameIsFallback = dobLineIdx === -1;
    }
  }
  name = cleanTrailingNoiseToken(name);
  fatherName = cleanTrailingNoiseToken(fatherName);

  const out = {
    docType: 'pan',
    format: 'PAN Card (Offline OCR)',
    sourceType: 'ocr',
    panNumber,
    aadhaarNumber: '',
    aadhaarLast4: '',
    passportNumber: '',
    name,
    fatherName,
    careOf: fatherName,
    careOfRaw: fatherName ? 'Father' : '',
    dob,
    gender: '',
    district: '',
    state: '',
    pincode: '',
    fullAddress: '',
    rawOcrText: joined,
    ocrLines,
  };
  out.fieldStatus = buildFieldStatuses(out, ocrLines, { panNormalized, nameIsFallback });
  return out;
}

function parsePassportText(lines, joined) {
  const compactLines = lines.map(normalizeMrzChars);
  let mrz1 = '';
  let mrz2 = '';

  const mrz1Idx = compactLines.findIndex((l) => /^P<[A-Z]{3}/.test(l) && l.length >= 24);
  if (mrz1Idx !== -1) {
    mrz1 = compactLines[mrz1Idx];
    for (let j = mrz1Idx + 1; j < Math.min(compactLines.length, mrz1Idx + 3); j++) {
      if (compactLines[j].length >= 24 && /\d/.test(compactLines[j])) {
        mrz2 = compactLines[j];
        break;
      }
    }
  } else {
    // Fallback: locate line 2 pattern starting with passport chars + digits + country code
    for (let i = 0; i < compactLines.length; i++) {
      if (/^[A-Z0-9<]{9}\d[A-Z]{3}\d{6}\d[MFX<]\d{6}\d/.test(compactLines[i])) {
        mrz2 = compactLines[i];
        if (i > 0 && compactLines[i - 1].includes('<<')) mrz1 = compactLines[i - 1];
        break;
      }
    }
  }

  let surname = '';
  let givenName = '';
  let name = '';
  let nationality = '';
  if (mrz1) {
    nationality = mrz1.slice(2, 5).replace(/</g, '');
    const namesRaw = mrz1.slice(5);
    const [surPart = '', givenPart = ''] = namesRaw.split('<<');
    surname = surPart.replace(/</g, ' ').replace(/\s+/g, ' ').trim();
    givenName = givenPart.replace(/</g, ' ').replace(/\s+/g, ' ').trim();
    name = [givenName, surname].filter(Boolean).join(' ').trim();
  }

  let passportNumber = '';
  let dob = '';
  let gender = '';
  let passportExpiry = '';
  let mrzVerified = false;

  if (mrz2.length >= 28) {
    const rawPass = mrz2.slice(0, 9);
    const passCheck = mrz2[9];
    passportNumber = rawPass.replace(/</g, '').trim();
    const mrzNat = mrz2.slice(10, 13).replace(/</g, '');
    if (mrzNat) nationality = mrzNat;
    const rawDob = mrz2.slice(13, 19);
    const dobCheck = mrz2[19];
    const sexCh = mrz2[20];
    const rawExp = mrz2.slice(21, 27);
    const expCheck = mrz2[27];

    dob = parseMrzYYMMDD(rawDob, false);
    passportExpiry = parseMrzYYMMDD(rawExp, true);
    gender = sexCh === 'M' ? 'Male' : sexCh === 'F' ? 'Female' : sexCh === 'X' ? 'Transgender' : '';

    mrzVerified =
      verifyIcaoCheckDigit(rawPass, passCheck) &&
      verifyIcaoCheckDigit(rawDob, dobCheck) &&
      verifyIcaoCheckDigit(rawExp, expCheck);
  }

  // Fallback visual fields if MRZ was partially cropped or back page is also included
  if (!passportNumber) {
    const pMatch = joined.match(/\b([A-Z]\d{7})\b/);
    if (pMatch) passportNumber = pMatch[1];
  }
  if (!dob) {
    const dm = joined.match(/\b(\d{2}[\/\-\.]\d{2}[\/\-\.]\d{4})\b/);
    if (dm) dob = dm[1].replace(/[\.\-\/]/g, '-');
  }

  let fatherName = '';
  let motherName = '';
  let spouseName = '';
  const extractNextField = (labelRe) => {
    const idx = lines.findIndex((l) => labelRe.test(l));
    if (idx === -1) return '';
    const sameLine = lines[idx].replace(labelRe, '').replace(/^[:\-\s]+/, '').trim();
    if (sameLine.length >= 3 && !/father|mother|spouse|legal\s*guardian/i.test(sameLine)) {
      return sameLine;
    }
    if (lines[idx + 1] && lines[idx + 1].length >= 3) {
      return lines[idx + 1].replace(/[^A-Za-z\s\.]/g, '').trim();
    }
    return '';
  };
  fatherName = extractNextField(/name\s*of\s*father(?:\/legal\s*guardian)?/i);
  motherName = extractNextField(/name\s*of\s*mother/i);
  spouseName = extractNextField(/name\s*of\s*spouse/i);

  let pincode = '';
  const pinM = joined.match(/\b([1-8]\d{5})\b/);
  if (pinM) pincode = pinM[1];

  let fullAddress = '';
  const addrIdx = lines.findIndex((l) => /^address\b/i.test(l));
  if (addrIdx !== -1) {
    const addrParts = [];
    for (let i = addrIdx + 1; i < Math.min(lines.length, addrIdx + 6); i++) {
      if (/file\s*no|old\s*passport|date\s*of\s*issue/i.test(lines[i])) break;
      addrParts.push(lines[i]);
      if (pincode && lines[i].includes(pincode)) break;
    }
    fullAddress = addrParts.join(', ').trim();
  }

  let state = '';
  for (const st of INDIAN_STATES) {
    if (new RegExp(`\\b${st}\\b`, 'i').test(joined)) {
      state = st;
      break;
    }
  }

  const out = {
    docType: 'passport',
    format: mrzVerified ? 'Passport MRZ (Verified ✓)' : 'Passport (Offline OCR)',
    sourceType: 'ocr',
    passportNumber,
    passportExpiry,
    mrzVerified,
    nationality: nationality || 'IND',
    surname,
    givenName,
    name,
    fatherName,
    motherName,
    spouseName,
    careOf: fatherName || spouseName,
    careOfRaw: spouseName && !fatherName ? 'W/O' : 'Father',
    dob,
    gender,
    aadhaarNumber: '',
    aadhaarLast4: '',
    panNumber: '',
    pincode,
    state,
    district: '',
    fullAddress,
    rawOcrText: joined,
    ocrLines: [],
  };
  out.fieldStatus = buildFieldStatuses(out, []);
  return out;
}

export function parseAadhaarOcrText(rawText, options = {}) {
  const { ocrLines = [], forceDocType = null, cropPreviewUrl = '', srcCardWidth = 0, addressStripText = '', addressStripLines = [] } = options;

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  const joined = lines.join('\n');
  const compactUpper = lines.map(normalizeMrzChars);

  const validConfs = (ocrLines || []).map((l) => l.confidence).filter((c) => typeof c === 'number' && c > 5);
  const avgConfidence = validConfs.length
    ? Math.round(validConfs.reduce((a, b) => a + b, 0) / validConfs.length)
    : null;
  const lowQualityWarning =
    (srcCardWidth > 0 && srcCardWidth < 680) || (avgConfidence !== null && avgConfidence < 55);

  const attachMeta = (res) => ({
    ...res,
    ocrLines,
    cropPreviewUrl: cropPreviewUrl || res.cropPreviewUrl || '',
    srcCardWidth: srcCardWidth || res.srcCardWidth || 0,
    avgConfidence: avgConfidence ?? res.avgConfidence ?? null,
    lowQualityWarning: Boolean(res.lowQualityWarning || lowQualityWarning),
    fieldStatus: res.fieldStatus || buildFieldStatuses(res, ocrLines),
  });

  if (forceDocType === 'passport') return attachMeta(parsePassportText(lines, joined));
  if (forceDocType === 'pan') return attachMeta(parsePanCardText(lines, joined, ocrLines));

  // 1. Passport Detection (ICAO MRZ or Indian Passport header)
  const hasMrz = compactUpper.some((l) => /^P<[A-Z]{3}/.test(l) && l.length >= 24) ||
    compactUpper.some((l) => /^[A-Z0-9<]{9}\d[A-Z]{3}\d{6}\d[MFX<]\d{6}\d/.test(l));
  const hasPassportHeader = /\bPASSPORT\b/i.test(joined) && /(REPUBLIC\s+OF\s+INDIA|SURNAME|GIVEN\s+NAME|PASSPORT\s+NO)/i.test(joined);
  if (!forceDocType && (hasMrz || hasPassportHeader)) {
    return attachMeta(parsePassportText(lines, joined));
  }

  // 2. PAN Card Detection
  const hasPanNumber =
    /\b([A-Z]{5}\d{4}[A-Z])\b/.test(joined) ||
    lines.some((l) => l.split(/\s+/).some((tok) => Boolean(normalizePanToken(tok) || tryRepair11CharPan(tok))));
  const hasPanHeader = /income\s*tax|permanent\s*account|aykar/i.test(joined);
  if (!forceDocType && (hasPanNumber || hasPanHeader)) {
    return attachMeta(parsePanCardText(lines, joined, ocrLines));
  }

  // 3. Explicit Aadhaar Positive Verification (NO blind default if document isn't recognizable!)
  const hasAadhaarSignals =
    Boolean(forceDocType === 'aadhaar') ||
    /(aadhaar|uidai|unique\s*identification|government\s*of\s*india|mera\s*aadhaar|vid\b)/i.test(joined) ||
    /(?<!\d)(\d{4}[\s-]?\d{4}[\s-]?\d{4})(?!\d)/.test(joined) ||
    (/(?:\bDOB\b|D\.?O\.?B\.?|Birth|\d{2}\/\d{2}\/\d{4})/i.test(joined) &&
      (/\b(MALE|FEMALE|TRANSGENDER)\b/i.test(joined) || /\b[1-8]\d{5}\b/.test(joined) || /(?:C|S|D|W)\s*[\/\\]\s*O\b/i.test(joined)));

  if (!hasAadhaarSignals) {
    return {
      docType: 'unknown',
      format: 'Document Not Clearly Recognized',
      sourceType: 'ocr',
      aadhaarNumber: '',
      aadhaarLast4: '',
      panNumber: '',
      passportNumber: '',
      name: '',
      fatherName: '',
      dob: '',
      gender: '',
      careOf: '',
      careOfRaw: '',
      district: '',
      state: '',
      pincode: '',
      fullAddress: '',
      rawOcrText: joined,
      ocrLines,
      cropPreviewUrl,
      fieldStatus: {},
    };
  }

  // Parse Aadhaar fields
  let aadhaarNumber = '';
  const uidMatch = joined.match(/(?<!\d)(\d{4}[\s-]?\d{4}[\s-]?\d{4})(?!\d)/);
  if (uidMatch) {
    aadhaarNumber = uidMatch[1].replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
  }

  let dob = '';
  let dobLineIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const dobM = l.match(/(?:DOB|D\.?O\.?B\.?|Birth|YoB|YOB)\s*[:\/\-]?\s*(\d{2}[\/\-\.]\d{2}[\/\-\.]\d{4}|\d{4})/i);
    if (dobM) {
      dob = dobM[1].replace(/[\.\-]/g, '/').replace(/\//g, '-');
      dobLineIdx = i;
      break;
    }
    const bareDate = l.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
    if (bareDate) {
      dob = bareDate[1].replace(/\//g, '-');
      dobLineIdx = i;
      break;
    }
  }

  let gender = '';
  const genderM = joined.match(/\b(FEMALE|MALE|TRANSGENDER)\b/i);
  if (genderM) {
    const g = genderM[1].toUpperCase();
    gender = g === 'MALE' ? 'Male' : g === 'FEMALE' ? 'Female' : 'Transgender';
  }

  let name = '';
  let nameIsFallback = false;
  const ignorePattern = /(government|india|unique|identification|authority|aadhaar|mera|pehchan|enroll|download|vid|address|male|female|birth|income|tax|department|permanent|account|passport|republic)/i;
  if (dobLineIdx > 0) {
    for (let i = dobLineIdx - 1; i >= Math.max(0, dobLineIdx - 4); i--) {
      const candidate = lines[i].replace(/[^A-Za-z\s\.]/g, '').trim();
      if (
        candidate.length >= 3 &&
        candidate.split(/\s+/).length <= 5 &&
        !ignorePattern.test(candidate) &&
        /[A-Za-z]{2,}/.test(candidate)
      ) {
        name = cleanTrailingNoiseToken(candidate);
        break;
      }
    }
  }
  if (!name && dobLineIdx !== -1) {
    nameIsFallback = true;
    for (const l of lines) {
      const candidate = l.replace(/[^A-Za-z\s\.]/g, '').trim();
      if (
        candidate.length >= 4 &&
        candidate.split(/\s+/).length >= 2 &&
        candidate.split(/\s+/).length <= 4 &&
        !ignorePattern.test(candidate) &&
        !looksLikeGibberishName(candidate) &&
        !/^(?:C|S|D|W)\s*[\/\\]\s*[O0]/i.test(l)
      ) {
        name = candidate;
        break;
      }
    }
  }

  // Strict C/O regex: ALWAYS require explicit slash `/` or backslash `\` (prevents "Scan QR Code" -> "de"!)
  let careOf = '';
  let careOfRaw = '';
  const coMatch = joined.match(/(?:^|\n|\s)((?:C|S|D|W)\s*[\/\\]\s*[O0]\s*[:\-]?\s*[A-Za-z][A-Za-z\s\.]{2,42})/i);
  if (coMatch) {
    careOfRaw = coMatch[1].trim().split(/[,|\n]/)[0].trim();
    const cleanedCo = careOfRaw.replace(/^(C|S|D|W)\s*[\/\\]\s*[O0]\s*[:\-]?\s*/i, '').trim();
    if (cleanedCo.length >= 3 && !looksLikeGibberishName(cleanedCo)) {
      careOf = cleanedCo;
    } else {
      careOfRaw = '';
    }
  }

  // Extract address from full-card lines vs QR-free left strip and keep whichever is richer & state-valid
  const fullState = matchIndianStateFuzzy(joined);
  const fullPinMatch = joined.match(/\b([1-8]\d{5})\b/);

  const buildAddressCandidate = (srcLines, metaLines, candPin, candState) => {
    const startIdx = srcLines.findIndex((l) =>
      /address\s*:|^(?:C|S|D|W)\s*[\/\\]\s*[O0]\b/i.test(cleanLeadingBorderArtifact(l))
    );
    const effStart =
      startIdx !== -1
        ? startIdx
        : srcLines === lines
          ? -1
          : Math.max(0, srcLines.findIndex((l) => !/unique|authority|india/i.test(l)));
    if (effStart === -1) return '';
    const collected = [];
    for (let i = effStart; i < Math.min(srcLines.length, effStart + 5); i++) {
      if (/^(1947|help@|www\.|uidai|VID\b|(?<!\d)\d{4}\s\d{4}\s\d{4})/i.test(srcLines[i])) break;
      const lineObj = (metaLines || []).find((ln) => (ln.text || '').trim() === srcLines[i]);
      const cleanL = sanitizeAddressLineWithWords(srcLines[i], metaLines, candPin);
      if (cleanL.length > 2 && isReadableAddressLine(cleanL, lineObj?.confidence ?? null)) {
        collected.push(cleanL);
      }
      if ((candPin && cleanL.includes(candPin)) || (candState && cleanL.toLowerCase().includes(candState.toLowerCase()))) {
        break;
      }
    }
    return collected.join(', ').replace(/,\s*,/g, ', ').trim();
  };

  const scoreAddressCandidate = (txt, candState, candPin) => {
    if (!txt) return 0;
    const words = txt.split(/[\s,]+/).filter((w) => w.replace(/[^A-Za-z0-9]/g, '').length >= 2);
    let score = txt.replace(/[^A-Za-z0-9]/g, '').length + words.length * 2;
    if (candState && txt.toLowerCase().includes(candState.toLowerCase())) score += 25;
    if (candPin && txt.includes(candPin)) score += 20;
    if (/^(?:Room|Flat|Plot|House|H\.?No|Shree|Building|Wing|S\/O|W\/O|D\/O|C\/O)\b/i.test(txt)) score += 10;
    return score;
  };

  const fullCandAddr = buildAddressCandidate(lines, ocrLines, fullPinMatch?.[1] || '', fullState);

  let addrJoined = joined;
  let pincode = fullPinMatch?.[1] || '';
  let state = fullState;
  let fullAddress = fullCandAddr;

  if (addressStripText && addressStripText.trim().length >= 12) {
    const sLines = addressStripText
      .split(/\r?\n/)
      .map((l) => l.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter((l) => l.length >= 2);
    if (sLines.length >= 2) {
      const stripJoined = sLines.join('\n');
      const stripMeta = addressStripLines.length ? addressStripLines : ocrLines;
      const stripPin = stripJoined.match(/\b([1-8]\d{5})\b/)?.[1] || pincode;
      const stripState = matchIndianStateFuzzy(stripJoined) || fullState;
      const stripCandAddr = buildAddressCandidate(sLines, stripMeta, stripPin, stripState);

      const fullScore = scoreAddressCandidate(fullCandAddr, fullState, pincode);
      const stripScore = scoreAddressCandidate(stripCandAddr, stripState, stripPin);

      // Only prefer strip when it retains state or clearly improves readable address words without losing state
      const stripLosesState = Boolean(fullState && !matchIndianStateFuzzy(stripJoined) && !stripCandAddr.toLowerCase().includes(fullState.toLowerCase()));
      if (stripCandAddr && (!stripLosesState || stripScore > fullScore + 15) && stripScore >= fullScore) {
        addrJoined = stripJoined;
        pincode = stripPin;
        state = stripState;
        fullAddress = stripCandAddr;
      }
    }
  }

  let district = '';
  const distExplicit = (addrJoined + '\n' + joined).match(/\b(?:DIST|District)\s*[:\-]?\s*([A-Za-z]{3,24}(?:\s+[A-Za-z]{3,20})?)/i);
  if (distExplicit) {
    district = distExplicit[1].replace(/[,.\s]+$/, '').trim();
  } else if (fullAddress && state) {
    const parts = fullAddress.split(',').map((s) => s.trim());
    const stateIdx = parts.findIndex((p) => p.toLowerCase().includes(state.toLowerCase()));
    if (stateIdx > 0) {
      district = parts[stateIdx - 1].replace(/[^A-Za-z\s]/g, '').trim();
    }
  }

  const out = {
    docType: 'aadhaar',
    format: 'Offline OCR (Photo / Xerox)',
    sourceType: 'ocr',
    aadhaarNumber,
    aadhaarLast4: aadhaarNumber ? aadhaarNumber.replace(/\s/g, '').slice(-4) : '',
    panNumber: '',
    passportNumber: '',
    name,
    dob,
    gender,
    careOf,
    careOfRaw,
    district,
    state,
    pincode,
    fullAddress,
    rawOcrText: joined,
    ocrLines,
    cropPreviewUrl,
  };
  out.fieldStatus = buildFieldStatuses(out, ocrLines, { nameIsFallback });
  return attachMeta(out);
}

/**
 * Isolates card bounds, deskews tilted smartphone photos, applies local contrast,
 * and runs OCR with line-level confidence scoring.
 */
export async function extractAadhaarViaOcr(canvases, onProgress, shouldAbort) {
  currentProgressCb = onProgress || null;
  const worker = await getWarmWorker();

  let combinedText = '';
  const allLines = [];
  let addressStripText = '';
  const addressStripLines = [];
  let cropPreviewUrl = '';
  let minCardWidth = Infinity;

  const collectLines = (data, imgW, targetArr) => {
    if (!Array.isArray(data?.blocks)) return;
    for (const blk of data.blocks) {
      for (const para of blk.paragraphs || []) {
        for (const ln of para.lines || []) {
          targetArr.push({
            text: (ln.text || '').trim(),
            confidence: typeof ln.confidence === 'number' ? ln.confidence : 0,
            imgWidth: imgW,
            words: (ln.words || []).map((w) => ({
              text: (w.text || '').trim(),
              confidence: typeof w.confidence === 'number' ? w.confidence : 0,
              bbox: w.bbox || null,
            })),
          });
        }
      }
    }
  };

  for (const rawCanvas of canvases) {
    if (shouldAbort?.()) throw new Error('ABORTED');

    let cardCanvas = rawCanvas;
    let shouldFreeCard = false;
    let trueSourceCardW = rawCanvas.width;

    if (rawCanvas.height > rawCanvas.width * 1.15) {
      const { corners } = proposeCardCorners(rawCanvas);
      trueSourceCardW = Math.round(rawCanvas.width * Math.abs(corners[1].x - corners[0].x));
      const { px, outW, outH } = computeTargetQuadDimensions(
        rawCanvas.width,
        rawCanvas.height,
        corners,
        null,
        Math.min(2000, Math.max(1400, rawCanvas.width))
      );
      cardCanvas = warpPerspectiveCanvas(rawCanvas, px, outW, outH);
      shouldFreeCard = true;
    } else if (rawCanvas.width / rawCanvas.height < 0.9 || rawCanvas.width / rawCanvas.height > 2.2) {
      const isolated = isolateAndDeskewCard(rawCanvas);
      cardCanvas = isolated.canvas;
      shouldFreeCard = cardCanvas !== rawCanvas;
      trueSourceCardW = Math.min(rawCanvas.width, cardCanvas.width);
    }
    minCardWidth = Math.min(minCardWidth, trueSourceCardW);

    if (!cropPreviewUrl) {
      const pScale = Math.min(1, 640 / cardCanvas.width);
      const pCanvas = document.createElement('canvas');
      pCanvas.width = Math.round(cardCanvas.width * pScale);
      pCanvas.height = Math.round(cardCanvas.height * pScale);
      pCanvas.getContext('2d').drawImage(cardCanvas, 0, 0, pCanvas.width, pCanvas.height);
      cropPreviewUrl = pCanvas.toDataURL('image/jpeg', 0.8);
      pCanvas.width = 0;
      pCanvas.height = 0;
    }

    const enhanced = preprocessForXeroxOcr(cardCanvas);
    const enhancedWidth = enhanced.width;
    const { data } = await worker.recognize(enhanced, {}, { text: true, blocks: true });
    enhanced.width = 0;
    enhanced.height = 0;

    const pageText = data?.text || '';
    combinedText += '\n' + pageText;
    collectLines(data, enhancedWidth, allLines);

    // If this page is an Aadhaar Back (has Unique Identification / Address), run a dedicated high-contrast crop
    // strictly on the Left Address Column (x=3%..60%, y=20%..75%) so the right-side QR checkerboard never pollutes OCR!
    const isAadhaarBack = /unique\s*identification|address\s*:|help@uidai|vid\s*:/i.test(pageText);
    if (isAadhaarBack && !shouldAbort?.()) {
      const sx = Math.round(cardCanvas.width * 0.02);
      const sy = Math.round(cardCanvas.height * 0.18);
      const sw = Math.max(80, Math.round(cardCanvas.width * 0.58));
      const sh = Math.max(80, Math.round(cardCanvas.height * 0.60));
      const strip = document.createElement('canvas');
      strip.width = sw;
      strip.height = sh;
      strip.getContext('2d').drawImage(cardCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      const stripEnh = preprocessForXeroxOcr(strip);
      strip.width = 0;
      strip.height = 0;
      const stripRes = await worker.recognize(stripEnh, {}, { text: true, blocks: true });
      const sW = stripEnh.width;
      stripEnh.width = 0;
      stripEnh.height = 0;
      if (stripRes?.data?.text) {
        addressStripText += '\n' + stripRes.data.text;
        collectLines(stripRes.data, sW, addressStripLines);
      }
    }

    if (shouldFreeCard) {
      cardCanvas.width = 0;
      cardCanvas.height = 0;
    }
  }
  currentProgressCb = null;
  return parseAadhaarOcrText(combinedText, {
    ocrLines: allLines,
    addressStripText,
    addressStripLines,
    cropPreviewUrl,
    srcCardWidth: minCardWidth === Infinity ? 0 : minCardWidth,
  });
}

function scoreMergedCandidate(field, val, doc) {
  if (!val || typeof val !== 'string' || !val.trim()) return -1;
  const trimmed = val.trim();
  const status = doc.fieldStatus?.[field] || 'check';
  const statusPts = status === 'verified' ? 100 : status === 'check' ? 50 : 15;
  const srcPts = doc.sourceType === 'qr' ? 40 : doc.sourceType === 'vision' ? 25 : 10;

  let qPts = 0;
  if (field === 'name' || field === 'fatherName' || field === 'motherName') {
    qPts = trimmed.split(/\s+/).length * 4 + (looksLikeGibberishName(trimmed) ? -40 : 12);
  } else if (field === 'fullAddress') {
    qPts = Math.min(80, trimmed.length) + (doc.state ? 15 : 0) + (doc.pincode ? 10 : 0);
  } else if (field === 'aadhaarNumber') {
    qPts = /^\d{4}\s\d{4}\s\d{4}$/.test(trimmed) ? 20 : 0;
  } else if (field === 'dob') {
    qPts = /^\d{2}-\d{2}-\d{4}$/.test(trimmed) ? 20 : 0;
  } else if (field === 'gender') {
    qPts = /^(Male|Female|Other)$/.test(trimmed) ? 20 : 0;
  }
  return statusPts + srcPts + qPts;
}

/**
 * Cleanly combines separate per-page/per-file document extractions (e.g. Front photo + Back photo)
 * into a single unified record regardless of upload order, preferring QR/verified fields.
 */
export function mergeDocumentExtractions(rawDocs = []) {
  const docs = (rawDocs || []).filter(Boolean);
  if (docs.length === 0) return null;
  if (docs.length === 1) return docs[0];

  const docTypePriority = ['passport', 'pan', 'aadhaar'];
  let docType = 'unknown';
  for (const dt of docTypePriority) {
    if (docs.some((d) => d.docType === dt)) {
      docType = dt;
      break;
    }
  }
  if (docs.some((d) => d.docType === 'aadhaar' && (d.aadhaarNumber || d.fullAddress || d.sourceType === 'qr'))) {
    docType = 'aadhaar';
  }

  const scalarFields = [
    'name',
    'fatherName',
    'motherName',
    'dob',
    'gender',
    'aadhaarNumber',
    'panNumber',
    'passportNumber',
    'passportExpiry',
    'district',
    'state',
    'pincode',
    'fullAddress',
  ];

  const merged = {
    docType,
    format: docs[0].format || 'Offline OCR (Photo / Xerox)',
    sourceType: docs.some((d) => d.sourceType === 'qr') ? 'qr' : docs.some((d) => d.sourceType === 'vision') ? 'vision' : 'ocr',
    aadhaarNumber: '',
    aadhaarLast4: '',
    panNumber: '',
    passportNumber: '',
    passportExpiry: '',
    name: '',
    fatherName: '',
    motherName: '',
    dob: '',
    gender: '',
    careOf: '',
    careOfRaw: '',
    district: '',
    state: '',
    pincode: '',
    fullAddress: '',
    rawOcrText: docs.map((d) => d.rawOcrText).filter(Boolean).join('\n---\n'),
    ocrLines: docs.flatMap((d) => d.ocrLines || []),
    cropPreviewUrl: docs.find((d) => d.name && d.cropPreviewUrl)?.cropPreviewUrl || docs.find((d) => d.cropPreviewUrl)?.cropPreviewUrl || '',
    mrzVerified: docs.some((d) => Boolean(d.mrzVerified)),
    srcCardWidth: docs.reduce((m, d) => (d.srcCardWidth > 0 ? Math.min(m, d.srcCardWidth) : m), Infinity),
    avgConfidence: null,
    lowQualityWarning: false,
    fieldStatus: {},
  };

  if (merged.srcCardWidth === Infinity) merged.srcCardWidth = 0;
  const confs = docs.map((d) => d.avgConfidence).filter((c) => typeof c === 'number');
  if (confs.length) merged.avgConfidence = Math.round(confs.reduce((a, b) => a + b, 0) / confs.length);

  let usedOcrSource = false;
  for (const field of scalarFields) {
    let bestScore = -1;
    let bestDoc = null;
    for (const d of docs) {
      const sc = scoreMergedCandidate(field, d[field], d);
      if (sc > bestScore) {
        bestScore = sc;
        bestDoc = d;
      }
    }
    if (bestDoc && bestScore >= 0) {
      merged[field] = bestDoc[field];
      merged.fieldStatus[field] = bestDoc.fieldStatus?.[field] || 'check';
      if (bestDoc.sourceType === 'ocr') usedOcrSource = true;
    } else {
      merged.fieldStatus[field] = 'missing';
    }
  }

  // Pair careOf + careOfRaw from highest-scoring doc
  let bestCoDoc = null;
  let bestCoScore = -1;
  for (const d of docs) {
    const sc = scoreMergedCandidate('careOf', d.careOf, d);
    if (sc > bestCoScore) {
      bestCoScore = sc;
      bestCoDoc = d;
    }
  }
  if (bestCoDoc && bestCoScore >= 0) {
    merged.careOf = bestCoDoc.careOf;
    merged.careOfRaw = bestCoDoc.careOfRaw || '';
    merged.fieldStatus.careOf = bestCoDoc.fieldStatus?.careOf || 'check';
  } else {
    merged.fieldStatus.careOf = 'missing';
  }

  merged.aadhaarLast4 = merged.aadhaarNumber ? merged.aadhaarNumber.replace(/\s/g, '').slice(-4) : docs.find((d) => d.aadhaarLast4)?.aadhaarLast4 || '';
  if (merged.sourceType === 'qr' && usedOcrSource) {
    const qrWinner = docs.find((d) => d.sourceType === 'qr');
    merged.format = qrWinner?.format || 'QR + Offline OCR';
  } else if (merged.sourceType === 'qr') {
    merged.format = docs.find((d) => d.sourceType === 'qr')?.format || merged.format;
  }

  if (merged.sourceType !== 'qr' || usedOcrSource) {
    merged.lowQualityWarning = docs.some((d) => Boolean(d.lowQualityWarning));
  }

  return merged;
}
