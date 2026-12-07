/**
 * Shared Document Preparation Stage (used by Read & Fill, PVC Print, and shared exports):
 * 1. Pluggable detector interface (heuristic-v1 fallback now; Stage 2 neural detector drop-in later)
 * 2. Exact 2D projective homography solver (4 corners -> flat straightened rectangle)
 * 3. Fast bilinear perspective warp on canvas preserving original color/stamps
 * 4. Rotation helper (90° steps)
 */

import { detectDocumentCornersNeural, validateDetectedQuad } from './neuralDocDetector.js';
import {
  SCAN_MODES,
  enhanceDocumentCanvas,
  computeScanQualityMetrics,
} from './docEnhancer.js';

export { validateDetectedQuad, SCAN_MODES };

let customDocumentDetector = null;

/**
 * Allows Stage 2 neural detector to plug into `prepareDocument` without changing callers.
 * Detector signature: `(sourceCanvas, kind) => { corners, confidence, detector }` or null to fallback.
 */
export function registerDocumentDetector(detectorFn) {
  customDocumentDetector = typeof detectorFn === 'function' ? detectorFn : null;
}

export function getRegisteredDocumentDetector() {
  return customDocumentDetector;
}

/**
 * Solves A*x = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
    }
    if (Math.abs(M[maxRow][col]) < 1e-10) return null;
    [M[col], M[maxRow]] = [M[maxRow], M[col]];

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Computes exact 3x3 projective homography mapping (x,y) in dst -> (u,v) in src.
 * dstPts and srcPts are arrays of 4 {x, y} points in order: TL, TR, BR, BL.
 */
