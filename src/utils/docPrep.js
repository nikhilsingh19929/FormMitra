/**
 * Shared Document Preparation Stage (used by BOTH Read & Fill and PVC Print):
 * 1. Exact 2D projective homography solver (4 corners -> flat straightened rectangle)
 * 2. Fast bilinear perspective warp on canvas
 * 3. Rotation helper (90° steps)
 * 4. Heuristic card boundary proposal on a small preview (with safe fallback box)
 */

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

  const baseTop = Math.max(0.02, bestRowStart / rows - 0.025);
  const baseBot = Math.min(0.98, (bandEnd + 1) / rows + 0.025);

  // Estimate fine top/bottom skew without ever shrinking inward past the main card band
  const findHalfTopBottom = (cStart, cEnd) => {
    const rowEnergies = new Float32Array(rows);
    for (let r = Math.max(0, bestRowStart - 3); r <= Math.min(rows - 1, bandEnd + 3); r++) {
      let sum = 0;
      for (let c = cStart; c <= cEnd; c++) sum += scores[r * cols + c];
      rowEnergies[r] = sum / Math.max(1, cEnd - cStart + 1);
    }
    const peakE = Math.max(...rowEnergies, 1);
    let rT = bestRowStart;
    let rB = bandEnd;
    for (let r = Math.max(0, bestRowStart - 3); r <= bandEnd; r++) {
      if (rowEnergies[r] >= peakE * 0.15) { rT = r; break; }
    }
    for (let r = Math.min(rows - 1, bandEnd + 3); r >= rT + 3; r--) {
      if (rowEnergies[r] >= peakE * 0.15) { rB = r; break; }
    }
    return {
      top: Math.min(baseTop, Math.max(0.02, rT / rows - 0.025)),
      bot: Math.max(baseBot, Math.min(0.98, (rB + 1) / rows + 0.025)),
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
