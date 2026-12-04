/**
 * Native client-side CamScanner-class photometric enhancement engine.
 * Pure pixel-buffer algorithms (works identically in Browser Canvas, Chrome MV3 Extension, and Node tests):
 *  1. Illumination & shadow estimation via separable O(W*H) morphological closing on a proxy frame
 *  2. Per-channel background division + white-balance (preserves colored stamps, ink, highlighters)
 *  3. Edge-thresholded unsharp masking (sharpens glyphs without amplifying paper grain)
 *  4. Integral-image O(W*H) Sauvola local adaptive binarization with faint-ink protection
 *  5. Border clipping & ink-preservation quality metrics
 */

export const SCAN_MODES = Object.freeze({
  ORIGINAL: 'original',
  MAGIC_COLOR: 'magic-color',
  GRAYSCALE: 'grayscale',
  BW: 'bw',
});

export const SCAN_MODE_LIST = Object.freeze([
  SCAN_MODES.ORIGINAL,
  SCAN_MODES.MAGIC_COLOR,
  SCAN_MODES.GRAYSCALE,
  SCAN_MODES.BW,
]);

function clampByte(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

/**
 * Downscales RGBA buffer using bilinear area sampling so background estimation
 * runs in a few milliseconds regardless of source megapixel count.
 */
export function downscaleRgba(src, sw, sh, maxDim = 260) {
  const longest = Math.max(sw, sh);
  if (longest <= maxDim || sw <= 1 || sh <= 1) {
    return { data: new Uint8ClampedArray(src), width: sw, height: sh };
  }
  const scale = maxDim / longest;
  const dw = Math.max(8, Math.round(sw * scale));
  const dh = Math.max(8, Math.round(sh * scale));
  const dst = new Uint8ClampedArray(dw * dh * 4);

  const rx = sw / dw;
  const ry = sh / dh;

  for (let y = 0; y < dh; y++) {
    const sy0 = Math.floor(y * ry);
    const sy1 = Math.min(sh - 1, Math.max(sy0, Math.floor((y + 1) * ry) - 1));
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.floor(x * rx);
      const sx1 = Math.min(sw - 1, Math.max(sx0, Math.floor((x + 1) * rx) - 1));
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let sy = sy0; sy <= sy1; sy++) {
        const row = sy * sw;
        for (let sx = sx0; sx <= sx1; sx++) {
          const i = (row + sx) * 4;
          r += src[i];
          g += src[i + 1];
          b += src[i + 2];
          count++;
        }
      }
      const o = (y * dw + x) * 4;
      dst[o] = (r / count) | 0;
      dst[o + 1] = (g / count) | 0;
      dst[o + 2] = (b / count) | 0;
      dst[o + 3] = 255;
    }
  }
  return { data: dst, width: dw, height: dh };
}

/**
 * Bilinearly upsamples an RGBA buffer back to target dimensions.
 */
export function upscaleRgba(src, sw, sh, dw, dh) {
  if (sw === dw && sh === dh) return new Uint8ClampedArray(src);
  const dst = new Uint8ClampedArray(dw * dh * 4);
  const xRatio = sw > 1 ? (sw - 1) / Math.max(1, dw - 1) : 0;
  const yRatio = sh > 1 ? (sh - 1) / Math.max(1, dh - 1) : 0;

  for (let y = 0; y < dh; y++) {
    const sy = y * yRatio;
    const y0 = Math.min(sh - 1, sy | 0);
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = sy - y0;
    const fy1 = 1 - fy;

    for (let x = 0; x < dw; x++) {
      const sx = x * xRatio;
      const x0 = Math.min(sw - 1, sx | 0);
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = sx - x0;
      const w00 = (1 - fx) * fy1;
      const w10 = fx * fy1;
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;

      const o = (y * dw + x) * 4;
      dst[o] = (src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11) | 0;
      dst[o + 1] = (src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11) | 0;
      dst[o + 2] = (src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11) | 0;
      dst[o + 3] = 255;
    }
  }
  return dst;
}

/**
 * Exact O(N) 1D sliding window extremum (van Herk / monotonic deque) over a single plane.
 */
