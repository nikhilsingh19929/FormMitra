/**
 * Stage S3: Hierarchical Document Extraction Schemas (`FM_SCHEMA_V2`).
 * Preserves reading order, block hierarchy, bounding boxes, original & normalized text,
 * struck-through items, and `null` for unreadable values (never fabricated).
 */

export const SCHEMA_V2_KINDS = Object.freeze([
  'estimate',
  'invoice',
  'letter',
  'marksheet',
  'legal_business',
  'id_card',
  'general_note',
  'unknown',
]);

const KIND_ALIASES = Object.freeze({
  quotation: 'estimate',
  estimate: 'estimate',
  kacha_bill: 'estimate',
  bill: 'invoice',
  invoice: 'invoice',
  receipt: 'invoice',
  gst_invoice: 'invoice',
  letter: 'letter',
  application: 'letter',
  noc: 'letter',
  marksheet: 'marksheet',
  educational: 'marksheet',
  certificate: 'marksheet',
  legal: 'legal_business',
  legal_business: 'legal_business',
  contract: 'legal_business',
  agreement: 'legal_business',
  form: 'legal_business',
  aadhaar: 'id_card',
  pan: 'id_card',
  passport: 'id_card',
  voter_id: 'id_card',
  driving_license: 'id_card',
  id_other: 'id_card',
  id_card: 'id_card',
  id: 'id_card',
  general: 'general_note',
  general_note: 'general_note',
  note: 'general_note',
  table: 'estimate',
  unknown: 'unknown',
});

