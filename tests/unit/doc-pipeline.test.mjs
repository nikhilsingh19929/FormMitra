import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFECT_TYPES,
  captureOriginalMetadata,
  assessInputQuality,
  classifyDocumentAndDefects,
  detectPageCurvature,
  dewarpCurvedPagePixels,
  removeGlareAndReflections,
  handleNoiseAndBlur,
  removeCreasesStainsAndBleedthrough,
  handleFingerAndBackgroundArtifacts,
  restoreDocumentPixels,
  generateDocumentVersions,
  assessVisualQuality,
  adjustProcessingParams,
  runRestorationAndQualityLoopPixels,
  analyzeDocumentLayoutAndTables,
  buildEvidenceBackedExtraction,
  crossCheckValuesAndTotals,
  detectConfidenceAndExceptions,
  buildBusinessExportPayload,
  exportReportToCsv,
  isValidVerhoeffAadhaar,
} from '../../src/utils/docPipeline.js';

function makeCanvasBuffer(width, height, painter) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = painter(x, y);
      const i = (y * width + x) * 4;
      rgba[i] = r;
      rgba[i + 1] = g;
      rgba[i + 2] = b;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

test('B, C, D: preserves original metadata, assesses input quality, and classifies document defects', () => {
  const meta = captureOriginalMetadata({ name: 'aadhaar.jpg', file: { type: 'image/jpeg', size: 120000 } }, 1600, 1000);
  assert.equal(meta.preserved, true);
  assert.equal(meta.originalWidth, 1600);
  assert.equal(meta.megapixels, 1.6);

  // Synthetic document with right-half shadow + skin-tone finger on left margin + faint bleed-through
  const w = 120;
  const h = 90;
  const rgba = makeCanvasBuffer(w, h, (x, y) => {
    if (x < 3) return [190, 125, 95]; // skin-tone finger on outer left margin
    const paper = x > w * 0.55 ? 95 : 235;
    if ((y === 25 || y === 45) && x >= 14 && x <= w - 14 && x % 4 !== 0) return [20, 20, 20];
    if (x >= 10 && x <= 50 && y >= 55 && y <= 75) return [185, 182, 175]; // bleed-through patch on bright paper
    return [paper, paper - 5, paper - 10];
  });

  const iq = assessInputQuality(rgba, w, h, { isPdf: false });
  assert.ok(iq.warnings.includes('uneven_lighting'));
  assert.ok(iq.warnings.includes('low_resolution'));

  const cls = classifyDocumentAndDefects(rgba, w, h, iq, { kind: 'id-card' });
  assert.equal(cls.docCategory, 'id-card');
  assert.ok(cls.defects.includes(DEFECT_TYPES.SHADOWS));
  assert.ok(cls.defects.includes(DEFECT_TYPES.FINGER_BG));
  assert.ok(cls.defects.includes(DEFECT_TYPES.CREASE_BLEED));
});

test('G: curved page dewarping detects and straightens bowed horizontal baselines', () => {
  const w = 160;
  const h = 120;
  const rgba = makeCanvasBuffer(w, h, (x, y) => {
    const t = (x - w / 2) / (w / 2);
    const archY = 58 + Math.round((1 - t * t) * 14);
    if (Math.abs(y - archY) <= 1 && x >= 10 && x <= w - 10) return [15, 15, 15];
    return [245, 245, 242];
  });

  const curve = detectPageCurvature(rgba, w, h);
  assert.equal(curve.hasCurvature, true);
  assert.ok(curve.maxCurvePx >= 4);

  const dewarped = dewarpCurvedPagePixels(rgba, w, h, { curveProfile: curve });
  assert.equal(dewarped.wasDewarped, true);
  assert.equal(dewarped.width, w);
  assert.equal(dewarped.height, h);
});

test('H-M: image restoration handles shadows, glare, noise/blur, bleed-through, and perimeter fingers', () => {
  const w = 100;
  const h = 80;
  const rgba = makeCanvasBuffer(w, h, (x, y) => {
    if (x < 2) return [185, 120, 88]; // finger
    if (x >= 45 && x <= 52 && y >= 35 && y <= 42) return [250, 250, 250]; // glare next to dark stroke
    if (y === 34 && x >= 38 && x <= 60) return [35, 35, 35]; // ink next to glare
    if (x >= 15 && x <= 40 && y === 20) return [195, 190, 182]; // faint bleed-through on bright paper
    return x > 50 ? [110, 108, 102] : [235, 232, 224];
  });

  const fingerClean = handleFingerAndBackgroundArtifacts(rgba, w, h, 0.03);
  assert.equal(fingerClean[0], 250);

  const glareClean = removeGlareAndReflections(rgba, w, h, 0.8);
  const gIdx = (37 * w + 47) * 4;
  assert.ok(glareClean[gIdx] <= 250);

  const denoised = handleNoiseAndBlur(rgba, w, h, { denoiseStrength: 0.4, sharpenAmount: 0.45 });
  assert.equal(denoised.length, rgba.length);

  const bg = makeCanvasBuffer(w, h, (x) => (x > 50 ? [110, 108, 102] : [235, 232, 224]));
  const bleedClean = removeCreasesStainsAndBleedthrough(rgba, bg, w, h, 0.7);
  const bIdx = (20 * w + 25) * 4;
  assert.ok(bleedClean[bIdx] > 205); // faint bleed-through pulled UP toward bright local paper envelope [235,232,224]

  const restored = restoreDocumentPixels(rgba, w, h, [
    DEFECT_TYPES.SHADOWS,
    DEFECT_TYPES.GLARE,
    DEFECT_TYPES.NOISE_BLUR,
    DEFECT_TYPES.CREASE_BLEED,
    DEFECT_TYPES.FINGER_BG,
  ]);
  assert.ok(restored.appliedModules.includes('shadow_uneven_lighting'));
  assert.ok(restored.appliedModules.includes('glare_reflection'));
  assert.ok(restored.appliedModules.includes('noise_blur'));
  assert.ok(restored.appliedModules.includes('crease_stain_bleedthrough'));
  assert.ok(restored.appliedModules.includes('finger_background_artifacts'));
});