function slidingExtremum1D(src, dst, len, stride, offset, radius, isMax) {
  const deque = new Int32Array(len);
  let head = 0;
  let tail = 0;

  // Prime first `radius` samples
  const initEnd = Math.min(len - 1, radius);
  for (let i = 0; i <= initEnd; i++) {
    const val = src[offset + i * stride];
    while (tail > head) {
      const backVal = src[offset + deque[tail - 1] * stride];
      if (isMax ? backVal <= val : backVal >= val) tail--;
      else break;
    }
    deque[tail++] = i;
  }

  for (let i = 0; i < len; i++) {
    const enter = i + radius;
    if (enter > initEnd && enter < len) {
      const val = src[offset + enter * stride];
      while (tail > head) {
        const backVal = src[offset + deque[tail - 1] * stride];
        if (isMax ? backVal <= val : backVal >= val) tail--;
        else break;
      }
      deque[tail++] = enter;
    }
    const leave = i - radius - 1;
    if (head < tail && deque[head] <= leave) {
      head++;
    }
    dst[offset + i * stride] = src[offset + deque[head] * stride];
  }
}

function morphFilterChannel(plane, width, height, radius, isMax) {
  const horiz = new Uint8ClampedArray(width * height);
  const out = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    slidingExtremum1D(plane, horiz, width, 1, y * width, radius, isMax);
  }
  for (let x = 0; x < width; x++) {
    slidingExtremum1D(horiz, out, height, width, x, radius, isMax);
  }
  return out;
}

function boxSmoothChannel(plane, width, height, radius = 2) {
  if (radius <= 0) return plane;
  const horiz = new Uint8ClampedArray(width * height);
  const out = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let cnt = 0;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      for (let kx = x0; kx <= x1; kx++) {
        sum += plane[row + kx];
        cnt++;
      }
      horiz[row + x] = (sum / cnt) | 0;
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let sum = 0;
      let cnt = 0;
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(height - 1, y + radius);
      for (let ky = y0; ky <= y1; ky++) {
        sum += horiz[ky * width + x];
        cnt++;
      }
      out[y * width + x] = (sum / cnt) | 0;
    }
  }
  return out;
}

/**
 * Estimates slow-varying paper illumination & shadows using morphological closing
 * (dilation erases thin ink strokes; erosion restores shadow envelope).
 */
export function estimateIlluminationMap(rgba, width, height, options = {}) {
  const proxyMaxDim = options.proxyMaxDim ?? 240;
  const proxy = downscaleRgba(rgba, width, height, proxyMaxDim);
  const pw = proxy.width;
  const ph = proxy.height;
  const radius = options.closingRadius ?? Math.max(5, Math.round(Math.max(pw, ph) * 0.04));

  const pSize = pw * ph;
  const chR = new Uint8ClampedArray(pSize);
  const chG = new Uint8ClampedArray(pSize);
  const chB = new Uint8ClampedArray(pSize);
  for (let i = 0; i < pSize; i++) {
    const p = i * 4;
    chR[i] = proxy.data[p];
    chG[i] = proxy.data[p + 1];
    chB[i] = proxy.data[p + 2];
  }

  // Closing = Dilation -> Erosion -> Gentle smoothing to suppress step halos
  const bgR = boxSmoothChannel(morphFilterChannel(morphFilterChannel(chR, pw, ph, radius, true), pw, ph, radius, false), pw, ph, 2);
  const bgG = boxSmoothChannel(morphFilterChannel(morphFilterChannel(chG, pw, ph, radius, true), pw, ph, radius, false), pw, ph, 2);
  const bgB = boxSmoothChannel(morphFilterChannel(morphFilterChannel(chB, pw, ph, radius, true), pw, ph, radius, false), pw, ph, 2);

  const bgProxy = new Uint8ClampedArray(pSize * 4);
  for (let i = 0; i < pSize; i++) {
    const p = i * 4;
    bgProxy[p] = bgR[i];
    bgProxy[p + 1] = bgG[i];
    bgProxy[p + 2] = bgB[i];
    bgProxy[p + 3] = 255;
  }

  return upscaleRgba(bgProxy, pw, ph, width, height);
}

/**
 * Normalizes illumination by dividing image pixels by the estimated background map.
 * Uses a shadow floor & max-gain cap so deep shadow noise never explodes, and optionally
 * applies a soft paper-white snap + gentle contrast boost for crisp Magic Color output.
 */