export function computeInverseHomography(srcPts, outW, outH) {
  const dstPts = [
    { x: 0, y: 0 },
    { x: outW, y: 0 },
    { x: outW, y: outH },
    { x: 0, y: outH },
  ];

  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = dstPts[i];
    const { x: u, y: v } = srcPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinearSystem(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

function catmullRomWeight(t) {
  const a = -0.5;
  const x = Math.abs(t);
  if (x <= 1) return (a + 2) * x * x * x - (a + 3) * x * x + 1;
  if (x < 2) return a * x * x * x - 5 * a * x * x + 8 * a * x - 4 * a;
  return 0;
}

/**
 * Applies projective perspective transform mapping the 4 normalized/pixel corners (TL, TR, BR, BL)
 * into a flat straightened canvas of size outW x outH.
 * Defaults to Catmull-Rom bicubic interpolation for crisp diagonal text strokes.
 */
export function warpPerspectiveCanvas(sourceCanvas, quadPtsPx, outW, outH, options = {}) {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(outW));
  out.height = Math.max(1, Math.round(outH));

  const sctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const srcImg = sctx.getImageData(0, 0, sw, sh).data;
  const octx = out.getContext('2d');
  const dstImgData = octx.createImageData(out.width, out.height);
  const dstData = dstImgData.data;

  const H = computeInverseHomography(quadPtsPx, out.width, out.height);
  if (!H) {
    octx.drawImage(sourceCanvas, 0, 0, out.width, out.height);
    return out;
  }

  const [h0, h1, h2, h3, h4, h5, h6, h7] = H;
  const dw = out.width;
  const dh = out.height;
  const useBicubic = !options.fast && options.interpolation !== 'bilinear' && sw >= 4 && sh >= 4 && dw * dh <= 1_500_000;

  for (let dy = 0; dy < dh; dy++) {
    const rowBase = dy * dw;
    for (let dx = 0; dx < dw; dx++) {
      const denom = h6 * dx + h7 * dy + 1;
      const sx = (h0 * dx + h1 * dy + h2) / denom;
      const sy = (h3 * dx + h4 * dy + h5) / denom;

      const outIdx = (rowBase + dx) * 4;
      if (sx < 0 || sy < 0 || sx >= sw - 1 || sy >= sh - 1) {
        dstData[outIdx] = 255;
        dstData[outIdx + 1] = 255;
        dstData[outIdx + 2] = 255;
        dstData[outIdx + 3] = 255;
        continue;
      }

      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;

      if (useBicubic && x0 >= 1 && y0 >= 1 && x0 + 2 < sw && y0 + 2 < sh) {
        const wx0 = catmullRomWeight(-1 - fx);
        const wx1 = catmullRomWeight(-fx);
        const wx2 = catmullRomWeight(1 - fx);
        const wx3 = catmullRomWeight(2 - fx);

        let r = 0;
        let g = 0;
        let b = 0;
        for (let m = -1; m <= 2; m++) {
          const wy = catmullRomWeight(m - fy);
          const rowPtr = ((y0 + m) * sw + (x0 - 1)) * 4;
          const rowR = srcImg[rowPtr] * wx0 + srcImg[rowPtr + 4] * wx1 + srcImg[rowPtr + 8] * wx2 + srcImg[rowPtr + 12] * wx3;
          const rowG = srcImg[rowPtr + 1] * wx0 + srcImg[rowPtr + 5] * wx1 + srcImg[rowPtr + 9] * wx2 + srcImg[rowPtr + 13] * wx3;
          const rowB = srcImg[rowPtr + 2] * wx0 + srcImg[rowPtr + 6] * wx1 + srcImg[rowPtr + 10] * wx2 + srcImg[rowPtr + 14] * wx3;
          r += rowR * wy;
          g += rowG * wy;
          b += rowB * wy;
        }
        dstData[outIdx] = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        dstData[outIdx + 1] = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        dstData[outIdx + 2] = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        dstData[outIdx + 3] = 255;
        continue;
      }

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;

      dstData[outIdx] = (srcImg[i00] * w00 + srcImg[i10] * w10 + srcImg[i01] * w01 + srcImg[i11] * w11) | 0;
      dstData[outIdx + 1] = (srcImg[i00 + 1] * w00 + srcImg[i10 + 1] * w10 + srcImg[i01 + 1] * w01 + srcImg[i11 + 1] * w11) | 0;
      dstData[outIdx + 2] = (srcImg[i00 + 2] * w00 + srcImg[i10 + 2] * w10 + srcImg[i01 + 2] * w01 + srcImg[i11 + 2] * w11) | 0;
      dstData[outIdx + 3] = 255;
    }
  }

  octx.putImageData(dstImgData, 0, 0);
  return out;
}

/**
 * Rotates a canvas cleanly by multiples of 90 degrees.
 */
export function rotateCanvas90(sourceCanvas, degrees) {
  const norm = ((degrees % 360) + 360) % 360;
  if (norm === 0) return sourceCanvas;
  const out = document.createElement('canvas');
  const swap = norm === 90 || norm === 270;
  out.width = swap ? sourceCanvas.height : sourceCanvas.width;
  out.height = swap ? sourceCanvas.width : sourceCanvas.height;
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((norm * Math.PI) / 180);
  ctx.drawImage(sourceCanvas, -sourceCanvas.width / 2, -sourceCanvas.height / 2);
  return out;
}

/**
 * Detects a plausible card quad in normalized [0..1] coordinates {TL, TR, BR, BL}.
 * Focuses on clean bright/chromatic card contrast centered away from patterned borders.
 * Returns { corners: [{x,y}x4], confident: boolean }.
 */
export function proposeCardCorners(sourceCanvas) {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  if (!sw || !sh) {
    return {
      confident: false,
      corners: [
        { x: 0.08, y: 0.25 },
        { x: 0.92, y: 0.25 },
        { x: 0.92, y: 0.75 },
        { x: 0.08, y: 0.75 },
      ],
    };
  }

  // If already tightly landscape (~card proportion), return full/near-full quad
  const ratio = sw / sh;
  if (ratio >= 1.25 && ratio <= 1.85) {
    return {
      confident: true,
      corners: [
        { x: 0.01, y: 0.01 },
        { x: 0.99, y: 0.01 },
        { x: 0.99, y: 0.99 },
        { x: 0.01, y: 0.99 },
      ],
    };
  }

  // Analyze small thumbnail (240px wide) preferring crisp card edges inside vertical bands
  const aw = 240;
  const ah = Math.max(40, Math.round((sh / sw) * aw));
  const tmp = document.createElement('canvas');
  tmp.width = aw;
  tmp.height = ah;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, 0, 0, aw, ah);
  const d = ctx.getImageData(0, 0, aw, ah).data;

  // Score horizontal band energy weighted lightly against very top/bottom edge clutter
  const cols = 20;
  const rows = 24;
  const bw = aw / cols;
  const bh = ah / rows;
  const scores = new Float32Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor(r * bh);
    const y1 = Math.min(ah - 2, Math.floor((r + 1) * bh));
    const yCenterDist = Math.abs((r + 0.5) / rows - 0.48);
    const centerBias = yCenterDist > 0.34 ? 0.55 : 1.0;

    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor(c * bw);
      const x1 = Math.min(aw - 2, Math.floor((c + 1) * bw));
      let edgeSum = 0;
      let chromaSum = 0;
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * aw + x) * 4;
          const ir = (y * aw + x + 1) * 4;
          const id = ((y + 1) * aw + x) * 4;
          const rVal = d[i], gVal = d[i + 1], bVal = d[i + 2];
          const lum = 0.299 * rVal + 0.587 * gVal + 0.114 * bVal;
          const lumR = 0.299 * d[ir] + 0.587 * d[ir + 1] + 0.114 * d[ir + 2];
          const lumD = 0.299 * d[id] + 0.587 * d[id + 1] + 0.114 * d[id + 2];
          const g = Math.abs(lum - lumR) + Math.abs(lum - lumD);
          if (g > 24) edgeSum += g;
          const sat = Math.max(rVal, gVal, bVal) - Math.min(rVal, gVal, bVal);
          if (sat > 22) chromaSum += sat;
          count++;
        }
      }
      const edgeDensity = count ? edgeSum / count : 0;
      const chromaDensity = count ? chromaSum / count : 0;
      scores[r * cols + c] = (edgeDensity + chromaDensity * 0.35) * centerBias;
    }
  }

  // Sliding CR80 band search: pick the vertical window (height ~ sw / 1.58) with max internal card score
  const targetBandRows = Math.max(4, Math.min(rows - 2, Math.round((aw / 1.58) / bh)));
  let bestRowStart = Math.max(0, Math.floor((rows - targetBandRows) / 2));
  let bestBandScore = -1;

  for (let r0 = 0; r0 <= rows - targetBandRows; r0++) {
    let bandSum = 0;
    for (let r = r0; r < r0 + targetBandRows; r++) {
      for (let c = 1; c < cols - 1; c++) {
        bandSum += scores[r * cols + c];
      }
    }
    if (bandSum > bestBandScore) {
      bestBandScore = bandSum;
      bestRowStart = r0;
    }
  }

  // Refine left/right column bounds inside the selected band with wide safety margin
  const bandEnd = Math.min(rows - 1, bestRowStart + targetBandRows - 1);
  const colActivity = new Float32Array(cols);
  for (let c = 0; c < cols; c++) {
    let s = 0;
    for (let r = bestRowStart; r <= bandEnd; r++) s += scores[r * cols + c];
    colActivity[c] = s / (bandEnd - bestRowStart + 1);
  }
  const maxCol = Math.max(...colActivity, 1);
  let leftC = 0;
  let rightC = cols - 1;
  while (leftC < cols - 6 && colActivity[leftC] < maxCol * 0.10) leftC++;
  while (rightC > leftC + 6 && colActivity[rightC] < maxCol * 0.10) rightC--;
  leftC = Math.max(0, leftC - 2);
  rightC = Math.min(cols - 1, rightC + 2);

  let xLeft = Math.max(0.02, leftC / cols);
  let xRight = Math.min(0.98, (rightC + 1) / cols);
  // Guard against smooth card margins collapsing horizontal width and clipping edge text
  if (xRight - xLeft < 0.88) {
    xLeft = 0.02;
    xRight = 0.98;
    leftC = Math.floor(xLeft * cols);
    rightC = Math.min(cols - 1, Math.ceil(xRight * cols) - 1);
  }

  const baseTop = Math.max(0.02, bestRowStart / rows - 0.015);
  const baseBot = Math.min(0.98, (bandEnd + 1) / rows + 0.015);

  // Estimate fine top/bottom skew (<= 1 grid row around the detected card band so fingers below never pull corners down)
  const findHalfTopBottom = (cStart, cEnd) => {
    const rowEnergies = new Float32Array(rows);
    for (let r = Math.max(0, bestRowStart - 1); r <= Math.min(rows - 1, bandEnd + 1); r++) {
      let sum = 0;
      for (let c = cStart; c <= cEnd; c++) sum += scores[r * cols + c];
      rowEnergies[r] = sum / Math.max(1, cEnd - cStart + 1);
    }
    const peakE = Math.max(...rowEnergies, 1);
    let rT = bestRowStart;
    let rB = bandEnd;
    for (let r = Math.max(0, bestRowStart - 1); r <= bandEnd; r++) {
      if (rowEnergies[r] >= peakE * 0.25) { rT = r; break; }
    }
    for (let r = Math.min(rows - 1, bandEnd + 1); r >= rT + 3; r--) {
      if (rowEnergies[r] >= peakE * 0.25) { rB = r; break; }
    }
    return {
      top: Math.min(baseTop, Math.max(0.02, rT / rows - 0.015)),
      bot: Math.max(baseBot, Math.min(0.98, (rB + 1) / rows + 0.015)),
    };
  };

  const midC = Math.floor((leftC + rightC) / 2);
  const leftSide = findHalfTopBottom(leftC, midC);
  const rightSide = findHalfTopBottom(midC + 1, rightC);

  tmp.width = 0;
  tmp.height = 0;

  return {
    confident: false,
    corners: [
      { x: xLeft, y: leftSide.top },
      { x: xRight, y: rightSide.top },
      { x: xRight, y: rightSide.bot },
      { x: xLeft, y: leftSide.bot },
    ],
  };
}

