/**
 * End-to-End Document Processing, Restoration, Understanding, Verification & Export Pipeline.
 * Implements stages B -> Z cleanly in pure JavaScript (works in Browser Canvas, Chrome Extension, and Node tests).
 */

import jsQR from 'jsqr';
import {
  SCAN_MODES,
  estimateIlluminationMap,
  applyIlluminationDivision,
  applyUnsharpMask,
  convertToGrayscaleRgba,
  applySauvolaBinarization,
  computeScanQualityMetrics,
  enhanceDocumentPixels,
} from './docEnhancer.js';
import { lookupIndianPincode } from './indianPincode.js';
import { detectIdentityConflict, verifyIcaoCheckDigit } from './aadhaarOcr.js';

export const PIPELINE_VERSIONS = Object.freeze({
  ORIGINAL: 'original',
  COLOUR: 'colour',
  GRAYSCALE: 'grayscale',
  TEXT: 'text',
});

export const DEFECT_TYPES = Object.freeze({
  SHADOWS: 'shadows_uneven_lighting',
  GLARE: 'glare_reflection',
  NOISE_BLUR: 'noise_blur',
  CREASE_BLEED: 'crease_stain_bleedthrough',
  FINGER_BG: 'finger_background_artifacts',
  PERSPECTIVE: 'perspective_tilt',
  CURVATURE: 'page_curvature',
});

function clampByte(v) {
  return v <= 0 ? 0 : v >= 255 ? 255 : v | 0;
}

function lumaAt(rgba, i) {
  return 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
}

function getCanvasRgba(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

function rgbaToCanvas(rgba, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  img.data.set(rgba);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * B: Preserve Original at Full Resolution
 * Captures immutable metadata about the original source document before any warping/restoration.
 */
export function captureOriginalMetadata(entry = {}, width = 0, height = 0) {
  const file = entry?.file || entry;
  return {
    preserved: true,
    fileName: entry?.name || file?.name || 'document',
    mimeType: file?.type || (entry?.isPdf ? 'application/pdf' : 'image/unknown'),
    fileSizeBytes: typeof file?.size === 'number' ? file.size : 0,
    originalWidth: width,
    originalHeight: height,
    megapixels: width && height ? Number(((width * height) / 1e6).toFixed(2)) : 0,
    capturedAt: Date.now(),
  };
}

/**
 * C: Input Quality Assessment
 * Measures resolution, blur/sharpness, uneven lighting/shadows, glare, sensor noise, and edge clipping.
 */
export function assessInputQuality(rgba, width, height, meta = {}) {
  if (!rgba || !width || !height) {
    return {
      score: 0,
      level: 'poor',
      metrics: {
        width: 0,
        height: 0,
        minDim: 0,
        isLowRes: true,
        sharpnessScore: 0,
        illuminationVariance: 0,
        shadowRatio: 0,
        glareRatio: 0,
        noiseScore: 0,
        borderInkRatio: 0,
      },
      warnings: ['empty_input'],
    };
  }

  const n = width * height;
  const step = Math.max(1, Math.floor(Math.sqrt(n / 25000)));
  const gridCols = 4;
  const gridRows = 4;
  const blockSum = new Float64Array(gridCols * gridRows);
  const blockCnt = new Int32Array(gridCols * gridRows);

  let glareCount = 0;
  let shadowCount = 0;
  let sampleCount = 0;
  let lapSum = 0;
  let lapCount = 0;
  let noiseAccum = 0;
  let noiseCount = 0;

  for (let y = 1; y < height - 1; y += step) {
    const gr = Math.min(gridRows - 1, Math.floor((y / height) * gridRows));
    for (let x = 1; x < width - 1; x += step) {
      const gc = Math.min(gridCols - 1, Math.floor((x / width) * gridCols));
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      blockSum[gr * gridCols + gc] += lum;
      blockCnt[gr * gridCols + gc]++;
      sampleCount++;

      if (lum >= 242 && chroma <= 12) glareCount++;
      if (lum <= 95) shadowCount++;

      const lumL = lumaAt(rgba, idx - 4);
      const lumR = lumaAt(rgba, idx + 4);
      const lumU = lumaAt(rgba, idx - width * 4);
      const lumD = lumaAt(rgba, idx + width * 4);
      const lap = Math.abs(4 * lum - lumL - lumR - lumU - lumD);
      lapSum += lap;
      lapCount++;

      // Flat-patch residual detects grain/compression noise without counting crisp text edges
      if (Math.abs(lumL - lumR) < 18 && Math.abs(lumU - lumD) < 18) {
        noiseAccum += lap;
        noiseCount++;
      }
    }
  }

  const blockMeans = [];
  for (let i = 0; i < gridCols * gridRows; i++) {
    if (blockCnt[i] > 0) blockMeans.push(blockSum[i] / blockCnt[i]);
  }
  const meanAll = blockMeans.length ? blockMeans.reduce((a, b) => a + b, 0) / blockMeans.length : 128;
  const illuminationVariance = blockMeans.length
    ? Math.sqrt(blockMeans.reduce((s, m) => s + (m - meanAll) * (m - meanAll), 0) / blockMeans.length)
    : 0;

  const minDim = Math.min(width, height);
  const maxDim = Math.max(width, height);
  const isLowRes = minDim < 360 || maxDim < 520;
  const sharpnessScore = lapCount ? Number((lapSum / lapCount).toFixed(2)) : 0;
  const noiseScore = noiseCount ? Number((noiseAccum / noiseCount).toFixed(2)) : 0;
  const glareRatio = sampleCount ? Number((glareCount / sampleCount).toFixed(4)) : 0;
  const shadowRatio = sampleCount ? Number((shadowCount / sampleCount).toFixed(4)) : 0;

  const scanMetrics = computeScanQualityMetrics(rgba, width, height);

  let score = 92;
  const warnings = [];
  if (isLowRes && !meta.isPdf) {
    score -= 22;
    warnings.push('low_resolution');
  }
  if (sharpnessScore < 7.5) {
    score -= 20;
    warnings.push('soft_or_blurry');
  }
  if (illuminationVariance > 22) {
    score -= Math.min(20, Math.round((illuminationVariance - 20) * 0.55));
    warnings.push('uneven_lighting');
  }
  if (glareRatio > 0.22 && meanAll < 215) {
    score -= 12;
    warnings.push('possible_glare');
  }
  if (noiseScore > 9.5) {
    score -= 10;
    warnings.push('elevated_noise');
  }
  if (scanMetrics.warnings.includes('possible_edge_clipping')) {
    score -= 8;
    warnings.push('possible_edge_clipping');
  }

  score = Math.max(5, Math.min(100, score));
  const level = score >= 75 ? 'good' : score >= 50 ? 'fair' : 'poor';

  return {
    score,
    level,
    metrics: {
      width,
      height,
      minDim,
      maxDim,
      isLowRes,
      meanLuminance: Number(meanAll.toFixed(1)),
      sharpnessScore,
      illuminationVariance: Number(illuminationVariance.toFixed(2)),
      shadowRatio,
      glareRatio,
      noiseScore,
      borderInkRatio: scanMetrics.borderInkRatio,
    },
    warnings,
  };
}

/**
 * D: Document Type and Defect Classification
 * Classifies document structure (ID card, full page, receipt/table, handwritten, digital PDF)
 * and active defect classes to route geometry + restoration modules accurately.
 */
export function classifyDocumentAndDefects(rgba, width, height, inputQuality, context = {}) {
  const aspect = width && height ? Math.max(width, height) / Math.min(width, height) : 1.5;
  let docCategory = context.isDigitalPdf ? 'digital-pdf' : 'id-card';
  if (!context.isDigitalPdf) {
    if (context.kind === 'document-page' || (height > width * 1.25 && aspect > 1.2 && width >= 900 && !context.looksLikeCard)) {
      docCategory = 'document-page';
    } else if (aspect >= 1.38 && aspect <= 1.78) {
      docCategory = 'id-card';
    }
  }

  const m = inputQuality?.metrics || {};
  const defects = [];

  if (m.illuminationVariance > 16 || m.shadowRatio > 0.14) {
    defects.push(DEFECT_TYPES.SHADOWS);
  }
  if (m.glareRatio > 0.14 && m.meanLuminance < 228) {
    defects.push(DEFECT_TYPES.GLARE);
  }
  if (m.sharpnessScore < 9.5 || m.noiseScore > 7.5) {
    defects.push(DEFECT_TYPES.NOISE_BLUR);
  }

  // Probe perimeter skin-tone / dark background clutter & interior low-contrast bleed-through
  if (rgba && width >= 40 && height >= 40) {
    let borderClutter = 0;
    let borderSamples = 0;
    const edgeW = Math.max(2, Math.round(width * 0.035));
    const edgeH = Math.max(2, Math.round(height * 0.035));
    const step = Math.max(1, Math.floor(Math.min(width, height) / 90));

    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const onEdge = x < edgeW || x >= width - edgeW || y < edgeH || y >= height - edgeH;
        if (!onEdge) continue;
        const p = (y * width + x) * 4;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const skinLike = r > 95 && g > 45 && b > 25 && r > g + 12 && g > b + 6 && lum < 225;
        const darkBg = lum < 95;
        if (skinLike || darkBg) borderClutter++;
        borderSamples++;
      }
    }
    if (borderSamples > 0 && borderClutter / borderSamples > 0.16) {
      defects.push(DEFECT_TYPES.FINGER_BG);
    }

    // Check mid-tone gray/yellow stain or bleed-through density in interior
    let midStain = 0;
    let brightPaper = 0;
    let intSamples = 0;
    for (let y = edgeH * 2; y < height - edgeH * 2; y += step * 2) {
      for (let x = edgeW * 2; x < width - edgeW * 2; x += step * 2) {
        const p = (y * width + x) * 4;
        const lum = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
        if (lum >= 145 && lum <= 205) midStain++;
        if (lum > 210) brightPaper++;
        intSamples++;
      }
    }
    if (intSamples > 0 && midStain / intSamples >= 0.04 && brightPaper / intSamples >= 0.20) {
      defects.push(DEFECT_TYPES.CREASE_BLEED);
    }
  }

  // Perspective / curvature hints
  if (context.wasWarped === false && context.quadConfidence < 0.92) {
    defects.push(DEFECT_TYPES.PERSPECTIVE);
  }
  const curveProfile = rgba && width >= 64 && height >= 64 ? detectPageCurvature(rgba, width, height) : { maxCurvePx: 0, hasCurvature: false };
  if (curveProfile.hasCurvature) {
    defects.push(DEFECT_TYPES.CURVATURE);
  }

  return {
    docCategory,
    defects,
    curvature: curveProfile,
  };
}