export function normalizeV2Kind(rawKind) {
  const k = String(rawKind || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return KIND_ALIASES[k] || 'unknown';
}

export function normalizeBbox(bbox) {
  if (!bbox) return null;
  if (Array.isArray(bbox) && bbox.length === 4) {
    const nums = bbox.map(Number);
    if (nums.every((n) => Number.isFinite(n))) {
      return nums.map((n) => Math.max(0, Math.min(1, Number(n.toFixed(4)))));
    }
    return null;
  }
  if (typeof bbox === 'object' && bbox.x != null && bbox.y != null && bbox.w != null && bbox.h != null) {
    const x1 = Number(bbox.x);
    const y1 = Number(bbox.y);
    const x2 = x1 + Number(bbox.w);
    const y2 = y1 + Number(bbox.h);
    if ([x1, y1, x2, y2].every((n) => Number.isFinite(n))) {
      return [x1, y1, x2, y2].map((n) => Math.max(0, Math.min(1, Number(n.toFixed(4)))));
    }
  }
  return null;
}

function toNullableNum(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

function toNullableText(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s.length ? s : null;
}

function normalizeSectionItem(raw = {}, fallbackPage = 1) {
  const itemOriginal = toNullableText(raw.itemOriginal ?? raw.item ?? raw.description);
  const itemNormalized = toNullableText(raw.itemNormalized ?? raw.item ?? raw.description) ?? itemOriginal;
  return {
    page: Number.isFinite(Number(raw.page)) && Number(raw.page) > 0 ? Number(raw.page) : fallbackPage,
    itemOriginal,
    itemNormalized,
    unit: toNullableText(raw.unit) || '',
    qty: toNullableNum(raw.qty),
    rate: toNullableNum(raw.rate),
    rateMin: toNullableNum(raw.rateMin),
    rateMax: toNullableNum(raw.rateMax),
    writtenAmount: toNullableNum(raw.writtenAmount ?? raw.amount),
    struckThrough: Boolean(raw.struckThrough),
    bbox: normalizeBbox(raw.bbox),
  };
}

function normalizeBlock(raw = {}, index = 0) {
  const typeRaw = String(raw.type || 'paragraph').toLowerCase();
  const type = ['heading', 'paragraph', 'list_item', 'table', 'table_row', 'meta', 'checkbox', 'signature', 'clause'].includes(typeRaw)
    ? typeRaw
    : 'paragraph';
  const textOriginal = toNullableText(raw.textOriginal ?? raw.text);
  const textNormalized = toNullableText(raw.textNormalized ?? raw.text) ?? textOriginal;
  return {
    id: String(raw.id || `blk-${index + 1}`),
    type,
    level: type === 'heading' ? (Number(raw.level) === 1 ? 1 : Number(raw.level) === 3 ? 3 : 2) : null,
    page: Number.isFinite(Number(raw.page)) && Number(raw.page) > 0 ? Number(raw.page) : 1,
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : index,
    section: toNullableText(raw.section),
    checked: typeof raw.checked === 'boolean' ? raw.checked : null,
    textOriginal,
    textNormalized,
    bbox: normalizeBbox(raw.bbox),
    rows: Array.isArray(raw.rows) ? raw.rows : undefined,
  };
}

function normalizeSubject(raw = {}, index = 0) {
  return {
    code: toNullableText(raw.code),
    subjectOriginal: toNullableText(raw.subjectOriginal ?? raw.subject) || `Subject ${index + 1}`,
    subjectNormalized: toNullableText(raw.subjectNormalized ?? raw.subject) || `Subject ${index + 1}`,
    maxMarks: toNullableNum(raw.maxMarks),
    obtainedMarks: toNullableNum(raw.obtainedMarks ?? raw.marks),
    grade: toNullableText(raw.grade),
    page: Number.isFinite(Number(raw.page)) && Number(raw.page) > 0 ? Number(raw.page) : 1,
    bbox: normalizeBbox(raw.bbox),
  };
}

export function normalizeV2Document(raw = {}, fallbackKind = 'unknown') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const kind = normalizeV2Kind(src.kind || src.docType || fallbackKind);
  const langRaw = String(src.language || 'unknown').toLowerCase();
  const language = ['en', 'hi', 'mixed', 'unknown'].includes(langRaw) ? langRaw : 'unknown';

  const sectionsRaw = Array.isArray(src.sections) ? src.sections : [];
  let sections = sectionsRaw.map((sec, idx) => {
    const page = Number.isFinite(Number(sec?.page)) && Number(sec.page) > 0 ? Number(sec.page) : 1;
    const items = Array.isArray(sec?.items) ? sec.items.map((it) => normalizeSectionItem(it, page)) : [];
    return {
      name: toNullableText(sec?.name ?? sec?.title) || `Section ${idx + 1}`,
      page,
      statedSubtotal: toNullableNum(sec?.statedSubtotal ?? sec?.total),
      items,
    };
  });

  // Allow flat legacy `rows` array to lift cleanly into v2 sections
  if (sections.length === 0 && Array.isArray(src.rows) && src.rows.length > 0) {
    const grouped = new Map();
    for (const r of src.rows) {
      const secName = toNullableText(r?.section) || 'Items';
      const page = Number.isFinite(Number(r?.page)) && Number(r.page) > 0 ? Number(r.page) : 1;
      if (!grouped.has(secName)) grouped.set(secName, { name: secName, page, statedSubtotal: null, items: [] });
      grouped.get(secName).items.push(normalizeSectionItem(r, page));
    }
    sections = [...grouped.values()];
  }

  const blocksSource = Array.isArray(src.blocks)
    ? src.blocks
    : Array.isArray(src.docBlocks)
      ? src.docBlocks
      : [];
  const blocks = blocksSource.map((b, i) => normalizeBlock(b, i));

  const subjects = Array.isArray(src.subjects)
    ? src.subjects.map((s, i) => normalizeSubject(s, i))
    : [];

  const totalsSrc = src.totals || {};
  const partySrc = src.party || {};

  const maxPageFromContent = Math.max(
    1,
    ...blocks.map((b) => b.page || 1),
    ...sections.flatMap((s) => [s.page || 1, ...s.items.map((i) => i.page || 1)]),
    ...subjects.map((s) => s.page || 1)
  );

  return {
    schemaVersion: 2,
    kind,
    originalDocType: toNullableText(src.docType || src.kind),
    language,
    pageCount: Number.isFinite(Number(src.pageCount)) && Number(src.pageCount) > 0
      ? Number(src.pageCount)
      : maxPageFromContent,
    title: toNullableText(src.title),
    subtitle: toNullableText(src.subtitle),
    date: toNullableText(src.date),
    party: {
      name: toNullableText(partySrc.name ?? src.customerName),
      phone: toNullableText(partySrc.phone ?? src.phone),
      gstin: toNullableText(partySrc.gstin ?? src.gstin),
      address: toNullableText(partySrc.address ?? src.address),
    },
    education: kind === 'marksheet'
      ? {
          studentName: toNullableText(src.studentName ?? partySrc.name),
          rollNo: toNullableText(src.rollNo),
          institution: toNullableText(src.institution ?? src.title),
          totalMaxMarks: toNullableNum(src.totalMaxMarks),
          totalObtainedMarks: toNullableNum(src.totalObtainedMarks ?? totalsSrc.statedGrandTotal ?? src.grandTotal),
          percentage: toNullableNum(src.percentage),
          result: toNullableText(src.result),
        }
      : null,
    identity: kind === 'id_card' ? (src.document || src.identity || null) : null,
    blocks,
    sections,
    subjects,
    totals: {
      statedSubtotal: toNullableNum(totalsSrc.statedSubtotal ?? src.subtotal),
      discount: toNullableNum(totalsSrc.discount ?? src.discount),
      tax: toNullableNum(totalsSrc.tax ?? src.tax),
      statedGrandTotal: toNullableNum(totalsSrc.statedGrandTotal ?? src.grandTotal ?? src.totalObtainedMarks),
    },
    issues: Array.isArray(src.issues) ? src.issues.map(String).filter(Boolean) : [],
  };
}
