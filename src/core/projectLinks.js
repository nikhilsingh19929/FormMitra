/**
 * Additive helpers for BizMitra projects and purchase bills.
 * Nothing in bizmitraStore.js / businessDocuments.js is changed; these only build on their exports.
 */
import { ensurePartyByName, roundMoney } from './bizmitraStore.js';
import { createBusinessDraft, businessId, findBusinessDocument } from './businessDocuments.js';

const text = value => String(value ?? '').trim();
const makeProjectId = () => `prj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** A project that does not start from a quotation. quotedTotal stays 0 until something sets it. */
export function createProjectWithoutQuotation(state, { name = '', partyName = '', phone = '' } = {}) {
  const cleanName = text(name).slice(0, 140);
  if (!cleanName) return { state, project: null };
  let next = state;
  let party = null;
  if (text(partyName)) {
    const ensured = ensurePartyByName(state, text(partyName), phone, 'customer');
    next = ensured.state;
    party = ensured.party;
  }
  const now = Date.now();
  const project = {
    id: makeProjectId(),
    name: cleanName,
    partyId: party?.id || '',
    partyName: party?.name || text(partyName),
    quotationId: '',
    quotedTotal: 0,
    status: 'active',
    expenses: [],
    advances: [],
    createdAt: now,
    updatedAt: now,
  };
  return { state: { ...next, projects: [project, ...(next.projects || [])] }, project };
}

/**
 * Attach an existing quotation or invoice to an existing project.
 * ref is { kind: 'quotation' | 'invoice', id }. A linked quotation/invoice pair is kept in step.
 * The project's quotedTotal is deliberately NOT changed here.
 */
export function linkDocumentToProject(state, ref, projectId) {
  const project = (state.projects || []).find(p => p.id === projectId && !p.deletedAt);
  const document = findBusinessDocument(state, ref);
  if (!project || !document) return state;
  const now = Date.now();
  const quoteId = ref.kind === 'invoice' ? document.quotationId : document.id;
  const invoiceIds = new Set((state.invoices || [])
    .filter(inv => !inv.deletedAt && (inv.id === (ref.kind === 'invoice' ? document.id : document.invoiceId) || (quoteId && inv.quotationId === quoteId)))
    .map(inv => inv.id));
  const quote = quoteId ? (state.quotations || []).find(q => q.id === quoteId && !q.deletedAt) : null;
  return {
    ...state,
    quotations: (state.quotations || []).map(q => q.id === quoteId ? { ...q, projectId, updatedAt: now } : q),
    invoices: (state.invoices || []).map(inv => invoiceIds.has(inv.id) ? { ...inv, projectId, updatedAt: now } : inv),
    projects: state.projects.map(p => p.id !== projectId ? p : {
      ...p,
      ...(!p.quotationId && quote ? { quotationId: quote.id } : {}),
      ...(!p.partyId && (document.partyId || quote?.partyId) ? { partyId: document.partyId || quote.partyId, partyName: document.partyName || quote.partyName || p.partyName } : {}),
      updatedAt: now,
    }),
  };
}

/** An empty, editable purchase bill for when nothing could be read (plain paper, failed scan). */
export function blankPurchaseDraft(profile = {}) {
  return {
    ...createBusinessDraft({ sourceDocKey: `manual-${businessId()}` }, profile, 'quotation'),
    purchase: true, supplierName: '', billNo: '',
    rows: [{ id: businessId(), item: '', measure: '', unit: '', qty: '', rate: '', amount: '', pricingMode: 'quantity' }],
  };
}

/** Re-open a saved purchase bill as an editable draft. Saving it replaces the old bill (see editsBillId). */
export function purchaseDraftFromBill(state, bill) {
  const snap = bill.snapshot;
  const rows = snap?.rows?.length
    ? snap.rows.map((row, i) => ({ ...row, id: row.id || `line-${i + 1}` }))
    : (bill.items || []).map((row, i) => ({
      id: `line-${i + 1}`, sourceRowId: `line-${i + 1}`, sr: i + 1, item: String(row.name ?? ''), measure: '', section: '',
      unit: text(row.unit), qty: row.qty ?? '', rate: row.rate ?? '', rateMax: '', amount: row.amount ?? '',
      pricingMode: 'fixed', page: 1, cropUrl: '',
    }));
  const base = createBusinessDraft({ sourceDocKey: bill.sourceDocKey, header: snap?.header || {}, sourceNote: snap?.sourceNote, rows: [] }, state.businessProfile, 'quotation');
  // The payment mode lives on the ledger entry that was written when the bill was saved.
  const payment = (state.khataEvents || []).find(ev => ev.refType === 'purchase_payment' && ev.refId === bill.id && ev.kind === 'payment_out');
  return {
    ...base, rows, purchase: true, editsBillId: bill.id,
    supplierName: snap?.supplierName ?? bill.supplierName, billNo: bill.billNo, phone: snap?.phone ?? bill.phone ?? '',
    paidNow: Boolean(bill.paid), paidMode: payment?.mode || 'cash',
    discount: snap?.discount ?? '', gstRate: snap?.gstRate ?? '', taxType: snap?.taxType || 'none', notes: snap?.notes || '',
    writtenTotal: snap?.writtenTotal ?? '', totalConfirmed: Boolean(snap?.totalConfirmed),
  };
}

/** Counts a saved purchase bill as a project expense, once. */
export function hasBillExpense(project, billId) {
  return Boolean(project && (project.expenses || []).some(e => !e.deletedAt && e.purchaseBillId === billId));
}

/** Ties an expense that was logged before its bill was saved to that bill, so deleting the bill removes it too. */
export function linkLoggedExpensesToBill(state, sourceDocKey, billId) {
  if (!sourceDocKey || !billId) return state;
  const matches = e => !e.deletedAt && e.sourceDocKey === sourceDocKey && !e.purchaseBillId;
  if (!(state.projects || []).some(p => (p.expenses || []).some(matches))) return state;
  return {
    ...state,
    projects: state.projects.map(p => !(p.expenses || []).some(matches) ? p
      : { ...p, expenses: p.expenses.map(e => matches(e) ? { ...e, purchaseBillId: billId } : e) }),
  };
}

export { roundMoney };
