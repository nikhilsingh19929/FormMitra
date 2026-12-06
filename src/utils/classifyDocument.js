/**
 * Pure, synchronous, dependency-free document-type router/classifier for FormMitra.
 * Classifies documents locally using existing QR/MRZ/text/word/image-stat signals
 * without running extra OCR or storing raw personal text in evidence.
 */

export const ALLOWED_DOCUMENT_KINDS = Object.freeze([
  'aadhaar',
  'pan',
  'passport',
  'other_id',
  'letter',
  'note',
  'quotation',
  'bill',
  'table_other',
  'unknown',
]);

export const CLASSIFIER_THRESHOLDS = Object.freeze({
  minConfidence: 0.70,
  minMargin: 0.20,
  lowOcrConfidence: 55,
  idProtectiveFloor: 0.65,
});

export const CLASSIFIER_WEIGHTS = Object.freeze({
  // Hard signal confidences
  hardQrAadhaar: 0.99,
  hardMrzPassport: 0.98,
  hardAadhaarNumAndKeyword: 0.95,
  hardPanTokenAndKeyword: 0.95,

  // Soft ID signals
  aadhaarKeyword: 0.35,
  aadhaarMaskedOrVid: 0.30,
  aadhaarBackAddressPin: 0.25,
  aadhaarDobGender: 0.15,
  panHeader: 0.35,
  panToken: 0.20, // weak alone (invoices can hold 10-char codes)
  passportKeyword: 0.40,
  otherIdKeyword: 0.45,
  otherIdSupport: 0.25,

  // Bill / Invoice signals
  billKeyword: 0.40,
  billGstTax: 0.35,
  billTotalKeyword: 0.20,
  billTableStructure: 0.15,

  // Quotation / Estimate signals
  quotationKeyword: 0.45,
  quotationValidityTerms: 0.30,
  quotationTotalKeyword: 0.15,
  quotationTableStructure: 0.15,

  // Generic Table signals
  tableNumericRows: 0.45,
  tableAlignedColumns: 0.35,
  tableLowProseBonus: 0.15,

  // Letter signals
  letterSalutation: 0.32,
  letterSubjectRef: 0.26,
  letterClosing: 0.32,
  letterProseStructure: 0.24,
  letterLowNumericBonus: 0.08,

  // Note (handwritten / unstructured) signals — intentionally below minConfidence (0.70) so noisy handwriting escalates to 1 combined AI call
  noteLowOcrConfidence: 0.25,
  noteShortIrregularLines: 0.20,
  noteRuledOrHandwritingStat: 0.15,
  noteNoStrongKeywords: 0.08,
});

const ID_KINDS = new Set(['aadhaar', 'pan', 'passport', 'other_id']);
const NOTE_EXCEL_KINDS = new Set(['letter', 'note', 'quotation', 'bill', 'table_other']);

export function familyForKind(kind) {
  if (ID_KINDS.has(kind)) return 'id';
  if (NOTE_EXCEL_KINDS.has(kind)) return 'note_excel';
  return 'unknown';
}

function hasValidAadhaarQr(qr) {
  if (!qr) return false;
  if (qr === true) return true;
  if (typeof qr !== 'object') return false;
  return Boolean(
    qr.valid === true ||
    qr.sourceType === 'qr' ||
    /^\d{12}$/.test(String(qr.aadhaarNumber || '').replace(/\D/g, '')) ||
    /^\d{4}$/.test(String(qr.aadhaarLast4 || '').replace(/\D/g, ''))
  );
}

function hasPassportMrzSignal(text, mrz) {
  if (mrz === true) return true;
  if (mrz && typeof mrz === 'object' && (mrz.valid || mrz.passportNumber || mrz.line1)) return true;
  const source = typeof mrz === 'string' ? mrz : text;
  if (!source) return false;
  const lines = String(source)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, '').toUpperCase())
    .filter(Boolean);
  const hasLine1 = lines.some((l) => /^P<[A-Z]{3}[A-Z0-9<]{18,}$/.test(l));
  const hasLine2 = lines.some((l) => /^[A-Z0-9<]{9}\d[A-Z]{3}\d{6}\d[MFX<]\d{6}\d/.test(l));
  return hasLine1 && (hasLine2 || lines.some((l) => l.length >= 40 && l.startsWith('P<')));
}