/**
 * General-purpose rectangular page/receipt/bill corner proposal (non-CR80 aspect).
 * Locates the bright/high-contrast page region away from desk background margins.
 */
export function proposePageCorners(sourceCanvas) {
  const sw = sourceCanvas?.width || 0;
  const sh = sourceCanvas?.height || 0;
  const fullFallback = {
    confident: false,
    detector: 'page-bounds-v1',
    corners: [
      { x: 0.01, y: 0.01 },
      { x: 0.99, y: 0.01 },
      { x: 0.99, y: 0.99 },
      { x: 0.01, y: 0.99 },
    ],
  };
  if (!sw || !sh || typeof document === 'undefined') return fullFallback;

  const aw = 220;
  const ah = Math.max(40, Math.round((sh / sw) * aw));
  const tmp = document.createElement('canvas');
  tmp.width = aw;
  tmp.height = ah;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, 0, 0, aw, ah);
  const d = ctx.getImageData(0, 0, aw, ah).data;

  // Estimate border background luminance from outer 5% ring
  let borderSum = 0;
  let borderCnt = 0;
  const padX = Math.max(2, Math.round(aw * 0.05));
  const padY = Math.max(2, Math.round(ah * 0.05));
  for (let y = 0; y < ah; y++) {
    for (let x = 0; x < aw; x++) {
      if (x < padX || x >= aw - padX || y < padY || y >= ah - padY) {
        const i = (y * aw + x) * 4;
        borderSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        borderCnt++;
      }
    }
  }
  const bgLum = borderCnt ? borderSum / borderCnt : 128;

  // Check if center paper is noticeably brighter than desk border
  const cx0 = Math.round(aw * 0.25);
  const cx1 = Math.round(aw * 0.75);
  const cy0 = Math.round(ah * 0.25);
  const cy1 = Math.round(ah * 0.75);
  let centerSum = 0;
  let centerCnt = 0;
  for (let y = cy0; y < cy1; y++) {
    for (let x = cx0; x < cx1; x++) {
      const i = (y * aw + x) * 4;
      centerSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      centerCnt++;
    }
  }
  const centerLum = centerCnt ? centerSum / centerCnt : 128;
  const contrastDiff = centerLum - bgLum;

  let xMin = aw;
  let xMax = 0;
  let yMin = ah;
  let yMax = 0;
  let active = 0;

  if (contrastDiff > 22) {
    const thresh = bgLum + contrastDiff * 0.42;
    for (let y = 2; y < ah - 2; y++) {
      for (let x = 2; x < aw - 2; x++) {
        const i = (y * aw + x) * 4;
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (lum >= thresh) {
          if (x < xMin) xMin = x;
          if (x > xMax) xMax = x;
          if (y < yMin) yMin = y;
          if (y > yMax) yMax = y;
          active++;
        }
      }
    }
  }

  tmp.width = 0;
  tmp.height = 0;

  const areaFrac = ((xMax - xMin) * (yMax - yMin)) / Math.max(1, aw * ah);
  if (active > aw * ah * 0.12 && areaFrac >= 0.18 && areaFrac <= 0.94) {
    const padNorm = 0.015;
    const xL = Math.max(0.01, xMin / aw - padNorm);
    const xR = Math.min(0.99, xMax / aw + padNorm);
    const yT = Math.max(0.01, yMin / ah - padNorm);
    const yB = Math.min(0.99, yMax / ah + padNorm);
    return {
      confident: true,
      detector: 'page-contrast-v1',
      corners: [
        { x: xL, y: yT },
        { x: xR, y: yT },
        { x: xR, y: yB },
        { x: xL, y: yB },
      ],
    };
  }
  return fullFallback;
}