export function applyIlluminationDivision(rgba, bgRgba, width, height, options = {}) {
  const targetWhite = options.targetWhite ?? 255;
  const shadowFloor = options.shadowFloor ?? 38;
  const maxGain = options.maxGain ?? 3.2;
  const whiteSnapStart = options.whiteSnapStart ?? 232;
  const contrastGain = options.contrastGain ?? 1.12;

  const total = width * height * 4;
  const out = new Uint8ClampedArray(total);

  for (let i = 0; i < total; i += 4) {
    const br = Math.max(shadowFloor, bgRgba[i]);
    const bg = Math.max(shadowFloor, bgRgba[i + 1]);
    const bb = Math.max(shadowFloor, bgRgba[i + 2]);

    const gr = Math.min(maxGain, targetWhite / br);
    const gg = Math.min(maxGain, targetWhite / bg);
    const gb = Math.min(maxGain, targetWhite / bb);

    let r = rgba[i] * gr;
    let g = rgba[i + 1] * gg;
    let b = rgba[i + 2] * gb;

    // Gentle S-curve midtone punch & paper-white cleanup without losing colored ink
    if (contrastGain !== 1) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum >= whiteSnapStart) {
        const t = Math.min(1, (lum - whiteSnapStart) / (255 - whiteSnapStart));
        const boost = 1 + t * 0.14;
        r *= boost;
        g *= boost;
        b *= boost;
      } else {
        // Slightly deepen dark foreground strokes relative to clean paper
        const pivot = 148;
        r = pivot + (r - pivot) * contrastGain;
        g = pivot + (g - pivot) * contrastGain;
        b = pivot + (b - pivot) * contrastGain;
      }
    }

    out[i] = clampByte(r);
    out[i + 1] = clampByte(g);
    out[i + 2] = clampByte(b);
    out[i + 3] = 255;
  }
  return out;
}

/**
 * Separable 3-tap Gaussian blur + edge-thresholded unsharp mask.
 * Enhances glyph edges while leaving blank paper grain untouched.
 */
export function applyUnsharpMask(rgba, width, height, amount = 0.42, threshold = 6) {
  if (amount <= 0 || width < 3 || height < 3) return new Uint8ClampedArray(rgba);
  const total = width * height * 4;
  const tmp = new Float32Array(total);
  const blur = new Float32Array(total);

  // Horizontal [0.25, 0.5, 0.25]
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < width - 1 ? x + 1 : width - 1;
      const im = (row + xm) * 4;
      const ic = (row + x) * 4;
      const ip = (row + xp) * 4;
      tmp[ic] = rgba[im] * 0.25 + rgba[ic] * 0.5 + rgba[ip] * 0.25;
      tmp[ic + 1] = rgba[im + 1] * 0.25 + rgba[ic + 1] * 0.5 + rgba[ip + 1] * 0.25;
      tmp[ic + 2] = rgba[im + 2] * 0.25 + rgba[ic + 2] * 0.5 + rgba[ip + 2] * 0.25;
    }
  }

  // Vertical [0.25, 0.5, 0.25]
  for (let y = 0; y < height; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y < height - 1 ? y + 1 : height - 1;
    for (let x = 0; x < width; x++) {
      const im = (ym * width + x) * 4;
      const ic = (y * width + x) * 4;
      const ip = (yp * width + x) * 4;
      blur[ic] = tmp[im] * 0.25 + tmp[ic] * 0.5 + tmp[ip] * 0.25;
      blur[ic + 1] = tmp[im + 1] * 0.25 + tmp[ic + 1] * 0.5 + tmp[ip + 1] * 0.25;
      blur[ic + 2] = tmp[im + 2] * 0.25 + tmp[ic + 2] * 0.5 + tmp[ip + 2] * 0.25;
    }
  }

  const out = new Uint8ClampedArray(total);
  for (let i = 0; i < total; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = rgba[i + c] - blur[i + c];
      out[i + c] = Math.abs(diff) > threshold ? clampByte(rgba[i + c] + diff * amount) : rgba[i + c];
    }
    out[i + 3] = 255;
  }
  return out;
}

/**
 * Converts RGBA buffer to neutral grayscale RGBA.
 */
