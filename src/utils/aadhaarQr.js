import jsQR from 'jsqr';
import pako from 'pako';

function decimalStringToBytes(decStr) {
  const big = BigInt(decStr.trim());
  const hex = big.toString(16);
  const paddedHex = hex.length % 2 === 1 ? '0' + hex : hex;
  const bytes = new Uint8Array(paddedHex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(paddedHex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function normalizeGender(val) {
  const v = (val || '').trim().toUpperCase();
  if (v === 'M' || v === 'MALE') return 'Male';
  if (v === 'F' || v === 'FEMALE') return 'Female';
  if (v === 'T' || v === 'TRANSGENDER') return 'Transgender';
  return val || '';
}

function parseSecureQr(qrString) {
  const compressed = decimalStringToBytes(qrString);
  let decompressed;
  try {
    decompressed = pako.inflate(compressed);
  } catch {
    decompressed = pako.ungzip(compressed);
  }

  const fields = [];
  let start = 0;
  const decoder = new TextDecoder('iso-8859-1');

  for (let i = 0; i < decompressed.length && fields.length < 18; i++) {
    if (decompressed[i] === 255) {
      fields.push(decoder.decode(decompressed.slice(start, i)).trim());
      start = i + 1;
    }
  }

  let offset = 0;
  if (fields[0] && /^V\d+$/i.test(fields[0])) {
    offset = 1;
  }

  const refId = fields[offset + 1] || '';
  const last4 = refId.length >= 4 ? refId.slice(0, 4) : '';
  const careOfRaw = fields[offset + 5] || '';
  const careOfCleaned = careOfRaw.replace(/^(C\/O|S\/O|D\/O|W\/O)\s*:?\s*/i, '').trim();

  const house = fields[offset + 8] || '';
  const street = fields[offset + 13] || '';
  const landmark = fields[offset + 7] || '';
  const location = fields[offset + 9] || '';
  const vtc = fields[offset + 15] || '';
  const po = fields[offset + 11] || '';
  const subdist = fields[offset + 14] || '';
  const dist = fields[offset + 6] || '';
  const state = fields[offset + 12] || '';
  const pincode = fields[offset + 10] || '';

  const addressParts = [house, street, landmark, location, vtc, po ? `PO ${po}` : '', subdist, dist, state]
    .filter((p) => p && p.trim().length > 0);
  const uniqueAddress = [...new Set(addressParts)].join(', ');

  return {
    format: 'UIDAI Secure QR',
    sourceType: 'qr',
    aadhaarLast4: last4,
    aadhaarNumber: '',
    name: fields[offset + 2] || '',
    dob: fields[offset + 3] || '',
    gender: normalizeGender(fields[offset + 4] || ''),
    careOf: careOfCleaned,
    careOfRaw,
    district: dist,
    state,
    pincode,
    fullAddress: pincode ? `${uniqueAddress} - ${pincode}` : uniqueAddress,
  };
}

function parseXmlQr(xmlStr) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlStr, 'text/xml');
  const el = doc.querySelector('PrintLetterBarcodeData') || doc.documentElement;
  if (!el) return null;

  const attr = (key) => (el.getAttribute(key) || '').trim();
  const uid = attr('uid');
  const careOfRaw = attr('co');
  const careOfCleaned = careOfRaw.replace(/^(C\/O|S\/O|D\/O|W\/O)\s*:?\s*/i, '').trim();

  const house = attr('house');
  const street = attr('street');
  const lm = attr('lm');
  const loc = attr('loc');
  const vtc = attr('vtc');
  const po = attr('po');
  const subdist = attr('subdist');
  const dist = attr('dist');
  const state = attr('state');
  const pc = attr('pc');

  const addressParts = [house, street, lm, loc, vtc, po ? `PO ${po}` : '', subdist, dist, state]
    .filter((p) => p && p.trim().length > 0);
  const uniqueAddress = [...new Set(addressParts)].join(', ');

  return {
    format: 'Legacy XML QR',
    sourceType: 'qr',
    aadhaarNumber: uid,
    aadhaarLast4: uid ? uid.slice(-4) : '',
    name: attr('name'),
    dob: attr('dob') || attr('yob'),
    gender: normalizeGender(attr('gender')),
    careOf: careOfCleaned,
    careOfRaw,
    district: dist,
    state,
    pincode: pc,
    fullAddress: pc ? `${uniqueAddress} - ${pc}` : uniqueAddress,
  };
}

function tryDecodeQrString(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (trimmed.includes('PrintLetterBarcodeData') || trimmed.startsWith('<?xml')) {
    const parsed = parseXmlQr(trimmed);
    if (parsed && parsed.name) return parsed;
  }
  if (/^\d{100,}$/.test(trimmed)) {
    try {
      const parsed = parseSecureQr(trimmed);
      if (parsed && parsed.name) return parsed;
    } catch {
      return null;
    }
  }
  return null;
}

function rotateCanvas(canvas, degrees) {
  if (degrees === 0) return canvas;
  const out = document.createElement('canvas');
  if (degrees === 90 || degrees === 270) {
    out.width = canvas.height;
    out.height = canvas.width;
  } else {
    out.width = canvas.width;
    out.height = canvas.height;
  }
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

function scanRegionJsQr(canvas, sx, sy, sw, sh, highContrast = false) {
  const rawW = Math.max(1, Math.floor(sw));
  const rawH = Math.max(1, Math.floor(sh));
  // Dense UIDAI Secure QRs need >=900px effective width to resolve tiny modules from handheld photos
  const scale = rawW < 900 ? Math.min(2.2, 900 / rawW) : 1;
  const temp = document.createElement('canvas');
  temp.width = Math.round(rawW * scale);
  temp.height = Math.round(rawH * scale);
  const ctx = temp.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, temp.width, temp.height);
  const imgData = ctx.getImageData(0, 0, temp.width, temp.height);

  if (highContrast) {
    // Adaptive illumination stretching (handles dim rooms & shadowed card backs!)
    const d = imgData.data;
    const samples = [];
    const step = Math.max(4, Math.floor(d.length / 4000) * 4);
    for (let i = 0; i < d.length; i += step) {
      samples.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    }
    samples.sort((a, b) => a - b);
    const low = samples[Math.floor(samples.length * 0.12)] ?? 40;
    const high = samples[Math.floor(samples.length * 0.82)] ?? 185;
    const mid = (low + high) / 2;

    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const bw = lum >= mid ? 255 : 0;
      d[i] = d[i + 1] = d[i + 2] = bw;
    }
  }

  return jsQR(imgData.data, imgData.width, imgData.height, {
    inversionAttempts: 'attemptBoth',
  });
}