/**
 * Estimates vertical bowing/curvature across horizontal bands so flat cards remain untouched
 * while curved pages/book spreads are accurately detected.
 */
export function detectPageCurvature(rgba, width, height) {
  if (!rgba || width < 64 || height < 64) {
    return { hasCurvature: false, maxCurvePx: 0, columnShifts: [] };
  }
  const cols = 9;
  const colW = Math.max(4, Math.floor(width / cols));
  const centroids = [];

  for (let c = 0; c < cols; c++) {
    const xStart = c * colW + 1;
    const xEnd = Math.min(width - 1, (c + 1) * colW - 1);
    let weightedY = 0;
    let weightSum = 0;

    for (let y = 4; y < height - 4; y += 2) {
      let rowEdge = 0;
      for (let x = xStart; x < xEnd; x += 2) {
        const idx = (y * width + x) * 4;
        const idxU = ((y - 2) * width + x) * 4;
        const diff = Math.abs(lumaAt(rgba, idx) - lumaAt(rgba, idxU));
        if (diff > 24) rowEdge += diff;
      }
      if (rowEdge > 0) {
        weightedY += y * rowEdge;
        weightSum += rowEdge;
      }
    }
    centroids.push(weightSum > 0 ? weightedY / weightSum : height / 2);
  }

  if (centroids.length < 5) {
    return { hasCurvature: false, maxCurvePx: 0, columnShifts: [] };
  }

  // Fit linear baseline through outer columns (remove rigid tilt before measuring true arch curvature)
  const leftAnchor = (centroids[0] + centroids[1]) / 2;
  const rightAnchor = (centroids[cols - 1] + centroids[cols - 2]) / 2;
  const residuals = centroids.map((cy, idx) => {
    const t = idx / (cols - 1);
    const linearY = leftAnchor + (rightAnchor - leftAnchor) * t;
    return cy - linearY;
  });

  const maxResidual = Math.max(...residuals.map((r) => Math.abs(r)));
  // Smooth arch check: reject jagged jumps caused by photos/table lines and clamp realistic page bow
  let maxAdjacentJump = 0;
  for (let i = 1; i < residuals.length; i++) {
    maxAdjacentJump = Math.max(maxAdjacentJump, Math.abs(residuals[i] - residuals[i - 1]));
  }
  const centerMean = (residuals[3] + residuals[4] + residuals[5]) / 3;
  const hasCurvature =
    Math.abs(centerMean) >= Math.max(4, height * 0.015) &&
    maxResidual <= height * 0.14 &&
    maxAdjacentJump <= Math.max(8, height * 0.05);

  return {
    hasCurvature,
    maxCurvePx: Number(maxResidual.toFixed(2)),
    columnShifts: residuals.map((r) => Number(r.toFixed(2))),
  };
}

/**
 * G: Curved Page Dewarping
 * Unbends arched/curved horizontal baselines using smooth column displacement resampling.
 */
