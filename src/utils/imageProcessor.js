export const EXAM_PRESETS = [
  {
    id: 'pan_uti',
    label: 'PAN Card (UTIITSL)',
    note: 'UTIITSL official rule: Photo 213×213 px @ 300 DPI (<30 KB); Signature 400×200 px @ 600 DPI (<60 KB).',
    photo: { width: 213, height: 213, minKB: 5, maxKB: 30, dpi: 300, desc: '213×213 px • 300 DPI • <30 KB' },
    sign: { width: 400, height: 200, minKB: 5, maxKB: 60, dpi: 600, desc: '400×200 px • 600 DPI • <60 KB' },
  },
  {
    id: 'pan_nsdl',
    label: 'PAN Card (NSDL / Protean)',
    note: 'NSDL (Protean) official rule: Photo 3.5×2.5 cm (276×197 px @ 200 DPI, ≤20 KB); Signature ≤10 KB.',
    photo: { width: 197, height: 276, minKB: 4, maxKB: 20, dpi: 200, desc: '197×276 px • 200 DPI • ≤20 KB' },
    sign: { width: 354, height: 157, minKB: 2, maxKB: 10, dpi: 200, desc: '354×157 px • 200 DPI • ≤10 KB' },
  },
  {
    id: 'ssc',
    label: 'SSC (CGL / GD / CHSL)',
    note: 'SSC OTR requires live webcam/camera photo capture on portal; saved Signature rule is ~6×2 cm (10–20 KB, running script).',
    photo: { width: 350, height: 450, minKB: 20, maxKB: 50, dpi: 200, desc: '20–50 KB • 350×450 px' },
    sign: { width: 480, height: 160, minKB: 10, maxKB: 20, dpi: 200, desc: '10–20 KB • 480×160 px (6×2 cm)' },
  },
  {
    id: 'upsc',
    label: 'UPSC (OTR / CSE)',
    note: 'UPSC Photo: 350×350 to 1000×1000 px (20–300 KB). Signature: 3 equal signatures vertically, 20–100 KB.',
    photo: { width: 400, height: 400, minKB: 20, maxKB: 300, dpi: 200, desc: '20–300 KB • 400×400 px' },
    sign: { width: 450, height: 300, minKB: 20, maxKB: 100, dpi: 200, desc: '20–100 KB • 450×300 px' },
  },
  {
    id: 'ibps',
    label: 'IBPS / SBI (PO / Clerk)',
    note: 'IBPS/SBI: Photo 200×230 px (20–50 KB); Signature 140×60 px (10–20 KB, black ink on white paper).',
    photo: { width: 200, height: 230, minKB: 20, maxKB: 50, dpi: 200, desc: '20–50 KB • 200×230 px' },
    sign: { width: 140, height: 60, minKB: 10, maxKB: 20, dpi: 200, desc: '10–20 KB • 140×60 px' },
  },
  {
    id: 'rrb',
    label: 'Railway (RRB / NTPC)',
    note: 'RRB NTPC uses live capture for Photo; Signature strictly 30–49 KB (min 140×60 px).',
    photo: { width: 350, height: 450, minKB: 20, maxKB: 50, dpi: 200, desc: '20–50 KB • 350×450 px' },
    sign: { width: 350, height: 150, minKB: 30, maxKB: 49, dpi: 200, desc: '30–49 KB • 350×150 px' },
  },
  {
    id: 'neet',
    label: 'NTA (NEET / JEE)',
    note: 'NTA NEET Photo: 200×230 px (10–200 KB, 80% face with name/date); Signature 275×118 px (4–30 KB).',
    photo: { width: 275, height: 354, minKB: 10, maxKB: 200, dpi: 200, desc: '10–200 KB • 275×354 px' },
    sign: { width: 275, height: 118, minKB: 4, maxKB: 30, dpi: 200, desc: '4–30 KB • 275×118 px' },
  },
  {
    id: 'passport',
    label: 'Passport Seva (35×45 mm)',
    note: '35×45 mm portrait (~413×531 px @ 300 DPI, 20–300 KB, plain white background).',
    photo: { width: 413, height: 531, minKB: 20, maxKB: 300, dpi: 300, desc: '20–300 KB • 413×531 px • 300 DPI' },
    sign: { width: 400, height: 200, minKB: 10, maxKB: 100, dpi: 300, desc: '10–100 KB • 400×200 px' },
  },
  {
    id: 'mh_police',
    label: 'Maharashtra Police Bharti',
    note: 'Check unit notification for exact limits; standard preset 200×250 px (5–20 KB).',
    photo: { width: 200, height: 250, minKB: 5, maxKB: 20, dpi: 200, desc: '5–20 KB • 200×250 px' },
    sign: { width: 200, height: 100, minKB: 5, maxKB: 20, dpi: 200, desc: '5–20 KB • 200×100 px' },
  },
  {
    id: 'custom',
    label: 'Custom / Fix Rejected Upload',
    note: 'Set exact Width, Height, Min KB, Max KB & DPI shown in portal error message.',
    photo: { width: 350, height: 450, minKB: 20, maxKB: 50, dpi: 200, desc: 'Custom Dimensions & KB' },
    sign: { width: 400, height: 200, minKB: 10, maxKB: 50, dpi: 200, desc: 'Custom Dimensions & KB' },
  },
];