/**
 * Multi-layer QR detection:
 * 1. Hardware-accelerated Chrome BarcodeDetector (handles tilted/blurry phone camera QRs)
 * 2. Multi-region (including middle card bands) + adaptive contrast jsQR fallback across 0°/90°/270°/180°
 */
export async function extractAadhaarFromCanvases(canvases) {
  const hasNativeDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;
  let detector = null;
  if (hasNativeDetector) {
    try {
      detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    } catch {
      detector = null;
    }
  }

  for (const baseCanvas of canvases) {
    if (detector) {
      try {
        const codes = await detector.detect(baseCanvas);
        for (const c of codes) {
          const decoded = tryDecodeQrString(c.rawValue);
          if (decoded) return decoded;
        }
      } catch {
        // Fallback to jsQR
      }
    }

    for (const deg of [0, 90, 270, 180]) {
      const canvas = rotateCanvas(baseCanvas, deg);
      const w = canvas.width;
      const h = canvas.height;

      const regions = deg === 0
        ? [
            [0, 0, w, h, false],
            [0, 0, w, h, true],
            // Middle-right & full middle band (where handheld vertical Aadhaar back QRs sit!)
            [w * 0.35, h * 0.22, w * 0.65, h * 0.50, false],
            [w * 0.35, h * 0.22, w * 0.65, h * 0.50, true],
            [0, h * 0.22, w, h * 0.50, true],
            // Corner quadrants
            [w * 0.45, h * 0.45, w * 0.55, h * 0.55, false],
            [w * 0.45, h * 0.45, w * 0.55, h * 0.55, true],
            [0, h * 0.45, w * 0.55, h * 0.55, true],
            [w * 0.45, 0, w * 0.55, h * 0.55, true],
          ]
        : [
            [0, 0, w, h, false],
            [0, 0, w, h, true],
          ];

      for (const [sx, sy, sw, sh, contrast] of regions) {
        const code = scanRegionJsQr(canvas, sx, sy, sw, sh, contrast);
        if (code && code.data) {
          const decoded = tryDecodeQrString(code.data);
          if (decoded) return decoded;
        }
      }
    }
  }

  return null;
}