export function dewarpCurvedPagePixels(rgba, width, height, options = {}) {
  const curve = options.curveProfile || detectPageCurvature(rgba, width, height);
  const shouldApply = options.force === true || (curve.hasCurvature && options.allowDewarp !== false);
  if (!shouldApply || !curve.columnShifts?.length || width < 32 || height < 32) {
    return {
      data: new Uint8ClampedArray(rgba),
      width,
      height,
      wasDewarped: false,
      maxCurvePx: curve.maxCurvePx || 0,
    };
  }

  const shifts = curve.columnShifts;
  const cols = shifts.length;
  const out = new Uint8ClampedArray(rgba.length);

  for (let x = 0; x < width; x++) {
    const pos = (x / Math.max(1, width - 1)) * (cols - 1);
    const i0 = Math.min(cols - 1, Math.floor(pos));
    const i1 = Math.min(cols - 1, i0 + 1);
    const ft = pos - i0;
    const baseShift = shifts[i0] * (1 - ft) + shifts[i1] * ft;

    for (let y = 0; y < height; y++) {
      // Taper shift to 0 at extreme top/bottom borders so outer frame doesn't tear
      const vy = y / Math.max(1, height - 1);
      const envelope = Math.sin(Math.PI * vy);
      const sy = y + baseShift * envelope;

      const outIdx = (y * width + x) * 4;
      if (sy < 0 || sy >= height - 1) {
        out[outIdx] = 255;
        out[outIdx + 1] = 255;
        out[outIdx + 2] = 255;
        out[outIdx + 3] = 255;
        continue;
      }

      const y0 = sy | 0;
      const y1 = Math.min(height - 1, y0 + 1);
      const fy = sy - y0;
      const p0 = (y0 * width + x) * 4;
      const p1 = (y1 * width + x) * 4;

      out[outIdx] = clampByte(rgba[p0] * (1 - fy) + rgba[p1] * fy);
      out[outIdx + 1] = clampByte(rgba[p0 + 1] * (1 - fy) + rgba[p1 + 1] * fy);
      out[outIdx + 2] = clampByte(rgba[p0 + 2] * (1 - fy) + rgba[p1 + 2] * fy);
      out[outIdx + 3] = 255;
    }
  }

  return {
    data: out,
    width,
    height,
    wasDewarped: true,
    maxCurvePx: curve.maxCurvePx,
  };
}

export function dewarpCurvedPageCanvas(canvas, options = {}) {
  if (!canvas?.width || !canvas?.height) {
    return { canvas, wasDewarped: false, maxCurvePx: 0 };
  }
  const rgba = getCanvasRgba(canvas);
  const res = dewarpCurvedPagePixels(rgba, canvas.width, canvas.height, options);
  if (!res.wasDewarped) {
    return { canvas, wasDewarped: false, maxCurvePx: res.maxCurvePx };
  }
  return {
    canvas: rgbaToCanvas(res.data, res.width, res.height),
    wasDewarped: true,
    maxCurvePx: res.maxCurvePx,
  };
}

/**
 * J: Glare and Reflection Removal
 * Compresses specular lamination hotspots without washing out surrounding ink strokes.
 */
export function removeGlareAndReflections(rgba, width, height, strength = 0.65) {
  const out = new Uint8ClampedArray(rgba);
  if (width < 5 || height < 5 || strength <= 0) return out;

  // Compute local 5x5 minimum luminance to recover ink contrast near glare edges
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      // Specular glare hotspot: near-white low-chroma bloom adjacent to darker ink/paper
      if (lum >= 234 && chroma <= 16) {
        let minNeighborLum = 255;
        let avgR = 0;
        let avgG = 0;
        let avgB = 0;
        let cnt = 0;
        for (let dy = -2; dy <= 2; dy += 2) {
          const ny = Math.max(0, Math.min(height - 1, y + dy));
          for (let dx = -2; dx <= 2; dx += 2) {
            if (dx === 0 && dy === 0) continue;
            const nx = Math.max(0, Math.min(width - 1, x + dx));
            const ni = (ny * width + nx) * 4;
            const nl = 0.299 * rgba[ni] + 0.587 * rgba[ni + 1] + 0.114 * rgba[ni + 2];
            if (nl < minNeighborLum) minNeighborLum = nl;
            avgR += rgba[ni];
            avgG += rgba[ni + 1];
            avgB += rgba[ni + 2];
            cnt++;
          }
        }
        // Only pull down glare when local neighborhood contains darker content (avoids altering clean white margins)
        if (cnt > 0 && minNeighborLum < 195) {
          const blend = Math.min(0.75, strength * 0.65);
          out[i] = clampByte(r * (1 - blend) + (avgR / cnt) * blend);
          out[i + 1] = clampByte(g * (1 - blend) + (avgG / cnt) * blend);
          out[i + 2] = clampByte(b * (1 - blend) + (avgB / cnt) * blend);
        }
      }
    }
  }
  return out;
}

/**
 * K: Noise and Blur Handling
 * Edge-preserving impulse/grain smoothing followed by controlled glyph sharpening.
 */
export function handleNoiseAndBlur(rgba, width, height, { denoiseStrength = 0.45, sharpenAmount = 0.48 } = {}) {
  if (width < 3 || height < 3) return new Uint8ClampedArray(rgba);
  const denoised = new Uint8ClampedArray(rgba);

  if (denoiseStrength > 0) {
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = (y * width + x) * 4;
        const cLum = lumaAt(rgba, i);
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let wSum = 0;

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const ni = ((y + dy) * width + (x + dx)) * 4;
            const nLum = lumaAt(rgba, ni);
            // Bilateral range weight preserves hard glyph transitions while smoothing flat paper grain
            const diff = Math.abs(nLum - cLum);
            const w = diff < 26 ? 1 : 0.1;
            sumR += rgba[ni] * w;
            sumG += rgba[ni + 1] * w;
            sumB += rgba[ni + 2] * w;
            wSum += w;
          }
        }
        const avgR = sumR / wSum;
        const avgG = sumG / wSum;
        const avgB = sumB / wSum;
        denoised[i] = clampByte(rgba[i] * (1 - denoiseStrength) + avgR * denoiseStrength);
        denoised[i + 1] = clampByte(rgba[i + 1] * (1 - denoiseStrength) + avgG * denoiseStrength);
        denoised[i + 2] = clampByte(rgba[i + 2] * (1 - denoiseStrength) + avgB * denoiseStrength);
        denoised[i + 3] = 255;
      }
    }
  }

  return sharpenAmount > 0 ? applyUnsharpMask(denoised, width, height, sharpenAmount, 5) : denoised;
}

/**
 * L: Crease, Stain and Bleed-through Removal
 * Suppresses faint reverse-side bleed-through and paper stains toward local paper envelope
 * while protecting strong dark ink and vivid colored stamps.
 */
export function removeCreasesStainsAndBleedthrough(rgba, bgRgba, width, height, suppression = 0.65) {
  const out = new Uint8ClampedArray(rgba);
  if (!bgRgba || rgba.length !== bgRgba.length || suppression <= 0) return out;

  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const br = bgRgba[i];
    const bg = bgRgba[i + 1];
    const bb = bgRgba[i + 2];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const bgLum = 0.299 * br + 0.587 * bg + 0.114 * bb;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const contrast = bgLum - lum;

    // Faint bleed-through / yellowish crease: low-to-moderate contrast vs local paper & low chroma (not a vivid stamp!)
    if (contrast > 4 && contrast < 62 && chroma < 38 && lum > 118) {
      const pull = suppression * (1 - contrast / 70);
      out[i] = clampByte(r + (br - r) * pull);
      out[i + 1] = clampByte(g + (bg - g) * pull);
      out[i + 2] = clampByte(b + (bb - b) * pull);
    }
  }
  return out;
}