function computeLineAndColumnStats(lines, words) {
  const numericLineRe = /(?:\b\d{1,7}(?:\.\d{1,2})?\b.*){2,}/;
  const multiColTextRe = /(?:\||\t|\s{2,})\s*\d[\d,]*(?:\.\d{1,2})?\b/;
  let numericLines = 0;
  let proseLines = 0;
  let shortIrregularLines = 0;

  for (const ln of lines) {
    const tokenCount = ln.split(/\s+/).filter(Boolean).length;
    const digitChars = (ln.match(/\d/g) || []).length;
    const alphaChars = (ln.match(/[A-Za-z\u0900-\u097F]/g) || []).length;
    const hasMultiNums = numericLineRe.test(ln) || multiColTextRe.test(ln);
    if (hasMultiNums && digitChars >= 2) numericLines++;
    if (tokenCount >= 6 && alphaChars >= 20 && digitChars <= 4) proseLines++;
    if (tokenCount <= 4 && ln.length <= 28 && !hasMultiNums) shortIrregularLines++;
  }

  let alignedWordRows = 0;
  if (Array.isArray(words) && words.length >= 4) {
    const byRow = new Map();
    for (const w of words) {
      const txt = String(w?.text || '').trim();
      if (!txt || !/\d/.test(txt)) continue;
      const y = w?.bbox?.y0 ?? w?.y ?? null;
      const x = w?.bbox?.x0 ?? w?.x ?? null;
      if (typeof y !== 'number' || typeof x !== 'number') continue;
      const bucket = Math.round(y / 18);
      if (!byRow.has(bucket)) byRow.set(bucket, new Set());
      byRow.get(bucket).add(Math.round(x / 60));
    }
    for (const cols of byRow.values()) {
      if (cols.size >= 2) alignedWordRows++;
    }
  }

  return {
    lineCount: lines.length,
    numericLines,
    proseLines,
    shortIrregularLines,
    alignedWordRows,
    numericRatio: lines.length ? numericLines / lines.length : 0,
    proseRatio: lines.length ? proseLines / lines.length : 0,
  };
}

/**
 * Pure, synchronous document classifier.
 * Never logs or copies raw document text into `evidence` (only short category tags).
 */
