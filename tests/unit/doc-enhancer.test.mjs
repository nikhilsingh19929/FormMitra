import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCAN_MODES,
  estimateIlluminationMap,
  applyIlluminationDivision,
  applySauvolaBinarization,
  computeScanQualityMetrics,
  enhanceDocumentPixels,
} from '../../src/utils/docEnhancer.js';
import { validateDetectedQuad } from '../../src/utils/neuralDocDetector.js';
import { computeTargetQuadDimensions, detectQuadFromRgba } from '../../src/utils/docPrep.js';

function makeSyntheticDocument(width, height, { withShadow = true, withRedStamp = true, faintInk = false } = {}) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Simulate yellowish paper + diagonal shadow across right half
      let paperR = 235;
      let paperG = 228;
      let paperB = 195;
      if (withShadow && x > width * 0.45) {
        const shadowFactor = 0.42;
        paperR = Math.round(paperR * shadowFactor);
        paperG = Math.round(paperG * shadowFactor);
        paperB = Math.round(paperB * shadowFactor);
      }

      let r = paperR;
      let g = paperG;
      let b = paperB;

      // Thin dark horizontal text lines (1-2px tall)
      const isTextLine = (y === 24 || y === 42 || y === 60) && x >= 12 && x <= width - 12 && (x % 5 !== 0);
      if (isTextLine) {
        const inkScale = faintInk ? 0.72 : 0.16;
        r = Math.round(paperR * inkScale);
        g = Math.round(paperG * inkScale);
        b = Math.round(paperB * inkScale);
      }

      // Colored red stamp block (approx 8x8)
      if (withRedStamp && x >= 20 && x <= 27 && y >= 72 && y <= 79) {
        r = Math.round(paperR * 0.85);
        g = Math.round(paperG * 0.12);
        b = Math.round(paperB * 0.12);
      }

      const i = (y * width + x) * 4;
      rgba[i] = r;
      rgba[i + 1] = g;
      rgba[i + 2] = b;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

function getPixel(rgba, width, x, y) {
  const i = (y * width + x) * 4;
  return [rgba[i], rgba[i + 1], rgba[i + 2]];
}

test('morphological illumination estimation erases thin text and normalizes uneven shadows', () => {
  const w = 120;
  const h = 100;
  const src = makeSyntheticDocument(w, h, { withShadow: true });
  const bg = estimateIlluminationMap(src, w, h, { proxyMaxDim: 120, closingRadius: 6 });

  // Background map over shadowed text row should remain close to shadowed paper (~95), not drop to dark ink
  const [bgShadowR] = getPixel(bg, w, 80, 24);
  assert.ok(bgShadowR > 70, `expected smooth shadow illumination > 70, got ${bgShadowR}`);

  const norm = applyIlluminationDivision(src, bg, w, h);
  const [litPaperR, litPaperG, litPaperB] = getPixel(norm, w, 20, 10);
  const [shadowPaperR, shadowPaperG, shadowPaperB] = getPixel(norm, w, 90, 10);

  // Both lit and shadowed blank paper normalize to bright neutral white
  assert.ok(litPaperR >= 240 && litPaperG >= 240 && litPaperB >= 240);
  assert.ok(shadowPaperR >= 235 && shadowPaperG >= 235 && shadowPaperB >= 235);
});

test('Magic Color whitens paper while preserving colored stamps and dark ink in shadows', () => {
  const w = 120;
  const h = 100;
  const src = makeSyntheticDocument(w, h, { withShadow: true, withRedStamp: true });
  const res = enhanceDocumentPixels(src, w, h, SCAN_MODES.MAGIC_COLOR, { proxyMaxDim: 120, closingRadius: 6 });

  assert.equal(res.mode, SCAN_MODES.MAGIC_COLOR);

  // Ink inside shadow region stays dark and readable
  const [inkR, inkG, inkB] = getPixel(res.data, w, 82, 24);
  assert.ok(inkR < 100 && inkG < 100 && inkB < 100, `expected dark shadowed ink, got ${inkR},${inkG},${inkB}`);

  // Red stamp stays distinctly red (R significantly higher than G & B)
  const [stR, stG, stB] = getPixel(res.data, w, 24, 75);
  assert.ok(stR - stG > 80 && stR - stB > 80, `expected red stamp preserved, got ${stR},${stG},${stB}`);
});

test('Sauvola B&W separates dark ink cleanly across lit and shadowed halves without margin blotches', () => {
  const w = 120;
  const h = 100;
  const src = makeSyntheticDocument(w, h, { withShadow: true, withRedStamp: false });
  const res = enhanceDocumentPixels(src, w, h, SCAN_MODES.BW, { proxyMaxDim: 120, closingRadius: 6 });

  // Lit blank margin -> pure white 255
  const [litBlank] = getPixel(res.data, w, 15, 10);
  assert.equal(litBlank, 255);

  // Shadowed blank margin -> pure white 255 (no shadow blotches)
  const [shadowBlank] = getPixel(res.data, w, 90, 10);
  assert.equal(shadowBlank, 255);

  // Text stroke in shadowed zone -> pure black 0
  const [shadowInk] = getPixel(res.data, w, 82, 24);
  assert.equal(shadowInk, 0);
});