export function convertToGrayscaleRgba(rgba, width, height) {
  const total = width * height * 4;
  const out = new Uint8ClampedArray(total);
  for (let i = 0; i < total; i += 4) {
    const lum = clampByte(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
    out[i] = lum;
    out[i + 1] = lum;
    out[i + 2] = lum;
    out[i + 3] = 255;
  }
  return out;
}

function runSauvolaPass(lum, sum, sqSum, width, height, winR, k, R) {
  const n = width * height;
  const out = new Uint8ClampedArray(n * 4);
  const w1 = width + 1;
  let darkCount = 0;

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - winR);
    const y1 = Math.min(height - 1, y + winR);
    const r0 = y0 * w1;
    const r1 = (y1 + 1) * w1;
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - winR);
      const x1 = Math.min(width - 1, x + winR);
      const count = (y1 - y0 + 1) * (x1 - x0 + 1);

      const s = sum[r1 + x1 + 1] - sum[r0 + x1 + 1] - sum[r1 + x0] + sum[r0 + x0];
      const sq = sqSum[r1 + x1 + 1] - sqSum[r0 + x1 + 1] - sqSum[r1 + x0] + sqSum[r0 + x0];

      const mean = s / count;
      const variance = Math.max(0, sq / count - mean * mean);
      const std = Math.sqrt(variance);
      const thresh = mean * (1 + k * (std / R - 1));

      const idx = y * width + x;
      const isInk = lum[idx] <= thresh;
      if (isInk) darkCount++;
      const v = isInk ? 0 : 255;
      const p = idx * 4;
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
      out[p + 3] = 255;
    }
  }
  return { out, darkCount };
}

/**
 * O(W*H) integral-image Sauvola local adaptive thresholding with faint-ink safeguard.
 * Automatically backs off threshold aggressiveness if faint handwriting would vanish.
 */
export function applySauvolaBinarization(rgba, width, height, options = {}) {
  const n = width * height;
  const lum = new Uint8ClampedArray(n);
  let minLum = 255;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const l = clampByte(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
    lum[i] = l;
    if (l < minLum) minLum = l;
  }

  const w1 = width + 1;
  const sum = new Float64Array(w1 * (height + 1));
  const sqSum = new Float64Array(w1 * (height + 1));

  for (let y = 1; y <= height; y++) {
    let rowSum = 0;
    let rowSq = 0;
    const srcRow = (y - 1) * width;
    const dstRow = y * w1;
    const prevRow = (y - 1) * w1;
    for (let x = 1; x <= width; x++) {
      const v = lum[srcRow + x - 1];
      rowSum += v;
      rowSq += v * v;
      sum[dstRow + x] = sum[prevRow + x] + rowSum;
      sqSum[dstRow + x] = sqSum[prevRow + x] + rowSq;
    }
  }

  const winR = options.windowRadius ?? Math.max(7, Math.min(20, Math.round(Math.min(width, height) * 0.02)));
  const k = options.k ?? 0.20;
  const R = options.R ?? 128;

  let pass = runSauvolaPass(lum, sum, sqSum, width, height, winR, k, R);
  // Faint-ink protection: if almost zero ink survived despite visible darker content, soften k
  if (pass.darkCount / Math.max(1, n) < 0.002 && minLum < 165) {
    pass = runSauvolaPass(lum, sum, sqSum, width, height, winR, 0.06, R);
  }
  return pass.out;
}

/**
 * Computes practical non-reference scan quality signals:
 *  - borderInkRatio: detects dark strokes touching outer 2.5% margins (edge clipping risk)
 *  - darkInkRatio: detects faint/washed-out text
 *  - clippedWhiteRatio: fraction of near-white background pixels
 */
export function computeScanQualityMetrics(rgba, width, height) {
  const n = width * height;
  if (!n) {
    return { borderInkRatio: 0, darkInkRatio: 0, clippedWhiteRatio: 0, warnings: [] };
  }
  const marginX = Math.max(2, Math.round(width * 0.025));
  const marginY = Math.max(2, Math.round(height * 0.025));

  let darkInk = 0;
  let clippedWhite = 0;
  let borderPixels = 0;
  let borderDark = 0;

  for (let y = 0; y < height; y++) {
    const inYMargin = y < marginY || y >= height - marginY;
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const lum = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
      if (lum <= 105) darkInk++;
      if (lum >= 250) clippedWhite++;
      if (inYMargin || x < marginX || x >= width - marginX) {
        borderPixels++;
        if (lum <= 110) borderDark++;
      }
    }
  }

  const borderInkRatio = borderPixels ? borderDark / borderPixels : 0;
  const darkInkRatio = darkInk / n;
  const clippedWhiteRatio = clippedWhite / n;
  const warnings = [];
  if (borderInkRatio > 0.18) warnings.push('possible_edge_clipping');
  if (darkInkRatio < 0.0015) warnings.push('low_ink_contrast');

  return {
    borderInkRatio: Number(borderInkRatio.toFixed(4)),
    darkInkRatio: Number(darkInkRatio.toFixed(4)),
    clippedWhiteRatio: Number(clippedWhiteRatio.toFixed(4)),
    warnings,
  };
}

