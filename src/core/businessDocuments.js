import { LABELS } from '../utils/noteMeta.js';
import { businessCopy } from './businessCopy.js';
import { docFormatLabel, docFormatOptions } from './businessTypes.js';
import { createQuotationFromNote, createInvoiceFromQuotation, recordInvoicePayment, addKhataEvent, computeInvoiceTax, roundMoney } from './bizmitraStore.js';

const text = value => String(value ?? '').trim();
export function businessNumber(value) {
  if (value == null || text(value) === '') return null;
  const clean = text(value).replace(/[०-९]/g, c => String(c.charCodeAt(0) - 0x0966)).replace(/[₹,\s]/g, '');
  return clean && Number.isFinite(Number(clean)) ? Number(clean) : null;
}
export const businessId = () => `bd-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
const error = (code, row = null, field = '') => ({ code, row, field });

export function createBusinessDraft(scan = {}, profile = {}, kind = 'quotation') {
  return {
    id: businessId(), kind, sourceDocKey: text(scan.sourceDocKey),
    title: text(scan.title) || text(profile.workType), partyName: '', phone: '', customerAddress: '', customerGstin: '',
    notes: text(profile.terms), discount: '', gstRate: '', taxType: 'none',
    writtenTotal: scan.writtenTotal ?? '', totalConfirmed: false, reviewed: false,
    rows: (scan.rows || []).map((row, index) => ({
      id: `line-${index + 1}`, item: text(row.item || row.description), measure: text(row.measure),
      section: text(row.section), unit: text(row.unit), qty: row.qty ?? '',
      rate: row.rateMin ?? row.rate ?? '', rateMax: row.rateMax ?? '', amount: row.amount ?? '',
      pricingMode: businessNumber(row.qty) == null && businessNumber(row.amount) != null ? 'fixed' : 'quantity',
      page: row.page || row.pageNum || 1, cropUrl: row.cropUrl || '',
    })),
  };
}

export function checkBusinessDraft(draft) {
  const errors = [], items = [];
  if (!draft.rows?.length) errors.push(error('rows'));
  for (const [index, row] of (draft.rows || []).entries()) {
    const qty = businessNumber(row.qty), rate = businessNumber(row.rate), amount = businessNumber(row.amount);
    if (!text(row.item)) errors.push(error('item', index, 'item'));
    let calculated = null;
    if (row.pricingMode === 'fixed') {
      if (amount == null || amount < 0) errors.push(error('amount', index, 'amount'));
      else calculated = roundMoney(amount);
    } else {
      if (qty == null || qty < 0) errors.push(error('quantity', index, 'qty'));
      if (rate == null || rate < 0) errors.push(error('rate', index, 'rate'));
      const upper = businessNumber(row.rateMax);
      if (upper != null && upper !== rate) errors.push(error('rate_range', index, 'rate'));
      if (qty != null && rate != null && qty >= 0 && rate >= 0) {
        calculated = roundMoney(qty * rate);
        if (amount != null && Math.abs(calculated - amount) > 0.01) errors.push(error('row_mismatch', index, 'amount'));
      }
    }
    items.push({ id: row.id || `line-${index + 1}`, item: text(row.item), section: text(row.section),
      measure: text(row.measure), unit: text(row.unit), pricingMode: row.pricingMode,
      qty: row.pricingMode === 'fixed' ? 1 : qty,
      rate: row.pricingMode === 'fixed' ? calculated : rate, amount: calculated });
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
  const payload = { ...draft, rows: draft.rows.map(({ cropUrl, ...row }) => row) };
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
  if (existing) {
    if (draft.kind === 'invoice') return convertBusinessQuotation(state, id);
    return { state, document: existing, errors: [] };
  }
  const created = createQuotationFromNote(state, {
    title: text(draft.title) || text(state.businessProfile.workType), partyName: text(draft.partyName), phone: text(draft.phone),
    rows: checked.items, sourceDocKey: draft.sourceDocKey, gstRate: checked.gstRate, taxType: checked.taxType,
  });
  const quote = { ...created.quotation, id, items: checked.items, subtotal: checked.subtotal,
    lineSubtotal: checked.lineSubtotal, discount: checked.discount, total: checked.total, taxTotal: checked.taxTotal,
    sellerSnapshot: { ...state.businessProfile }, notes: text(draft.notes),
    customerAddress: text(draft.customerAddress), customerGstin: text(draft.customerGstin),
    workflow: 'simple', directInvoice: draft.kind === 'invoice',
    ...(draft.docType ? { docType: text(draft.docType) } : {}) };
  const next = { ...created.state,
    quotations: created.state.quotations.map(row => row.id === created.quotation.id ? quote : row),
    businessDrafts: (state.businessDrafts || []).filter(row => row.id !== draft.id) };
  return draft.kind === 'invoice' ? convertBusinessQuotation(next, id) : { state: next, document: quote, errors: [] };
}

export function convertBusinessQuotation(state, quotationId) {
  const quote = state.quotations.find(row => row.id === quotationId);
  if (!quote) return { state, document: null, errors: [error('document')] };
  const existing = state.invoices.find(row => row.quotationId === quotationId);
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
    ...(quote.directInvoice && quote.docType ? { docType: quote.docType } : {}) };
  return { state: { ...created.state, invoices: created.state.invoices.map(row => row.id === document.id ? document : row) }, document, errors: [] };
}

export function findBusinessDocument(state, ref) {
  return (ref?.kind === 'invoice' ? state.invoices : state.quotations).find(row => row.id === ref?.id) || null;
}

export function getBusinessPayments(state, ref) {
  const document = findBusinessDocument(state, ref);
  if (!document) return [];
  const quoteId = ref.kind === 'invoice' ? document.quotationId : document.id;
  const quote = state.quotations.find(row => row.id === quoteId);
  const voided = new Set(state.khataEvents.filter(row => row.kind === 'void').map(row => row.voidOfId));
  const payments = new Map();
  for (const row of state.businessPayments || []) {
    if (!voided.has(row.id) && (row.documentId === document.id || row.quotationId === quoteId)) payments.set(row.id, row);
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
  if (ref.kind === 'quotation' && state.invoices.some(row => row.quotationId === document.id)) return { state, document, errors: [error('use_invoice')] };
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

export function businessDocumentPayload(state, ref, { paymentId = '', lang = 'en' } = {}) {
  const doc = findBusinessDocument(state, ref);
  if (!doc) throw new Error('Document not found');
  const c = key => businessCopy(key, lang), L = LABELS[lang] || LABELS.en;
  const seller = doc.sellerSnapshot || state.businessProfile;
  const summary = businessDocumentSummary(state, ref), payments = getBusinessPayments(state, ref);
  const payment = paymentId ? payments.find(row => row.id === paymentId) : null;
  if (paymentId && !payment) throw new Error('Payment not found');
  const money = value => `INR ${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const number = ref.kind === 'invoice' ? doc.invoiceNo : doc.quoteNo;
  const documentLabel = docFormatLabel(doc.docType, ref.kind, lang)
    || docFormatOptions(ref.kind, seller.businessCategory, lang)[0].label;
  const label = payment ? c('Payment Received') : documentLabel;
  const blocks = [
    { type: 'paragraph', text: [seller.name, seller.workType, seller.phone, seller.gstin && `GSTIN: ${seller.gstin}`].filter(Boolean).join(' | ') },
    { type: 'paragraph', text: `${c('Customer name')}: ${doc.partyName || c('Customer name')} ${doc.phone || ''}` },
    { type: 'paragraph', text: [doc.customerAddress, doc.customerGstin && `GSTIN: ${doc.customerGstin}`].filter(Boolean).join(' | ') },
    { type: 'heading', text: doc.title || '' },
  ];
  if (payment) {
    blocks.push({ type: 'paragraph', text: `${c('Paid')}: ${money(payment.amount)} | ${payment.mode}` },
      { type: 'paragraph', text: `${L.sr}: ${payment.id}` },
      { type: 'paragraph', text: new Date(payment.createdAt || payment.timestamp).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN') });
  } else {
    blocks.push({ type: 'table', rows: [[L.sr, L.item, L.qty, L.unit, L.rate, L.amount],
      ...doc.items.map((row,index) => [String(index+1), [row.item, row.measure].filter(Boolean).join(' — '), row.pricingMode === 'fixed' ? '' : String(row.qty ?? ''), row.unit || '', row.pricingMode === 'fixed' ? '' : money(row.rate), money(row.amount)])] });
    if (doc.discount) blocks.push({ type: 'paragraph', text: `${`${L.subtotal} − ${L.amount}`}: ${money(doc.discount)}` });
    for (const [key, label] of [['cgst', 'CGST'], ['sgst', 'SGST'], ['igst', 'IGST']]) {
      if (doc[key]) blocks.push({ type: 'paragraph', text: `${label}: ${money(doc[key])}` });
    }
    if (ref.kind === 'quotation' && doc.taxTotal) blocks.push({ type: 'paragraph', text: `${'GST'}: ${money(doc.taxTotal)}` });
  }
  blocks.push({ type: 'heading', text: `${c('Total')}: ${money(summary.total)}` },
    { type: 'paragraph', text: `${c('Paid')}: ${money(summary.paid)}` },
    { type: 'heading', text: `${c('Due')}: ${money(summary.balance)}` });
  if (!payment && doc.notes) blocks.push({ type: 'paragraph', text: doc.notes });
  if (seller.upiId && summary.balance > 0) blocks.push({ type: 'paragraph', text: `UPI: ${seller.upiId}` });
  return { header: { ...(text(seller.invocation) ? { invocation: text(seller.invocation) } : {}),
    title: `${label} ${number}`, date: new Date(doc.createdAt).toLocaleDateString('en-IN') },
  docBlocks: blocks, footer: {}, mode: 'word', lang };
}