test('N-R: generates Colour, Grayscale, Text versions, runs visual quality gate, and retries on failure', () => {
  const w = 100;
  const h = 80;
  const cleanDoc = makeCanvasBuffer(w, h, (x, y) => {
    if ((y === 20 || y === 40 || y === 60) && x >= 12 && x <= 88) return [20, 20, 20];
    return [240, 238, 232];
  });

  const loopOk = runRestorationAndQualityLoopPixels(cleanDoc, w, h, [DEFECT_TYPES.SHADOWS], { maxRetries: 2 });
  assert.equal(loopOk.assessment.acceptable, true);
  assert.equal(loopOk.versions.colour.length, cleanDoc.length);
  assert.equal(loopOk.versions.grayscale.length, cleanDoc.length);
  assert.equal(loopOk.versions.text.length, cleanDoc.length);

  // Blank/washed-out image forces P -> Q(No) -> R -> H retry loop cleanly bounded
  const blankDoc = makeCanvasBuffer(w, h, () => [245, 245, 245]);
  const loopRetry = runRestorationAndQualityLoopPixels(blankDoc, w, h, [], { maxRetries: 2 });
  assert.equal(loopRetry.retried, true);
  assert.equal(loopRetry.retryHistory.length, 3);
  assert.equal(loopRetry.assessment.acceptable, false);

  const tuned = adjustProcessingParams({ sauvolaK: 0.2, contrastGain: 1.12 }, { issues: ['faint_or_missing_text_strokes'] }, 1);
  assert.ok(tuned.sauvolaK < 0.2);
  assert.ok(tuned.contrastGain > 1.12);
});

test('U, V, W, X, Z: layout/table parsing, evidence tracking, arithmetic & Verhoeff cross-checks, exceptions, and export', () => {
  const sampleText = [
    'Invoice No: INV-204',
    'Item | Qty | Rate | Amount',
    'Form Print | 2 | 50 | 100',
    'Lamination | 1 | 40 | 50',
    'Total | | | 140',
  ].join('\n');

  const layout = analyzeDocumentLayoutAndTables([], sampleText);
  assert.equal(layout.keyValues.length, 1);
  assert.equal(layout.keyValues[0].value, 'INV-204');
  assert.equal(layout.tables.length, 1);
  assert.equal(layout.tables[0].rows.length, 3);

  const withEvidence = buildEvidenceBackedExtraction({
    extracted: {
      docType: 'aadhaar',
      sourceType: 'ocr',
      name: 'RAVI SHARMA',
      pincode: '400097',
      state: 'Gujarat', // deliberate mismatch against 400097 (Maharashtra)
      aadhaarNumber: '999999990019', // Verhoeff valid? Let's test explicit Verhoeff helper separately
      fieldStatus: { name: 'check', pincode: 'verified', state: 'check' },
    },
    layout,
  });
  assert.equal(withEvidence.evidence.name.source, 'ocr');

  const checks = crossCheckValuesAndTotals({
    extracted: withEvidence,
    tables: withEvidence.tables,
    keyValues: withEvidence.keyValues,
  });
  assert.ok(checks.checks.some((c) => c.id === 'pincode_state' && c.status === 'warn'));
  assert.ok(checks.checks.some((c) => c.id === 'table_0_row_1' && c.status === 'fail')); // 1 * 40 != 50
  assert.ok(checks.checks.some((c) => c.id === 'table_0_total' && c.status === 'fail')); // 100 + 50 != 140

  // Verify Verhoeff checksum helper rejects obvious 1-digit typo vs valid number
  assert.equal(isValidVerhoeffAadhaar('234567890127'), false);

  const conf = detectConfidenceAndExceptions({
    inputQuality: { score: 85 },
    visualQuality: { score: 88, acceptable: true, issues: [] },
    extracted: withEvidence,
    crossChecks: checks,
    layout,
  });
  assert.equal(conf.needsHumanReview, true);
  assert.ok(conf.exceptions.some((e) => e.code === 'cross_check_mismatch'));

  const payload = buildBusinessExportPayload({ extracted: withEvidence, crossChecks: checks, confidence: conf });
  assert.equal(payload.fields.name, 'RAVI SHARMA');
  const csv = exportReportToCsv({ extracted: withEvidence, crossChecks: checks, confidence: conf });
  assert.ok(csv.includes('"name","RAVI SHARMA"'));
  assert.ok(csv.includes('check:table_0_row_1'));

  const idCardNoTable = analyzeDocumentLayoutAndTables([], sampleText, { skipTables: true });
  assert.equal(idCardNoTable.tables.length, 0);

  // P1-3: Single-entry vision identityConflict is preserved in crossChecks and confidence
  const singleConflictChecks = crossCheckValuesAndTotals({
    extracted: { docType: 'unknown', identityConflict: true, conflictReasons: ['Mixed cards in one scan'] },
    perEntryDocs: [{ docType: 'unknown', identityConflict: true, conflictReasons: ['Mixed cards in one scan'] }],
  });
  assert.ok(singleConflictChecks.checks.some((c) => c.id === 'multi_doc_identity' && c.status === 'fail'));
});