export function classifyDocument({
  text = '',
  words = null,
  imageStats = null,
  qr = null,
  mrz = null,
  ocrConfidence = null,
} = {}) {
  const rawText = typeof text === 'string' ? text.trim() : '';
  const lines = rawText
    ? rawText.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
    : [];
  const joined = lines.join('\n');

  // 1. Hard ID Signals (decide immediately with high confidence, 0 AI needed)
  if (hasValidAadhaarQr(qr)) {
    return {
      kind: 'aadhaar',
      family: 'id',
      confidence: CLASSIFIER_WEIGHTS.hardQrAadhaar,
      margin: CLASSIFIER_WEIGHTS.hardQrAadhaar,
      evidence: ['qr_aadhaar'],
      needsAi: false,
    };
  }

  if (hasPassportMrzSignal(joined, mrz)) {
    return {
      kind: 'passport',
      family: 'id',
      confidence: CLASSIFIER_WEIGHTS.hardMrzPassport,
      margin: 0.95,
      evidence: ['mrz_passport'],
      needsAi: false,
    };
  }

  const hasAadhaar12 = /(?<![A-Za-z0-9])\d{4}[\s-]?\d{4}[\s-]?\d{4}(?![A-Za-z0-9])/.test(joined);
  const hasAadhaarKw = /(aadhaar|uidai|unique\s*identification|government\s*of\s*india|mera\s*aadhaar|आधार|भारत\s*सरकार|विशिष्ट\s*पहचान)/i.test(joined);
  if (hasAadhaar12 && hasAadhaarKw) {
    return {
      kind: 'aadhaar',
      family: 'id',
      confidence: CLASSIFIER_WEIGHTS.hardAadhaarNumAndKeyword,
      margin: 0.85,
      evidence: ['num_aadhaar_12d', 'kw_aadhaar'],
      needsAi: false,
    };
  }

  const hasPanToken = /\b[A-Z]{5}\d{4}[A-Z]\b/.test(joined);
  const hasPanHeader = /(income\s*tax\s*department|permanent\s*account\s*number|आयकर\s*विभाग|स्थायी\s*लेखा\s*संख्या)/i.test(joined);
  if (hasPanToken && hasPanHeader) {
    return {
      kind: 'pan',
      family: 'id',
      confidence: CLASSIFIER_WEIGHTS.hardPanTokenAndKeyword,
      margin: 0.85,
      evidence: ['num_pan_token', 'kw_pan_header'],
      needsAi: false,
    };
  }

  // Empty / missing input -> unknown, no exception
  if (!joined && (!Array.isArray(words) || !words.length) && !imageStats) {
    return {
      kind: 'unknown',
      family: 'unknown',
      confidence: 0,
      margin: 0,
      evidence: [],
      needsAi: true,
    };
  }

  // 2. Soft Signals (weighted scoring across ID + Note/Excel kinds)
  const scores = {
    aadhaar: 0,
    pan: 0,
    passport: 0,
    other_id: 0,
    bill: 0,
    quotation: 0,
    table_other: 0,
    letter: 0,
    note: 0,
  };
  const ev = {
    aadhaar: [],
    pan: [],
    passport: [],
    other_id: [],
    bill: [],
    quotation: [],
    table_other: [],
    letter: [],
    note: [],
  };
  const add = (kind, pts, tag) => {
    scores[kind] += pts;
    if (tag && !ev[kind].includes(tag)) ev[kind].push(tag);
  };

  // Soft ID signals
  if (hasAadhaarKw) add('aadhaar', CLASSIFIER_WEIGHTS.aadhaarKeyword, 'kw_aadhaar');
  if (/(?:\bvid\s*:|x{4}[\s-]?x{4}[\s-]?\d{4}|\*{4}[\s-]?\*{4}[\s-]?\d{4}|help@uidai)/i.test(joined)) {
    add('aadhaar', CLASSIFIER_WEIGHTS.aadhaarMaskedOrVid, 'id_aadhaar_masked_or_vid');
  }
  if (/(\baddress\s*:|पता\s*:)/i.test(joined) && /\b[1-8]\d{5}\b/.test(joined) && (hasAadhaarKw || /(?:c|s|d|w)\s*[\/\\]\s*o\b/i.test(joined))) {
    add('aadhaar', CLASSIFIER_WEIGHTS.aadhaarBackAddressPin, 'kw_address_pin');
  }
  if (/(?:\bdob\b|date\s*of\s*birth|year\s*of\s*birth|जन्म\s*तिथि|जन्म\s*वर्ष)/i.test(joined) && /\b(male|female|transgender|पुरुष|महिला)\b/i.test(joined)) {
    add('aadhaar', CLASSIFIER_WEIGHTS.aadhaarDobGender, 'kw_dob_gender');
  }

  if (hasPanHeader) add('pan', CLASSIFIER_WEIGHTS.panHeader, 'kw_pan_header');
  if (hasPanToken) add('pan', CLASSIFIER_WEIGHTS.panToken, 'num_pan_token');

  if (/\bpassport\b/i.test(joined) && /(republic\s+of\s+india|passport\s+no|given\s+name|surname|place\s+of\s+issue|nationality)/i.test(joined)) {
    add('passport', CLASSIFIER_WEIGHTS.passportKeyword, 'kw_passport');
  }

  const hasBirthCert = /(birth\s*certificate|certificate\s*of\s*birth|registration\s*of\s*births|जन्म\s*प्रमाण|जन्म\s*नोंद)/i.test(joined);
  const hasPassingCert = /(passing\s*certificate|statement\s*of\s*marks|mark\s*sheet|marksheet|secondary\s*school\s*certificate|higher\s*secondary)/i.test(joined);
  const hasVoterOrDl = /(election\s*commission\s*of\s*india|elector\s*photo\s*identity|driving\s*licen[cs]e)/i.test(joined);
  if (hasBirthCert || hasPassingCert || hasVoterOrDl) {
    add('other_id', CLASSIFIER_WEIGHTS.otherIdKeyword, hasBirthCert ? 'kw_birth_cert' : hasPassingCert ? 'kw_marksheet' : 'kw_voter_or_dl');
    if (/(registration\s*no|seat\s*no|roll\s*no|date\s*of\s*birth|father|mother|epic\s*no|dl\s*no)/i.test(joined)) {
      add('other_id', CLASSIFIER_WEIGHTS.otherIdSupport, 'kw_id_metadata');
    }
  }

  // Table / structure stats
  const stats = computeLineAndColumnStats(lines, words);

  // Soft Bill / Invoice signals
  const hasBillKw = /(?:\btax\s*invoice\b|\binvoice\b|\bbill\s*(?:no|number|#)|चालान|बिल\s*नं)/i.test(joined);
  const hasGstTax = /(?:\bgstin\b|\bhsn\b|\bsac\b|\bcgst\b|\bsgst\b|\bigst\b|\bgst\b)/i.test(joined);
  const hasTotalKw = /(?:\bgrand\s*total\b|\bsub\s*total\b|\bsubtotal\b|\btotal\s*amount\b|\bnet\s*payable\b|कुल\s*राशि)/i.test(joined);
  const hasTableHeaderKw = /(?:\bqty\b|\bquantity\b|\brate\b|\bamount\b|\bunit\b|\bparticulars\b|\bdescription\b|\bsr\.?\s*no\b|मात्रा|दर|रकम)/i.test(joined);

  if (hasBillKw) add('bill', CLASSIFIER_WEIGHTS.billKeyword, 'kw_invoice_bill');
  if (hasGstTax) add('bill', CLASSIFIER_WEIGHTS.billGstTax, 'kw_gst_tax');
  if (hasTotalKw) add('bill', CLASSIFIER_WEIGHTS.billTotalKeyword, 'kw_total');
  if (hasTableHeaderKw || stats.numericLines >= 2 || stats.alignedWordRows >= 2) {
    add('bill', CLASSIFIER_WEIGHTS.billTableStructure, 'struct_table');
  }

  // Soft Quotation / Estimate signals
  const hasQuoteKw = /(?:\bquotation\b|\bquote\b|\bestimate\b|\bproforma\b|अनुमान|कोटेशन)/i.test(joined);
  const hasValidityTerms = /(?:\bvalid\s*(?:until|till|upto|for)\b|\bvalidity\b|\bterms\s*(?:&|and)\s*conditions\b)/i.test(joined);
  if (hasQuoteKw) add('quotation', CLASSIFIER_WEIGHTS.quotationKeyword, 'kw_quotation');
  if (hasValidityTerms) add('quotation', CLASSIFIER_WEIGHTS.quotationValidityTerms, 'kw_validity_terms');
  if (hasTotalKw) add('quotation', CLASSIFIER_WEIGHTS.quotationTotalKeyword, 'kw_total');
  if (hasTableHeaderKw || stats.numericLines >= 2 || stats.alignedWordRows >= 2) {
    add('quotation', CLASSIFIER_WEIGHTS.quotationTableStructure, 'struct_table');
  }

  // Generic numeric table (only dominates when bill & quotation keywords are absent)
  if (stats.numericLines >= 3 || stats.numericRatio >= 0.45) {
    add('table_other', CLASSIFIER_WEIGHTS.tableNumericRows, 'struct_numeric_rows');
  }
  if (stats.alignedWordRows >= 2 || (stats.numericLines >= 2 && hasTableHeaderKw)) {
    add('table_other', CLASSIFIER_WEIGHTS.tableAlignedColumns, 'struct_aligned_cols');
  }
  if (!hasBillKw && !hasGstTax && !hasQuoteKw && !hasValidityTerms && stats.proseLines === 0 && stats.numericLines >= 2) {
    add('table_other', CLASSIFIER_WEIGHTS.tableLowProseBonus, 'struct_no_commercial_kw');
  }

  // Soft Letter signals
  const hasSalutation = /(?:^|\n)\s*(?:dear\s+(?:sir|madam|ma'am|all|team|customer)|respected\s+(?:sir|madam)|to\s+whom\s+it\s+may\s+concern|to,\s*$|सेवा\s*में|महोदय)/im.test(joined);
  const hasSubjectRef = /(?:^|\n)\s*(?:subject|sub|ref(?:erence)?|विषय|संदर्भ)\s*:/im.test(joined);
  const hasClosing = /(?:yours\s+(?:faithfully|sincerely|truly)|with\s+regards|warm\s+regards|thank(?:ing)?\s+you|भवदीय|धन्यवाद)/i.test(joined);
  if (hasSalutation) add('letter', CLASSIFIER_WEIGHTS.letterSalutation, 'kw_salutation');
  if (hasSubjectRef) add('letter', CLASSIFIER_WEIGHTS.letterSubjectRef, 'kw_subject_ref');
  if (hasClosing) add('letter', CLASSIFIER_WEIGHTS.letterClosing, 'kw_closing');
  if (stats.proseLines >= 2 || stats.proseRatio >= 0.35) {
    add('letter', CLASSIFIER_WEIGHTS.letterProseStructure, 'struct_prose');
  }
  if ((hasSalutation || hasSubjectRef || hasClosing) && stats.numericLines <= 1) {
    add('letter', CLASSIFIER_WEIGHTS.letterLowNumericBonus, 'struct_low_numeric');
  }

  // Soft Note (handwritten / noisy / unstructured) signals
  const confVal = typeof ocrConfidence === 'number' && Number.isFinite(ocrConfidence) ? ocrConfidence : null;
  const isLowOcr = confVal !== null && confVal < CLASSIFIER_THRESHOLDS.lowOcrConfidence;
  if (isLowOcr) add('note', CLASSIFIER_WEIGHTS.noteLowOcrConfidence, 'stat_low_ocr_conf');
  if (stats.lineCount >= 2 && stats.shortIrregularLines >= Math.ceil(stats.lineCount * 0.5)) {
    add('note', CLASSIFIER_WEIGHTS.noteShortIrregularLines, 'struct_short_lines');
  }
  if (imageStats && (imageStats.isRuled || (typeof imageStats.handwritingScore === 'number' && imageStats.handwritingScore >= 0.5))) {
    add('note', CLASSIFIER_WEIGHTS.noteRuledOrHandwritingStat, 'stat_handwriting_or_ruled');
  }
  const hasAnyStrongKw = hasAadhaarKw || hasPanHeader || hasBillKw || hasGstTax || hasQuoteKw || hasSalutation || hasSubjectRef || hasClosing || hasBirthCert || hasPassingCert || hasVoterOrDl;
  if (!hasAnyStrongKw && stats.numericLines < 2) {
    add('note', CLASSIFIER_WEIGHTS.noteNoStrongKeywords, 'no_strong_keywords');
  }

  // Normalize scores to 0..1 and apply OCR confidence attenuation when OCR itself was very noisy
  const confFactor = confVal === null ? 1 : Math.max(0.45, Math.min(1, confVal / 75));
  const normalized = Object.entries(scores).map(([kind, raw]) => {
    let val = Math.min(1, raw);
    if (confVal !== null && confVal < CLASSIFIER_THRESHOLDS.lowOcrConfidence && kind !== 'note') {
      val = val * confFactor;
    }
    return { kind, score: Number(val.toFixed(4)) };
  });

  normalized.sort((a, b) => b.score - a.score);
  const top = normalized[0];
  const second = normalized[1] || { kind: 'unknown', score: 0 };

  // ID-protective bias: if any ID kind has strong score, never allow table-like text to force Note -> Excel
  const bestId = normalized.find((x) => ID_KINDS.has(x.kind));
  let chosen = top;
  let runnerUp = second;
  if (bestId && bestId.score >= CLASSIFIER_THRESHOLDS.idProtectiveFloor && !ID_KINDS.has(top.kind)) {
    chosen = bestId;
    runnerUp = top;
  }

  const confidence = chosen.score;
  const margin = Number(Math.max(0, chosen.score - runnerUp.score).toFixed(4));
  const resolvedKind = confidence > 0 ? chosen.kind : 'unknown';
  const resolvedFamily = bestId && bestId.score >= CLASSIFIER_THRESHOLDS.idProtectiveFloor
    ? 'id'
    : familyForKind(resolvedKind);

  const needsAi =
    resolvedKind === 'unknown' ||
    isLowOcr ||
    confidence < CLASSIFIER_THRESHOLDS.minConfidence ||
    margin < CLASSIFIER_THRESHOLDS.minMargin;

  return {
    kind: resolvedKind,
    family: resolvedFamily,
    confidence,
    margin,
    evidence: ev[resolvedKind] ? [...ev[resolvedKind]] : [],
    needsAi,
  };
}
