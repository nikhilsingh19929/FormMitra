import { createWorker } from 'tesseract.js';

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

export function preprocessForXeroxOcr(sourceCanvas) {
  const minWidth = 1500;
  const scale = sourceCanvas.width < minWidth ? minWidth / sourceCanvas.width : 1;
  const out = document.createElement('canvas');
  out.width = Math.round(sourceCanvas.width * scale);
  out.height = Math.round(sourceCanvas.height * scale);
  const ctx = out.getContext('2d', { willReadFrequently: true });

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, out.width, out.height);

  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;

  const lums = [];
  const step = Math.max(4, Math.floor(d.length / 8000) * 4);
  for (let i = 0; i < d.length; i += step) {
    lums.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  }
  lums.sort((a, b) => a - b);
  const blackPoint = lums[Math.floor(lums.length * 0.04)] ?? 35;
  const whitePoint = lums[Math.floor(lums.length * 0.78)] ?? 210;
  const range = Math.max(40, whitePoint - blackPoint);

  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let norm = ((lum - blackPoint) / range) * 255;
    if (norm > 215) norm = 255;
    if (norm < 0) norm = 0;
    d[i] = d[i + 1] = d[i + 2] = norm;
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

export function parseAadhaarOcrText(rawText) {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  const joined = lines.join('\n');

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
  const ignorePattern = /(government|india|unique|identification|authority|aadhaar|mera|pehchan|enroll|download|vid|address|male|female|birth)/i;
  if (dobLineIdx > 0) {
    for (let i = dobLineIdx - 1; i >= Math.max(0, dobLineIdx - 4); i--) {
      const candidate = lines[i].replace(/[^A-Za-z\s\.]/g, '').trim();
      if (
        candidate.length >= 3 &&
        candidate.split(/\s+/).length <= 5 &&
        !ignorePattern.test(candidate) &&
        /[A-Za-z]{2,}/.test(candidate)
      ) {
        name = candidate;
        break;
      }
    }
  }
  if (!name) {
    for (const l of lines) {
      const candidate = l.replace(/[^A-Za-z\s\.]/g, '').trim();
      if (
        candidate.length >= 4 &&
        candidate.split(/\s+/).length >= 2 &&
        candidate.split(/\s+/).length <= 4 &&
        !ignorePattern.test(candidate) &&
        !/^(C\/O|S\/O|D\/O|W\/O)/i.test(l)
      ) {
        name = candidate;
        break;
      }
    }
  }

  let careOf = '';
  let careOfRaw = '';
  const coMatch = joined.match(/(?:^|\n|\s)((?:C|S|D|W)\s*[\/\\]?\s*[O0]\s*[:\-]?\s*[A-Za-z][A-Za-z\s\.]{2,42})/i);
  if (coMatch) {
    careOfRaw = coMatch[1].trim().split(/[,|\n]/)[0].trim();
    careOf = careOfRaw.replace(/^(C|S|D|W)\s*[\/\\]?\s*[O0]\s*[:\-]?\s*/i, '').trim();
  }

  let pincode = '';
  const pinMatch = joined.match(/\b([1-8]\d{5})\b/);
  if (pinMatch) pincode = pinMatch[1];

  let state = '';
  for (const st of INDIAN_STATES) {
    if (new RegExp(`\\b${st}\\b`, 'i').test(joined)) {
      state = st;
      break;
    }
  }

  let fullAddress = '';
  const addrStartIdx = lines.findIndex((l) =>
    /address\s*:|^(?:C|S|D|W)\s*[\/\\]?\s*[O0]\b/i.test(l)
  );
  if (addrStartIdx !== -1) {
    const addrLines = [];
    for (let i = addrStartIdx; i < Math.min(lines.length, addrStartIdx + 8); i++) {
      let cleanL = lines[i]
        .replace(/^address\s*[:\-]?\s*/i, '')
        .replace(/(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g, '')
        .trim();
      if (/^(1947|help@|www\.|uidai)/i.test(cleanL)) break;
      if (cleanL.length > 2) addrLines.push(cleanL);
      if (pincode && cleanL.includes(pincode)) break;
    }
    fullAddress = addrLines.join(', ').replace(/,\s*,/g, ', ').trim();
  }

  let district = '';
  if (fullAddress && state) {
    const parts = fullAddress.split(',').map((s) => s.trim());
    const stateIdx = parts.findIndex((p) => p.toLowerCase().includes(state.toLowerCase()));
    if (stateIdx > 0) {
      district = parts[stateIdx - 1].replace(/[^A-Za-z\s]/g, '').trim();
    }
  }

  return {
    format: 'Offline OCR (Photo / Xerox)',
    sourceType: 'ocr',
    aadhaarNumber,
    aadhaarLast4: aadhaarNumber ? aadhaarNumber.replace(/\s/g, '').slice(-4) : '',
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
  };
}

/**
 * Runs OCR using the persistent warm singleton worker across canvases.
 */
export async function extractAadhaarViaOcr(canvases, onProgress, shouldAbort) {
  currentProgressCb = onProgress || null;
  const worker = await getWarmWorker();

  let combinedText = '';
  for (const canvas of canvases) {
    if (shouldAbort?.()) throw new Error('ABORTED');
    const enhanced = preprocessForXeroxOcr(canvas);
    const { data } = await worker.recognize(enhanced);
    enhanced.width = 0;
    enhanced.height = 0;
    combinedText += '\n' + (data?.text || '');
  }
  currentProgressCb = null;
  return parseAadhaarOcrText(combinedText);
}
