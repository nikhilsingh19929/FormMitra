export const EXAM_PRESETS = [
  {
    id: 'ssc',
    label: 'SSC (CGL / GD / CHSL)',
    note: 'Note: Newer SSC OTR portals also require live webcam photo capture; saved signature guideline is ~6×2 cm (10–20 KB).',
    photo: { width: 350, height: 450, minKB: 20, maxKB: 50, desc: '20–50 KB • 350×450 px' },
    sign: { width: 600, height: 200, minKB: 10, maxKB: 20, desc: '10–20 KB • ~6×2 cm' },
  },
  {
    id: 'upsc',
    label: 'UPSC (OTR / CSE)',
    note: 'Verify latest OTR notification pixel bounds before final upload.',
    photo: { width: 350, height: 350, minKB: 20, maxKB: 300, desc: '20–300 KB • 350×350 px' },
    sign: { width: 350, height: 350, minKB: 20, maxKB: 300, desc: '20–300 KB • 350×350 px' },
  },
  {
    id: 'mh_police',
    label: 'Maharashtra Police Bharti',
    note: 'Check your unit advertisement for exact current KB caps.',
    photo: { width: 200, height: 250, minKB: 5, maxKB: 20, desc: '5–20 KB • 200×250 px' },
    sign: { width: 200, height: 100, minKB: 5, maxKB: 20, desc: '5–20 KB • 200×100 px' },
  },
  {
    id: 'rrb',
    label: 'Railway (RRB / NTPC)',
    note: '30–70 KB JPG specs for standard RRB application portals.',
    photo: { width: 350, height: 450, minKB: 30, maxKB: 70, desc: '30–70 KB • 350×450 px' },
    sign: { width: 400, height: 150, minKB: 30, maxKB: 70, desc: '30–70 KB • 400×150 px' },
  },
  {
    id: 'passport',
    label: 'Passport Seva (India)',
    note: 'Passport Seva accepts clean white-background square/portrait JPGs.',
    photo: { width: 630, height: 810, minKB: 20, maxKB: 300, desc: '20–300 KB • 630×810 px' },
    sign: { width: 400, height: 200, minKB: 10, maxKB: 100, desc: '10–100 KB • 400×200 px' },
  },
  {
    id: 'custom',
    label: 'Custom / Fix Rejected Upload',
    note: 'Enter exact Width, Height, Min KB & Max KB shown in the portal error message.',
    photo: { width: 350, height: 450, minKB: 20, maxKB: 50, desc: 'Custom Dimensions & KB' },
    sign: { width: 400, height: 200, minKB: 10, maxKB: 50, desc: 'Custom Dimensions & KB' },
  },
];

function canvasToBlob(canvas, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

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

export function whitenSignatureCanvas(canvas) {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;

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
      d[i] = d[i + 1] = d[i + 2] = 255;
    } else {
      const factor = Math.max(0, (lum - cutoff * 0.45) / (cutoff * 0.55));
      const ink = Math.round(factor * 70);
      d[i] = d[i + 1] = d[i + 2] = ink;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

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
  ctx.font = `700 ${fontSize}px system-ui, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`DOP: ${dateText}`, canvas.width / 2, canvas.height - barHeight / 2 + 1);
  return out;
}

/**
 * Compresses canvas to JPEG aiming strictly within [minKB, maxKB] without silently lying about final dimensions.
 */
async function compressToRange(canvas, minKB, maxKB) {
  let low = 0.08;
  let high = 1.0;
  let bestBlob = await canvasToBlob(canvas, 0.92);

  for (let i = 0; i < 9; i++) {
    const mid = (low + high) / 2;
    const blob = await canvasToBlob(canvas, mid);
    const kb = blob.size / 1024;
    bestBlob = blob;

    if (kb >= minKB && kb <= maxKB) break;
    if (kb > maxKB) high = mid;
    else low = mid;
  }

  // If even quality=1.0 is below minKB, keep max quality blob (don't fake size; validation will flag it!)
  // If still above maxKB at lowest quality, downscale dimensions and report TRUE final width/height
  let finalWidth = canvas.width;
  let finalHeight = canvas.height;
  let working = canvas;
  let guard = 0;

  while (bestBlob.size / 1024 > maxKB && guard < 4) {
    guard++;
    const shrunk = document.createElement('canvas');
    shrunk.width = Math.max(80, Math.round(working.width * 0.85));
    shrunk.height = Math.max(50, Math.round(working.height * 0.85));
    shrunk.getContext('2d').drawImage(working, 0, 0, shrunk.width, shrunk.height);
    if (working !== canvas) {
      working.width = 0;
      working.height = 0;
    }
    working = shrunk;
    finalWidth = shrunk.width;
    finalHeight = shrunk.height;
    bestBlob = await canvasToBlob(working, 0.55);
  }

  if (working !== canvas) {
    working.width = 0;
    working.height = 0;
  }

  return { blob: bestBlob, finalWidth, finalHeight };
}

function validateOutput(blob, actualW, actualH, spec) {
  const kb = blob.size / 1024;
  const issues = [];

  if (blob.type !== 'image/jpeg') {
    issues.push('Output is not JPEG format.');
  }
  if (actualW !== spec.width || actualH !== spec.height) {
    issues.push(`Dimensions adjusted to ${actualW}×${actualH}px (preset requires ${spec.width}×${spec.height}px).`);
  }
  if (kb < spec.minKB) {
    issues.push(`File is ${kb.toFixed(1)} KB — below the ${spec.minKB} KB minimum. Upload a sharper/more detailed photo.`);
  }
  if (kb > spec.maxKB) {
    issues.push(`File is ${kb.toFixed(1)} KB — exceeds ${spec.maxKB} KB maximum.`);
  }

  return { passed: issues.length === 0, issues };
}

export async function processExamPhoto(sourceCanvas, spec, options = {}) {
  let processed = drawCover(sourceCanvas, spec.width, spec.height);
  if (options.addDate && options.dateText) {
    const stamped = stampDateOnCanvas(processed, options.dateText);
    processed.width = 0;
    processed.height = 0;
    processed = stamped;
  }
  const { blob, finalWidth, finalHeight } = await compressToRange(processed, spec.minKB, spec.maxKB);
  processed.width = 0;
  processed.height = 0;

  return {
    blob,
    sizeKB: (blob.size / 1024).toFixed(1),
    width: finalWidth,
    height: finalHeight,
    previewUrl: URL.createObjectURL(blob),
    validation: validateOutput(blob, finalWidth, finalHeight, spec),
  };
}

export async function processExamSignature(sourceCanvas, spec, options = {}) {
  let working = sourceCanvas;
  let createdTemp = false;
  if (options.cleanBg) {
    working = whitenSignatureCanvas(sourceCanvas);
    createdTemp = true;
  }
  const fitted = drawContain(working, spec.width, spec.height);
  if (createdTemp) {
    working.width = 0;
    working.height = 0;
  }
  const { blob, finalWidth, finalHeight } = await compressToRange(fitted, spec.minKB, spec.maxKB);
  fitted.width = 0;
  fitted.height = 0;

  return {
    blob,
    sizeKB: (blob.size / 1024).toFixed(1),
    width: finalWidth,
    height: finalHeight,
    previewUrl: URL.createObjectURL(blob),
    validation: validateOutput(blob, finalWidth, finalHeight, spec),
  };
}
