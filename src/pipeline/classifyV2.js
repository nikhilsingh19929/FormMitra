/**
 * Stage S6: Per-Page Taxonomy & Classifier V2 (`FM_CLASSIFIER_V2`).
 * - Privacy constraint: outputs category codes & scores only, never raw document text or PII.
 * - Uses `isRuled` and `handwritingScore` (D8).
 * - Adds dedicated `marksheet` (D15) & `legal_business` classification plus safe `unknown` fallback.
 */

import { classifyDocument } from '../utils/classifyDocument.js';
import { safeFallbackWorkflow } from './taxonomy.js';

export function detectLanguageV2(text = '') {
  const s = String(text || '').trim();
  if (!s) return 'unknown';
  const hiMatches = s.match(/[\u0900-\u097F]/g) || [];
  const enMatches = s.match(/[A-Za-z]/g) || [];
  if (hiMatches.length >= 3 && enMatches.length >= 3) return 'mixed';
  if (hiMatches.length >= 3) return 'hi';
  if (enMatches.length >= 3) return 'en';
  return 'unknown';
}

export function classifyPageV2({
  text = '',
  words = null,
  imageStats = null,
  qr = null,
  mrz = null,
  ocrConfidence = null,
  isRuled = false,
  handwritingScore = 0,
  pageIndex = 0,
} = {}) {
  const s = String(text || '');
  const lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const evidenceCategories = [];

  const ruledFlag = Boolean(isRuled || imageStats?.isRuled);
  const hwScore = Number(handwritingScore || imageStats?.handwritingScore || 0);
  const isHandwritten = Boolean(ruledFlag || hwScore >= 0.45);
  const language = detectLanguageV2(s);

  const hasCheckboxes = /(\[\s*[xX✓✔]?\s*\]|☑|☐|□)/.test(s);
  const hasSignatures = /(signature|authorised signatory|signatory|sd\/-|हस्ताक्षर)/i.test(s);
  const hasHeadings = lines.filter((l) => l.length <= 45 && /^[A-Z0-9\s\-:&/()]+$/.test(l)).length >= 1;
  const numericLineCount = lines.filter((l) => /\d+/.test(l)).length;
  const hasTable = lines.length >= 2 && (numericLineCount / Math.max(1, lines.length) >= 0.35 || /\|/.test(s));

  if (ruledFlag) evidenceCategories.push('layout_ruled_paper');
  if (isHandwritten) evidenceCategories.push('style_handwritten');
  if (hasCheckboxes) evidenceCategories.push('feature_checkboxes');
  if (hasSignatures) evidenceCategories.push('feature_signatures');
  if (hasTable) evidenceCategories.push('feature_table');

  // Legacy classifier baseline for strong ID / bill / quotation / letter cues
  const base = classifyDocument({ text: s, words, imageStats, qr, mrz, ocrConfidence });

  // Specialized Marksheet / Educational detection (D15)
  const marksheetHits = [
    /(marksheet|statement\s*of\s*marks|marks\s*statement|grade\s*card|अंक\s*तालिका)/i.test(s),
    /(roll\s*no\.?|roll\s*number|enrol?lment\s*no)/i.test(s),
    /(max\.?\s*marks|obtained\s*marks|total\s*marks|cgpa|sgpa|division|result\s*:\s*pass)/i.test(s),
    /(subject|mathematics|science|hindi|english|physics|chemistry)/i.test(s),
  ].filter(Boolean).length;

  // Specialized Legal / Business Agreement detection
  const legalHits = [
    /(agreement|memorandum\s*of\s*understanding|affidavit|power\s*of\s*attorney|indemnity|deed)/i.test(s),
    /(whereas|hereby\s*agrees?|witnesseth|terms\s*and\s*conditions|jurisdiction|arbitration)/i.test(s),
    /(party\s*of\s*the\s*first\s*part|first\s*party|second\s*party|executed\s*on)/i.test(s),
  ].filter(Boolean).length;

  let docType = 'unknown';
  let family = base.family || 'unknown';
  let confidence = Number(base.confidence || 0);
  let needsAi = Boolean(base.needsAi);

  const hasStrongNonEduId = ['aadhaar', 'pan', 'passport'].includes(base.kind);
  if (marksheetHits >= 2 && !hasStrongNonEduId) {
    docType = 'marksheet';
    family = 'note';
    confidence = Math.max(confidence, Math.min(0.95, 0.55 + marksheetHits * 0.12));
    needsAi = marksheetHits < 3;
    evidenceCategories.push('domain_marksheet');
  } else if (legalHits >= 2 && !hasStrongNonEduId) {
    docType = 'legal_business';
    family = 'note';
    confidence = Math.max(confidence, Math.min(0.92, 0.52 + legalHits * 0.14));
    needsAi = legalHits < 3 && isHandwritten;
    evidenceCategories.push('domain_legal_business');
  } else if (base.family === 'id') {
    docType = 'id_card';
    family = 'id';
    evidenceCategories.push('family_identity');
  } else if (base.kind === 'quotation') {
    docType = 'estimate';
    family = 'note';
    evidenceCategories.push('domain_estimate');
  } else if (base.kind === 'bill') {
    docType = 'invoice';
    family = 'note';
    evidenceCategories.push('domain_invoice');
  } else if (base.kind === 'letter') {
    docType = 'letter';
    family = 'note';
    evidenceCategories.push('domain_letter');
  } else if (base.kind === 'table_other' || hasTable) {
    docType = 'estimate';
    family = 'note';
    evidenceCategories.push('domain_tabular');
  } else if (isHandwritten && !s) {
    // Ruled handwritten image before heavy OCR -> route safely via AI
    docType = 'general_note';
    family = 'note';
    needsAi = true;
    confidence = 0.55;
  } else if (base.kind === 'note' || lines.length >= 2) {
    docType = 'general_note';
    family = 'note';
  }

  // Quality & Orientation
  const quality =
    ocrConfidence != null && ocrConfidence < 45
      ? 'low'
      : imageStats?.isBlurry
        ? 'blurry'
        : 'good';

  const aspect = imageStats?.width && imageStats?.height ? imageStats.width / imageStats.height : null;
  const orientation = Number(imageStats?.rotationDeg || 0);
  const layoutComplexity = hasTable && lines.length > 14
    ? 'multi_section_table'
    : hasTable
      ? 'single_table'
      : (hasCheckboxes || hasSignatures) && hasHeadings
        ? 'mixed_blocks'
        : 'simple_text';

  if (isHandwritten && s.length < 40) needsAi = true;

  return {
    pageIndex,
    docType,
    family,
    language,
    handwritten: isHandwritten,
    printed: !isHandwritten,
    hasTable,
    hasHeadings,
    hasCheckboxes,
    hasSignatures,
    quality,
    orientation,
    aspectRatio: aspect ? Number(aspect.toFixed(2)) : null,
    layoutComplexity,
    confidence: Number(confidence.toFixed(3)),
    needsAi,
    evidenceCategories,
    workflow: safeFallbackWorkflow(docType),
  };
}

