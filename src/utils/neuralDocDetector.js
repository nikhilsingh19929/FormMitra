/**
 * Lazy-loaded client-side neural document corner detector (DocAligner lcnet100, Apache-2.0)
 * running on onnxruntime-web WASM (single-thread, Chrome MV3 CSP compliant).
 * Returns normalized 4 corners `[TL, TR, BR, BL]` only when strict geometric & confidence gates pass.
 */

let sessionPromise = null;
let detectorStatus = { state: 'idle', error: '' };

export function getNeuralDetectorStatus() {
  return { ...detectorStatus };
}

function crossZ(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * Pure geometric + confidence validator shared with unit tests so invalid/NaN,
 * low-confidence, or skewed UI screenshots never distort documents.
 */
export function validateDetectedQuad(corners, rawChannelPeaks, srcW, srcH, kind = 'id-card') {
  if (!Array.isArray(corners) || corners.length !== 4) return false;
  for (const c of corners) {
    if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) return false;
    if (c.x < 0 || c.x > 1 || c.y < 0 || c.y > 1) return false;
  }
  if (Array.isArray(rawChannelPeaks) && rawChannelPeaks.length === 4) {
    if (rawChannelPeaks.some((v) => !Number.isFinite(v) || v < 0.45)) return false;
  }

  // Strictly convex check (all 4 turns must share sign)
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const p0 = corners[i];
    const p1 = corners[(i + 1) % 4];
    const p2 = corners[(i + 2) % 4];
    const cz = crossZ(p0, p1, p2);
    if (!Number.isFinite(cz) || Math.abs(cz) < 1e-4) return false;
    const s = cz > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }

  // Normalized quad area check (reject collapses or full-bleed noise)
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    area2 += corners[i].x * corners[j].y - corners[j].x * corners[i].y;
  }
  const areaFrac = Math.abs(area2) / 2;
  if (!Number.isFinite(areaFrac) || areaFrac < 0.10 || areaFrac > 0.96) return false;

  // Pixel aspect guard
  if (srcW > 0 && srcH > 0) {
    const px = corners.map((c) => ({ x: c.x * srcW, y: c.y * srcH }));
    const topW = Math.hypot(px[1].x - px[0].x, px[1].y - px[0].y);
    const botW = Math.hypot(px[2].x - px[3].x, px[2].y - px[3].y);
    const leftH = Math.hypot(px[3].x - px[0].x, px[3].y - px[0].y);
    const rightH = Math.hypot(px[2].x - px[1].x, px[2].y - px[1].y);
    const avgW = (topW + botW) / 2;
    const avgH = (leftH + rightH) / 2;
    if (!Number.isFinite(avgW) || !Number.isFinite(avgH) || avgW < 60 || avgH < 40) return false;
    const aspect = avgW / avgH;
    if (!Number.isFinite(aspect)) return false;
    if (kind === 'id-card') {
      const isLandscape = aspect >= 1.12 && aspect <= 2.25;
      const isPortrait = aspect >= 0.44 && aspect <= 0.89;
      if (!isLandscape && !isPortrait) return false;
    }
    if (kind === 'document-page' && (aspect < 0.45 || aspect > 2.20)) return false;
  }

  return true;
}