function orderQuadPoints(pts) {
  const sum = (p) => p.x + p.y;
  const diff = (p) => p.x - p.y;
  const tl = pts.reduce((a, b) => (sum(a) < sum(b) ? a : b));
  const br = pts.reduce((a, b) => (sum(a) > sum(b) ? a : b));
  const tr = pts.reduce((a, b) => (diff(a) > diff(b) ? a : b));
  const bl = pts.reduce((a, b) => (diff(a) < diff(b) ? a : b));
  return [tl, tr, br, bl];
}

function convexHull(points) {
  if (points.length <= 3) return points.slice();
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function reduceHullToQuad(hull) {
  if (hull.length < 4) return null;
  if (hull.length === 4) return hull;
  const pts = hull.slice();
  // Iteratively drop the vertex whose triangle with its neighbors adds the least area
  while (pts.length > 4) {
    let minArea = Infinity;
    let minIdx = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n];
      const b = pts[i];
      const c = pts[(i + 1) % n];
      const area2 = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      if (area2 < minArea) {
        minArea = area2;
        minIdx = i;
      }
    }
    pts.splice(minIdx, 1);
  }
  return pts;
}

/**
 * Pure-JS Sobel edge + convex-hull 4-corner quadrilateral detector (~500px proxy).
 * Used as a lightweight fallback when DocAligner neural detection returns null.
 */