test('Sauvola faint-ink safeguard preserves light handwriting strokes instead of erasing them', () => {
  const w = 100;
  const h = 80;
  const src = makeSyntheticDocument(w, h, { withShadow: false, withRedStamp: false, faintInk: true });
  const bw = applySauvolaBinarization(src, w, h, { windowRadius: 7 });

  const metrics = computeScanQualityMetrics(bw, w, h);
  assert.ok(metrics.darkInkRatio > 0.002, `expected faint strokes preserved, darkInkRatio=${metrics.darkInkRatio}`);
});

test('computeScanQualityMetrics flags possible edge clipping when dark ink touches outer borders', () => {
  const w = 80;
  const h = 80;
  const rgba = new Uint8ClampedArray(w * h * 4);
  rgba.fill(255);
  // Paint heavy dark block across top border strip
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = 20;
      rgba[i + 1] = 20;
      rgba[i + 2] = 20;
    }
  }
  const metrics = computeScanQualityMetrics(rgba, w, h);
  assert.ok(metrics.warnings.includes('possible_edge_clipping'));
});

test('validateDetectedQuad accepts portrait-rotated ID cards inside landscape photos and rejects slivers', () => {
  const portraitPanQuad = [
    { x: 0.275, y: 0.051 },
    { x: 0.705, y: 0.129 },
    { x: 0.588, y: 0.990 },
    { x: 0.178, y: 0.920 },
  ];
  assert.equal(validateDetectedQuad(portraitPanQuad, [0.95, 0.95, 0.85, 0.93], 1024, 768, 'id-card'), true);

  const extremeSliver = [
    { x: 0.10, y: 0.10 },
    { x: 0.20, y: 0.10 },
    { x: 0.20, y: 0.90 },
    { x: 0.10, y: 0.90 },
  ];
  assert.equal(validateDetectedQuad(extremeSliver, [0.9, 0.9, 0.9, 0.9], 1000, 1000, 'id-card'), false);
});

test('computeTargetQuadDimensions handles portrait ID quads with landscape fixedAspect via 90deg rotation flag', () => {
  const portraitPanQuad = [
    { x: 0.275, y: 0.051 },
    { x: 0.705, y: 0.129 },
    { x: 0.588, y: 0.990 },
    { x: 0.178, y: 0.920 },
  ];
  const dims = computeTargetQuadDimensions(1024, 768, portraitPanQuad, 1.585, 1600);
  assert.equal(dims.isPortrait, true);
  assert.equal(dims.needsRotate90, true);
  assert.equal(dims.outH, 1600);
  assert.ok(dims.outW >= 980 && dims.outW <= 1040, `expected ~1009px before 90deg rotation, got ${dims.outW}`);
});

test('detectQuadFromRgba locates document quadrilateral on dark desk background as fallback', () => {
  const w = 200;
  const h = 240;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // Dark wooden table background
      let r = 42;
      let g = 36;
      let b = 32;
      // Bright document page tilted slightly inside [32..168, 28..208]
      const leftEdge = 32 + (y - 28) * 0.04;
      const rightEdge = 168 - (y - 28) * 0.03;
      if (y >= 28 && y <= 208 && x >= leftEdge && x <= rightEdge) {
        r = 244;
        g = 242;
        b = 236;
      }
      rgba[i] = r;
      rgba[i + 1] = g;
      rgba[i + 2] = b;
      rgba[i + 3] = 255;
    }
  }
  const res = detectQuadFromRgba(rgba, w, h, 'document-page');
  assert.ok(res, 'expected non-null quad from edge fallback');
  assert.equal(res.detector, 'edge-quad-v1');
  assert.equal(res.corners.length, 4);
  assert.ok(res.corners[0].x >= 0.12 && res.corners[0].x <= 0.22);
  assert.ok(res.corners[0].y >= 0.08 && res.corners[0].y <= 0.16);
  assert.ok(res.corners[2].x >= 0.76 && res.corners[2].x <= 0.88);
  assert.ok(res.corners[2].y >= 0.82 && res.corners[2].y <= 0.92);
});

test('enhanceDocumentPixels whatsapp gentleSharpen preserves paper contrast without noise spike', () => {
  const w = 120;
  const h = 100;
  const src = makeSyntheticDocument(w, h, { withShadow: true, withRedStamp: true });
  const res = enhanceDocumentPixels(src, w, h, SCAN_MODES.MAGIC_COLOR, {
    proxyMaxDim: 120,
    closingRadius: 6,
    source: 'whatsapp',
    gentleSharpen: true,
  });
  assert.equal(res.mode, SCAN_MODES.MAGIC_COLOR);
  const [inkR] = getPixel(res.data, w, 82, 24);
  assert.ok(inkR < 110, `expected readable dark ink, got ${inkR}`);
});