/**
 * M: Finger and Background Artifact Handling
 * Neutralizes skin-tone finger intrusions and dark desk background artifacts on outer perimeter strips
 * while guarding interior document ink.
 */
export function handleFingerAndBackgroundArtifacts(rgba, width, height, marginFrac = 0.032) {
  const out = new Uint8ClampedArray(rgba);
  if (width < 24 || height < 24) return out;

  const mx = Math.max(2, Math.round(width * marginFrac));
  const my = Math.max(2, Math.round(height * marginFrac));

  for (let y = 0; y < height; y++) {
    const inY = y < my || y >= height - my;
    for (let x = 0; x < width; x++) {
      if (!inY && x >= mx && x < width - mx) continue;
      const i = (y * width + x) * 4;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      const isSkinTone = r > 95 && g > 40 && b > 20 && r > g + 14 && g > b + 6 && lum < 225;
      const isDarkDeskBorder = lum < 75 && (x < Math.max(1, mx * 0.65) || x >= width - Math.max(1, mx * 0.65) || y < Math.max(1, my * 0.65) || y >= height - Math.max(1, my * 0.65));

      if (isSkinTone || isDarkDeskBorder) {
        out[i] = 250;
        out[i + 1] = 250;
        out[i + 2] = 250;
        out[i + 3] = 255;
      }
    }
  }
  return out;
}

/**
 * H: Image Restoration Engine
 * Coordinates I (shadows/lighting), J (glare), K (noise/blur), L (creases/bleed-through), and M (fingers/bg).
 */
export function restoreDocumentPixels(rgba, width, height, defects = [], params = {}) {
  if (!rgba || !width || !height) {
    return { data: new Uint8ClampedArray(0), bgMap: new Uint8ClampedArray(0), appliedModules: [] };
  }

  const defectSet = new Set(defects || []);
  const appliedModules = [];
  let work = new Uint8ClampedArray(rgba);

  // M: Finger & background artifacts on outer border first
  if (defectSet.has(DEFECT_TYPES.FINGER_BG) || params.forceFingerCleanup) {
    work = handleFingerAndBackgroundArtifacts(work, width, height, params.borderMarginFrac ?? 0.03);
    appliedModules.push('finger_background_artifacts');
  }

  // J: Specular glare & reflection suppression
  if (defectSet.has(DEFECT_TYPES.GLARE) || params.glareStrength > 0) {
    work = removeGlareAndReflections(work, width, height, params.glareStrength ?? 0.65);
    appliedModules.push('glare_reflection');
  }

  // I: Shadow & uneven lighting map estimation
  const bgMap = estimateIlluminationMap(work, width, height, {
    proxyMaxDim: params.proxyMaxDim ?? 240,
    closingRadius: params.closingRadius,
  });

  // L: Crease, stain & bleed-through suppression against local paper envelope
  if (defectSet.has(DEFECT_TYPES.CREASE_BLEED) || params.bleedSuppression > 0) {
    work = removeCreasesStainsAndBleedthrough(work, bgMap, width, height, params.bleedSuppression ?? 0.62);
    appliedModules.push('crease_stain_bleedthrough');
  }

  // I: Apply illumination division to flatten uneven shadows/lighting
  work = applyIlluminationDivision(work, bgMap, width, height, {
    shadowFloor: params.shadowFloor ?? 38,
    maxGain: params.maxGain ?? 3.2,
    contrastGain: params.contrastGain ?? 1.12,
    whiteSnapStart: params.whiteSnapStart ?? 232,
  });
  appliedModules.push('shadow_uneven_lighting');

  // K: Noise & blur handling (preserve 1-px open digit loops on genuinely small <950px phone captures)
  const lowRes = Math.max(width, height) < 950;
  if (defectSet.has(DEFECT_TYPES.NOISE_BLUR) || params.denoiseStrength > 0 || (params.sharpenAmount ?? 0.42) > 0) {
    const defaultDenoise = lowRes ? 0.14 : (defectSet.has(DEFECT_TYPES.NOISE_BLUR) ? 0.42 : 0.15);
    const defaultSharpen = lowRes ? 0.32 : (defectSet.has(DEFECT_TYPES.NOISE_BLUR) ? 0.55 : 0.38);
    work = handleNoiseAndBlur(work, width, height, {
      denoiseStrength: params.denoiseStrength ?? defaultDenoise,
      sharpenAmount: params.sharpenAmount ?? defaultSharpen,
    });
    appliedModules.push('noise_blur');
  }

  return { data: work, bgMap, appliedModules };
}

/**
 * N & O: Adaptive Enhancement + Generate Colour, Grayscale and Text (B&W) Versions.
 */
export function generateDocumentVersions(restoredRgba, width, height, params = {}) {
  const colour = applyUnsharpMask(restoredRgba, width, height, params.colourSharpen ?? 0.32, 6);
  const grayscaleRaw = convertToGrayscaleRgba(restoredRgba, width, height);
  const grayscale = applyUnsharpMask(grayscaleRaw, width, height, params.graySharpen ?? 0.35, 6);
  const text = applySauvolaBinarization(grayscaleRaw, width, height, {
    k: params.sauvolaK ?? 0.20,
    windowRadius: params.sauvolaRadius,
  });

  return {
    colour,
    grayscale,
    text,
    width,
    height,
  };
}

/**
 * P: Visual Quality Assessment
 * Checks ink survival, background whiteness, edge clipping, and contrast on generated versions.
 */
export function assessVisualQuality(versions, width, height) {
  const colourMetrics = computeScanQualityMetrics(versions.colour, width, height);
  const textMetrics = computeScanQualityMetrics(versions.text, width, height);

  const issues = [];
  let score = 95;

  if (textMetrics.darkInkRatio < 0.0025) {
    score -= 28;
    issues.push('faint_or_missing_text_strokes');
  } else if (textMetrics.darkInkRatio > 0.55) {
    score -= 24;
    issues.push('excessive_background_noise_in_text_version');
  }

  if (colourMetrics.clippedWhiteRatio < 0.12 && textMetrics.darkInkRatio < 0.35) {
    score -= 14;
    issues.push('residual_gray_background_or_shadow');
  }

  if (colourMetrics.warnings.includes('possible_edge_clipping')) {
    score -= 10;
    issues.push('possible_edge_clipping');
  }

  if (colourMetrics.warnings.includes('low_ink_contrast')) {
    score -= 16;
    issues.push('low_ink_contrast');
  }

  score = Math.max(0, Math.min(100, score));
  const acceptable = score >= 68 && !issues.includes('faint_or_missing_text_strokes') && !issues.includes('excessive_background_noise_in_text_version');

  return {
    score,
    acceptable,
    issues,
    colourMetrics,
    textMetrics,
  };
}

/**
 * R: Adjust Processing and Retry
 * Computes tuned parameters from visual quality failure reasons before looping back to H.
 */