export function detectQuadFromRgba(rgba, width, height, kind = 'document-page') {
  if (!rgba || width < 32 || height < 32) return null;

  const n = width * height;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    gray[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }

  // 3x3 Gaussian blur [1 2 1; 2 4 2; 1 2 1] / 16 to suppress JPEG/background noise
  const blur = new Float32Array(n);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      blur[idx] =
        (gray[idx - width - 1] +
          2 * gray[idx - width] +
          gray[idx - width + 1] +
          2 * gray[idx - 1] +
          4 * gray[idx] +
          2 * gray[idx + 1] +
          gray[idx + width - 1] +
          2 * gray[idx + width] +
          gray[idx + width + 1]) /
        16;
    }
  }

  // Sobel gradient magnitude
  const grad = new Float32Array(n);
  let sumGrad = 0;
  let maxGrad = 0;
  const margin = 3;
  for (let y = margin; y < height - margin; y++) {
    const row = y * width;
    for (let x = margin; x < width - margin; x++) {
      const idx = row + x;
      const gx =
        -blur[idx - width - 1] +
        blur[idx - width + 1] -
        2 * blur[idx - 1] +
        2 * blur[idx + 1] -
        blur[idx + width - 1] +
        blur[idx + width + 1];
      const gy =
        -blur[idx - width - 1] -
        2 * blur[idx - width] -
        blur[idx - width + 1] +
        blur[idx + width - 1] +
        2 * blur[idx + width] +
        blur[idx + width + 1];
      const mag = Math.hypot(gx, gy);
      grad[idx] = mag;
      sumGrad += mag;
      if (mag > maxGrad) maxGrad = mag;
    }
  }

  const innerCount = Math.max(1, (width - 2 * margin) * (height - 2 * margin));
  const meanGrad = sumGrad / innerCount;
  const edgeThresh = Math.max(42, Math.min(maxGrad * 0.42, meanGrad * 2.4));
  if (maxGrad < edgeThresh) return null;

  // Collect boundary extremes per row & column of strong edge pixels for O(W*H) hull prep
  const boundaryPts = [];
  for (let y = margin; y < height - margin; y++) {
    const row = y * width;
    let firstX = -1;
    let lastX = -1;
    for (let x = margin; x < width - margin; x++) {
      if (grad[row + x] >= edgeThresh) {
        if (firstX === -1) firstX = x;
        lastX = x;
      }
    }
    if (firstX !== -1) {
      boundaryPts.push({ x: firstX, y });
      if (lastX !== firstX) boundaryPts.push({ x: lastX, y });
    }
  }
  for (let x = margin; x < width - margin; x++) {
    let firstY = -1;
    let lastY = -1;
    for (let y = margin; y < height - margin; y++) {
      if (grad[y * width + x] >= edgeThresh) {
        if (firstY === -1) firstY = y;
        lastY = y;
      }
    }
    if (firstY !== -1) {
      boundaryPts.push({ x, y: firstY });
      if (lastY !== firstY) boundaryPts.push({ x, y: lastY });
    }
  }

  if (boundaryPts.length < 16) return null;
  const hull = convexHull(boundaryPts);
  const quadPx = reduceHullToQuad(hull);
  if (!quadPx) return null;

  const ordered = orderQuadPoints(quadPx);
  const corners = ordered.map((p) => ({
    x: Math.max(0.01, Math.min(0.99, p.x / width)),
    y: Math.max(0.01, Math.min(0.99, p.y / height)),
  }));

  if (!validateDetectedQuad(corners, null, width, height, kind)) {
    return null;
  }

  return {
    corners,
    confident: true,
    confidence: 0.76,
    detector: 'edge-quad-v1',
  };
}

/**
 * Downscales a canvas to ~500px on the long side and runs pure-JS edge quad detection.
 */
export function detectEdgesQuadFallback(sourceCanvas, kind = 'document-page') {
  if (typeof document === 'undefined' || !sourceCanvas?.width || !sourceCanvas?.height) return null;
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  const scale = Math.min(1, 500 / Math.max(sw, sh));
  const aw = Math.max(40, Math.round(sw * scale));
  const ah = Math.max(40, Math.round(sh * scale));

  const tmp = document.createElement('canvas');
  tmp.width = aw;
  tmp.height = ah;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, 0, 0, aw, ah);
  const imgData = ctx.getImageData(0, 0, aw, ah);
  tmp.width = 0;
  tmp.height = 0;

  return detectQuadFromRgba(imgData.data, aw, ah, kind);
}

/**
 * Standard e-Aadhaar PDF bottom cutout normalized coordinates on Page 1.
 */
export function getEAadhaarCutoutQuad(isFront = true) {
  return isFront
    ? [
        { x: 0.06, y: 0.67 },
        { x: 0.50, y: 0.67 },
        { x: 0.50, y: 0.95 },
        { x: 0.06, y: 0.95 },
      ]
    : [
        { x: 0.50, y: 0.67 },
        { x: 0.94, y: 0.67 },
        { x: 0.94, y: 0.95 },
        { x: 0.50, y: 0.95 },
      ];
}

/**
 * Calculates crisp output dimensions preserving natural cropped aspect ratio
 * (or exact fixed ratio like 1.585 for CR80 PVC).
 * When a detected quad is portrait-oriented (`avgH > avgW * 1.12`) and `fixedAspect > 1.1`,
 * warps at `1 / fixedAspect` and signals `needsRotate90: true` so sideways cards rotate cleanly to landscape.
 */
export function computeTargetQuadDimensions(srcW, srcH, cornersNorm, fixedAspect = null, targetWidth = 1400) {
  const px = cornersNorm.map((p) => ({ x: p.x * srcW, y: p.y * srcH }));
  const topW = Math.hypot(px[1].x - px[0].x, px[1].y - px[0].y);
  const botW = Math.hypot(px[2].x - px[3].x, px[2].y - px[3].y);
  const leftH = Math.hypot(px[3].x - px[0].x, px[3].y - px[0].y);
  const rightH = Math.hypot(px[2].x - px[1].x, px[2].y - px[1].y);

  const avgW = Math.max(100, (topW + botW) / 2);
  const avgH = Math.max(60, (leftH + rightH) / 2);
  const isPortrait = avgH > avgW * 1.12;

  if (isPortrait && fixedAspect && fixedAspect > 1.1) {
    const outH = Math.max(400, Math.round(targetWidth));
    const outW = Math.max(200, Math.round(outH / fixedAspect));
    return { px, outW, outH, isPortrait: true, needsRotate90: true };
  }

  if (isPortrait && !fixedAspect) {
    const outH = Math.max(400, Math.round(targetWidth));
    const outW = Math.max(200, Math.round(outH * (avgW / avgH)));
    return { px, outW, outH, isPortrait: true, needsRotate90: false };
  }

  const aspect = fixedAspect || avgW / avgH;
  const outW = Math.max(400, Math.round(targetWidth));
  const outH = Math.max(200, Math.round(outW / aspect));
  return { px, outW, outH, isPortrait: false, needsRotate90: false };
}