/**
 * Pure pixel-buffer enhancement pipeline supporting:
 *  - 'original'     : untouched pixels
 *  - 'magic-color'  : deshadowed white paper + vivid stamps/ink + subtle sharpening
 *  - 'grayscale'    : deshadowed neutral grayscale + subtle sharpening
 *  - 'bw'           : deshadowed + integral-image Sauvola adaptive binarization
 */
export function enhanceDocumentPixels(rgba, width, height, mode = SCAN_MODES.MAGIC_COLOR, options = {}) {
  const safeMode = SCAN_MODE_LIST.includes(mode) ? mode : SCAN_MODES.MAGIC_COLOR;
  if (safeMode === SCAN_MODES.ORIGINAL || !width || !height) {
    const copy = new Uint8ClampedArray(rgba);
    return {
      data: copy,
      mode: safeMode,
      quality: computeScanQualityMetrics(copy, width, height),
    };
  }

  const bgMap = estimateIlluminationMap(rgba, width, height, options);
  const gentle = Boolean(options.gentleSharpen || options.source === 'whatsapp');
  const normalized = applyIlluminationDivision(rgba, bgMap, width, height, {
    contrastGain: safeMode === SCAN_MODES.BW ? 1.05 : gentle ? 1.08 : 1.12,
    whiteSnapStart: safeMode === SCAN_MODES.BW ? 242 : 232,
    ...options,
  });

  const sharpAmount = gentle ? 0.26 : 0.42;
  const sharpThreshold = gentle ? 10 : 6;

  let out;
  if (safeMode === SCAN_MODES.BW) {
    const sharpened = applyUnsharpMask(normalized, width, height, gentle ? 0.16 : 0.25, gentle ? 10 : 8);
    out = applySauvolaBinarization(sharpened, width, height, options);
  } else if (safeMode === SCAN_MODES.GRAYSCALE) {
    const gray = convertToGrayscaleRgba(normalized, width, height);
    out = applyUnsharpMask(gray, width, height, sharpAmount, sharpThreshold);
  } else {
    out = applyUnsharpMask(normalized, width, height, sharpAmount, sharpThreshold);
  }

  return {
    data: out,
    mode: safeMode,
    quality: computeScanQualityMetrics(out, width, height),
  };
}

/**
 * Canvas wrapper for browser & Chrome extension usage.
 * Never mutates `sourceCanvas`; returns a fresh canvas plus quality telemetry.
 */
export function enhanceDocumentCanvas(sourceCanvas, mode = SCAN_MODES.MAGIC_COLOR, options = {}) {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const w = sourceCanvas?.width || 0;
  const h = sourceCanvas?.height || 0;
  if (!sourceCanvas || !w || !h) {
    return { canvas: sourceCanvas, mode, quality: { borderInkRatio: 0, darkInkRatio: 0, clippedWhiteRatio: 0, warnings: [] }, enhanceMs: 0 };
  }

  if (mode === SCAN_MODES.ORIGINAL) {
    const copy = document.createElement('canvas');
    copy.width = w;
    copy.height = h;
    copy.getContext('2d').drawImage(sourceCanvas, 0, 0);
    const sctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
    const img = sctx.getImageData(0, 0, w, h);
    return {
      canvas: copy,
      mode: SCAN_MODES.ORIGINAL,
      quality: computeScanQualityMetrics(img.data, w, h),
      enhanceMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs),
    };
  }

  const sctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const srcImg = sctx.getImageData(0, 0, w, h);
  const res = enhanceDocumentPixels(srcImg.data, w, h, mode, options);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const octx = outCanvas.getContext('2d');
  const outImg = octx.createImageData(w, h);
  outImg.data.set(res.data);
  octx.putImageData(outImg, 0, 0);

  return {
    canvas: outCanvas,
    mode: res.mode,
    quality: res.quality,
    enhanceMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs),
  };
}
