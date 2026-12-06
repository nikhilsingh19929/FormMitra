import test from 'node:test';
import assert from 'node:assert/strict';

import { fastOrientationCheck, buildPreprocessPlanV2 } from '../../src/pipeline/preprocessV2.js';
import { recommendOutputFormat } from '../../src/pipeline/recommendOutput.js';
import { buildUnifiedCacheKey, createMemoryUnifiedCache } from '../../src/pipeline/cache.js';

test('preprocessV2 avoids 4x OCR rotation loop on non-ID pages and preserves handwritten strokes', () => {
  const noteOrient = fastOrientationCheck({ width: 1200, height: 1600, family: 'note' });
  assert.equal(noteOrient.skipMultiPassOcr, true);
  assert.equal(noteOrient.maxOcrOrientations, 1);

  const idOrient = fastOrientationCheck({ width: 1000, height: 630, family: 'id' });
  assert.equal(idOrient.skipMultiPassOcr, false);
  assert.equal(idOrient.maxOcrOrientations, 4);

  const hwPlan = buildPreprocessPlanV2({ isHandwritten: true, isRuled: true, family: 'note', contrast: 0.3 });
  assert.equal(hwPlan.preserveOriginal, true);
  assert.equal(hwPlan.strokeSafe, true);
  assert.equal(hwPlan.skipHeavyBinarization, true);
});

test('recommendOutputFormat recommends right tool with manual override', () => {
  const est = recommendOutputFormat({ docKind: 'estimate', rows: [{ item: 'Pipe', qty: 2, rate: 50, amount: 100 }] });
  assert.equal(est.recommended, 'excel');

  const letter = recommendOutputFormat({ docKind: 'letter', docBlocks: [{ type: 'paragraph', text: 'Dear Sir' }] });
  assert.equal(letter.recommended, 'word');

  const overridden = recommendOutputFormat({
    docKind: 'letter',
    docBlocks: [{ type: 'paragraph', text: 'Dear Sir' }],
    overrideFormat: 'pdf',
  });
  assert.equal(overridden.recommended, 'pdf');
  assert.equal(overridden.overridden, true);
});

test('unified cache keys depend deterministically on contentHash and reuse stored results', () => {
  const k1 = buildUnifiedCacheKey({ contentHash: 'sha256-abc', mode: 'auto', docKindHint: 'estimate' });
  const k2 = buildUnifiedCacheKey({ contentHash: 'sha256-abc', mode: 'auto', docKindHint: 'estimate' });
  const k3 = buildUnifiedCacheKey({ contentHash: 'sha256-xyz', mode: 'auto', docKindHint: 'estimate' });
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);

  const cache = createMemoryUnifiedCache();
  cache.set(k1, { docType: 'estimate', rows: [1, 2] });
  assert.deepEqual(cache.get(k2), { docType: 'estimate', rows: [1, 2] });
});