export function adjustProcessingParams(prevParams = {}, assessment = {}, attempt = 1) {
  const next = { ...prevParams };
  const issues = new Set(assessment.issues || []);

  if (issues.has('faint_or_missing_text_strokes') || issues.has('low_ink_contrast')) {
    next.sauvolaK = Math.max(0.05, (prevParams.sauvolaK ?? 0.20) - 0.07 * attempt);
    next.contrastGain = Math.min(1.38, (prevParams.contrastGain ?? 1.12) + 0.12);
    next.sharpenAmount = Math.min(0.85, (prevParams.sharpenAmount ?? 0.42) + 0.16);
    next.bleedSuppression = Math.max(0, (prevParams.bleedSuppression ?? 0.55) - 0.25);
  }
  if (issues.has('excessive_background_noise_in_text_version')) {
    next.sauvolaK = Math.min(0.36, (prevParams.sauvolaK ?? 0.20) + 0.08);
    next.denoiseStrength = Math.min(0.75, (prevParams.denoiseStrength ?? 0.35) + 0.2);
    next.bleedSuppression = Math.min(0.9, (prevParams.bleedSuppression ?? 0.5) + 0.2);
  }
  if (issues.has('residual_gray_background_or_shadow')) {
    next.shadowFloor = Math.max(22, (prevParams.shadowFloor ?? 38) - 8);
    next.maxGain = Math.min(4.2, (prevParams.maxGain ?? 3.2) + 0.5);
    next.whiteSnapStart = Math.max(205, (prevParams.whiteSnapStart ?? 232) - 12);
  }

  return next;
}

/**
 * Executes H -> N -> O -> P -> Q -> (R -> H)* loop cleanly on RGBA buffers or HTMLCanvasElement.
 */
export function runRestorationAndQualityLoopPixels(rgba, width, height, defects = [], options = {}) {
  const maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 2));
  let params = { ...(options.initialParams || {}) };
  let bestRun = null;
  const retryHistory = [];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const restored = restoreDocumentPixels(rgba, width, height, defects, params);
    const versions = generateDocumentVersions(restored.data, width, height, params);
    const assessment = assessVisualQuality(versions, width, height);

    retryHistory.push({
      attempt: attempt + 1,
      score: assessment.score,
      acceptable: assessment.acceptable,
      issues: assessment.issues,
      appliedModules: restored.appliedModules,
    });

    if (!bestRun || assessment.score > bestRun.assessment.score) {
      bestRun = { restored, versions, assessment, params: { ...params }, attemptCount: attempt + 1 };
    }

    if (assessment.acceptable) {
      break;
    }

    if (attempt < maxRetries) {
      params = adjustProcessingParams(params, assessment, attempt + 1);
    }
  }

  return {
    ...bestRun,
    retryHistory,
    retried: retryHistory.length > 1,
  };
}

export function runRestorationAndQualityLoopCanvas(canvas, defects = [], options = {}) {
  if (!canvas?.width || !canvas?.height) {
    return null;
  }
  const rgba = getCanvasRgba(canvas);
  const w = canvas.width;
  const h = canvas.height;
  const result = runRestorationAndQualityLoopPixels(rgba, w, h, defects, options);

  return {
    colourCanvas: rgbaToCanvas(result.versions.colour, w, h),
    grayscaleCanvas: rgbaToCanvas(result.versions.grayscale, w, h),
    textCanvas: rgbaToCanvas(result.versions.text, w, h),
    assessment: result.assessment,
    appliedModules: result.restored.appliedModules,
    retryHistory: result.retryHistory,
    retried: result.retried,
    attemptCount: result.attemptCount,
  };
}

/**
 * T (Supplementary): Generic QR payload extractor for non-Aadhaar QRs (UPI, Invoice, URL, JSON, Key-Value).
 */
export async function extractGenericQrFromCanvases(canvases = []) {
  for (const canvas of canvases || []) {
    if (!canvas?.width || !canvas?.height) continue;
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (code?.data) {
        const raw = code.data.trim();
        let parsedJson = null;
        if (raw.startsWith('{') && raw.endsWith('}')) {
          try {
            parsedJson = JSON.parse(raw);
          } catch {
            parsedJson = null;
          }
        }
        return { raw, parsedJson };
      }
    } catch {
      // Ignore single canvas QR failure
    }
  }
  return null;
}

/**
 * U: Document Layout and Table Understanding
 * Segments lines into key-values, aligned multi-column tables, and detects suspected handwriting/low-confidence zones.
 */
export function analyzeDocumentLayoutAndTables(ocrLines = [], rawText = '', options = {}) {
  const skipTables = Boolean(options?.skipTables);
  const lines = Array.isArray(ocrLines) && ocrLines.length > 0
    ? ocrLines
    : String(rawText || '')
        .split(/\r?\n/)
        .map((t) => ({ text: t.trim(), confidence: 80, words: [] }))
        .filter((l) => l.text);

  const keyValues = [];
  const tables = [];
  const blocks = [];
  let lowConfLines = 0;

  let currentTableRows = [];
  const flushTable = () => {
    if (!skipTables && currentTableRows.length >= 2) {
      const first = currentTableRows[0];
      const looksLikeHeader = first.every((c) => !/^\d+(?:[.,]\d+)?$/.test(c));
      tables.push({
        headers: looksLikeHeader ? first : first.map((_, idx) => `Col ${idx + 1}`),
        rows: looksLikeHeader ? currentTableRows.slice(1) : currentTableRows,
      });
    }
    currentTableRows = [];
  };

  for (const ln of lines) {
    const text = (ln.text || '').trim();
    if (!text) continue;
    const conf = typeof ln.confidence === 'number' ? ln.confidence : 80;
    if (conf > 0 && conf < 55 && text.replace(/[^A-Za-z0-9]/g, '').length >= 4) lowConfLines++;

    // Detect table rows via word bounding boxes (2+ distinct column gaps) OR pipe / multi-space separation
    let cells = [];
    if (!skipTables) {
      if (Array.isArray(ln.words) && ln.words.length >= 2 && ln.words.every((w) => w.bbox && typeof w.bbox.x0 === 'number')) {
        const sorted = [...ln.words].sort((a, b) => a.bbox.x0 - b.bbox.x0);
        const colThreshold = Math.max(24, (ln.imgWidth || 1000) * 0.045);
        let buf = sorted[0].text;
        let prevX1 = sorted[0].bbox.x1 ?? sorted[0].bbox.x0 + 20;
        for (let i = 1; i < sorted.length; i++) {
          const gap = sorted[i].bbox.x0 - prevX1;
          if (gap >= colThreshold) {
            cells.push(buf.trim());
            buf = sorted[i].text;
          } else {
            buf += ' ' + sorted[i].text;
          }
          prevX1 = sorted[i].bbox.x1 ?? sorted[i].bbox.x0 + 20;
        }
        if (buf.trim()) cells.push(buf.trim());
      } else if (text.includes('|')) {
        cells = text.split('|').map((c) => c.trim()).filter(Boolean);
      } else if (/\s{2,}/.test(text)) {
        cells = text.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
      }
    }

    const hasNumericCell = cells.some((c) => /\d/.test(c));
    if (!skipTables && cells.length >= 2 && (cells.length >= 3 || hasNumericCell || currentTableRows.length > 0)) {
      currentTableRows.push(cells);
      blocks.push({ type: 'table_row', text, confidence: conf });
      continue;
    } else {
      flushTable();
    }

    const kvMatch = text.match(/^([A-Za-z][A-Za-z0-9\s/().-]{1,34})\s*[:\-]\s*(.+)$/);
    if (kvMatch) {
      const key = kvMatch[1].trim();
      const value = kvMatch[2].trim();
      keyValues.push({ key, value, confidence: conf });
      blocks.push({ type: 'key_value', key, value, confidence: conf });
    } else {
      blocks.push({ type: conf < 55 ? 'handwriting_suspect' : 'text', text, confidence: conf });
    }
  }
  flushTable();

  const handwritingSuspected = lines.length > 0 && lowConfLines / lines.length >= 0.45;

  return {
    blocks,
    keyValues,
    tables,
    lineCount: lines.length,
    lowConfLines,
    handwritingSuspected,
  };
}