function cornersLookFullFrame(corners) {
  if (!Array.isArray(corners) || corners.length !== 4) return true;
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const spanW = Math.max(...xs) - Math.min(...xs);
  const spanH = Math.max(...ys) - Math.min(...ys);
  return spanW >= 0.94 && spanH >= 0.94;
}

function cornersAreFinite(corners) {
  return (
    Array.isArray(corners) &&
    corners.length === 4 &&
    corners.every((c) => c && Number.isFinite(c.x) && Number.isFinite(c.y) && c.x >= 0 && c.x <= 1 && c.y >= 0 && c.y <= 1)
  );
}

/**
 * Single shared document preparation interface across the entire app:
 * `prepareDocument(sourceCanvas, kind, options)`
 * - kind = 'id-card': ID cards (CR80/PAN/Aadhaar); straightens angled cards cleanly, preserves color.
 * - kind = 'document-page': Certificates/marksheets/full pages; never forced to CR80 ratio or bleached.
 * - kind = 'photo' | 'signature' | 'pdf-shrink': Pass-through without triggering card/page detectors.
 */
export function prepareDocument(sourceCanvas, kind = 'id-card', options = {}) {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const sw = sourceCanvas?.width || 0;
  const sh = sourceCanvas?.height || 0;

  if (!sourceCanvas || !sw || !sh) {
    return {
      canvas: sourceCanvas,
      corners: null,
      confidence: 0,
      kind,
      detector: 'none',
      sourceWidth: sw,
      preparedWidth: sw,
      preparedHeight: sh,
      wasCropped: false,
      prepareMs: 0,
    };
  }

  // OCR-only pass, PDF shrinking, portraits, and signatures must NOT trigger unrelated card/page detectors
  if (kind === 'photo' || kind === 'signature' || kind === 'pdf-shrink') {
    return {
      canvas: sourceCanvas,
      corners: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
      confidence: 1,
      kind,
      detector: 'bypass',
      sourceWidth: sw,
      preparedWidth: sw,
      preparedHeight: sh,
      wasCropped: false,
      prepareMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs),
    };
  }

  const manualCornersProvided =
    cornersAreFinite(options.corners) &&
    (options.detector === 'manual' || (!options.detector && typeof options.confidence !== 'number'));
  let corners = cornersAreFinite(options.corners) ? options.corners : null;
  let confidence = typeof options.confidence === 'number' && Number.isFinite(options.confidence)
    ? options.confidence
    : corners
      ? 1.0
      : 0.0;
  let detector = options.detector || (corners ? 'manual' : 'heuristic-v1');

  if (!corners && customDocumentDetector) {
    try {
      const neural = customDocumentDetector(sourceCanvas, kind);
      if (neural && cornersAreFinite(neural.corners)) {
        corners = neural.corners;
        confidence = typeof neural.confidence === 'number' && Number.isFinite(neural.confidence) ? neural.confidence : 0.85;
        detector = neural.detector || 'neural-v1';
      }
    } catch {
      // Fall back cleanly to heuristic-v1 if optional custom detector throws
    }
  }

  if (!corners) {
    if (kind === 'document-page') {
      const proposal = proposePageCorners(sourceCanvas);
      corners = proposal.corners;
      confidence = proposal.confident ? 0.86 : 0.72;
      detector = proposal.detector || 'page-bounds-v1';
    } else if (sh > sw * 1.15) {
      const proposal = proposeCardCorners(sourceCanvas);
      corners = proposal.corners;
      confidence = proposal.confident ? 0.8 : 0.45;
    } else {
      corners = [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ];
      confidence = 0.9;
    }
  }

  const minAutoConfidence = typeof options.minConfidence === 'number' ? options.minConfidence : 0.70;
  const allowWarp = manualCornersProvided || Boolean(options.forceWarp) || confidence >= minAutoConfidence;

  const fixedAspect = kind === 'id-card' ? (options.fixedAspect ?? null) : null;
  const targetWidth = options.targetWidth || (kind === 'id-card' ? Math.min(2000, Math.max(1400, sw)) : Math.min(2400, sw));

  let rectifiedCanvas = sourceCanvas;
  let wasCropped = false;
  let effectiveSourceW = sw;

  if (allowWarp && cornersAreFinite(corners) && !cornersLookFullFrame(corners)) {
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const dims = computeTargetQuadDimensions(sw, sh, corners, fixedAspect, targetWidth);
    effectiveSourceW = dims.isPortrait
      ? Math.max(1, Math.round(sh * (Math.max(...ys) - Math.min(...ys))))
      : Math.max(1, Math.round(sw * (Math.max(...xs) - Math.min(...xs))));
    const warped = warpPerspectiveCanvas(sourceCanvas, dims.px, dims.outW, dims.outH, {
      interpolation: options.interpolation || 'bicubic',
    });
    if (kind === 'id-card' && (dims.needsRotate90 || warped.height > warped.width * 1.12)) {
      rectifiedCanvas = rotateCanvas90(warped, 90);
      warped.width = 0;
      warped.height = 0;
    } else {
      rectifiedCanvas = warped;
    }
    wasCropped = true;
  }

  const scanMode = options.scanMode || SCAN_MODES.ORIGINAL;
  let preparedCanvas = rectifiedCanvas;
  let quality = null;
  if (scanMode !== SCAN_MODES.ORIGINAL && typeof document !== 'undefined') {
    const enhanced = enhanceDocumentCanvas(rectifiedCanvas, scanMode, options.enhanceOptions);
    preparedCanvas = enhanced.canvas;
    quality = enhanced.quality;
  } else if (typeof document !== 'undefined' && options.computeQuality) {
    const rctx = rectifiedCanvas.getContext('2d', { willReadFrequently: true });
    const img = rctx.getImageData(0, 0, rectifiedCanvas.width, rectifiedCanvas.height);
    quality = computeScanQualityMetrics(img.data, rectifiedCanvas.width, rectifiedCanvas.height);
  }

  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    canvas: preparedCanvas,
    rectifiedCanvas,
    scanMode,
    quality,
    corners,
    confidence,
    kind,
    detector,
    sourceWidth: effectiveSourceW,
    preparedWidth: preparedCanvas.width,
    preparedHeight: preparedCanvas.height,
    wasCropped,
    prepareMs: Math.max(0, Math.round(endMs - startMs)),
  };
}

