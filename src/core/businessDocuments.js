import { LABELS, localizeNote, sectionedMatrixForNote } from '../utils/noteMeta.js';
import { businessCopy } from './businessCopy.js';
import { BUSINESS_TYPES, docFormatLabel, docFormatOptions } from './businessTypes.js';
import { createQuotationFromNote, createInvoiceFromQuotation, recordInvoicePayment, addKhataEvent, voidKhataEvent, computeInvoiceTax, roundMoney } from './bizmitraStore.js';
import { applyBusinessDraftToNote, normalizeNoteDocument, noteRowPricingMode } from './noteDocument.js';

const text = value => String(value ?? '').trim();
export function businessNumber(value) {
  if (value == null || text(value) === '') return null;
  const clean = text(value).replace(/[०-९]/g, c => String(c.charCodeAt(0) - 0x0966)).replace(/[₹,\s]/g, '');
  return clean && Number.isFinite(Number(clean)) ? Number(clean) : null;
}
export const businessId = () => `bd-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
const error = (code, row = null, field = '') => ({ code, row, field });

export function createBusinessDraft(scan = {}, profile = {}, kind = 'quotation') {
  const header = { ...(scan.header || scan.sourceNote?.header || {}) };
  const titleHint = `${text(scan.title ?? header.title)} ${text(header.subtitle)}`.toLowerCase();
  const inferredDocType = text(scan.docType) || (scan.sourceDocKey && /(quotation|कोटेशन)/i.test(titleHint) ? 'quotation' : '');
  return {
    id: businessId(), kind, docType: inferredDocType, sourceDocKey: text(scan.sourceDocKey),
    title: text(scan.title ?? header.title), partyName: text(header.customerName || scan.partyName),
    phone: text(header.customerPhone || scan.phone || scan.footer?.phone), customerAddress: text(header.customerAddress), customerGstin: text(header.customerGstin),
    header, sourceNote: sourceSnapshot(scan.sourceNote || scan), outputLang: scan.outputLang || 'en', uncertainFields: scan.sourceNote?.uncertainFields || scan.uncertainFields || [],
    notes: scan.business?.notes ?? (scan.sourceDocKey ? '' : text(profile.terms)), discount: scan.business?.discount ?? '', gstRate: scan.business?.gstRate ?? '', taxType: scan.business?.taxType || 'none',
    writtenTotal: scan.writtenTotal ?? '', totalConfirmed: false, reviewed: false,
    sourceWrittenTotal: scan.sourceWrittenTotal ?? scan.sourceNote?.footer?.sourceWrittenTotal ?? scan.footer?.sourceWrittenTotal,
    rows: (scan.rows || []).map((row, index) => ({
      id: row.id || `line-${index + 1}`, sourceRowId: row.id || `line-${index + 1}`, sr: row.sr ?? index + 1, item: String(row.item ?? row.description ?? ''), measure: String(row.measure ?? ''),
      section: text(row.section), unit: text(row.unit), qty: row.qty ?? '',
      rate: row.rateMin ?? row.rate ?? '', rateMax: row.rateMax ?? '', amount: row.amount ?? '',
      pricingMode: noteRowPricingMode(row, scan.rows || []),
      page: row.page || row.pageNum || 1, cropUrl: row.cropUrl || '',
    })),
  };
}

function sourceSnapshot(note = {}) {
  return normalizeNoteDocument({ kind: note.kind || 'table', revision: note.revision || 0, header: { ...note.header }, footer: { ...note.footer }, business: note.business, uncertainFields: note.uncertainFields || [],
    rows: (note.rows || []).map(({ cropUrl, bbox, ...row }) => row), docBlocks: (note.docBlocks || []).map(({ cropUrl, ...block }) => block),
    ...(note.rawSource ? { rawSource: sourceSnapshot({ ...note.rawSource, rawSource: undefined }) } : {}) });
}

export function checkBusinessDraft(draft) {
  const errors = [], items = [];
  if (!draft.rows?.length) errors.push(error('rows'));
  for (const [index, row] of (draft.rows || []).entries()) {
    const qty = businessNumber(row.qty), rate = businessNumber(row.rate), amount = businessNumber(row.amount);
    if (!text(row.item)) errors.push(error('item', index, 'item'));
    let calculated = null;
    if (row.pricingMode === 'description') {
      calculated = null;
    } else if (row.pricingMode === 'fixed') {
      if (amount == null || amount < 0) errors.push(error('amount', index, 'amount'));
      else calculated = roundMoney(amount);
    } else {
      if (qty == null || qty < 0) errors.push(error('quantity', index, 'qty'));
      if (rate == null || rate < 0) errors.push(error('rate', index, 'rate'));
      const upper = businessNumber(row.rateMax);
      if (upper != null && upper !== rate) errors.push(error('rate_range', index, 'rate'));
      if (qty != null && rate != null && qty >= 0 && rate >= 0) {
        calculated = roundMoney(qty * rate);
        if (amount != null && Math.abs(calculated - amount) > 0.01) {
          if (draft.totalConfirmed) calculated = roundMoney(amount);
          else errors.push(error('row_mismatch', index, 'amount'));
        }
      }
    }
    items.push({ id: row.sourceRowId || row.id || `line-${index + 1}`, sr: row.sr ?? index + 1, item: String(row.item ?? ''), section: String(row.section ?? ''),
      measure: text(row.measure), unit: text(row.unit), pricingMode: row.pricingMode,
      qty, rate, amount: calculated });
  }
  const lineSubtotal = roundMoney(items.reduce((sum, item) => sum + (item.amount || 0), 0));
  const discount = businessNumber(draft.discount) ?? 0;
  if (discount < 0 || discount > lineSubtotal || (text(draft.discount) && businessNumber(draft.discount) == null)) errors.push(error('discount', null, 'discount'));
  const gstRate = businessNumber(draft.gstRate) ?? 0;
  if (gstRate < 0 || gstRate > 28 || (text(draft.gstRate) && businessNumber(draft.gstRate) == null)) errors.push(error('tax', null, 'gstRate'));
  const taxType = ['cgst_sgst', 'igst'].includes(draft.taxType) ? draft.taxType : 'none';
  const tax = computeInvoiceTax({ subtotal: Math.max(0, lineSubtotal - discount), gstRate, taxType });
  const written = businessNumber(draft.writtenTotal);
  if (text(draft.writtenTotal) && written == null) errors.push(error('written_total'));
  if (written != null && Math.abs(written - tax.total) > 0.01 && !draft.totalConfirmed) errors.push(error('total_mismatch'));
  if (tax.total <= 0) errors.push(error('total'));
  if (!draft.reviewed) errors.push(error('review'));
  return { errors, items, lineSubtotal, discount, gstRate, taxType, ...tax };
}

export function upsertBusinessDraft(state, draft) {
  // Persist business data, not transient preview/blob URLs from the customer scanner.
  if (state.quotations.some(row => row.id === `quote-${draft.id}`)) return state;
  if ((state.businessDrafts || []).some(row => row.id === draft.id && row.deletedAt)) return state;
  const payload = { ...draft, sourceNote: sourceSnapshot(draft.sourceNote), rows: draft.rows.map(({ cropUrl, ...row }) => row) };
  const previous = (state.businessDrafts || []).find(row => row.id === draft.id);
  if (previous && JSON.stringify(previous.payload) === JSON.stringify(payload)) return state;
  return { ...state, businessDrafts: [{ id: draft.id, payload, createdAt: previous?.createdAt || Date.now(), updatedAt: Date.now() },
    ...(state.businessDrafts || []).filter(row => row.id !== draft.id)] };
}

export function saveBusinessDocument(state, draft) {
  const checked = checkBusinessDraft(draft);
  if (checked.errors.length) return { state, document: null, errors: checked.errors };
  const id = `quote-${draft.id}`;
  const existing = state.quotations.find(quote => quote.id === id);
  if (existing?.deletedAt) return { state, document: null, errors: [error('document')] };
  if (existing && !draft.editing) {
    if (draft.kind === 'invoice') return convertBusinessQuotation(state, id);
    return { state, document: existing, errors: [] };
  }
  if (existing?.invoiceId || (existing && state.invoices.some(row => !row.deletedAt && row.quotationId === existing.id))) return { state, document: null, errors: [error('use_invoice')] };
  if (existing && getBusinessPayments(state, { kind: 'quotation', id }).reduce((sum, row) => sum + row.amount, 0) > checked.total) return { state, document: null, errors: [error('payment')] };
  const created = createQuotationFromNote(state, {
    title: text(draft.title), partyName: text(draft.partyName), phone: text(draft.phone),
    rows: checked.items, sourceDocKey: draft.sourceDocKey, gstRate: checked.gstRate, taxType: checked.taxType,
  });
  const sourceNote = sourceSnapshot(applyBusinessDraftToNote(draft.sourceNote || {}, draft, draft.outputLang || 'en'));
  const quote = { ...existing, ...created.quotation, ...(existing ? { quoteNo: existing.quoteNo, createdAt: existing.createdAt, status: existing.status, projectId: existing.projectId, invoiceId: existing.invoiceId } : {}), id, title: draft.title, items: checked.items, subtotal: checked.subtotal,
    lineSubtotal: checked.lineSubtotal, discount: checked.discount, total: checked.total, taxTotal: checked.taxTotal,
    sellerSnapshot: existing?.sellerSnapshot || { ...state.businessProfile }, notes: String(draft.notes ?? ''),
    header: { ...sourceNote.header }, sourceNote, sourceRevision: sourceNote.revision || 0, outputLang: draft.outputLang || 'en', writtenTotal: draft.writtenTotal,
    sourceWrittenTotal: draft.sourceWrittenTotal ?? sourceNote.footer.sourceWrittenTotal ?? draft.writtenTotal,
    customerAddress: text(draft.customerAddress), customerGstin: text(draft.customerGstin),
    workflow: 'simple', directInvoice: draft.kind === 'invoice',
    ...(draft.docType ? { docType: text(draft.docType) } : {}) };
  const next = { ...created.state,
    quotations: created.state.quotations.filter(row => row.id !== id).map(row => row.id === created.quotation.id ? quote : row),
    nextQuoteSeq: existing ? state.nextQuoteSeq : created.state.nextQuoteSeq,
    projects: created.state.projects.map(project => project.id === quote.projectId ? { ...project, quotedTotal: quote.total, partyId: quote.partyId, partyName: quote.partyName, updatedAt: quote.updatedAt } : project),
    businessDrafts: (state.businessDrafts || []).filter(row => row.id !== draft.id) };
  return draft.kind === 'invoice' ? convertBusinessQuotation(next, id) : { state: next, document: quote, errors: [] };
}

export function businessDraftFromDocument(document) {
  const source = document.sourceNote || { header: document.header, rows: document.items.map(row => ({ ...row, rateMin: row.rate })), footer: { grandTotal: document.writtenTotal } };
  return { ...createBusinessDraft({ ...localizeNote(source, document.outputLang || 'hi'), sourceNote: source, sourceDocKey: document.sourceDocKey, outputLang: document.outputLang,
    writtenTotal: document.writtenTotal }, {}), id: document.id.replace(/^quote-/, ''), editing: true, docType: document.docType || '', title: document.title,
    partyName: document.partyName, phone: document.phone, customerAddress: document.customerAddress || '', customerGstin: document.customerGstin || '',
    notes: document.notes || '', discount: document.discount || '', gstRate: document.gstRate || '', taxType: document.taxType || 'none', header: localizeNote({ header: document.header || source.header }, document.outputLang || 'en').header,
    sourceWrittenTotal: document.sourceWrittenTotal ?? source.footer?.sourceWrittenTotal,
    rows: document.items.map((row, i) => ({ ...row, sourceRowId: row.id, sr: row.sr ?? i + 1, rate: row.rate ?? '', qty: row.qty ?? '', amount: row.amount ?? '' })), reviewed: false };
}

export function deleteBusinessDocument(state, ref, { protectLinked = false, confirmPaid = false } = {}) {
  const document = findBusinessDocument(state, ref);
  if (!document || !['quotation', 'invoice'].includes(ref?.kind)) return { state, errors: [error('document')] };
  const deletedAt = Date.now();
  if (ref.kind === 'quotation') {
    const activeInvoice = state.invoices.find(inv => !inv.deletedAt && (inv.quotationId === document.id || inv.id === document.invoiceId));
    if (protectLinked && activeInvoice) return { state, errors: [error('linked_invoice')] };
    return { state: { ...state, quotations: state.quotations.map(row => row.id === ref.id ? { ...row, deletedAt, updatedAt: deletedAt } : row) }, errors: [] };
  }
  const payments = getBusinessPayments(state, ref);
  if (protectLinked && !confirmPaid && (Number(document.paidAmount || 0) > 0 || payments.length > 0)) {
    return { state, errors: [error('linked_payment')] };
  }
  let nextState = {
    ...state,
    invoices: state.invoices.map(row => row.id === ref.id ? { ...row, deletedAt, updatedAt: deletedAt } : row),
    quotations: state.quotations.map(row => row.invoiceId === ref.id ? { ...row, invoiceId: '', updatedAt: deletedAt } : row),
  };
  for (const ev of state.khataEvents || []) {
    if (ev.kind === 'debit' && ev.refType === 'invoice' && ev.refId === ref.id) {
      nextState = voidKhataEvent(nextState, ev.id, `Deleted invoice ${document.invoiceNo || ref.id}`);
    }
  }
  return { state: nextState, errors: [] };
}

export function deleteBusinessDraft(state, id) {
  const deletedAt = Date.now();
  return { ...state, businessDrafts: (state.businessDrafts || []).map(row => row.id === id ? { ...row, deletedAt, updatedAt: deletedAt } : row) };
}

export function convertBusinessQuotation(state, quotationId) {
  const quote = state.quotations.find(row => row.id === quotationId);
  if (!quote || quote.deletedAt) return { state, document: null, errors: [error('document')] };
  const existing = state.invoices.find(row => !row.deletedAt && row.quotationId === quotationId);
  if (existing) return { state, document: existing, errors: [] };
  const created = createInvoiceFromQuotation(state, quotationId, { postInventory: false });
  // Concurrent offline conversions share invoice/debit identities when synced.
  const invoiceId = `invoice-${quote.id}`;
  const originalId = created.invoice.id;
  created.invoice = { ...created.invoice, id: invoiceId };
  created.state = { ...created.state,
    invoices: created.state.invoices.map(row => row.id === originalId ? created.invoice : row),
    quotations: created.state.quotations.map(row => row.id === quote.id ? { ...row, invoiceId } : row),
    khataEvents: created.state.khataEvents.map(row => row.refType === 'invoice' && row.refId === originalId
      ? { ...row, id: `debit-${invoiceId}`, refId: invoiceId } : row) };
  const quotePayments = getBusinessPayments(state, { kind: 'quotation', id: quotationId })
    .filter(payment => payment.refType !== 'project_advance').reduce((sum, payment) => sum + payment.amount, 0);
  const paidAmount = roundMoney(Math.min(created.invoice.total, created.invoice.paidAmount + quotePayments));
  const document = { ...created.invoice, paidAmount,
    status: paidAmount >= created.invoice.total ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid',
    workflow: 'simple', sourceDocKey: quote.sourceDocKey, lineSubtotal: quote.lineSubtotal ?? quote.subtotal,
    discount: quote.discount || 0, sellerSnapshot: quote.sellerSnapshot || { ...state.businessProfile },
    customerAddress: quote.customerAddress || '', customerGstin: quote.customerGstin || '', notes: quote.notes || '',
    header: quote.header, sourceNote: quote.sourceNote, outputLang: quote.outputLang, writtenTotal: quote.writtenTotal, sourceWrittenTotal: quote.sourceWrittenTotal,
    ...(quote.directInvoice && quote.docType ? { docType: quote.docType } : {}) };
  return { state: { ...created.state, invoices: created.state.invoices.map(row => row.id === document.id ? document : row) }, document, errors: [] };
}

export function findBusinessDocument(state, ref) {
  return (ref?.kind === 'invoice' ? state.invoices : state.quotations).find(row => row.id === ref?.id && !row.deletedAt) || null;
}

export function getBusinessPayments(state, ref) {
  const document = findBusinessDocument(state, ref);
  if (!document) return [];
  const quoteId = ref.kind === 'invoice' ? document.quotationId : document.id;
  const quote = state.quotations.find(row => row.id === quoteId);
  const voided = new Set(state.khataEvents.filter(row => row.kind === 'void').map(row => row.voidOfId));
  const payments = new Map();
  for (const row of state.businessPayments || []) {
    if (!row.deletedAt && !row.voidedAt && !voided.has(row.id) && (row.documentId === document.id || row.quotationId === quoteId)) payments.set(row.id, row);
  }
  for (const row of state.khataEvents) {
    if (row.kind !== 'payment_in' || voided.has(row.id)) continue;
    if ((ref.kind === 'invoice' && row.refType === 'invoice_payment' && row.refId === document.id) ||
      (row.refType === 'business_quote_payment' && row.refId === quoteId) ||
      (quote?.projectId && row.refType === 'project_advance' && row.refId === quote.projectId)) {
      if (!payments.has(row.id)) payments.set(row.id, { ...row, createdAt: row.timestamp, documentId: document.id, quotationId: quoteId });
    }
  }
  return [...payments.values()].sort((a, b) => (a.createdAt || a.timestamp) - (b.createdAt || b.timestamp));
}

export function businessDocumentSummary(state, ref) {
  const document = findBusinessDocument(state, ref);
  if (!document) return { total: 0, paid: 0, balance: 0 };
  const paid = ref.kind === 'invoice' ? document.paidAmount : getBusinessPayments(state, ref).reduce((sum, row) => sum + row.amount, 0);
  return { total: document.total, paid: roundMoney(paid), balance: roundMoney(Math.max(0, document.total - paid)) };
}

export function recordBusinessPayment(state, ref, payment) {
  const document = findBusinessDocument(state, ref);
  if (!document) return { state, document: null, errors: [error('document')] };
  if ((state.businessPayments || []).some(row => row.id === payment.id)) return { state, document, errors: [] };
  const amount = businessNumber(payment.amount), summary = businessDocumentSummary(state, ref);
  if (!payment.confirmed || !payment.id || amount == null || roundMoney(amount) <= 0 || roundMoney(amount) > summary.balance) {
    return { state, document, errors: [error('payment')] };
  }
  if (ref.kind === 'quotation' && state.invoices.some(row => !row.deletedAt && row.quotationId === document.id)) return { state, document, errors: [error('use_invoice')] };
  const received = roundMoney(amount);
  const mode = ['cash', 'upi', 'bank'].includes(payment.mode) ? payment.mode : 'cash';
  let next = ref.kind === 'invoice'
    ? recordInvoicePayment(state, document.id, { amount: received, mode, note: text(payment.note) })
    : document.partyId ? addKhataEvent(state, { partyId: document.partyId, kind: 'payment_in', amount: received, mode,
        refType: 'business_quote_payment', refId: document.id, note: text(payment.note) }) : state;
  // The receipt and its financial event share one immutable request ID across retries/merges.
  if (next.khataEvents !== state.khataEvents) next = { ...next, khataEvents: next.khataEvents.map((row, index) => index === 0 ? { ...row, id: payment.id } : row) };
  const entry = { id: payment.id, documentId: document.id, documentKind: ref.kind,
    quotationId: ref.kind === 'invoice' ? document.quotationId : document.id,
    amount: roundMoney(amount), mode, note: text(payment.note), createdAt: Date.now(), timestamp: Date.now() };
  next = { ...next, businessPayments: [...(next.businessPayments || []), entry] };
  return { state: next, document: findBusinessDocument(next, ref), payment: entry, errors: [] };
}

export function voidBusinessPayment(state, ref, paymentId) {
  const document = findBusinessDocument(state, ref);
  if (!document) return { state, document: null, errors: [error('document')] };
  const payments = getBusinessPayments(state, ref);
  const target = payments.find(p => p.id === paymentId);
  if (!target) return { state, document, errors: [error('payment')] };
  const voidedAt = Date.now();
  let next = voidKhataEvent(state, paymentId, `Reverted payment on ${document.invoiceNo || document.quoteNo}`);
  next = {
    ...next,
    businessPayments: (next.businessPayments || []).map(row => row.id === paymentId ? { ...row, voidedAt, deletedAt: voidedAt, updatedAt: voidedAt } : row),
  };
  if (ref.kind === 'invoice') {
    const paidAmount = roundMoney(Math.max(0, Number(document.paidAmount || 0) - Number(target.amount || 0)));
    const status = paidAmount >= document.total ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid';
    next = {
      ...next,
      invoices: next.invoices.map(inv => inv.id === document.id ? { ...inv, paidAmount, status, updatedAt: voidedAt } : inv),
    };
  }
  return { state: next, document: findBusinessDocument(next, ref), errors: [] };
}

function buildBusinessPayload(state, doc, kind, { paymentId = '', lang = 'en', titleLabel = '' } = {}) {
  const c = key => businessCopy(key, lang), L = LABELS[lang] || LABELS.en;
  const seller = doc.sellerSnapshot || state.businessProfile || {};
  const isDraft = !doc.id || (!doc.quoteNo && !doc.invoiceNo);
  const summary = isDraft
    ? { total: doc.total || 0, paid: 0, balance: doc.total || 0 }
    : businessDocumentSummary(state, { kind, id: doc.id });
  const payments = isDraft ? [] : getBusinessPayments(state, { kind, id: doc.id });
  const payment = paymentId ? payments.find(row => row.id === paymentId) : null;
  if (paymentId && !payment) throw new Error('Payment not found');
  const money = val => `INR ${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const number = kind === 'invoice' ? (doc.invoiceNo || '') : (doc.quoteNo || '');
  const categoryForDefault = doc.sourceDocKey && seller.businessCategory === 'pharmacy' ? '' : seller.businessCategory;
  const documentLabel = docFormatLabel(doc.docType, kind, lang)
    || docFormatOptions(kind, categoryForDefault, lang)[0].label;
  const label = titleLabel || (payment ? c('Payment Received') : documentLabel);
  // Never print a preset category label (like "Medical / Pharmacy") on customer documents.
  const isPresetLabel = BUSINESS_TYPES.some(row => [row.en, row.hi].includes(text(seller.workType)));
  const sellerScope = isPresetLabel ? '' : text(seller.workType);
  const localizedSource = localizeNote(doc.sourceNote || { header: doc.header || {} }, lang);
  const sourceHeader = localizedSource.header;
  const hasExplicitInvocation = Object.hasOwn(doc.header || {}, 'invocation');
  const invocation = hasExplicitInvocation ? sourceHeader.invocation : seller.invocation;
  const rows = (doc.items || []).map(row => ({ ...row, rateMin: row.rate ?? row.rateMin ?? null, rateMax: row.rateMax ?? null }));
  const sellerLine = [seller.name, sellerScope, seller.phone, seller.gstin && `GSTIN: ${seller.gstin}`].filter(Boolean).join(' | ');
  const addrNorm = text(doc.customerAddress).toLowerCase();
  const docTitleTrim = text(doc.title);
  const titleMatchesLabel = docTitleTrim.toLowerCase() === text(label).toLowerCase();
  const blocks = [];
  if (payment) {
    blocks.push({ type: 'paragraph', text: `${c('Paid')}: ${money(payment.amount)} | ${payment.mode}` },
      { type: 'paragraph', text: `${L.sr}: ${payment.id}` },
      { type: 'paragraph', text: new Date(payment.createdAt || payment.timestamp).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN') });
  } else {
    const matrix = sectionedMatrixForNote(rows, lang, { formatRate: r => r.rateMin == null ? '' : money(r.rateMin), formatAmount: r => r.amount == null ? '' : money(r.amount) });
    blocks.push({ type: 'table', rows: matrix });
    if (doc.discount) blocks.push({ type: 'paragraph', text: `${`${L.subtotal} − ${L.amount}`}: ${money(doc.discount)}` });
    for (const [key, taxLabel] of [['cgst', 'CGST'], ['sgst', 'SGST'], ['igst', 'IGST']]) {
      if (doc[key]) blocks.push({ type: 'paragraph', text: `${taxLabel}: ${money(doc[key])}` });
    }
    if (kind === 'quotation' && doc.taxTotal) blocks.push({ type: 'paragraph', text: `GST: ${money(doc.taxTotal)}` });
  }
  blocks.push({ type: 'heading', role: 'grand_total', text: `${c('Total')}: ${money(summary.total)}` });
  if (kind === 'invoice' || summary.paid > 0) {
    blocks.push(
      { type: 'paragraph', text: `${c('Paid')}: ${money(summary.paid)}` },
      { type: 'heading', text: `${c('Due')}: ${money(summary.balance)}` }
    );
  }
  if (!payment && doc.notes) blocks.push({ type: 'paragraph', text: doc.notes });
  if (!payment) blocks.push(...(localizedSource.docBlocks || []).filter(block => block.type !== 'table'));
  if (seller.upiId && summary.balance > 0) blocks.push({ type: 'paragraph', text: `UPI: ${seller.upiId}` });
  const rawSubtitles = [
    sourceHeader.title,
    sourceHeader.subtitle,
    ...(docTitleTrim && (!addrNorm || docTitleTrim.toLowerCase() !== addrNorm) && !titleMatchesLabel ? [docTitleTrim] : []),
  ];
  const subtitleParts = rawSubtitles.filter((part, idx) => {
    const tPart = text(part);
    if (!tPart) return false;
    const low = tPart.toLowerCase();
    if (addrNorm && low === addrNorm) return false;
    return rawSubtitles.findIndex(other => text(other).toLowerCase() === low) === idx;
  });
  const header = { ...sourceHeader, ...(text(invocation) ? { invocation: text(invocation) } : {}),
    ...(sellerLine ? { sellerLine } : {}),
    title: [label, number].filter(Boolean).join(' '),
    subtitle: subtitleParts.join('\n'),
    date: sourceHeader.date || '',
    customerName: doc.partyName || '', customerPhone: doc.phone || '', customerAddress: doc.customerAddress || '', customerGstin: doc.customerGstin || '' };
  return { header, rows: payment ? [] : rows, docBlocks: blocks, mode: 'word', lang,
    writtenTotal: doc.writtenTotal, documentTotal: summary.total,
    spreadsheetFooter: { grandTotal: summary.total },
    footer: payment ? {} : { grandTotal: summary.total, phone: doc.phone || '' },
    businessSummary: { ...summary, kind, discount: doc.discount || 0, cgst: doc.cgst || 0, sgst: doc.sgst || 0, igst: doc.igst || 0, taxTotal: doc.taxTotal || 0 } };
}

export function businessDocumentPayload(state, ref, { paymentId = '', lang = 'en' } = {}) {
  const doc = findBusinessDocument(state, ref);
  if (!doc) throw new Error('Document not found');
  return buildBusinessPayload(state, doc, ref.kind, { paymentId, lang });
}

export function businessDraftPayload(state, draft, { lang = 'en', titleLabel = '' } = {}) {
  const checked = checkBusinessDraft({ ...draft, reviewed: true });
  const sourceNote = sourceSnapshot(applyBusinessDraftToNote(draft.sourceNote || {}, draft, lang));
  const doc = {
    title: text(draft.title), partyName: text(draft.partyName), phone: text(draft.phone),
    customerAddress: text(draft.customerAddress), customerGstin: text(draft.customerGstin),
    docType: text(draft.docType), notes: String(draft.notes ?? ''),
    items: checked.items, subtotal: checked.subtotal, lineSubtotal: checked.lineSubtotal,
    discount: checked.discount, cgst: checked.cgst || 0, sgst: checked.sgst || 0, igst: checked.igst || 0,
    taxTotal: checked.taxTotal, total: checked.total,
    sellerSnapshot: { ...state.businessProfile },
    header: { ...sourceNote.header }, sourceNote, outputLang: lang,
    writtenTotal: draft.writtenTotal, sourceDocKey: draft.sourceDocKey,
  };
  return buildBusinessPayload(state, doc, draft.kind || 'quotation', { lang, titleLabel });
}

// Built only from wording the app already has: the "Purchases" tab and the "Bill" format.
export const purchaseLabel = (lang = 'en') => `${businessCopy('Purchases', lang)} · ${docFormatLabel('bill', 'invoice', lang)}`;
export const purchaseSupplier = draft => String(draft.supplierName ?? draft.title ?? '');

/** A bill received from a supplier: the supplier is the seller and this business is the buyer. */
export function businessPurchasePayload(state, draft, { lang = 'en' } = {}) {
  const me = state.businessProfile || {}, supplier = text(purchaseSupplier(draft));
  const header = { ...draft.header, invocation: '', title: '', subtitle: '' };
  const supplierState = { ...state, businessProfile: { name: supplier, phone: text(draft.phone), businessCategory: me.businessCategory } };
  return businessDraftPayload(supplierState, {
    ...draft, kind: 'quotation', docType: '', title: '', header,
    partyName: text(me.name), phone: text(me.phone), customerAddress: '', customerGstin: text(me.gstin),
    sourceNote: { ...draft.sourceNote, header: { ...header }, docBlocks: (draft.sourceNote?.docBlocks || []) },
  }, { lang, titleLabel: [purchaseLabel(lang), text(draft.billNo)].filter(Boolean).join(' ') });
}

/** What a saved bill needs to be exported exactly as it was reviewed. */
export const purchaseSnapshot = draft => ({
  supplierName: purchaseSupplier(draft), phone: draft.phone || '', header: { ...draft.header },
  rows: draft.rows.map(({ cropUrl, ...row }) => row), sourceNote: sourceSnapshot(draft.sourceNote),
  discount: draft.discount ?? '', gstRate: draft.gstRate ?? '', taxType: draft.taxType || 'none',
  notes: draft.notes || '', writtenTotal: draft.writtenTotal ?? '', totalConfirmed: Boolean(draft.totalConfirmed),
});

export function savedPurchasePayload(state, bill, { lang = 'en' } = {}) {
  // Bills saved without a snapshot (dashboard form) are rebuilt from their stock lines.
  const saved = bill.snapshot || {
    supplierName: bill.supplierName, phone: bill.phone, header: {}, sourceNote: { header: {}, rows: [] },
    rows: (bill.items || []).map((row, i) => ({ id: `line-${i + 1}`, item: row.name, unit: row.unit, qty: row.qty,
      rate: row.rate, amount: row.amount, pricingMode: 'fixed' })),
  };
  return businessPurchasePayload(state, { ...saved, billNo: bill.billNo }, { lang });
}