/**
 * V: Evidence-Based Data Extraction
 * Attaches explicit per-field provenance tracing back to QR, PDF text, MRZ, OCR, Vision, or Table extraction.
 */
export function buildEvidenceBackedExtraction({ extracted = {}, qrData = null, digitalPdfText = '', layout = null, genericQr = null }) {
  const evidence = {};
  const trackedFields = [
    'name', 'fatherName', 'motherName', 'dob', 'gender',
    'aadhaarNumber', 'panNumber', 'passportNumber', 'passportExpiry',
    'careOf', 'pincode', 'district', 'state', 'fullAddress',
    'mobile', 'email', 'category', 'qualification', 'income',
  ];

  for (const field of trackedFields) {
    const val = (extracted?.[field] || '').toString().trim();
    if (!val) continue;

    let source = extracted?.sourceType || 'ocr';
    if (qrData && qrData[field] && String(qrData[field]).trim() === val) {
      source = 'qr';
    } else if (extracted?.mrzVerified && ['name', 'dob', 'gender', 'passportNumber', 'passportExpiry', 'nationality'].includes(field)) {
      source = 'mrz';
    } else if (digitalPdfText && digitalPdfText.toLowerCase().includes(val.toLowerCase())) {
      source = 'pdf_text';
    } else if (layout?.keyValues?.some((kv) => kv.value.toLowerCase().includes(val.toLowerCase()))) {
      source = 'layout_kv';
    }

    evidence[field] = {
      value: val,
      source,
      status: extracted?.fieldStatus?.[field] || 'check',
    };
  }

  return {
    ...extracted,
    evidence,
    tables: layout?.tables || [],
    keyValues: layout?.keyValues || [],
    genericQrPayload: genericQr?.raw || '',
    genericQrJson: genericQr?.parsedJson || null,
  };
}

/**
 * Verhoeff checksum validator for 12-digit Aadhaar numbers (advisory cross-check only).
 */
export function isValidVerhoeffAadhaar(numStr) {
  const digits = String(numStr || '').replace(/\D/g, '');
  if (digits.length !== 12) return false;
  const d = [
    [0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],
    [5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0],
  ];
  const p = [
    [0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],
    [9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8],
  ];
  let c = 0;
  for (let i = 0; i < digits.length; i++) {
    c = d[c][p[i % 8][Number(digits[digits.length - 1 - i])]];
  }
  return c === 0;
}