/**
 * Resolves document corners asynchronously using the trained DocAligner lcnet100 detector first
 * (guarded by strict convexity, confidence, and aspect checks) and falls back cleanly to heuristic-v1.
 */
export async function detectDocumentCornersAsync(sourceCanvas, kind = 'id-card') {
  if (!sourceCanvas?.width || !sourceCanvas?.height) {
    return kind === 'document-page' ? proposePageCorners(sourceCanvas) : proposeCardCorners(sourceCanvas);
  }
  if (customDocumentDetector) {
    try {
      const custom = customDocumentDetector(sourceCanvas, kind);
      if (custom && Array.isArray(custom.corners) && custom.corners.length === 4) return custom;
    } catch {
      // Fallback
    }
  }
  try {
    const neural = await detectDocumentCornersNeural(sourceCanvas, kind);
    if (neural && Array.isArray(neural.corners) && neural.corners.length === 4) {
      return { ...neural, confident: true };
    }
  } catch {
    // Fallback cleanly to edge-quad-v1 or heuristic-v1
  }
  if (kind === 'document-page') {
    const edgeQuad = detectEdgesQuadFallback(sourceCanvas, kind);
    if (edgeQuad && Array.isArray(edgeQuad.corners) && edgeQuad.corners.length === 4) {
      return edgeQuad;
    }
  }
  return kind === 'document-page' ? proposePageCorners(sourceCanvas) : proposeCardCorners(sourceCanvas);
}

/**
 * Async shared document preparation interface (used by Read & Fill, PVC Print, and Crop initialization).
 */
export async function prepareDocumentAsync(sourceCanvas, kind = 'id-card', options = {}) {
  if (
    !sourceCanvas?.width ||
    !sourceCanvas?.height ||
    kind === 'photo' ||
    kind === 'signature' ||
    kind === 'pdf-shrink' ||
    (Array.isArray(options.corners) && options.corners.length === 4)
  ) {
    return prepareDocument(sourceCanvas, kind, options);
  }

  const detected = await detectDocumentCornersAsync(sourceCanvas, kind);
  return prepareDocument(sourceCanvas, kind, {
    ...options,
    corners: detected.corners,
    confidence: detected.confidence ?? (detected.confident ? 0.85 : 0.45),
    detector: detected.detector || 'heuristic-v1',
  });
}

/**
 * Industry-standard fast CamScanner prep (<250ms):
 * Downscales oversized camera frames to working HD, straightens confident perspective quads
 * with fast bilinear warp, and applies stroke-safe 'magic-color' illumination deshadowing.
 */
export async function prepareCamScannerPage(sourceCanvas, kind = 'document-page', options = {}) {
  if (!sourceCanvas?.width || !sourceCanvas?.height || typeof document === 'undefined') {
    return { canvas: sourceCanvas, rectifiedCanvas: sourceCanvas, wasCropped: false, detector: 'none', release: () => {} };
  }
  const maxWorkDim = options.maxDim || (kind === 'id-card' ? 1400 : 1600);
  const longest = Math.max(sourceCanvas.width, sourceCanvas.height);
  let workCanvas = sourceCanvas;
  let ownsWork = false;
  if (longest > maxWorkDim) {
    const scale = maxWorkDim / longest;
    workCanvas = document.createElement('canvas');
    workCanvas.width = Math.max(1, Math.round(sourceCanvas.width * scale));
    workCanvas.height = Math.max(1, Math.round(sourceCanvas.height * scale));
    workCanvas.getContext('2d').drawImage(sourceCanvas, 0, 0, workCanvas.width, workCanvas.height);
    ownsWork = true;
  }

  const prep = await prepareDocumentAsync(workCanvas, kind, {
    scanMode: options.scanMode || SCAN_MODES.MAGIC_COLOR,
    interpolation: 'bilinear',
    fast: true,
    targetWidth: maxWorkDim,
    minConfidence: options.minConfidence ?? 0.72,
    enhanceOptions: {
      gentleSharpen: true,
      contrastGain: kind === 'document-page' ? 1.07 : 1.10,
      whiteSnapStart: kind === 'document-page' ? 236 : 230,
      ...(options.enhanceOptions || {}),
    },
  });

  const outCanvas = prep.canvas || workCanvas;
  const rectCanvas = prep.rectifiedCanvas || workCanvas;
  if (ownsWork && workCanvas !== outCanvas && workCanvas !== rectCanvas) {
    workCanvas.width = 0;
    workCanvas.height = 0;
  }
  return {
    ...prep,
    canvas: outCanvas,
    rectifiedCanvas: rectCanvas,
    release: () => {
      if (outCanvas !== sourceCanvas && outCanvas !== rectCanvas) {
        outCanvas.width = 0;
        outCanvas.height = 0;
      }
      if (rectCanvas !== sourceCanvas) {
        rectCanvas.width = 0;
        rectCanvas.height = 0;
      }
      if (ownsWork && workCanvas !== sourceCanvas) {
        workCanvas.width = 0;
        workCanvas.height = 0;
      }
    },
  };
}

