import test from 'node:test';
import assert from 'node:assert/strict';

import { classifyPageV2, classifyDocumentV2, detectLanguageV2 } from '../../src/pipeline/classifyV2.js';
import { safeFallbackWorkflow } from '../../src/pipeline/taxonomy.js';

test('classifyV2 detects Hindi, English, mixed language and never puts raw text in evidenceCategories', () => {
  assert.equal(detectLanguageV2('सैनिटरी आइटम पीवीसी पाइप'), 'hi');
  assert.equal(detectLanguageV2('Sample Invoice Total'), 'en');
  assert.equal(detectLanguageV2('सैनिटरी PVC Pipe Item'), 'mixed');

  const res = classifyPageV2({
    text: 'Customer DemoName Aadhaar 0000 1111 2222 DOB 01/01/1995 Government of India',
    isRuled: false,
  });
  assert.equal(res.docType, 'id_card');
  assert.equal(res.family, 'id');
  assert.equal(JSON.stringify(res.evidenceCategories).includes('DemoName'), false);
  assert.equal(JSON.stringify(res.evidenceCategories).includes('0000'), false);
});

test('classifyV2 identifies marksheet, legal_business, ruled handwritten note, and unknown safely', () => {
  const ms = classifyPageV2({
    text: 'STATEMENT OF MARKS 2026\nRoll No: R-2026-0042\nSubject Mathematics Max Marks 100 Obtained Marks 88 Result: PASS',
  });
  assert.equal(ms.docType, 'marksheet');
  assert.equal(ms.workflow.recommendedFormat, 'excel');

  const legal = classifyPageV2({
    text: 'RENT AGREEMENT\nWHEREAS the First Party hereby agrees to the Terms and Conditions and jurisdiction clauses below.',
  });
  assert.equal(legal.docType, 'legal_business');
  assert.equal(legal.workflow.recommendedFormat, 'word');

  const hw = classifyPageV2({ text: '', isRuled: true, handwritingScore: 0.72 });
  assert.equal(hw.handwritten, true);
  assert.equal(hw.needsAi, true);
  assert.ok(hw.evidenceCategories.includes('layout_ruled_paper'));

  const multi = classifyDocumentV2([
    { text: 'STATEMENT OF MARKS 2026\nRoll No: R-2026-0042\nSubject Mathematics Max Marks 100 Obtained Marks 88 Result: PASS' },
    { text: 'Estimate\n1. PVC Pipe 10 pcs 250 2500\n2. Elbow 20 pcs 45 900\nGrand Total 3400' },
  ]);
  assert.equal(multi.pageCount, 2);
  assert.equal(multi.isMixed, true);
  assert.equal(safeFallbackWorkflow('unknown').safeMode, 'general_safe_inspection');
});
