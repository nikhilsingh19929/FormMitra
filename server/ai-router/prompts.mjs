/**
 * Stage S5 + S7: Per-Document-Type V2 Extraction Prompts.
 * Addresses:
 * - D1: Strict ID / unified parity rules (no empty hallucinated objects, explicit identityConflict)
 * - D6: Devanagari/Hindi & mixed Hinglish handwriting preservation
 * - D10: Zero AI arithmetic; extract written values & struck-through items faithfully
 * - D15: Dedicated marksheet / educational schema support
 */

const SHARED_CORE_RULES = [
  'Read EVERY page image in top-to-bottom reading order. Do NOT skip lines or summarize.',
  'Language support: handle printed & handwritten English, Hindi (Devanagari), and Hinglish faithfully.',
  'CRITICAL ANTI-ARITHMETIC RULE: NEVER compute, infer, or "fix" math totals or missing cells. Extract printed/written qty, rate, writtenAmount, statedSubtotal, discount, tax, and statedGrandTotal literally as written.',
  'STRUCK-THROUGH ITEMS: Never drop crossed-out/cancelled rows — include them with "struckThrough": true and keep original text.',
  'MISSING VALUES: Never guess or hallucinate unreadable text or numbers — use null.',
  'If any normalized bounding box is clear, include "bbox": [x1, y1, x2, y2] in 0..1 coordinates; otherwise null.',
  'Return valid JSON only — no markdown fences or explanation.',
].join('\n');

const NOTE_ESTIMATE_PROMPT = `${SHARED_CORE_RULES}
Target schema (estimate / invoice / bill):
{
  "schemaVersion": 2,
  "kind": "estimate" | "invoice",
  "language": "en" | "hi" | "mixed" | "unknown",
  "title": string|null,
  "subtitle": string|null,
  "date": "YYYY-MM-DD"|string|null,
  "party": { "name": string|null, "phone": string|null, "gstin": string|null, "address": string|null },
  "sections": [{
    "name": string,
    "page": number,
    "statedSubtotal": number|null,
    "items": [{
      "page": number,
      "itemOriginal": string|null,
      "itemNormalized": string|null,
      "unit": string|null,
      "qty": number|null,
      "rate": number|null,
      "writtenAmount": number|null,
      "struckThrough": boolean,
      "bbox": [number,number,number,number]|null
    }]
  }],
  "totals": { "statedSubtotal": number|null, "discount": number|null, "tax": number|null, "statedGrandTotal": number|null },
  "issues": string[]
}`;

const MARKSHEET_PROMPT = `${SHARED_CORE_RULES}
Target schema (marksheet / educational report):
{
  "schemaVersion": 2,
  "kind": "marksheet",
  "language": "en" | "hi" | "mixed" | "unknown",
  "title": string|null,
  "subtitle": string|null,
  "date": string|null,
  "studentName": string|null,
  "rollNo": string|null,
  "institution": string|null,
  "subjects": [{
    "code": string|null,
    "subjectOriginal": string,
    "subjectNormalized": string,
    "maxMarks": number|null,
    "obtainedMarks": number|null,
    "grade": string|null,
    "page": number,
    "bbox": [number,number,number,number]|null
  }],
  "totalMaxMarks": number|null,
  "totalObtainedMarks": number|null,
  "percentage": number|null,
  "result": string|null,
  "issues": string[]
}`;

const LETTER_LEGAL_PROMPT = `${SHARED_CORE_RULES}
Target schema (letter / legal_business / general_note):
{
  "schemaVersion": 2,
  "kind": "letter" | "legal_business" | "general_note",
  "language": "en" | "hi" | "mixed" | "unknown",
  "title": string|null,
  "subtitle": string|null,
  "date": string|null,
  "party": { "name": string|null, "phone": string|null, "address": string|null },
  "blocks": [{
    "type": "heading" | "paragraph" | "list_item" | "checkbox" | "signature" | "clause" | "table",
    "level": 1 | 2 | 3 | null,
    "page": number,
    "order": number,
    "checked": boolean|null,
    "textOriginal": string|null,
    "textNormalized": string|null,
    "rows": any[][]|undefined,
    "bbox": [number,number,number,number]|null
  }],
  "issues": string[]
}`;

const ID_CARD_PROMPT = `${SHARED_CORE_RULES}
Target schema (Indian identity card — single person focus):
{
  "schemaVersion": 2,
  "kind": "id_card",
  "confidence": number,
  "document": {
    "docType": "aadhaar" | "pan" | "passport" | "voter_id" | "driving_license" | "id_other" | "unknown",
    "name": string,
    "dob": "DD/MM/YYYY"|string,
    "gender": "Male"|"Female"|"Other"|"",
    "aadhaarNumber": string,
    "panNumber": string,
    "vid": string,
    "fatherOrHusbandName": string,
    "address": string,
    "pincode": string,
    "identityConflict": boolean,
    "issues": string[]
  }
}
If two different people appear in one upload, set document.docType="unknown", document.identityConflict=true, and explain cleanly in issues without inventing values.`;

export function selectPromptForRequest({ mode = 'note', docKind = 'unknown', hints = null } = {}) {
  const k = String(docKind || '').toLowerCase();
  let base;
  if (mode === 'document' || k === 'id_card' || k === 'aadhaar' || k === 'pan' || k === 'passport') {
    base = ID_CARD_PROMPT;
  } else if (k === 'marksheet' || k === 'educational') {
    base = MARKSHEET_PROMPT;
  } else if (k === 'letter' || k === 'legal_business' || k === 'general_note' || k === 'note') {
    base = LETTER_LEGAL_PROMPT;
  } else {
    base = NOTE_ESTIMATE_PROMPT;
  }
  const safeHint = typeof hints === 'string' && hints.trim() ? hints.trim().slice(0, 160) : '';
  return safeHint ? `${base}\nContext hint: ${safeHint}` : base;
}