/**
 * Detects whether a single WhatsApp photo or A4 scan cleanly holds TWO separate ID cards
 * (Front + Back stacked top/bottom or placed left/right) separated by a clear blank valley.
 * Returns array of 2 crop canvases preserving original pixels, or null if single-card / ambiguous.
 */
export function detectDualCardRegions(sourceCanvas) {
  if (typeof document === 'undefined' || !sourceCanvas?.width || !sourceCanvas?.height) return null;
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  // Require reasonable resolution & geometry for two cards on one page
  if (sw < 500 || sh < 500) return null;

  const scale = Math.min(1, 240 / Math.max(sw, sh));
  const dw = Math.max(40, Math.round(sw * scale));
  const dh = Math.max(40, Math.round(sh * scale));
  const tmp = document.createElement('canvas');
  tmp.width = dw;
  tmp.height = dh;
  const tctx = tmp.getContext('2d', { willReadFrequently: true });
  tctx.drawImage(sourceCanvas, 0, 0, dw, dh);
  const px = tctx.getImageData(0, 0, dw, dh).data;

  const rowEnergy = new Float32Array(dh);
  for (let y = 1; y < dh - 1; y++) {
    let e = 0;
    for (let x = 2; x < dw - 2; x++) {
      const i = (y * dw + x) * 4;
      const il = (y * dw + (x - 1)) * 4;
      const iu = ((y - 1) * dw + x) * 4;
      const dx = Math.abs(px[i] - px[il]) + Math.abs(px[i + 1] - px[il + 1]) + Math.abs(px[i + 2] - px[il + 2]);
      const dy = Math.abs(px[i] - px[iu]) + Math.abs(px[i + 1] - px[iu + 1]) + Math.abs(px[i + 2] - px[iu + 2]);
      if (dx + dy > 36) e++;
    }
    rowEnergy[y] = e / dw;
  }

  tmp.width = 0;
  tmp.height = 0;

  // Check stacked top/bottom cards (common portrait phone shot or A4 Xerox)
  if (sh >= sw * 0.95) {
    const startR = Math.floor(dh * 0.34);
    const endR = Math.floor(dh * 0.66);
    let bestValleyR = -1;
    let bestValleyScore = Infinity;
    for (let y = startR; y <= endR; y++) {
      const band = (rowEnergy[y - 2] + rowEnergy[y - 1] + rowEnergy[y] + rowEnergy[y + 1] + rowEnergy[y + 2]) / 5;
      if (band < bestValleyScore) {
        bestValleyScore = band;
        bestValleyR = y;
      }
    }
    let topPeak = 0;
    let botPeak = 0;
    let topActiveRows = 0;
    let botActiveRows = 0;
    for (let y = Math.floor(dh * 0.06); y < bestValleyR - 4; y++) {
      topPeak = Math.max(topPeak, rowEnergy[y]);
      if (rowEnergy[y] >= 0.045) topActiveRows++;
    }
    for (let y = bestValleyR + 4; y < Math.floor(dh * 0.94); y++) {
      botPeak = Math.max(botPeak, rowEnergy[y]);
      if (rowEnergy[y] >= 0.045) botActiveRows++;
    }

    // Both halves must span realistic card height (>= 20% of dh each) separated by a genuine low-energy valley
    const minCardRows = Math.max(12, Math.round(dh * 0.20));
    if (
      bestValleyR > 0 &&
      topActiveRows >= minCardRows &&
      botActiveRows >= minCardRows &&
      topPeak > 0.18 &&
      botPeak > 0.18 &&
      bestValleyScore < Math.min(topPeak, botPeak) * 0.25
    ) {
      const splitY = Math.round((bestValleyR / dh) * sh);
      if (splitY > sh * 0.25 && splitY < sh * 0.75) {
        const pad = Math.round(sh * 0.02);
        const makeSlice = (y0, y1) => {
          const out = document.createElement('canvas');
          out.width = sw;
          out.height = Math.max(100, y1 - y0);
          out.getContext('2d').drawImage(sourceCanvas, 0, y0, sw, out.height, 0, 0, sw, out.height);
          return out;
        };
        return [makeSlice(0, Math.min(sh, splitY + pad)), makeSlice(Math.max(0, splitY - pad), sh)];
      }
    }
  }
  return null;
}