function parseNumericToken(str) {
  const cleaned = String(str || '').replace(/[₹$,\s]/g, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function docDisplayType(doc = {}) {
  const dt = String(doc.docType || '').toLowerCase();
  if (dt === 'aadhaar') return 'Aadhaar';
  if (dt === 'pan') return 'PAN';
  if (dt === 'passport') return 'Passport';
  if (dt === 'birth_cert') return 'Birth Cert';
  if (dt === 'passing_cert' || doc.boardName || doc.seatNumber || doc.percentage) return 'Marksheet';
  return 'ID Doc';
}

function cleanCompareName(raw) {
  return String(raw || '')
    .replace(/^(?:mr|mrs|ms|smt|shri|kumari|dr|s\/o|d\/o|c\/o|w\/o)\.?\s+/i, '')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function compareNameList(values = []) {
  const norm = values.map((v) => cleanCompareName(v)).filter(Boolean);
  if (norm.length < 2) return null;
  if (new Set(norm).size === 1) return 'pass';
  const tokenSets = norm.map((n) => new Set(n.split(' ').filter((w) => w.length >= 2)));
  const base = tokenSets[0];
  let partial = true;
  for (let i = 1; i < tokenSets.length; i++) {
    const overlap = [...tokenSets[i]].filter((tok) => base.has(tok));
    if (overlap.length === 0) {
      partial = false;
      break;
    }
  }
  return partial ? 'warn' : 'fail';
}

/**
 * Compares applicant Name, DOB, Father/C/O Name, and Gender across multiple uploaded documents
 * (e.g. Aadhaar vs PAN vs 10th/12th Marksheet) so mismatches are surfaced before portal submission.
 */
export function buildCrossDocumentComparison(perEntryDocs = []) {
  const docs = (perEntryDocs || []).filter(Boolean);
  if (docs.length < 2) return { rows: [], hasMismatch: false, hasWarning: false };

  const specs = [
    { key: 'name', label: 'Full Name', get: (d) => d.name || '' },
    { key: 'dob', label: 'Date of Birth', get: (d) => d.dob || '' },
    {
      key: 'father',
      label: "Father's Name / C/O",
      get: (d) => d.fatherName || String(d.careOf || '').replace(/^(?:S\/O|D\/O|C\/O|W\/O)[:\s.-]*/i, '').trim(),
    },
    { key: 'gender', label: 'Gender', get: (d) => (d.gender || '').toUpperCase() },
  ];

  const rows = [];
  for (const sp of specs) {
    const entries = docs
      .map((d) => ({ docLabel: docDisplayType(d), value: String(sp.get(d) || '').trim() }))
      .filter((e) => e.value.length > 0);
    if (entries.length < 2) continue;

    let status = 'pass';
    let note = 'Matches across documents';
    if (sp.key === 'name' || sp.key === 'father') {
      const verdict = compareNameList(entries.map((e) => e.value));
      if (verdict === 'warn') {
        status = 'warn';
        note = 'Minor spelling or initial variation — verify carefully';
      } else if (verdict === 'fail') {
        status = 'fail';
        note = 'Different names found across documents';
      }
    } else {
      const uniq = new Set(entries.map((e) => e.value.toLowerCase()));
      if (uniq.size > 1) {
        status = 'fail';
        note = `Mismatch found (${entries.map((e) => `${e.docLabel}: ${e.value}`).join(' vs ')})`;
      }
    }

    rows.push({ id: `cross_${sp.key}`, field: sp.label, status, entries, note });
  }

  return {
    rows,
    hasMismatch: rows.some((r) => r.status === 'fail'),
    hasWarning: rows.some((r) => r.status === 'warn'),
  };
}

/**
 * W: Cross-Check Values and Totals
 * Validates Pincode <-> State, PAN structure, Aadhaar Verhoeff checksum, QR vs OCR consistency,
 * and arithmetic totals in extracted tables/key-values.
 */
export function crossCheckValuesAndTotals({ extracted = {}, qrData = null, tables = [], keyValues = [], perEntryDocs = [] }) {
  const checks = [];

  // 1. Pincode <-> State check
  if (extracted.pincode) {
    const pinInfo = lookupIndianPincode(extracted.pincode);
    if (pinInfo?.state && extracted.state) {
      const sameState =
        extracted.state.toLowerCase().includes(pinInfo.state.toLowerCase()) ||
        pinInfo.state.toLowerCase().includes(extracted.state.toLowerCase());
      checks.push({
        id: 'pincode_state',
        label: 'Pincode vs State',
        status: sameState ? 'pass' : 'warn',
        expected: pinInfo.state,
        actual: extracted.state,
        message: sameState ? `Pincode ${extracted.pincode} matches ${pinInfo.state}` : `Pincode ${extracted.pincode} maps to ${pinInfo.state}, found ${extracted.state}`,
      });
    }
  }

  // 2. PAN format & 4th-letter entity validation
  if (extracted.panNumber) {
    const validPan = /^[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z]$/.test(extracted.panNumber);
    checks.push({
      id: 'pan_format',
      label: 'PAN Structure',
      status: validPan ? 'pass' : 'warn',
      expected: 'Valid 10-char PAN',
      actual: extracted.panNumber,
      message: validPan ? 'PAN syntax & holder code valid' : 'Check PAN 4th character or digits',
    });
  }

  // 3. Aadhaar Verhoeff checksum advisory
  if (extracted.aadhaarNumber) {
    const digits = extracted.aadhaarNumber.replace(/\D/g, '');
    const verhoeffOk = isValidVerhoeffAadhaar(digits);
    checks.push({
      id: 'aadhaar_checksum',
      label: 'Aadhaar Checksum',
      status: verhoeffOk ? 'pass' : 'warn',
      expected: 'Valid Verhoeff check digit',
      actual: `XXXX XXXX ${digits.slice(-4)}`,
      message: verhoeffOk ? 'Aadhaar 12-digit Verhoeff checksum verified' : 'Aadhaar digits failed Verhoeff check — verify visually',
    });
  }

  // 4. Passport MRZ check-digit verification
  if (extracted.docType === 'passport' && extracted.passportNumber) {
    checks.push({
      id: 'passport_mrz',
      label: 'Passport MRZ',
      status: extracted.mrzVerified ? 'pass' : 'warn',
      expected: 'ICAO check-digit pass',
      actual: extracted.passportNumber,
      message: extracted.mrzVerified ? 'ICAO MRZ check digits verified' : 'Verify passport number & expiry visually',
    });
  }

  // 5. Cross-document / single-entry identity check
  const entryConflictDocs = (perEntryDocs || []).filter((d) => Boolean(d?.identityConflict));
  if (perEntryDocs.length >= 2 || entryConflictDocs.length > 0 || extracted?.identityConflict) {
    const conflict = perEntryDocs.length >= 2 ? detectIdentityConflict(perEntryDocs) : { identityConflict: false, conflictReasons: [] };
    const hasConflict = conflict.identityConflict || entryConflictDocs.length > 0 || Boolean(extracted?.identityConflict);
    const reasons = Array.from(
      new Set([
        ...conflict.conflictReasons,
        ...entryConflictDocs.flatMap((d) => (d.conflictReasons?.length ? d.conflictReasons : d.readerIssues || [])),
        ...(extracted?.identityConflict ? (extracted.conflictReasons?.length ? extracted.conflictReasons : extracted.readerIssues || []) : []),
      ])
    );
    const reasonText = reasons.join('; ') || 'Conflicting applicant details detected';
    checks.push({
      id: 'multi_doc_identity',
      label: 'Multi-Document Identity',
      status: hasConflict ? 'fail' : 'pass',
      expected: 'Same applicant across documents',
      actual: hasConflict ? reasonText : 'Consistent',
      message: hasConflict ? reasonText : 'All applicant documents align',
    });

    const crossCmp = buildCrossDocumentComparison(perEntryDocs);
    for (const row of crossCmp.rows) {
      if (row.status !== 'pass') {
        checks.push({
          id: row.id,
          label: `Cross-Doc ${row.field}`,
          status: row.status,
          expected: row.entries[0]?.value || '',
          actual: row.entries.map((e) => `${e.docLabel}: ${e.value}`).join(' | '),
          message: row.note,
        });
      }
    }
  }

  // 6. QR vs OCR consistency when both present
  if (qrData && extracted.sourceType === 'qr' && extracted.name && qrData.name && qrData.name !== extracted.name) {
    checks.push({
      id: 'qr_vs_ocr_name',
      label: 'QR vs Printed Name',
      status: 'warn',
      expected: qrData.name,
      actual: extracted.name,
      message: `QR name (${qrData.name}) differs from edited name (${extracted.name})`,
    });
  }

  // 7. Table & Total arithmetic cross-check (Qty * Rate = Amount, Sum of column = Total)
  for (let tIdx = 0; tIdx < (tables || []).length; tIdx++) {
    const tbl = tables[tIdx];
    const colCount = Math.max(0, ...(tbl.rows || []).map((r) => r.length));
    if (colCount < 2 || !tbl.rows?.length) continue;

    // Look for numeric rightmost column summation if last row looks like Total/Subtotal
    const lastRow = tbl.rows[tbl.rows.length - 1];
    const isTotalRow = /total|sum|grand|net|payable/i.test(lastRow.join(' '));
    const dataRows = isTotalRow ? tbl.rows.slice(0, -1) : tbl.rows;

    // Row-level product check (if 3+ numeric columns like Qty | Rate | Amount)
    for (let rIdx = 0; rIdx < dataRows.length; rIdx++) {
      const nums = dataRows[rIdx].map(parseNumericToken).filter((v) => v !== null);
      if (nums.length >= 3) {
        const qty = nums[nums.length - 3];
        const rate = nums[nums.length - 2];
        const amount = nums[nums.length - 1];
        const expectedAmt = Number((qty * rate).toFixed(2));
        if (qty > 0 && rate > 0 && Math.abs(expectedAmt - amount) > 0.5) {
          checks.push({
            id: `table_${tIdx}_row_${rIdx}`,
            label: `Table ${tIdx + 1} Row ${rIdx + 1}`,
            status: 'fail',
            expected: String(expectedAmt),
            actual: String(amount),
            message: `${qty} × ${rate} = ${expectedAmt}, but row shows ${amount}`,
          });
        }
      }
    }

    if (isTotalRow && dataRows.length >= 1) {
      const statedTotal = parseNumericToken(lastRow[lastRow.length - 1]);
      const colVals = dataRows.map((r) => parseNumericToken(r[r.length - 1])).filter((v) => v !== null);
      if (statedTotal !== null && colVals.length === dataRows.length) {
        const computedSum = Number(colVals.reduce((a, b) => a + b, 0).toFixed(2));
        const matches = Math.abs(computedSum - statedTotal) <= 0.5;
        checks.push({
          id: `table_${tIdx}_total`,
          label: `Table ${tIdx + 1} Total`,
          status: matches ? 'pass' : 'fail',
          expected: String(computedSum),
          actual: String(statedTotal),
          message: matches
            ? `Table column sum (${computedSum}) matches total (${statedTotal})`
            : `Table column sum (${computedSum}) does not match stated total (${statedTotal})`,
        });
      }
    }
  }

  // Also check explicit Total key-value vs table sum if present without a table total row
  const totalKv = (keyValues || []).find((kv) => /^(grand\s*total|total(?:\s*amount)?|net\s*payable)$/i.test(kv.key));
  if (totalKv && tables?.length === 1 && !/total|sum|grand|net/i.test((tables[0].rows[tables[0].rows.length - 1] || []).join(' '))) {
    const stated = parseNumericToken(totalKv.value);
    const colVals = tables[0].rows.map((r) => parseNumericToken(r[r.length - 1])).filter((v) => v !== null);
    if (stated !== null && colVals.length === tables[0].rows.length && colVals.length > 0) {
      const computedSum = Number(colVals.reduce((a, b) => a + b, 0).toFixed(2));
      const matches = Math.abs(computedSum - stated) <= 0.5;
      checks.push({
        id: 'kv_table_total',
        label: 'Document Total Check',
        status: matches ? 'pass' : 'fail',
        expected: String(computedSum),
        actual: String(stated),
        message: matches
          ? `Line items sum (${computedSum}) matches ${totalKv.key} (${stated})`
          : `Line items sum (${computedSum}) != ${totalKv.key} (${stated})`,
      });
    }
  }

  return {
    checks,
    passedCount: checks.filter((c) => c.status === 'pass').length,
    warnCount: checks.filter((c) => c.status === 'warn').length,
    failCount: checks.filter((c) => c.status === 'fail').length,
  };
}

/**
 * X: Confidence and Exception Detection
 * Produces overall confidence score, exception list, and whether Human Review (Y) is required.
 */
export function detectConfidenceAndExceptions({
  inputQuality = null,
  visualQuality = null,
  extracted = {},
  crossChecks = { checks: [], failCount: 0, warnCount: 0 },
  layout = null,
}) {
  const exceptions = [];
  let score = 95;

  if (extracted?.identityConflict) {
    score -= 45;
    exceptions.push({
      code: 'identity_conflict',
      severity: 'high',
      message: (extracted.conflictReasons || []).join('; ') || 'Documents appear to belong to different individuals',
    });
  }

  if (!extracted?.docType || extracted.docType === 'unknown') {
    score -= 30;
    exceptions.push({
      code: 'unrecognized_document_type',
      severity: 'high',
      message: 'Document type could not be automatically classified',
    });
  }

  if (inputQuality && inputQuality.score < 55) {
    score -= 15;
    exceptions.push({
      code: 'low_input_quality',
      severity: 'medium',
      message: `Input quality score is low (${inputQuality.score}/100)`,
    });
  }

  if (visualQuality && !visualQuality.acceptable) {
    score -= 18;
    exceptions.push({
      code: 'visual_quality_warning',
      severity: 'medium',
      message: `Processed image quality needs review (${visualQuality.issues.join(', ') || visualQuality.score + '/100'})`,
    });
  }

  if (crossChecks?.failCount > 0) {
    score -= 25;
    for (const c of crossChecks.checks.filter((x) => x.status === 'fail')) {
      exceptions.push({
        code: 'cross_check_mismatch',
        severity: 'high',
        field: c.id,
        message: c.message,
      });
    }
  }
  if (crossChecks?.warnCount > 0) {
    score -= 8;
    for (const c of crossChecks.checks.filter((x) => x.status === 'warn')) {
      exceptions.push({
        code: 'cross_check_warning',
        severity: 'low',
        field: c.id,
        message: c.message,
      });
    }
  }

  if (layout?.handwritingSuspected) {
    score -= 12;
    exceptions.push({
      code: 'handwriting_or_low_ocr_confidence',
      severity: 'medium',
      message: 'Low-confidence or handwritten text detected — verify extracted fields',
    });
  }

  const checkFields = Object.entries(extracted?.fieldStatus || {})
    .filter(([, status]) => status === 'check')
    .map(([field]) => field);
  if (checkFields.length > 0 && extracted?.sourceType !== 'qr') {
    score -= Math.min(18, checkFields.length * 4);
    exceptions.push({
      code: 'unverified_extracted_fields',
      severity: 'medium',
      message: `${checkFields.length} field(s) need operator confirmation (${checkFields.join(', ')})`,
    });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const needsHumanReview =
    exceptions.some((e) => e.severity === 'high' || e.severity === 'medium') ||
    score < 80;

  return {
    confidenceScore: score,
    needsHumanReview,
    exceptions,
  };
}

/**
 * Z: Save, Export & Business Processing
 * Builds clean JSON and CSV business payloads from the full pipeline report.
 */
export function buildBusinessExportPayload(report = {}) {
  const data = report.extracted || {};
  return {
    exportedAt: new Date().toISOString(),
    docType: data.docType || 'unknown',
    sourceType: data.sourceType || 'ocr',
    original: report.originalMeta || null,
    inputQuality: report.inputQuality || null,
    classification: report.classification || null,
    restoration: report.restoration || null,
    visualQuality: report.visualQuality || null,
    confidence: report.confidence || null,
    fields: {
      name: data.name || '',
      fatherName: data.fatherName || '',
      motherName: data.motherName || '',
      dob: data.dob || '',
      gender: data.gender || '',
      aadhaarNumber: data.aadhaarNumber || '',
      panNumber: data.panNumber || '',
      passportNumber: data.passportNumber || '',
      passportExpiry: data.passportExpiry || '',
      careOf: data.careOf || '',
      pincode: data.pincode || '',
      district: data.district || '',
      state: data.state || '',
      fullAddress: data.fullAddress || '',
      mobile: data.mobile || '',
      email: data.email || '',
    },
    evidence: data.evidence || {},
    tables: data.tables || [],
    keyValues: data.keyValues || [],
    crossChecks: report.crossChecks || { checks: [] },
  };
}

export function exportReportToCsv(report = {}) {
  const payload = buildBusinessExportPayload(report);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Field', 'Value', 'Evidence Source', 'Status']];
  for (const [k, v] of Object.entries(payload.fields)) {
    if (!v) continue;
    const ev = payload.evidence[k] || {};
    rows.push([k, v, ev.source || payload.sourceType, ev.status || '']);
  }
  for (const kv of payload.keyValues || []) {
    rows.push([kv.key, kv.value, 'layout_kv', '']);
  }
  for (const chk of payload.crossChecks?.checks || []) {
    rows.push([`check:${chk.id}`, chk.message, chk.status, chk.expected || '']);
  }
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}

export { SCAN_MODES };