function postprocessHeatmap(heatData, hH, hW) {
  const corners = [];
  const planeSize = hH * hW;
  const thresh = 0.3;

  for (let ch = 0; ch < 4; ch++) {
    const off = ch * planeSize;
    const bin = new Uint8Array(planeSize);
    let maxVal = 0;
    for (let i = 0; i < planeSize; i++) {
      const v = heatData[off + i];
      if (v > maxVal) maxVal = v;
      if (v >= thresh) bin[i] = 1;
    }

    const visited = new Uint8Array(planeSize);
    let bestArea = 0;
    let bestCx = 0.5;
    let bestCy = 0.5;

    for (let idx = 0; idx < planeSize; idx++) {
      if (!bin[idx] || visited[idx]) continue;
      const queue = [idx];
      visited[idx] = 1;
      let area = 0;
      let sumX = 0;
      let sumY = 0;
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        const cy = Math.floor(cur / hW);
        const cx = cur % hW;
        area++;
        sumX += cx;
        sumY += cy;
        const nbs = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < hW ? cur + 1 : -1,
          cy > 0 ? cur - hW : -1,
          cy + 1 < hH ? cur + hW : -1,
        ];
        for (const nb of nbs) {
          if (nb >= 0 && bin[nb] && !visited[nb]) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }
      if (area > bestArea) {
        bestArea = area;
        bestCx = (sumX / area + 0.5) / hW;
        bestCy = (sumY / area + 0.5) / hH;
      }
    }

    corners.push({
      x: Math.max(0.01, Math.min(0.99, bestCx)),
      y: Math.max(0.01, Math.min(0.99, bestCy)),
      maxVal,
      area: bestArea,
    });
  }

  const pts = corners.map((c) => ({ x: c.x, y: c.y }));
  const sortedY = [...pts].sort((a, b) => a.y - b.y);
  const top = sortedY.slice(0, 2).sort((a, b) => a.x - b.x);
  const bot = sortedY.slice(2, 4).sort((a, b) => a.x - b.x);
  return {
    corners: [top[0], top[1], bot[1], bot[0]],
    rawChannelPeaks: corners.map((c) => c.maxVal),
    minArea: Math.min(...corners.map((c) => c.area)),
  };
}

async function getOrtSession() {
  if (!sessionPromise) {
    detectorStatus = { state: 'loading', error: '' };
    sessionPromise = (async () => {
      const ort = await import('onnxruntime-web/wasm');
      const isExt = typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
      ort.env.wasm.numThreads = 1;

      const modelUrl = isExt
        ? chrome.runtime.getURL('models/lcnet100_h_e_bifpn_256_fp32.onnx')
        : '/models/lcnet100_h_e_bifpn_256_fp32.onnx';
      const session = await ort.InferenceSession.create(modelUrl, {
        executionProviders: ['wasm'],
      });
      detectorStatus = { state: 'ready', error: '' };
      return { ort, session };
    })().catch((err) => {
      detectorStatus = { state: 'error', error: err?.message || 'Neural detector unavailable' };
      console.warn('[FormMitra NeuralDetector] Falling back to heuristic detector:', err);
      sessionPromise = null; // Allow retry on subsequent document calls rather than permanent lockout
      return null;
    });
  }
  return sessionPromise;
}

/**
 * If 3 corner channels are high-confidence (>= 0.55) and 1 edge corner fell below threshold (< 0.30),
 * reconstruct the missing 4th corner geometrically using parallelogram completion (P_adj1 + P_adj2 - P_opp).
 */
function recoverMissingCornerIfNeeded(heatData, hH, hW, parsed) {
  const peaks = parsed.rawChannelPeaks;
  const strongIdxs = [];
  const weakIdxs = [];
  for (let i = 0; i < 4; i++) {
    if (peaks[i] >= 0.55) strongIdxs.push(i);
    else if (peaks[i] < 0.30) weakIdxs.push(i);
  }
  if (strongIdxs.length !== 3 || weakIdxs.length !== 1) return parsed;

  // Channel order in DocAligner is [TL(0), TR(1), BR(2), BL(3)]
  const planeSize = hH * hW;
  const rawPts = [];
  for (let ch = 0; ch < 4; ch++) {
    const off = ch * planeSize;
    let bestIdx = 0;
    let bestVal = -1;
    for (let i = 0; i < planeSize; i++) {
      if (heatData[off + i] > bestVal) {
        bestVal = heatData[off + i];
        bestIdx = i;
      }
    }
    rawPts.push({
      x: ((bestIdx % hW) + 0.5) / hW,
      y: (Math.floor(bestIdx / hW) + 0.5) / hH,
    });
  }

  const m = weakIdxs[0];
  const opp = (m + 2) % 4;
  const adj1 = (m + 1) % 4;
  const adj2 = (m + 3) % 4;
  rawPts[m] = {
    x: Math.max(0.01, Math.min(0.99, rawPts[adj1].x + rawPts[adj2].x - rawPts[opp].x)),
    y: Math.max(0.01, Math.min(0.99, rawPts[adj1].y + rawPts[adj2].y - rawPts[opp].y)),
  };

  const sortedY = [...rawPts].sort((a, b) => a.y - b.y);
  const top = sortedY.slice(0, 2).sort((a, b) => a.x - b.x);
  const bot = sortedY.slice(2, 4).sort((a, b) => a.x - b.x);
  const repairedPeaks = [...peaks];
  repairedPeaks[m] = 0.65;

  return {
    corners: [top[0], top[1], bot[1], bot[0]],
    rawChannelPeaks: repairedPeaks,
    minArea: Math.max(1, parsed.minArea),
  };
}

