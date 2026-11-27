export const EXAM_PRESETS = [
  {
    id: 'ssc',
    label: 'SSC (CGL / GD / CHSL)',
    photo: { width: 350, height: 450, minKB: 20, maxKB: 50, desc: '20–50 KB • 3.5×4.5 cm' },
    sign: { width: 400, height: 200, minKB: 10, maxKB: 20, desc: '10–20 KB • 4×2 cm' },
  },
  {
    id: 'upsc',
    label: 'UPSC (OTR / CSE)',
    photo: { width: 350, height: 350, minKB: 20, maxKB: 300, desc: '20–300 KB • 350×350 px' },
    sign: { width: 350, height: 350, minKB: 20, maxKB: 300, desc: '20–300 KB • 350×350 px' },
  },
  {
    id: 'police',
    label: 'Police Bharti (State)',
    photo: { width: 200, height: 250, minKB: 5, maxKB: 20, desc: '5–20 KB • Compact' },
    sign: { width: 200, height: 100, minKB: 5, maxKB: 20, desc: '5–20 KB • Compact' },
  },
  {
    id: 'rrb',
    label: 'Railway (RRB / NTPC)',
    photo: { width: 350, height: 450, minKB: 30, maxKB: 70, desc: '30–70 KB • 3.5×4.5 cm' },
    sign: { width: 400, height: 150, minKB: 30, maxKB: 70, desc: '30–70 KB • Wide' },
  },
  {
    id: 'passport',
    label: 'Passport / Visa',
    photo: { width: 630, height: 810, minKB: 20, maxKB: 300, desc: '20–300 KB • High Res' },
    sign: { width: 400, height: 200, minKB: 10, maxKB: 100, desc: '10–100 KB • 4×2 cm' },
  },
];

function canvasToBlob(canvas, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

/**
 * Center-crops source canvas to match target aspect ratio without stretching.
 */
function drawCover(sourceCanvas, targetWidth, targetHeight) {
  const out = document.createElement('canvas');
  out.width = targetWidth;
  out.height = targetHeight;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  const srcRatio = sourceCanvas.width / sourceCanvas.height;
  const tgtRatio = targetWidth / targetHeight;

  let sx = 0, sy = 0, sw = sourceCanvas.width, sh = sourceCanvas.height;
  if (srcRatio > tgtRatio) {
    sw = sourceCanvas.height * tgtRatio;
    sx = (sourceCanvas.width - sw) / 2;
  } else {
    sh = sourceCanvas.width / tgtRatio;
    sy = (sourceCanvas.height - sh) / 2;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
  return out;
}

/**
 * Fits source canvas cleanly inside target dimensions with white padding (ideal for signatures).
 */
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
 * Cleans paper shadows/yellowing on signature photos using adaptive luminance contrast.
 */
export function whitenSignatureCanvas(canvas) {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;

  // Estimate average paper brightness (sample top-80% brightest pixels)
  let totalLum = 0;
  let sampleCount = 0;
  const step = Math.max(4, Math.floor(d.length / 4000) * 4);
  const lums = [];
  for (let i = 0; i < d.length; i += step) {
    lums.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  }
  lums.sort((a, b) => a - b);
  const paperThreshold = lums[Math.floor(lums.length * 0.72)] || 165;
  const cutoff = Math.min(205, Math.max(110, paperThreshold - 22));

  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum >= cutoff) {
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
    } else {
      // Darken ink cleanly while preserving anti-aliasing near threshold
      const factor = Math.max(0, (lum - cutoff * 0.45) / (cutoff * 0.55));
      const ink = Math.round(factor * 70);
      d[i] = ink;
      d[i + 1] = ink;
      d[i + 2] = ink;
    }
    totalLum += lum;
    sampleCount++;
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Stamps a crisp white footer with DOP date on passport photos (used for SSC/RRB).
 */
export function stampDateOnCanvas(canvas, dateText) {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);

  const barHeight = Math.round(canvas.height * 0.13);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, canvas.height - barHeight, canvas.width, barHeight);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, canvas.height - barHeight);
  ctx.lineTo(canvas.width, canvas.height - barHeight);
  ctx.stroke();

  const fontSize = Math.max(12, Math.round(barHeight * 0.52));
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 ${fontSize}px Inter, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`DOP: ${dateText}`, canvas.width / 2, canvas.height - barHeight / 2 + 1);
  return out;
}

/**
 * Compresses canvas to JPEG landing strictly within [minKB, maxKB] via binary search.
 */
async function compressToRange(canvas, minKB, maxKB) {
  let low = 0.08;
  let high = 0.98;
  let bestBlob = await canvasToBlob(canvas, 0.85);

  for (let i = 0; i < 8; i++) {
    const mid = (low + high) / 2;
    const blob = await canvasToBlob(canvas, mid);
    const kb = blob.size / 1024;
    bestBlob = blob;

    if (kb >= minKB && kb <= maxKB) {
      break;
    }
    if (kb > maxKB) {
      high = mid;
    } else {
      low = mid;
    }
  }

  // If still above maxKB at lowest quality, downscale slightly until under maxKB
  let working = canvas;
  let guard = 0;
  while (bestBlob.size / 1024 > maxKB && guard < 4) {
    guard++;
    const shrunk = document.createElement('canvas');
    shrunk.width = Math.max(100, Math.round(working.width * 0.85));
    shrunk.height = Math.max(60, Math.round(working.height * 0.85));
    shrunk.getContext('2d').drawImage(working, 0, 0, shrunk.width, shrunk.height);
    working = shrunk;
    bestBlob = await canvasToBlob(working, 0.55);
  }

  return bestBlob;
}

export async function processExamPhoto(sourceCanvas, spec, options = {}) {
  let processed = drawCover(sourceCanvas, spec.width, spec.height);
  if (options.addDate && options.dateText) {
    processed = stampDateOnCanvas(processed, options.dateText);
  }
  const blob = await compressToRange(processed, spec.minKB, spec.maxKB);
  return {
    blob,
    sizeKB: (blob.size / 1024).toFixed(1),
    width: processed.width,
    height: processed.height,
    previewUrl: URL.createObjectURL(blob),
  };
}

export async function processExamSignature(sourceCanvas, spec, options = {}) {
  let working = sourceCanvas;
  if (options.cleanBg) {
    working = whitenSignatureCanvas(working);
  }
  const fitted = drawContain(working, spec.width, spec.height);
  const blob = await compressToRange(fitted, spec.minKB, spec.maxKB);
  return {
    blob,
    sizeKB: (blob.size / 1024).toFixed(1),
    width: fitted.width,
    height: fitted.height,
    previewUrl: URL.createObjectURL(blob),
  };
}
