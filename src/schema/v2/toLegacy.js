/**
 * Lossless adapter converting hierarchical `FM_SCHEMA_V2` documents back into
 * the legacy FormMitra `{ header, rows, docBlocks, footer, sectionTotals, subjects }` shape.
 */

export function v2ToLegacyNote(v2Doc = {}) {
  const doc = v2Doc && typeof v2Doc === 'object' ? v2Doc : {};
  const isDefaultSingleSection =
    Array.isArray(doc.sections) &&
    doc.sections.length === 1 &&
    (doc.sections[0].name === 'Items' || doc.sections[0].name === 'Section 1');

  const rows = [];
  const struckThroughRows = [];
  const sectionTotals = [];

  for (const sec of doc.sections || []) {
    const sectionLabel = isDefaultSingleSection ? '' : sec.name || '';
    if (sectionLabel && sec.statedSubtotal != null) {
      sectionTotals.push({ section: sectionLabel, total: sec.statedSubtotal });
    }
    for (const item of sec.items || []) {
      const legacyRow = {
        page: item.page || sec.page || 1,
        section: sectionLabel,
        item: item.itemNormalized || item.itemOriginal || '',
        itemOriginal: item.itemOriginal || '',
        unit: item.unit || '',
        qty: item.qty,
        rate: item.rate,
        rateMin: item.rateMin,
        rateMax: item.rateMax,
        amount: item.struckThrough ? null : item.writtenAmount,
        writtenAmount: item.writtenAmount,
        struckThrough: Boolean(item.struckThrough),
        bbox: item.bbox || null,
      };
      if (item.struckThrough) struckThroughRows.push(legacyRow);
      else rows.push(legacyRow);
    }
  }

  // Convert marksheet subjects into tabular rows as well so Excel/PDF/Word exports work out of the box
  if (rows.length === 0 && Array.isArray(doc.subjects) && doc.subjects.length > 0) {
    for (const subj of doc.subjects) {
      rows.push({
        page: subj.page || 1,
        section: 'Subjects',
        item: subj.code ? `${subj.code} - ${subj.subjectNormalized}` : subj.subjectNormalized,
        unit: subj.grade || 'marks',
        qty: subj.maxMarks,
        rate: null,
        amount: subj.obtainedMarks,
      });
    }
  }

  const docBlocks = (doc.blocks || [])
    .slice()
    .sort((a, b) => (a.page - b.page) || (a.order - b.order))
    .map((blk) => {
      if (blk.type === 'table' && Array.isArray(blk.rows)) {
        return { id: blk.id, type: 'table', rows: blk.rows, page: blk.page };
      }
      const mappedType = blk.type === 'list_item' ? 'list_item' : blk.type === 'heading' ? 'heading' : 'paragraph';
      const out = {
        id: blk.id,
        type: mappedType,
        text: blk.textNormalized || blk.textOriginal || '',
        textOriginal: blk.textOriginal || '',
        page: blk.page,
      };
      if (mappedType === 'heading') out.level = blk.level === 1 ? 1 : 2;
      return out;
    })
    .filter((b) => b.type === 'table' || String(b.text || '').trim().length > 0);

  const header = {
    title: doc.title || '',
    subtitle: doc.subtitle || '',
    customerName: doc.education?.studentName || doc.party?.name || '',
    date: doc.date || '',
    phone: doc.party?.phone || '',
    gstin: doc.party?.gstin || '',
    rollNo: doc.education?.rollNo || '',
    docType: doc.kind || 'unknown',
    grandTotal: doc.totals?.statedGrandTotal ?? null,
  };

  const footer = {
    subtotal: doc.totals?.statedSubtotal ?? null,
    discount: doc.totals?.discount ?? null,
    tax: doc.totals?.tax ?? null,
    total: doc.totals?.statedGrandTotal ?? null,
  };

  return {
    kind: doc.kind === 'letter' || doc.kind === 'legal_business' || doc.kind === 'general_note' ? 'letter' : doc.kind || 'quotation',
    docType: doc.kind || 'unknown',
    header,
    rows,
    struckThroughRows,
    docBlocks,
    footer,
    sectionTotals,
    subjects: doc.subjects || [],
    schemaV2: doc,
  };
}
