import { fieldFor, labelsFor, localizeNote } from '../utils/noteMeta.js';

const value = x => x == null ? '' : String(x);
const numeric = x => x == null || value(x).trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x);
export const NOTE_COLUMNS = ['sr', 'section', 'item', 'measure', 'unit', 'qty', 'rateMin', 'rateMax', 'amount'];

export function noteRowPricingMode(row, rows = []) {
  if (row.pricingMode) return row.pricingMode;
  const qty = numeric(row.qty), rate = numeric(row.rateMin ?? row.rate), amount = numeric(row.amount);
  const key = text => value(text).replace(/[\s\-–—:]/gu, '');
  if (qty == null && rate == null && amount == null && key(row.item) && rows.some(other => other !== row && key(other.section) === key(row.item))) return 'description';
  return amount != null && (qty == null || rate == null) ? 'fixed' : 'quantity';
}

/** One editable representation; Word tables are views of rows, never a second scan. */
export function normalizeNoteDocument(note = {}) {
  const rows = (note.rows || []).map((row, index) => {
    const qty = numeric(row.qty), rate = numeric(row.rateMin), amount = numeric(row.amount);
    return { ...row, id: row.id || `line-${index + 1}`,
      ...(amount == null && qty != null && rate != null && row.pricingMode !== 'fixed' ? { amount: Math.round(qty * rate * 100) / 100, amountDerived: true } : {}) };
  });
  const next = { ...note, header: { ...note.header }, footer: { ...note.footer }, rows };
  if (note.kind === 'letter' || (!rows.length && !(note.docBlocks || []).some(b => b.sourceRows))) {
    return { ...next, docBlocks: note.docBlocks || [] };
  }
  const L = labelsFor('hi');
  const headings = NOTE_COLUMNS.map(key => key === 'sr' ? L.sr : L[key === 'measure' ? 'size' : key === 'rateMin' ? 'rate' : key === 'rateMax' ? 'rateTo' : key]);
  const pages = [...new Set(rows.map(row => row.pageNum || row.page || 1))];
  const tables = pages.map(pageNum => {
    const pageRows = rows.filter(row => (row.pageNum || row.page || 1) === pageNum);
    return { id: `p${pageNum}-shared-table`, type: 'table', pageNum, sourceRows: pageRows.map(row => row.id), columns: NOTE_COLUMNS,
      rows: [headings, ...pageRows.map((row, index) => NOTE_COLUMNS.map(key => value(key === 'sr' ? row.sr ?? index + 1 : row[key])))] };
  });
  // Preserve every prose block, including additional notes entered in Word.
  const pending = new Map(tables.map(table => [table.pageNum, table]));
  const blocks = [];
  for (const block of note.docBlocks || []) {
    if (block.type !== 'table') blocks.push(block);
    else if (pending.has(block.pageNum || 1)) { blocks.push(pending.get(block.pageNum || 1)); pending.delete(block.pageNum || 1); }
  }
  return { ...next, docBlocks: [...pending.values(), ...blocks] };
}

export function updateNoteRow(note, index, key, nextValue, lang = 'hi') {
  const rows = note.rows.map((row, i) => {
    if (i !== index) return row;
    const targetKey = Object.hasOwn(row, key) && !['item', 'section', 'unit'].includes(key) ? key : fieldFor(row, key, lang);
    const next = { ...row, [targetKey]: nextValue };
    if (key === 'amount') {
      next.amountDerived = false;
    } else if (['qty', 'rateMin'].includes(key) && next.pricingMode !== 'fixed' && (next.amount == null || value(next.amount).trim() === '' || next.amountDerived)) {
      const qty = numeric(next.qty), rate = numeric(next.rateMin);
      next.amount = qty != null && rate != null ? Math.round(qty * rate * 100) / 100 : null;
      next.amountDerived = next.amount != null;
    }
    return next;
  });
  return normalizeNoteDocument({ ...note, rows });
}

export function editWordTableCell(note, blockId, rowIndex, columnIndex, nextValue, lang = 'hi') {
  const block = note.docBlocks.find(row => row.id === blockId);
  const id = block?.sourceRows?.[rowIndex - 1], key = block?.columns?.[columnIndex];
  if (!id || !key) return note;
  const index = note.rows.findIndex(row => row.id === id);
  return index < 0 ? note : updateNoteRow(note, index, key, nextValue, lang);
}

/** Explicit adapter: business edits target the displayed language, preserving originals. */
export function applyBusinessDraftToNote(note, draft, lang = 'hi') {
  const header = { ...note.header };
  for (const key of ['invocation', 'title', 'subtitle', 'date']) {
    const next = key === 'title' ? draft.title : draft.header?.[key];
    if (next !== undefined) header[fieldFor(header, key, lang)] = next;
  }
  header[fieldFor(header, 'customerName', lang)] = draft.partyName ?? header.customerName ?? '';
  header.customerPhone = draft.phone ?? header.customerPhone ?? '';
  header[fieldFor(header, 'customerAddress', lang)] = draft.customerAddress ?? header.customerAddress ?? '';
  header.customerGstin = draft.customerGstin ?? header.customerGstin ?? '';
  const rows = draft.rows.map((row, i) => {
    const original = note.rows.find(r => r.id === (row.sourceRowId || row.id)) || {};
    const next = { ...original, id: original.id || row.sourceRowId || row.id || `line-${i + 1}`,
      sr: row.sr ?? original.sr ?? i + 1, measure: row.measure,
      qty: row.qty, rateMin: row.rate, rateMax: row.rateMax, amount: row.amount, pricingMode: row.pricingMode };
    const displayedUnit = localizeNote({ rows: [original] }, lang).rows[0]?.unit || '';
    if (row.unit !== displayedUnit) next[lang === 'en' && original.unit !== displayedUnit ? 'unitEn' : fieldFor(original, 'unit', lang)] = row.unit;
    next[fieldFor(original, 'item', lang)] = row.item;
    next[fieldFor(original, 'section', lang)] = row.section || '';
    return next;
  });
  return normalizeNoteDocument({ ...note, header, rows, footer: { ...note.footer, phone: draft.phone ?? note.footer?.phone ?? '', grandTotal: draft.writtenTotal,
    ...(draft.sourceWrittenTotal != null ? { sourceWrittenTotal: draft.sourceWrittenTotal } : {}) },
    business: { ...note.business, discount: draft.discount, gstRate: draft.gstRate, taxType: draft.taxType, notes: draft.notes } });
}

export function noteSourceFingerprint(scan) {
  if (!scan.ready) return '';
  return JSON.stringify([scan.sourceDocKey, scan.header, scan.rows, scan.docBlocks, scan.footer, scan.writtenTotal, scan.business, scan.outputLang]);
}

export function noteForBusinessDraft(note, sourceDocKey, lang) {
  const original = normalizeNoteDocument(note);
  return { ...localizeNote(original, lang), kind: original.kind, footer: original.footer, phone: original.footer?.phone || original.header?.customerPhone || '', business: original.business,
    uncertainFields: original.uncertainFields || [],
    sourceDocKey, sourceNote: original, writtenTotal: original.footer?.grandTotal, outputLang: lang };
}