/**
 * Patches JPEG JFIF APP0 header density bytes to exact target DPI (e.g. 200 / 300 / 600 DPI).
 * Exported so unit tests verify binary JFIF header correctness directly.
 */
export async function patchJpegDpi(blob, dpi = 200) {
  if (!dpi || !blob || blob.type !== 'image/jpeg') return blob;
  const buf = new Uint8Array(await blob.arrayBuffer());
  // Check SOI (FF D8) + APP0 JFIF (FF E0 ... 'J','F','I','F',0x00)
  if (
    buf.length >= 20 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff &&
    buf[3] === 0xe0 &&
    buf[6] === 0x4a &&
    buf[7] === 0x46 &&
    buf[8] === 0x49 &&
    buf[9] === 0x46 &&
    buf[10] === 0x00
  ) {
    buf[13] = 1; // 1 = dots per inch
    buf[14] = (dpi >> 8) & 0xff;
    buf[15] = dpi & 0xff;
    buf[16] = (dpi >> 8) & 0xff;
    buf[17] = dpi & 0xff;
    return new Blob([buf], { type: 'image/jpeg' });
  }
  return blob;
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

/**
 * Upper-third portrait-aware cover crop (never chops heads when framing tall portraits),
 * unless user supplied an explicit portrait crop.
 */
function drawPortraitCover(sourceCanvas, targetWidth, targetHeight, alreadyFramed = false) {
  const out = document.createElement('canvas');
  out.width = targetWidth;
  out.height = targetHeight;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  const srcRatio = sourceCanvas.width / sourceCanvas.height;
  const tgtRatio = targetWidth / targetHeight;

  let sx = 0, sy = 0, sw = sourceCanvas.width, sh = sourceCanvas.height;
  if (Math.abs(srcRatio - tgtRatio) > 0.03) {
    if (srcRatio > tgtRatio) {
      sw = sourceCanvas.height * tgtRatio;
      sx = (sourceCanvas.width - sw) / 2;
    } else {
      sh = sourceCanvas.width / tgtRatio;
      // Bias vertical crop toward head/upper body (0.18 from top instead of 0.50 center!)
      sy = alreadyFramed ? (sourceCanvas.height - sh) / 2 : (sourceCanvas.height - sh) * 0.18;
    }
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
  return out;
}

function drawContain(sourceCanvas, targetWidth, targetHeight) {
  const out = document.createElement('canvas');
  out.width = targetWidth;
  out.height = targetHeight;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  const scale = Math.min(targetWidth / sourceCanvas.width, targetHeight / sourceCanvas.height) * 0.92;
  const dw = sourceCanvas.width * scale;
  const dh = sourceCanvas.height * scale;
  const dx = (targetWidth - dw) / 2;
  const dy = (targetHeight - dh) / 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, sourceCanvas.width, sourceCanvas.height, dx, dy, dw, dh);
  return out;
}

/**
 * Isolates only dark signature ink bounding box on white paper before whitening & fitting,
 * so surrounding table/desk margins aren't shrunk together with the signature.
 */
export function whitenAndCropSignatureCanvas(canvas, autoCropInk = true) {
  const tmp = document.createElement('canvas');
  tmp.width = canvas.width;
  tmp.height = canvas.height;
  const tctx = tmp.getContext('2d', { willReadFrequently: true });
  tctx.drawImage(canvas, 0, 0);

  const imgData = tctx.getImageData(0, 0, tmp.width, tmp.height);
  const d = imgData.data;

  const step = Math.max(4, Math.floor(d.length / 4000) * 4);
  const lums = [];
  for (let i = 0; i < d.length; i += step) {
    lums.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  }
  lums.sort((a, b) => a - b);
  const paperThreshold = lums[Math.floor(lums.length * 0.72)] || 165;
  const cutoff = Math.min(205, Math.max(105, paperThreshold - 24));

  let minX = tmp.width, minY = tmp.height, maxX = -1, maxY = -1;
  let inkCount = 0;

  for (let y = 0; y < tmp.height; y++) {
    for (let x = 0; x < tmp.width; x++) {
      const i = (y * tmp.width + x) * 4;
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (lum >= cutoff) {
        d[i] = d[i + 1] = d[i + 2] = 255;
      } else {
        const factor = Math.max(0, (lum - cutoff * 0.45) / (cutoff * 0.55));
        const ink = Math.round(factor * 70);
        d[i] = d[i + 1] = d[i + 2] = ink;
        if (lum < cutoff - 15) {
          inkCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  tctx.putImageData(imgData, 0, 0);

  // Tightly isolate ink bounding box when meaningful pen strokes occupy a subset of paper
  if (autoCropInk && inkCount > 30 && maxX > minX + 12 && maxY > minY + 8) {
    const padX = Math.max(10, Math.round((maxX - minX) * 0.08));
    const padY = Math.max(8, Math.round((maxY - minY) * 0.12));
    const cx = Math.max(0, minX - padX);
    const cy = Math.max(0, minY - padY);
    const cw = Math.min(tmp.width - cx, maxX - minX + padX * 2);
    const ch = Math.min(tmp.height - cy, maxY - minY + padY * 2);
    const areaFrac = (cw * ch) / (tmp.width * tmp.height);
    if (areaFrac < 0.85) {
      const cropped = document.createElement('canvas');
      cropped.width = cw;
      cropped.height = ch;
      cropped.getContext('2d').drawImage(tmp, cx, cy, cw, ch, 0, 0, cw, ch);
      tmp.width = 0;
      tmp.height = 0;
      return cropped;
    }
  }
  return tmp;
}

export function stampDateOnCanvas(canvas, dateText) {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);

  const barHeight = Math.round(canvas.height * 0.14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, canvas.height - barHeight, canvas.width, barHeight);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, canvas.height - barHeight);
  ctx.lineTo(canvas.width, canvas.height - barHeight);
  ctx.stroke();

  const fontSize = Math.max(11, Math.round(barHeight * 0.52));
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 ${fontSize}px system-ui, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`DOP: ${dateText}`, canvas.width / 2, canvas.height - barHeight / 2 + 1);
  return out;
}

/**
 * Searches JPEG quality [0.02..1.0] WITHOUT mutating required exact pixel dimensions.
 */
async function compressPreservingPixels(canvas, minKB, maxKB, dpi) {
  let low = 0.02;
  let high = 1.0;
  let bestBlob = await canvasToBlob(canvas, 0.92);
  let bestInRange = null;

  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2;
    const blob = await canvasToBlob(canvas, mid);
    const kb = blob.size / 1024;
    bestBlob = blob;

    if (kb >= minKB && kb <= maxKB) {
      bestInRange = blob;
      // Prefer slightly higher quality inside [minKB, maxKB] without going over maxKB
      low = mid;
    } else if (kb > maxKB) {
      high = mid;
    } else {
      low = mid;
    }
  }

  let finalBlob = bestInRange || bestBlob;
  if (dpi) {
    finalBlob = await patchJpegDpi(finalBlob, dpi);
  }

  return {
    blob: finalBlob,
    finalWidth: canvas.width,
    finalHeight: canvas.height,
  };
}

function validateOutput(blob, actualW, actualH, spec) {
  const kb = blob.size / 1024;
  const issues = [];

  if (blob.type !== 'image/jpeg') {
    issues.push('Output is not JPEG format.');
  }
  if (actualW !== spec.width || actualH !== spec.height) {
    issues.push(`Dimensions are ${actualW}×${actualH}px (preset requires ${spec.width}×${spec.height}px).`);
  }
  if (kb < spec.minKB) {
    issues.push(`File is ${kb.toFixed(1)} KB — below ${spec.minKB} KB minimum. Try a sharper/detailed photo.`);
  }
  if (kb > spec.maxKB) {
    issues.push(`File is ${kb.toFixed(1)} KB — exceeds ${spec.maxKB} KB maximum at ${actualW}×${actualH}px.`);
  }

  return { passed: issues.length === 0, issues };
}

export async function processExamPhoto(sourceCanvas, spec, options = {}) {
  let processed = drawPortraitCover(sourceCanvas, spec.width, spec.height, Boolean(options.alreadyFramed));
  if (options.addDate && options.dateText) {
    const stamped = stampDateOnCanvas(processed, options.dateText);
    processed.width = 0;
    processed.height = 0;
    processed = stamped;
  }
  const { blob, finalWidth, finalHeight } = await compressPreservingPixels(
    processed,
    spec.minKB,
    spec.maxKB,
    spec.dpi
  );
  processed.width = 0;
  processed.height = 0;

  return {
    blob,
    sizeKB: (blob.size / 1024).toFixed(1),
    width: finalWidth,
    height: finalHeight,
    dpi: spec.dpi || 200,
    previewUrl: URL.createObjectURL(blob),
    validation: validateOutput(blob, finalWidth, finalHeight, spec),
  };
}

export async function processExamSignature(sourceCanvas, spec, options = {}) {
  const prepped = options.cleanBg
    ? whitenAndCropSignatureCanvas(sourceCanvas, !options.alreadyFramed)
    : sourceCanvas;
  const fitted = drawContain(prepped, spec.width, spec.height);
  if (prepped !== sourceCanvas) {
    prepped.width = 0;
    prepped.height = 0;
  }

  const { blob, finalWidth, finalHeight } = await compressPreservingPixels(
    fitted,
    spec.minKB,
    spec.maxKB,
    spec.dpi
  );
  fitted.width = 0;
  fitted.height = 0;

  return {
    blob,
    sizeKB: (blob.size / 1024).toFixed(1),
    width: finalWidth,
    height: finalHeight,
    dpi: spec.dpi || 200,
    previewUrl: URL.createObjectURL(blob),
    validation: validateOutput(blob, finalWidth, finalHeight, spec),
  };
}