export function classifyDocumentV2(pages = []) {
  const list = Array.isArray(pages) ? pages : [pages];
  if (list.length === 0) {
    return {
      pageCount: 0,
      docType: 'unknown',
      family: 'unknown',
      language: 'unknown',
      isMixed: false,
      needsAi: true,
      pages: [],
      workflow: safeFallbackWorkflow('unknown'),
    };
  }
  const perPage = list.map((p, idx) => classifyPageV2({ ...p, pageIndex: idx }));
  const families = new Set(perPage.map((p) => p.family).filter((f) => f !== 'unknown'));
  const kinds = perPage.map((p) => p.docType).filter((k) => k !== 'unknown');
  const primary = perPage.slice().sort((a, b) => b.confidence - a.confidence)[0];

  const langSet = new Set(perPage.map((p) => p.language).filter((l) => l !== 'unknown'));
  const language = langSet.size > 1 ? 'mixed' : ([...langSet][0] || 'unknown');

  return {
    pageCount: perPage.length,
    docType: kinds.length ? primary.docType : 'unknown',
    family: families.size > 0 ? (families.has('id') && !families.has('note') ? 'id' : families.has('note') ? 'note' : primary.family) : 'unknown',
    language,
    isMixed: families.size > 1 || new Set(kinds).size > 1,
    handwritten: perPage.some((p) => p.handwritten),
    needsAi: perPage.some((p) => p.needsAi),
    pages: perPage,
    workflow: safeFallbackWorkflow(kinds.length ? primary.docType : 'unknown'),
  };
}
