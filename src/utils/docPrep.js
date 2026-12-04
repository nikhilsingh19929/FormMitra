/**
 * Shared Document Preparation Stage (used by Read & Fill, PVC Print, and shared exports):
 * 1. Pluggable detector interface (heuristic-v1 fallback now; Stage 2 neural detector drop-in later)
 * 2. Exact 2D projective homography solver (4 corners -> flat straightened rectangle)
 * 3. Fast bilinear perspective warp on canvas preserving original color/stamps
 * 4. Rotation helper (90° steps)
 */

import { detectDocumentCornersNeural, validateDetectedQuad } from './neuralDocDetector.js';

export { validateDetectedQuad };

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

/**
 * Applies projective perspective transform mapping the 4 normalized/pixel corners (TL, TR, BR, BL)
 * into a flat straightened canvas of size outW x outH using bilinear filtering.
 */
export function warpPerspectiveCanvas(sourceCanvas, quadPtsPx, outW, outH) {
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
 */
export function computeTargetQuadDimensions(srcW, srcH, cornersNorm, fixedAspect = null, targetWidth = 1400) {
  const px = cornersNorm.map((p) => ({ x: p.x * srcW, y: p.y * srcH }));
  const topW = Math.hypot(px[1].x - px[0].x, px[1].y - px[0].y);
  const botW = Math.hypot(px[2].x - px[3].x, px[2].y - px[3].y);
  const leftH = Math.hypot(px[3].x - px[0].x, px[3].y - px[0].y);
  const rightH = Math.hypot(px[2].x - px[1].x, px[2].y - px[1].y);

  const avgW = Math.max(100, (topW + botW) / 2);
  const avgH = Math.max(60, (leftH + rightH) / 2);
  const aspect = fixedAspect || avgW / avgH;

  const outW = Math.max(400, Math.round(targetWidth));
  const outH = Math.max(200, Math.round(outW / aspect));
  return { px, outW, outH };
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
      // Full-page documents preserve natural document bounds & color stamps without ID aspect forcing
      corners = [
        { x: 0.01, y: 0.01 },
        { x: 0.99, y: 0.01 },
        { x: 0.99, y: 0.99 },
        { x: 0.01, y: 0.99 },
      ];
      confidence = 0.85;
      detector = 'page-bounds-v1';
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

  let preparedCanvas = sourceCanvas;
  let wasCropped = false;
  let effectiveSourceW = sw;

  if (allowWarp && cornersAreFinite(corners) && !cornersLookFullFrame(corners)) {
    const xs = corners.map((c) => c.x);
    effectiveSourceW = Math.max(1, Math.round(sw * (Math.max(...xs) - Math.min(...xs))));
    const { px, outW, outH } = computeTargetQuadDimensions(sw, sh, corners, fixedAspect, targetWidth);
    preparedCanvas = warpPerspectiveCanvas(sourceCanvas, px, outW, outH);
    wasCropped = true;
  }

  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    canvas: preparedCanvas,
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
    return proposeCardCorners(sourceCanvas);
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
    // Fallback cleanly to heuristic-v1
  }
  return proposeCardCorners(sourceCanvas);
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
    for (let y = Math.floor(dh * 0.1); y < bestValleyR - 4; y++) topPeak = Math.max(topPeak, rowEnergy[y]);
    for (let y = bestValleyR + 4; y < Math.floor(dh * 0.9); y++) botPeak = Math.max(botPeak, rowEnergy[y]);

    if (bestValleyR > 0 && topPeak > 0.18 && botPeak > 0.18 && bestValleyScore < Math.min(topPeak, botPeak) * 0.25) {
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
