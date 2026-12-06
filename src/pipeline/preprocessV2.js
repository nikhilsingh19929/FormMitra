/**
 * Stage S8: Non-Destructive Preprocessing & Fast Orientation Check (`FM_PREPROCESS_V2`, D2).
 */

export function fastOrientationCheck({
  width = 0,
  height = 0,
  family = 'unknown',
  horizontalLineScore = 0,
  verticalLineScore = 0,
} = {}) {
  // D2: Only ID cards with noisy camera rotation warrant 4x Tesseract rotation trials.
  // Notes, letters, bills, and upright portrait/landscape pages take the fast 0-degree check first.
  if (family && family !== 'id') {
    return {
      skipMultiPassOcr: true,
      suggestedRotationDeg: 0,
      maxOcrOrientations: 1,
      reason: 'non_id_fast_path',
    };
  }

  if (verticalLineScore > horizontalLineScore * 1.4 && width > height * 1.1) {
    return {
      skipMultiPassOcr: false,
      suggestedRotationDeg: 90,
      maxOcrOrientations: 2,
      reason: 'sideways_line_projection',
    };
  }

  return {
    skipMultiPassOcr: false,
    suggestedRotationDeg: 0,
    maxOcrOrientations: 4,
    reason: 'id_full_orientation_search',
  };
}

export function buildPreprocessPlanV2({
  width = 0,
  height = 0,
  brightness = 128,
  blurScore = 0.8,
  contrast = 0.5,
  isHandwritten = false,
  isRuled = false,
  family = 'note',
} = {}) {
  const orientation = fastOrientationCheck({ width, height, family });
  const strokeSafe = Boolean(isHandwritten || isRuled);

  // Never clip edges aggressively or binarize thin pencil/ink handwriting strokes destructively
  return {
    preserveOriginal: true,
    strokeSafe,
    skipHeavyBinarization: strokeSafe,
    skipAggressiveEdgeCrop: strokeSafe,
    contrastBoost: contrast < 0.35 ? (strokeSafe ? 1.18 : 1.35) : 1.0,
    brightnessShift: brightness < 80 ? 18 : brightness > 215 ? -12 : 0,
    lowQualityWarning: blurScore < 0.3,
    ...orientation,
  };
}