/**
 * Runs DocAligner lcnet100 on a 256x256 RGB->BGR preview and maps normalized corners back.
 * Pads a 10% neutral border for ID cards so edge-touching corners remain visible to the detector.
 */
export async function detectDocumentCornersNeural(sourceCanvas, kind = 'id-card') {
  if (typeof document === 'undefined' || !sourceCanvas?.width || !sourceCanvas?.height) return null;
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  const ratio = sw / sh;
  const useBorderPad = kind === 'id-card' && ratio >= 1.15 && ratio <= 1.95;
  const padFrac = useBorderPad ? 0.10 : 0;

  const runtime = await getOrtSession();
  if (!runtime) return null;

  const { ort, session } = runtime;
  const size = 256;
  const tmp = document.createElement('canvas');
  tmp.width = size;
  tmp.height = size;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  if (useBorderPad) {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, size, size);
    const p = Math.round(size * padFrac);
    ctx.drawImage(sourceCanvas, p, p, size - p * 2, size - p * 2);
  } else {
    ctx.drawImage(sourceCanvas, 0, 0, size, size);
  }

  const rgba = ctx.getImageData(0, 0, size, size).data;
  tmp.width = 0;
  tmp.height = 0;

  const n = size * size;
  const floatData = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    floatData[i] = rgba[p + 2] / 255.0;         // B
    floatData[n + i] = rgba[p + 1] / 255.0;     // G
    floatData[2 * n + i] = rgba[p] / 255.0;     // R
  }

  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  const tensor = new ort.Tensor('float32', floatData, [1, 3, size, size]);
  const outputs = await session.run({ [inputName]: tensor });
  const heat = outputs[outputName];
  if (!heat?.data || !heat?.dims || heat.dims.length < 4) return null;

  const baseParsed = postprocessHeatmap(heat.data, heat.dims[2], heat.dims[3]);
  const parsed = recoverMissingCornerIfNeeded(heat.data, heat.dims[2], heat.dims[3], baseParsed);
  if (parsed.minArea < 1) return null;

  const unpaddedCorners = useBorderPad
    ? parsed.corners.map((c) => ({
        x: Math.max(0.004, Math.min(0.996, (c.x - padFrac) / (1 - padFrac * 2))),
        y: Math.max(0.004, Math.min(0.996, (c.y - padFrac) / (1 - padFrac * 2))),
      }))
    : parsed.corners;

  // Heatmap centroids on 128x128 grids pull rounded card corners slightly inward (~2-3%);
  // expand id-card quads slightly outward so edge-hugging text (DOB, Name, Father) is never clipped.
  const finalCorners = (() => {
    if (kind !== 'id-card') return unpaddedCorners;
    const cx = unpaddedCorners.reduce((s, p) => s + p.x, 0) / 4;
    const cy = unpaddedCorners.reduce((s, p) => s + p.y, 0) / 4;
    const scale = 1.048;
    return unpaddedCorners.map((p) => ({
      x: Math.max(0.002, Math.min(0.998, cx + (p.x - cx) * scale)),
      y: Math.max(0.002, Math.min(0.998, cy + (p.y - cy) * scale)),
    }));
  })();

  if (!validateDetectedQuad(finalCorners, parsed.rawChannelPeaks, sw, sh, kind)) {
    return null;
  }

  // On clean full-bleed landscape cards where corners span >= 92%, return null so caller keeps full image intact
  const xs = finalCorners.map((c) => c.x);
  const ys = finalCorners.map((c) => c.y);
  if (useBorderPad && ratio >= 1.15 && ratio <= 1.95 && Math.max(...xs) - Math.min(...xs) >= 0.92 && Math.max(...ys) - Math.min(...ys) >= 0.92) {
    return null;
  }

  const minPeak = Math.min(...parsed.rawChannelPeaks);
  return {
    corners: finalCorners,
    confidence: Number(minPeak.toFixed(3)),
    detector: 'neural-docaligner-lcnet100',
  };
}
