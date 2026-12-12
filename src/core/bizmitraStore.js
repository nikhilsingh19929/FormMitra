/**
 * Isolated BizMitra local-first data model and append-only accounting helpers.
 * Strictly separated from FormMitra applicant/identity stores (`FormMitraScanDB` / `fm_operator_ledger_v1`).
 */

export const BIZMITRA_STORAGE_KEY = 'fm_bizmitra_v1';

export function createEmptyBizState() {
  return {
    version: 1,
    businessProfile: {
      businessType: '',
      businessCategory: '',
      workType: '',
      terms: '',
      invocation: '',
      name: '',
      phone: '',
      upiId: '',
      gstin: '',
      invoicePrefix: 'INV',
      quotePrefix: 'QT',
    },
    businessDrafts: [],
    businessPayments: [],
    parties: [],
    items: [],
    quotations: [],
    projects: [],
    invoices: [],
    purchaseBills: [],
    khataEvents: [],
    stockMovements: [],
    nextQuoteSeq: 1,
    nextInvoiceSeq: 1,
    nextPurchaseSeq: 1,
  };
}

function safeStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

const BIZ_COLLECTIONS = ['businessDrafts', 'businessPayments', 'parties', 'items', 'quotations', 'projects', 'invoices', 'purchaseBills', 'khataEvents', 'stockMovements'];
const RECOVERY_STORAGE_KEY = `${BIZMITRA_STORAGE_KEY}:recovery`;
const NUMERIC_FIELDS = ['qty', 'rate', 'amount', 'purchaseRate', 'sellingRate', 'stockQty', 'lowStockThreshold', 'gstRate', 'subtotal', 'taxTotal', 'total', 'paidAmount', 'quotedTotal', 'invoicePaymentsTotal', 'cgst', 'sgst', 'igst', 'deltaQty', 'unitRate', 'timestamp', 'createdAt', 'updatedAt'];
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identity = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const unitIdentity = value => ({ pc: 'pcs', piece: 'pcs', pieces: 'pcs', bags: 'bag', kgs: 'kg' })[identity(value)] || identity(value);

// Validate restores before merging so malformed data cannot replace a good account.
function normalizeBizState(raw) {
  const invalid = () => { throw new Error('Invalid BizMitra backup payload.'); };
  if (!isRecord(raw) || (raw.version != null && raw.version !== 1) || !BIZ_COLLECTIONS.some(key => Object.hasOwn(raw, key))) invalid();
  const records = (rows, requireId = true) => {
    if (!Array.isArray(rows)) invalid();
    const seen = new Set();
    return rows.map(row => {
      if (!isRecord(row)) invalid();
      if (requireId && (typeof row.id !== 'string' || !row.id || ['__proto__', 'constructor', 'prototype'].includes(row.id) || seen.has(row.id))) invalid();
      if (row.id) seen.add(row.id);
      const next = { ...row };
      for (const key of NUMERIC_FIELDS) {
        if (next[key] == null) continue;
        if (!['number', 'string'].includes(typeof next[key]) || String(next[key]).trim() === '' || !Number.isFinite(Number(next[key]))) invalid();
        next[key] = Number(next[key]);
      }
      for (const key of ['items', 'expenses', 'advances']) {
        if (Object.hasOwn(next, key)) next[key] = records(next[key], key !== 'items');
      }
      return next;
    });
  };
  const empty = createEmptyBizState();
  const result = { ...empty, ...raw };
  if (raw.businessProfile != null && !isRecord(raw.businessProfile)) invalid();
  for (const key of Object.keys(empty.businessProfile)) {
    if (raw.businessProfile?.[key] != null && typeof raw.businessProfile[key] !== 'string') invalid();
  }
  result.businessProfile = { ...empty.businessProfile, ...raw.businessProfile };
  for (const key of BIZ_COLLECTIONS) result[key] = Object.hasOwn(raw, key) ? records(raw[key]) : [];
  for (const draft of result.businessDrafts) {
    if (!isRecord(draft.payload) || !Array.isArray(draft.payload.rows) || !draft.payload.rows.every(isRecord)
      || !['quotation', 'invoice'].includes(draft.payload.kind)) invalid();
  }
  for (const key of ['nextQuoteSeq', 'nextInvoiceSeq', 'nextPurchaseSeq']) {
    if (raw[key] != null && (!Number.isSafeInteger(Number(raw[key])) || Number(raw[key]) < 1)) invalid();
    result[key] = Number(raw[key] || 1);
  }
  return updateProjectCollections(result);
}

export function loadBizState(storage = safeStorage()) {
  if (storage) {
    for (const key of [BIZMITRA_STORAGE_KEY, RECOVERY_STORAGE_KEY]) {
      try {
        const raw = storage.getItem(key);
        if (raw) return normalizeBizState(JSON.parse(raw));
      } catch { /* Try the previous valid snapshot without overwriting either copy. */ }
    }
  }
  return createEmptyBizState();
}

export function saveBizState(state, storage = safeStorage()) {
  if (!storage || !state) return false;
  try {
    const serialized = JSON.stringify(normalizeBizState(state));
    const previous = storage.getItem(BIZMITRA_STORAGE_KEY);
    let validPrimary = false;
    if (previous !== serialized) {
      try {
        if (previous) {
          normalizeBizState(JSON.parse(previous));
          validPrimary = true;
          storage.setItem(RECOVERY_STORAGE_KEY, previous);
        } else {
          storage.setItem(RECOVERY_STORAGE_KEY, serialized);
        }
      } catch { /* A recovery write must not block a possible primary save. */ }
      try {
        storage.setItem(BIZMITRA_STORAGE_KEY, serialized);
      } catch (error) {
        const quotaExceeded = error?.name === 'QuotaExceededError' || error?.message === 'QuotaExceededError';
        if (!validPrimary || !quotaExceeded) throw error;
        // The existing primary remains valid if the optional recovery copy filled storage.
        storage.removeItem?.(RECOVERY_STORAGE_KEY);
        storage.setItem(BIZMITRA_STORAGE_KEY, serialized);
      }
    }
    return true;
  } catch {
    return false;
  }
}

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const cleanNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function roundMoney(v) {
  return Math.round((cleanNum(v) + Number.EPSILON) * 100) / 100;
}

export function addOrUpdateParty(state, { id = '', name = '', phone = '', kind = 'customer', address = '', gstin = '' } = {}) {
  const cleanName = String(name || '').trim().slice(0, 120);
  if (!cleanName) return state;
  const cleanPhone = String(phone || '').replace(/[^\d+]/g, '').slice(0, 15);
  const partyKind = ['customer', 'vendor', 'both'].includes(kind) ? kind : 'customer';
  const existingIdx = id ? state.parties.findIndex((p) => p.id === id) : -1;
  const now = Date.now();
  if (existingIdx >= 0) {
    const updated = {
      ...state.parties[existingIdx],
      name: cleanName,
      phone: cleanPhone,
      kind: partyKind,
      address: String(address || '').trim().slice(0, 200),
      gstin: String(gstin || '').trim().toUpperCase().slice(0, 20),
      updatedAt: now,
    };
    const parties = state.parties.map((p, i) => (i === existingIdx ? updated : p));
    return { ...state, parties };
  }
  const party = {
    id: makeId('pty'),
    name: cleanName,
    phone: cleanPhone,
    kind: partyKind,
    address: String(address || '').trim().slice(0, 200),
    gstin: String(gstin || '').trim().toUpperCase().slice(0, 20),
    createdAt: now,
    updatedAt: now,
  };
  return { ...state, parties: [party, ...state.parties] };
}

export function ensurePartyByName(state, name, phone = '', kind = 'customer') {
  const cleanName = String(name || '').trim();
  if (!cleanName) return { state, party: null };
  const cleanPhone = String(phone || '').replace(/[^\d+]/g, '').slice(0, 15);
  const candidates = (state.parties || []).filter(p => !p.deletedAt && identity(p.name) === identity(cleanName) && (!cleanPhone || !p.phone || p.phone === cleanPhone));
  const hit = candidates.length === 1 ? candidates[0] : null;
  if (hit) {
    const nextKind = hit.kind === kind ? hit.kind : 'both';
    if (hit.kind === nextKind && (hit.phone || !cleanPhone)) return { state, party: hit };
    const nextState = addOrUpdateParty(state, { ...hit, kind: nextKind, phone: hit.phone || cleanPhone });
    return { state: nextState, party: nextState.parties.find(p => p.id === hit.id) };
  }
  const nextState = addOrUpdateParty(state, { name: cleanName, phone, kind });
  return { state: nextState, party: nextState.parties[0] };
}

export function normalizeQuoteItems(rows = []) {
  return (rows || [])
    .map((r, idx) => {
      const qty = r.qty != null && r.qty !== '' && Number.isFinite(Number(r.qty)) ? cleanNum(r.qty) : null;
      const rateRaw = r.rateMin != null && r.rateMin !== '' ? r.rateMin : r.rate;
      const rate = rateRaw != null && rateRaw !== '' && Number.isFinite(Number(rateRaw)) ? cleanNum(rateRaw) : null;
      const rawAmt = r.amount != null && r.amount !== '' && Number.isFinite(Number(r.amount)) ? cleanNum(r.amount) : null;
      const computedAmt = rawAmt != null
        ? rawAmt
        : qty != null && rate != null
          ? roundMoney(qty * rate)
          : rate != null && rate > 0
            ? rate
            : null;
      return {
        id: r.id || `qi-${idx + 1}`,
        ...(r.itemId ? { itemId: String(r.itemId) } : {}),
        ...(r.sku ? { sku: String(r.sku) } : {}),
        ...(r.barcode ? { barcode: String(r.barcode) } : {}),
        ...(r.pricingMode ? { pricingMode: String(r.pricingMode) } : {}),
        section: String(r.section || '').trim(),
        item: String(r.item || r.description || '').trim(),
        measure: String(r.measure || '').trim(),
        unit: String(r.unit || '').trim(),
        qty,
        rate: rate != null ? roundMoney(rate) : null,
        amount: computedAmt != null ? roundMoney(computedAmt) : null,
      };
    })
    .filter((r) => r.item || (r.amount != null && r.amount > 0));
}

export function computeInvoiceTax({ subtotal = 0, gstRate = 0, taxType = 'none' } = {}) {
  const base = Math.max(0, roundMoney(subtotal));
  const rate = Math.max(0, Math.min(28, cleanNum(gstRate)));
  if (!rate || taxType === 'none') {
    return { subtotal: base, cgst: 0, sgst: 0, igst: 0, taxTotal: 0, total: base };
  }
  const taxTotal = roundMoney((base * rate) / 100);
  if (taxType === 'igst') {
    return { subtotal: base, cgst: 0, sgst: 0, igst: taxTotal, taxTotal, total: roundMoney(base + taxTotal) };
  }
  const half = roundMoney(taxTotal / 2);
  const otherHalf = roundMoney(taxTotal - half);
  return { subtotal: base, cgst: half, sgst: otherHalf, igst: 0, taxTotal, total: roundMoney(base + taxTotal) };
}

export function createQuotationFromNote(state, { title = '', partyName = '', phone = '', rows = [], gstRate = 0, taxType = 'none', sourceDocKey = '' } = {}) {
  const items = normalizeQuoteItems(rows);
  const subtotal = roundMoney(items.reduce((sum, it) => sum + cleanNum(it.amount), 0));
  const tax = computeInvoiceTax({ subtotal, gstRate, taxType });
  let nextState = state;
  let party = null;
  if (partyName.trim()) {
    const ensured = ensurePartyByName(state, partyName, phone, 'customer');
    nextState = ensured.state;
    party = ensured.party;
  }
  const prefix = nextState.businessProfile?.quotePrefix || 'QT';
  const seq = nextDocumentSequence(nextState.quotations, 'quoteNo', prefix, nextState.nextQuoteSeq);
  const quoteNo = `${prefix}-${String(seq).padStart(4, '0')}`;
  const now = Date.now();
  const quotation = {
    id: makeId('qt'),
    quoteNo,
    title: String(title || party?.name || 'Work Quotation').trim().slice(0, 140),
    partyId: party?.id || '',
    partyName: party?.name || String(partyName || '').trim(),
    phone: String(phone || party?.phone || '').trim(),
    items,
    subtotal: tax.subtotal,
    gstRate: cleanNum(gstRate),
    taxType,
    taxTotal: tax.taxTotal,
    total: tax.total,
    status: 'draft',
    projectId: '',
    invoiceId: '',
    sourceDocKey: String(sourceDocKey || ''),
    createdAt: now,
    updatedAt: now,
  };
  return {
    state: {
      ...nextState,
      quotations: [quotation, ...nextState.quotations],
      nextQuoteSeq: seq + 1,
    },
    quotation,
  };
}

export function deleteProject(state, projectId) {
  const project = (state.projects || []).find(p => p.id === projectId && !p.deletedAt);
  if (!project) return { state, deleted: false };
  const deletedAt = Date.now();
  return {
    deleted: true,
    state: {
      ...state,
      projects: state.projects.map(p => p.id === projectId ? { ...p, deletedAt, updatedAt: deletedAt } : p),
      quotations: state.quotations.map(q => q.projectId === projectId ? { ...q, projectId: '', updatedAt: deletedAt } : q),
      invoices: state.invoices.map(inv => inv.projectId === projectId ? { ...inv, projectId: '', updatedAt: deletedAt } : inv),
    },
  };
}
export function deleteParty(state, partyId, { protectLinked = true } = {}) {
  const party = (state.parties || []).find(p => p.id === partyId && !p.deletedAt);
  if (!party) return { state, deleted: false, reason: 'missing' };
  const voidedIds = new Set((state.khataEvents || []).filter(e => e.kind === 'void' && e.voidOfId).map(e => e.voidOfId));
  const hasEvents = (state.khataEvents || []).some(e => e.partyId === partyId && e.kind !== 'void' && !voidedIds.has(e.id));
  const hasDocs = (state.quotations || []).some(q => !q.deletedAt && q.partyId === partyId)
    || (state.invoices || []).some(inv => !inv.deletedAt && inv.partyId === partyId)
    || (state.projects || []).some(pr => !pr.deletedAt && pr.partyId === partyId)
    || (state.purchaseBills || []).some(pb => !pb.deletedAt && pb.supplierId === partyId);
  if (protectLinked && (hasEvents || hasDocs)) return { state, deleted: false, reason: 'linked' };
  const deletedAt = Date.now();
  return {
    deleted: true,
    state: {
      ...state,
      parties: state.parties.map(p => p.id === partyId ? { ...p, deletedAt, updatedAt: deletedAt } : p),
    },
  };
}

export function deleteProjectExpense(state, projectId, expenseId) {
  const deletedAt = Date.now();
  return {
    ...state,
    projects: (state.projects || []).map(p => p.id !== projectId ? p : {
      ...p,
      expenses: (p.expenses || []).map(e => e.id === expenseId ? { ...e, deletedAt, updatedAt: deletedAt } : e),
      updatedAt: deletedAt,
    }),
  };
}

export function revertProjectAdvance(state, projectId, advanceId) {
  const proj = (state.projects || []).find(p => p.id === projectId && !p.deletedAt);
  const adv = proj?.advances?.find(a => a.id === advanceId && !a.deletedAt);
  if (!proj || !adv) return state;
  const deletedAt = Date.now();
  let nextState = {
    ...state,
    projects: state.projects.map(p => p.id !== projectId ? p : {
      ...p,
      advances: (p.advances || []).map(a => a.id === advanceId ? { ...a, deletedAt, updatedAt: deletedAt } : a),
      updatedAt: deletedAt,
    }),
  };
  const voidedIds = new Set((nextState.khataEvents || []).filter(e => e.kind === 'void' && e.voidOfId).map(e => e.voidOfId));
  const targetEvent = (adv.khataEventId && (nextState.khataEvents || []).find(e => e.id === adv.khataEventId))
    || (nextState.khataEvents || []).find(e => e.kind === 'payment_in' && e.refType === 'project_advance' && e.refId === projectId && !voidedIds.has(e.id) && roundMoney(e.amount) === roundMoney(adv.amount));
  if (targetEvent) {
    nextState = voidKhataEvent(nextState, targetEvent.id, `Reverted advance: ${proj.name}`);
  }
  nextState.invoices = (nextState.invoices || []).map(invoice => {
    if (invoice.deletedAt || invoice.projectId !== proj.id) return invoice;
    const paidAmount = roundMoney(Math.min(invoice.total, Math.max(0, invoiceCollections(nextState, invoice))));
    return { ...invoice, paidAmount, status: paidAmount >= invoice.total ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid', updatedAt: deletedAt };
  });
  return updateProjectCollections(nextState);
}

export function deleteInventoryItem(state, itemId) {
  const item = (state.items || []).find(it => it.id === itemId && !it.deletedAt);
  if (!item) return state;
  const deletedAt = Date.now();
  return {
    ...state,
    items: state.items.map(it => it.id === itemId ? { ...it, deletedAt, updatedAt: deletedAt } : it),
  };
}

export function deletePurchaseBill(state, billId) {
  const bill = (state.purchaseBills || []).find(pb => pb.id === billId && !pb.deletedAt);
  if (!bill) return state;
  const deletedAt = Date.now();
  let nextState = {
    ...state,
    purchaseBills: state.purchaseBills.map(pb => pb.id === billId ? { ...pb, deletedAt, updatedAt: deletedAt } : pb),
    projects: (state.projects || []).map(p => !(p.expenses || []).some(e => e.purchaseBillId === billId) ? p : {
      ...p, updatedAt: deletedAt,
      expenses: p.expenses.map(e => e.purchaseBillId === billId ? { ...e, deletedAt, updatedAt: deletedAt } : e),
    }),
  };
  for (const line of bill.items || []) {
    if (line.itemId && cleanNum(line.qty) > 0) {
      nextState = recordStockMovement(nextState, {
        itemId: line.itemId,
        kind: 'return_out',
        deltaQty: cleanNum(line.qty),
        unitRate: cleanNum(line.rate),
        refType: 'purchase_bill_void',
        refId: bill.id,
        note: `Deleted ${bill.billNo}`,
        timestamp: deletedAt,
      });
    }
  }
  for (const ev of state.khataEvents || []) {
    if ((ev.refType === 'purchase_bill' || ev.refType === 'purchase_payment') && ev.refId === bill.id) {
      nextState = voidKhataEvent(nextState, ev.id, `Deleted ${bill.billNo}`);
    }
  }
  return nextState;
}

export function convertQuotationToProject(state, quotationId) {
  const qt = state.quotations.find((q) => q.id === quotationId);
  if (!qt || qt.deletedAt) return { state, project: null };
  if (qt.projectId) {
    const existing = state.projects.find((p) => p.id === qt.projectId && !p.deletedAt);
    if (existing) return { state, project: existing };
  }
  const now = Date.now();
  const project = {
    id: makeId('prj'),
    name: qt.title || `${qt.partyName || 'Project'} (${qt.quoteNo})`,
    partyId: qt.partyId || '',
    partyName: qt.partyName || '',
    quotationId: qt.id,
    quotedTotal: roundMoney(qt.total),
    status: 'active',
    expenses: [],
    advances: [],
    createdAt: now,
    updatedAt: now,
  };
  const quotations = state.quotations.map((q) =>
    q.id === qt.id ? { ...q, status: 'converted', projectId: project.id, updatedAt: now } : q
  );
  return {
    state: {
      ...state,
      quotations,
      projects: [project, ...state.projects],
    },
    project,
  };
}

export function addProjectExpense(state, projectId, { category = 'material', description = '', qty = 1, unit = '', amount = 0, paid = true, note = '', timestamp = Date.now(), sourceDocKey = '', purchaseBillId = '' } = {}) {
  const cleanDesc = String(description || '').trim().slice(0, 140);
  const amt = Math.max(0, roundMoney(amount));
  if (!cleanDesc && amt <= 0) return state;
  const cat = ['material', 'labour', 'transport', 'vendor', 'other'].includes(category) ? category : 'other';
  const entry = {
    id: makeId('exp'),
    category: cat,
    description: cleanDesc || cat,
    qty: cleanNum(qty) || 1,
    unit: String(unit || '').trim(),
    amount: amt,
    paid: Boolean(paid),
    note: String(note || '').trim().slice(0, 120),
    timestamp,
    ...(sourceDocKey ? { sourceDocKey } : {}),
    ...(purchaseBillId ? { purchaseBillId } : {}),
  };
  const projects = state.projects.map((p) =>
    p.id === projectId
      ? { ...p, expenses: [entry, ...(p.expenses || [])], updatedAt: Date.now() }
      : p
  );
  return { ...state, projects };
}

export function addProjectAdvance(state, projectId, { amount = 0, mode = 'cash', note = '', timestamp = Date.now(), sourceDocKey = '' } = {}) {
  const amt = Math.max(0, roundMoney(amount));
  if (amt <= 0) return state;
  const proj = state.projects.find((p) => p.id === projectId);
  if (!proj) return state;
  const advId = makeId('adv');
  const khataEventId = proj.partyId ? makeId('kh') : '';
  const adv = {
    id: advId,
    amount: amt,
    mode: ['cash', 'upi', 'bank'].includes(mode) ? mode : 'cash',
    note: String(note || '').trim().slice(0, 120),
    ...(khataEventId ? { khataEventId } : {}),
    ...(sourceDocKey ? { sourceDocKey } : {}),
    timestamp,
  };
  let nextState = {
    ...state,
    projects: state.projects.map((p) =>
      p.id === projectId ? { ...p, advances: [adv, ...(p.advances || [])], updatedAt: Date.now() } : p
    ),
  };
  if (proj.partyId) {
    nextState = addKhataEvent(nextState, {
      partyId: proj.partyId,
      kind: 'payment_in',
      amount: amt,
      mode: adv.mode,
      refType: 'project_advance',
      refId: proj.id,
      note: `Project advance: ${proj.name}`,
    });
    nextState = {
      ...nextState,
      khataEvents: nextState.khataEvents.map((row, idx) => idx === 0 ? { ...row, id: khataEventId } : row),
    };
  }
  let unallocated = amt;
  nextState.invoices = nextState.invoices.map(invoice => {
    if (invoice.projectId !== proj.id || unallocated <= 0) return invoice;
    const applied = Math.min(unallocated, Math.max(0, roundMoney(invoice.total - cleanNum(invoice.paidAmount))));
    if (applied <= 0) return invoice;
    unallocated = roundMoney(unallocated - applied);
    const paidAmount = roundMoney(cleanNum(invoice.paidAmount) + applied);
    return { ...invoice, paidAmount, status: paidAmount >= invoice.total ? 'paid' : 'partial', updatedAt: Date.now() };
  });
  return updateProjectCollections(nextState);
}

export function summarizeProject(project) {
  if (!project) return { quotedTotal: 0, expenseTotal: 0, advanceTotal: 0, netProfit: 0, remainingToCollect: 0 };
  const quotedTotal = roundMoney(project.quotedTotal);
  const expenseTotal = roundMoney((project.expenses || []).filter(e => !e.deletedAt).reduce((sum, e) => sum + cleanNum(e.amount), 0));
  const advanceTotal = roundMoney((project.advances || []).filter(a => !a.deletedAt).reduce((sum, a) => sum + cleanNum(a.amount), 0));
  return {
    quotedTotal,
    expenseTotal,
    advanceTotal,
    netProfit: roundMoney(quotedTotal - expenseTotal),
    remainingToCollect: roundMoney(Math.max(0, quotedTotal - advanceTotal - cleanNum(project.invoicePaymentsTotal))),
  };
}

/**
 * Append-only Khata ledger event.
 * - debit: customer owes business / payable reduced (increases receivable balance)
 * - payment_in / credit: customer paid business / vendor bill owed by business (decreases receivable balance)
 * - payment_out: business paid vendor (increases net balance toward zero)
 * - void: reverses an earlier event without mutating history
 */
export function addKhataEvent(state, { partyId, kind = 'debit', amount = 0, mode = 'cash', refType = 'manual', refId = '', note = '', voidOfId = '', timestamp = Date.now() } = {}) {
  if (!partyId) return state;
  const validKind = ['debit', 'credit', 'payment_in', 'payment_out', 'void'].includes(kind) ? kind : 'debit';
  const amt = Math.max(0, roundMoney(amount));
  if (validKind !== 'void' && amt <= 0) return state;
  const ev = {
    id: makeId('kh'),
    partyId,
    kind: validKind,
    amount: amt,
    mode: ['cash', 'upi', 'bank', 'credit'].includes(mode) ? mode : 'cash',
    refType: String(refType || 'manual'),
    refId: String(refId || ''),
    note: String(note || '').trim().slice(0, 140),
    voidOfId: String(voidOfId || ''),
    timestamp,
  };
  return { ...state, khataEvents: [ev, ...(state.khataEvents || [])] };
}

export function voidKhataEvent(state, eventId, reason = 'Reversed') {
  const target = (state.khataEvents || []).find((e) => e.id === eventId);
  if (!target || target.kind === 'void') return state;
  const alreadyVoided = (state.khataEvents || []).some((e) => e.kind === 'void' && e.voidOfId === eventId);
  if (alreadyVoided) return state;
  return addKhataEvent(state, {
    partyId: target.partyId,
    kind: 'void',
    amount: 0,
    refType: 'void',
    refId: eventId,
    voidOfId: eventId,
    note: reason,
  });
}

export function computePartyBalances(state) {
  const voidedIds = new Set(
    (state.khataEvents || [])
      .filter((e) => e.kind === 'void' && e.voidOfId)
      .map((e) => e.voidOfId)
  );
  const byParty = Object.create(null);
  for (const p of state.parties || []) {
    if (p.deletedAt) continue;
    byParty[p.id] = { party: p, balance: 0, totalDebit: 0, totalCredit: 0, eventCount: 0 };
  }
  for (const ev of state.khataEvents || []) {
    if (ev.kind === 'void' || voidedIds.has(ev.id)) continue;
    if (!byParty[ev.partyId]) continue;
    const row = byParty[ev.partyId];
    const amt = roundMoney(ev.amount);
    row.eventCount += 1;
    if (ev.kind === 'debit' || ev.kind === 'payment_out') {
      row.totalDebit = roundMoney(row.totalDebit + amt);
      row.balance = roundMoney(row.balance + amt);
    } else if (ev.kind === 'credit' || ev.kind === 'payment_in') {
      row.totalCredit = roundMoney(row.totalCredit + amt);
      row.balance = roundMoney(row.balance - amt);
    }
  }
  const rows = Object.values(byParty);
  const totalReceivable = roundMoney(rows.filter((r) => r.balance > 0).reduce((s, r) => s + r.balance, 0));
  const totalPayable = roundMoney(rows.filter((r) => r.balance < 0).reduce((s, r) => s + Math.abs(r.balance), 0));
  return { byParty, rows, totalReceivable, totalPayable };
}

export function createInvoiceFromQuotation(state, quotationId, { gstRate = null, taxType = null, postToKhata = true, postInventory = true } = {}) {
  const qt = state.quotations.find((q) => q.id === quotationId);
  if (!qt || qt.deletedAt) return { state, invoice: null };
  const existing = state.invoices.find(inv => !inv.deletedAt && (inv.quotationId === qt.id || (inv.id === qt.invoiceId && !inv.quotationId)));
  if (existing) return { state, invoice: existing };
  const effectiveGst = gstRate != null ? cleanNum(gstRate) : cleanNum(qt.gstRate);
  const effectiveTax = taxType || qt.taxType || 'none';
  const tax = computeInvoiceTax({ subtotal: qt.subtotal, gstRate: effectiveGst, taxType: effectiveTax });
  const prefix = state.businessProfile?.invoicePrefix || 'INV';
  const seq = nextDocumentSequence(state.invoices, 'invoiceNo', prefix, state.nextInvoiceSeq);
  const invoiceNo = `${prefix}-${String(seq).padStart(4, '0')}`;
  const now = Date.now();
  const linkedProject = qt.projectId ? state.projects.find((p) => p.id === qt.projectId && !p.deletedAt) : null;
  const projectAdvance = linkedProject ? summarizeProject(linkedProject).advanceTotal : 0;
  const initialPaid = roundMoney(Math.min(tax.total, Math.max(0, projectAdvance)));
  const initialStatus = initialPaid >= tax.total ? 'paid' : initialPaid > 0 ? 'partial' : 'unpaid';
  const invoice = {
    id: makeId('inv'),
    invoiceNo,
    partyId: qt.partyId || '',
    partyName: qt.partyName || '',
    phone: qt.phone || '',
    quotationId: qt.id,
    projectId: qt.projectId || '',
    title: qt.title,
    items: qt.items || [],
    taxType: effectiveTax,
    gstRate: effectiveGst,
    subtotal: tax.subtotal,
    cgst: tax.cgst,
    sgst: tax.sgst,
    igst: tax.igst,
    total: tax.total,
    paidAmount: initialPaid,
    status: initialStatus,
    createdAt: now,
  };
  let nextState = {
    ...state,
    invoices: [invoice, ...state.invoices],
    quotations: state.quotations.map((q) =>
      q.id === qt.id ? { ...q, invoiceId: invoice.id, status: q.projectId ? q.status : 'approved', updatedAt: now } : q
    ),
    nextInvoiceSeq: seq + 1,
  };
  if (postToKhata && invoice.partyId && invoice.total > 0) {
    nextState = addKhataEvent(nextState, {
      partyId: invoice.partyId,
      kind: 'debit',
      amount: invoice.total,
      mode: 'credit',
      refType: 'invoice',
      refId: invoice.id,
      note: `Invoice ${invoice.invoiceNo}`,
    });
  }
  // Product lines use the same unique matching as purchase intake; service lines stay untouched.
  for (const line of postInventory ? invoice.items : []) {
    const item = matchInventoryLine(nextState, line);
    if (!item || cleanNum(line.qty) <= 0) continue;
    nextState = recordStockMovement(nextState, {
      itemId: item.id, kind: 'sale_out', deltaQty: line.qty, unitRate: line.rate,
      refType: 'invoice', refId: invoice.id, timestamp: now,
    });
  }
  return { state: nextState, invoice };
}

export function recordInvoicePayment(state, invoiceId, { amount = 0, mode = 'upi', note = '' } = {}) {
  const inv = state.invoices.find((i) => i.id === invoiceId);
  if (!inv) return state;
  const outstanding = Math.max(0, roundMoney(inv.total - cleanNum(inv.paidAmount)));
  const amt = Math.min(outstanding, Math.max(0, roundMoney(amount)));
  if (amt <= 0) return state;
  const nextPaid = roundMoney(Math.min(inv.total, cleanNum(inv.paidAmount) + amt));
  const nextStatus = nextPaid >= inv.total ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid';
  let nextState = {
    ...state,
    invoices: state.invoices.map((i) =>
      i.id === invoiceId ? { ...i, paidAmount: nextPaid, status: nextStatus, updatedAt: Date.now() } : i
    ),
  };
  if (inv.partyId) {
    nextState = addKhataEvent(nextState, {
      partyId: inv.partyId,
      kind: 'payment_in',
      amount: amt,
      mode,
      refType: 'invoice_payment',
      refId: inv.id,
      note: note || `Payment for ${inv.invoiceNo}`,
    });
  }
  return updateProjectCollections(nextState);
}

/**
 * Deterministic Hindi/Hinglish/English parser for quick business messages.
 * Example: "Aaj Sharma ji ke project mein 12 cement bags, 8 labour hours aur 1500 transport laga"
 */
export function parseBusinessEntryText(rawText, { parties = [], projects = [] } = {}) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const lower = text.toLowerCase();
  const activeParties = (parties || []).filter(p => !p.deletedAt);
  const activeProjects = (projects || []).filter(p => !p.deletedAt);
  const matchedParty = activeParties.find((p) => lower.includes(p.name.toLowerCase())) || null;
  const matchedProject = activeProjects.find((pr) =>
    lower.includes(pr.name.toLowerCase()) ||
    (matchedParty && pr.partyId === matchedParty.id && pr.status === 'active')
  ) || null;

  const nameMatch = !matchedParty
    ? text.match(/\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\s+(?:ji|ke|ko|se|ka|ki)\b/i)
    : null;
  const extractedPartyName = matchedParty?.name || (nameMatch ? nameMatch[1].trim() : '');

  const isPaymentIn = /\b(mile|mila|received|paid\s+us|advance|jama)\b/i.test(text) && !/\b(diya|laga|kharch|spent)\b/i.test(text);
  const isPaymentOut = /\b(diya|paid|given)\b/i.test(text) && !/\b(bill\s+diya)\b/i.test(text);
  const isBillIssued = /\bbill\s+diya\b/i.test(text);

  const chunks = text
    .split(/(?:,|\baur\b|\band\b|\+)/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const items = [];
  for (const chunk of chunks) {
    const qtyItemUnitMatch = chunk.match(/(\d+(?:\.\d+)?)\s+([a-zA-Z\u0900-\u097F][a-zA-Z\u0900-\u097F\s]{1,24}?)\s+(bags?|kg|pcs?|nos?|hours?|hrs?|days?|trips?|loads?|sq\.?\s*ft|rft|liters?|ltr)\b/i);
    const qtyUnitItemMatch = chunk.match(/(\d+(?:\.\d+)?)\s*(bags?|kg|pcs?|nos?|hours?|hrs?|days?|trips?|loads?|sq\.?\s*ft|rft|liters?|ltr)\s+([a-zA-Z\u0900-\u097F\s]{2,30})/i);
    const amountTailMatch = chunk.match(/(?:rs\.?|₹)?\s*(\d+(?:\.\d+)?)\s*([a-zA-Z\u0900-\u097F\s]{2,30})?/i);

    if (qtyItemUnitMatch) {
      const qty = cleanNum(qtyItemUnitMatch[1]);
      const desc = qtyItemUnitMatch[2].replace(/\b(laga|lage|mein|me|for|aaj)\b/gi, '').trim() || qtyItemUnitMatch[3];
      const unit = qtyItemUnitMatch[3].trim();
      const category = /labour|worker|mistri|helper|hour|day/i.test(chunk)
        ? 'labour'
        : /transport|auto|tempo|tractor|delivery|bhada/i.test(chunk)
          ? 'transport'
          : 'material';
      items.push({ category, description: desc, qty, unit, amount: null, needsRate: true });
      continue;
    }

    if (qtyUnitItemMatch) {
      const qty = cleanNum(qtyUnitItemMatch[1]);
      const unit = qtyUnitItemMatch[2].trim();
      const desc = qtyUnitItemMatch[3].replace(/\b(laga|lage|mein|me|for|aaj)\b/gi, '').trim() || unit;
      const category = /labour|worker|mistri|helper|hour|day/i.test(chunk)
        ? 'labour'
        : /transport|auto|tempo|tractor|delivery|bhada/i.test(chunk)
          ? 'transport'
          : 'material';
      items.push({ category, description: desc, qty, unit, amount: null, needsRate: true });
      continue;
    }

    if (amountTailMatch) {
      const num = cleanNum(amountTailMatch[1]);
      if (num > 0) {
        const descRaw = chunk
          .replace(amountTailMatch[0], '')
          .concat(' ', amountTailMatch[2] || '')
          .replace(/\b(aaj|ke|project|mein|me|se|ko|laga|lage|diya|mile|mila|rs|rupees|upi|cash)\b/gi, '')
          .trim();
        const category = /transport|bhada|auto|tempo/i.test(chunk)
          ? 'transport'
          : /labour|mistri|worker/i.test(chunk)
            ? 'labour'
            : /vendor|supplier/i.test(chunk)
              ? 'vendor'
              : 'material';
        items.push({
          category,
          description: descRaw || (isPaymentIn ? 'Payment received' : isBillIssued ? 'Bill entry' : 'Expense'),
          qty: 1,
          unit: '',
          amount: num,
          needsRate: false,
        });
      }
    }
  }

  const ambiguities = [];
  if (!extractedPartyName) ambiguities.push('Party / customer name not identified');
  if (!matchedProject && !isPaymentIn && !isPaymentOut && !isBillIssued) ambiguities.push('Select target project or confirm standalone entry');
  if (items.some((it) => it.needsRate)) ambiguities.push('Some quantity items need unit rate or total amount');

  return {
    rawText: text,
    actionKind: isPaymentIn ? 'payment_in' : isPaymentOut ? 'payment_out' : isBillIssued ? 'debit' : 'project_expense',
    partyId: matchedParty?.id || '',
    partyName: extractedPartyName,
    projectId: matchedProject?.id || '',
    projectName: matchedProject?.name || '',
    items,
    ambiguities,
  };
}

export function buildPartyWhatsAppReminder({ party, balance, businessProfile, lang = 'en' } = {}) {
  const amt = Math.abs(roundMoney(balance));
  const biz = businessProfile?.name || 'Mitra Business';
  const upi = businessProfile?.upiId ? `\nUPI: ${businessProfile.upiId}` : '';
  if (lang === 'hi') {
    return `नमस्ते ${party?.name || ''}, ${biz} की ओर से सूचित किया जाता है कि आपका बकाया ₹${amt.toLocaleString('en-IN')} है। कृपया भुगतान करें।${upi}`;
  }
  return `Hello ${party?.name || ''}, payment reminder from ${biz}: pending balance is Rs ${amt.toLocaleString('en-IN')}.${upi}`;
}

export function buildQuotationWhatsAppSummary({ quotation, businessProfile, lang = 'en' } = {}) {
  if (!quotation) return '';
  const biz = businessProfile?.name || 'Mitra Business';
  const lines = (quotation.items || []).slice(0, 12).map((it, i) =>
    `${i + 1}. ${it.item}${it.measure ? ` (${it.measure})` : ''} - Rs ${roundMoney(it.amount).toLocaleString('en-IN')}`
  );
  const header = lang === 'hi'
    ? `${biz} — कोटेशन ${quotation.quoteNo} (${quotation.title})`
    : `${biz} — Quotation ${quotation.quoteNo} (${quotation.title})`;
  const footer = lang === 'hi'
    ? `कुल योग: ₹${roundMoney(quotation.total).toLocaleString('en-IN')}`
    : `Total: Rs ${roundMoney(quotation.total).toLocaleString('en-IN')}`;
  return [header, ...lines, footer].join('\n');
}

function nextDocumentSequence(records, field, prefix, sequence) {
  let seq = Number.isSafeInteger(Number(sequence)) && Number(sequence) > 0 ? Number(sequence) : 1;
  const occupied = new Set(records.map(record => record[field]));
  while (occupied.has(`${prefix}-${String(seq).padStart(4, '0')}`)) seq += 1;
  return seq;
}

export function findItemByBarcodeOrSku(state, query = '') {
  const q = identity(query);
  if (!q) return null;
  const items = (state.items || []).filter(it => !it.deletedAt);
  const identifiers = items.filter(it => (it.sku && identity(it.sku) === q) || (it.barcode && identity(it.barcode) === q));
  if (identifiers.length) return identifiers.length === 1 ? identifiers[0] : null;
  const names = items.filter(it => identity(it.name) === q);
  return names.length === 1 ? names[0] : null;
}

function matchInventoryLine(state, line) {
  const compatible = item => !line.unit || !item.unit || unitIdentity(line.unit) === unitIdentity(item.unit);
  const activeItems = (state.items || []).filter(it => !it.deletedAt);
  let item = line.itemId ? activeItems.find(it => it.id === line.itemId) : null;
  if (!item) {
    const matches = [];
    for (const value of [line.sku, line.barcode].filter(Boolean)) {
      const q = identity(value);
      const hits = activeItems.filter(it => identity(it.sku) === q || identity(it.barcode) === q);
      if (hits.length > 1) return null;
      if (hits.length) matches.push(hits[0]);
    }
    if (new Set(matches.map(it => it.id)).size > 1) return null;
    item = matches[0] || null;
  }
  if (!item) {
    const name = identity(line.item || line.name);
    const matches = activeItems.filter(it => name && identity(it.name) === name && compatible(it));
    item = matches.length === 1 ? matches[0] : null;
  }
  return item && compatible(item) ? item : null;
}

function purchaseSignature(state, lines) {
  return JSON.stringify(lines.map(line => {
    const item = matchInventoryLine(state, line);
    const qty = Math.max(0, cleanNum(line.qty || 1)) || 1;
    const rate = Math.max(0, roundMoney(line.purchaseRate ?? line.rateMin ?? line.rate ?? 0));
    const amount = line.amount != null && cleanNum(line.amount) > 0 ? roundMoney(line.amount) : roundMoney(qty * rate);
    return [item?.id || identity(line.item || line.name), qty, rate || roundMoney(amount / qty), amount, unitIdentity(line.unit || item?.unit || 'pcs')];
  }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

export function addOrUpdateInventoryItem(
  state,
  { id = '', name = '', sku = '', barcode = '', unit = 'pcs', purchaseRate = 0, sellingRate = 0, stockQty = 0, lowStockThreshold = 5, gstRate = 0 } = {}
) {
  const cleanName = String(name || '').trim().slice(0, 120);
  if (!cleanName) return state;
  const now = Date.now();
  const cleanSku = String(sku || '').trim().slice(0, 48);
  const cleanBarcode = String(barcode || '').trim().slice(0, 64);
  const existingIdx = id
    ? (state.items || []).findIndex((it) => it.id === id)
    : -1;

  if (existingIdx >= 0) {
    const updated = {
      ...state.items[existingIdx],
      name: cleanName,
      sku: cleanSku,
      barcode: cleanBarcode,
      unit: String(unit || 'pcs').trim().slice(0, 20),
      purchaseRate: Math.max(0, roundMoney(purchaseRate)),
      sellingRate: Math.max(0, roundMoney(sellingRate)),
      stockQty: roundMoney(stockQty),
      lowStockThreshold: Math.max(0, roundMoney(lowStockThreshold)),
      gstRate: Math.max(0, Math.min(28, cleanNum(gstRate))),
      updatedAt: now,
    };
    return {
      ...state,
      items: state.items.map((it, i) => (i === existingIdx ? updated : it)),
    };
  }

  const item = {
    id: makeId('itm'),
    name: cleanName,
    sku: cleanSku,
    barcode: cleanBarcode,
    unit: String(unit || 'pcs').trim().slice(0, 20),
    purchaseRate: Math.max(0, roundMoney(purchaseRate)),
    sellingRate: Math.max(0, roundMoney(sellingRate)),
    stockQty: roundMoney(stockQty),
    lowStockThreshold: Math.max(0, roundMoney(lowStockThreshold)),
    gstRate: Math.max(0, Math.min(28, cleanNum(gstRate))),
    createdAt: now,
    updatedAt: now,
  };
  let nextState = { ...state, items: [item, ...(state.items || [])] };
  if (item.stockQty > 0) {
    nextState = {
      ...nextState,
      stockMovements: [
        {
          id: makeId('stk'),
          itemId: item.id,
          kind: 'opening',
          deltaQty: item.stockQty,
          unitRate: item.purchaseRate,
          refType: 'opening_stock',
          refId: item.id,
          note: 'Opening stock',
          timestamp: now,
        },
        ...(nextState.stockMovements || []),
      ],
    };
  }
  return nextState;
}

export function recordStockMovement(
  state,
  { itemId, kind = 'sale_out', deltaQty = 0, unitRate = 0, refType = 'manual', refId = '', note = '', timestamp = Date.now() } = {}
) {
  const item = (state.items || []).find((it) => it.id === itemId);
  const absQty = Math.abs(cleanNum(deltaQty));
  if (!item || absQty <= 0) return state;
  const signedDelta = ['sale_out', 'return_out'].includes(kind) ? -absQty : absQty;
  const nextQty = roundMoney(item.stockQty + signedDelta);
  const movement = {
    id: makeId('stk'),
    itemId: item.id,
    kind,
    deltaQty: roundMoney(signedDelta),
    unitRate: Math.max(0, roundMoney(unitRate)),
    refType,
    refId,
    note: String(note || '').trim().slice(0, 120),
    timestamp,
  };
  return {
    ...state,
    items: state.items.map((it) =>
      it.id === item.id ? { ...it, stockQty: nextQty, updatedAt: timestamp } : it
    ),
    stockMovements: [movement, ...(state.stockMovements || [])],
  };
}

export function recordPurchaseBill(
  state,
  { supplierName = '', phone = '', billNo = '', items = [], paidNow = false, mode = 'cash', sourceDocKey = '', billTotal = null } = {}
) {
  const signature = purchaseSignature(state, items);
  const duplicate = (state.purchaseBills || []).find(bill => {
    if (bill.deletedAt) return false;
    const sameSource = sourceDocKey && bill.sourceDocKey === sourceDocKey;
    const sameNumber = billNo && identity(bill.billNo) === identity(billNo) && identity(bill.supplierName) === identity(supplierName || 'Cash Supplier');
    return (sameSource || sameNumber) && purchaseSignature(state, bill.items) === signature;
  });
  if (duplicate) return { state, bill: duplicate };
  let nextState = state;
  let supplier = null;
  if (String(supplierName || '').trim()) {
    const ensured = ensurePartyByName(nextState, supplierName.trim(), phone, 'vendor');
    nextState = ensured.state;
    supplier = ensured.party;
  }

  const now = Date.now();
  const billId = makeId('pb');
  const normalizedLines = [];
  let total = 0;

  for (const rawLine of items || []) {
    const lineName = String(rawLine.item || rawLine.name || '').trim();
    const qty = Math.max(0, cleanNum(rawLine.qty || 1)) || 1;
    const rate = Math.max(0, roundMoney(rawLine.purchaseRate ?? rawLine.rateMin ?? rawLine.rate ?? 0));
    const amount = rawLine.amount != null && cleanNum(rawLine.amount) > 0
      ? roundMoney(rawLine.amount)
      : roundMoney(qty * rate);
    if (!lineName && amount <= 0) continue;

    let itemHit = matchInventoryLine(nextState, rawLine);

    if (!itemHit) {
      nextState = addOrUpdateInventoryItem(nextState, {
        name: lineName || 'Purchased Item',
        sku: rawLine.sku || '',
        barcode: rawLine.barcode || '',
        unit: rawLine.unit || 'pcs',
        purchaseRate: rate || roundMoney(amount / qty),
        sellingRate: roundMoney((rate || amount / qty) * 1.15),
        stockQty: 0,
      });
      itemHit = nextState.items[0];
    } else if (rate > 0) {
      nextState = addOrUpdateInventoryItem(nextState, {
        ...itemHit,
        purchaseRate: rate,
      });
    }

    nextState = recordStockMovement(nextState, {
      itemId: itemHit.id,
      kind: 'purchase_in',
      deltaQty: qty,
      unitRate: rate || roundMoney(amount / qty),
      refType: 'purchase_bill',
      refId: billId,
      note: supplier?.name ? `From ${supplier.name}` : 'Purchase stock in',
      timestamp: now,
    });

    total = roundMoney(total + amount);
    normalizedLines.push({
      itemId: itemHit.id,
      name: itemHit.name,
      qty,
      unit: rawLine.unit || itemHit.unit,
      rate: rate || roundMoney(amount / qty),
      amount,
    });
  }

  if (!normalizedLines.length) return { state, bill: null };
  // A reviewed bill total (GST / discount included) is what is actually payable.
  if (cleanNum(billTotal) > 0) total = roundMoney(billTotal);

  const seq = nextDocumentSequence(nextState.purchaseBills, 'billNo', 'PB', nextState.nextPurchaseSeq);
  const resolvedBillNo = String(billNo || '').trim() || `PB-${String(seq).padStart(4, '0')}`;
  const bill = {
    id: billId,
    billNo: resolvedBillNo,
    supplierId: supplier?.id || '',
    supplierName: supplier?.name || String(supplierName || 'Cash Supplier').trim(),
    phone: String(phone || supplier?.phone || '').trim(),
    items: normalizedLines,
    total,
    paid: Boolean(paidNow),
    sourceDocKey: String(sourceDocKey || ''),
    createdAt: now,
    updatedAt: now,
  };

  nextState = {
    ...nextState,
    purchaseBills: [bill, ...(nextState.purchaseBills || [])],
    nextPurchaseSeq: seq + 1,
  };

  if (supplier?.id && total > 0) {
    nextState = addKhataEvent(nextState, {
      partyId: supplier.id,
      kind: 'credit',
      amount: total,
      mode: 'credit',
      refType: 'purchase_bill',
      refId: bill.id,
      note: `Purchase ${bill.billNo}`,
      timestamp: now,
    });
    if (paidNow) {
      nextState = addKhataEvent(nextState, {
        partyId: supplier.id,
        kind: 'payment_out',
        amount: total,
        mode,
        refType: 'purchase_payment',
        refId: bill.id,
        note: `Paid ${bill.billNo}`,
        timestamp: now + 1,
      });
    }
  }

  return { state: nextState, bill };
}

export function summarizeInventoryAndProfit(state) {
  const items = (state.items || []).filter(it => !it.deletedAt);
  const lowStockItems = items.filter((it) => cleanNum(it.stockQty) <= cleanNum(it.lowStockThreshold ?? 5));
  const totalStockValueCost = roundMoney(
    items.reduce((s, it) => s + Math.max(0, cleanNum(it.stockQty)) * cleanNum(it.purchaseRate), 0)
  );
  const totalStockValueRetail = roundMoney(
    items.reduce((s, it) => s + Math.max(0, cleanNum(it.stockQty)) * cleanNum(it.sellingRate), 0)
  );
  const itemMargins = items.map((it) => {
    const cost = cleanNum(it.purchaseRate);
    const sell = cleanNum(it.sellingRate);
    const marginPerUnit = roundMoney(sell - cost);
    const marginPct = sell > 0 ? Math.round(((sell - cost) / sell) * 100) : 0;
    return { id: it.id, name: it.name, stockQty: it.stockQty, unit: it.unit, marginPerUnit, marginPct };
  });
  const activeInvoices = (state.invoices || []).filter(inv => !inv.deletedAt);
  const totalBilledRevenue = roundMoney(activeInvoices.reduce((s, inv) => s + cleanNum(inv.total), 0));
  const totalCollected = roundMoney(activeInvoices.reduce((s, inv) => s + cleanNum(inv.paidAmount), 0));
  const totalPurchaseSpend = roundMoney((state.purchaseBills || []).filter(pb => !pb.deletedAt).reduce((s, pb) => s + cleanNum(pb.total), 0));
  const projectSummaries = (state.projects || []).filter(p => !p.deletedAt).map((p) => summarizeProject(p));
  const totalProjectQuoted = roundMoney(projectSummaries.reduce((s, p) => s + p.quotedTotal, 0));
  const totalProjectCost = roundMoney(projectSummaries.reduce((s, p) => s + p.expenseTotal, 0));

  return {
    totalSkus: items.length,
    lowStockCount: lowStockItems.length,
    lowStockItems,
    totalStockValueCost,
    totalStockValueRetail,
    itemMargins,
    totalBilledRevenue,
    totalCollected,
    totalPurchaseSpend,
    totalProjectQuoted,
    totalProjectCost,
    totalProjectNetProfit: roundMoney(totalProjectQuoted - totalProjectCost),
  };
}

export function exportBizBackup(state) {
  return JSON.stringify(
    {
      format: 'mitra-biz-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      state,
    },
    null,
    2
  );
}

function mergeByIdLatest(localArr = [], incomingArr = []) {
  const map = new Map(localArr.map(item => [item.id, item]));
  for (const item of incomingArr) {
    const prev = map.get(item.id);
    let winner = !prev || cleanNum(item.updatedAt || item.createdAt) >= cleanNum(prev.updatedAt || prev.createdAt) ? item : prev;
    if (prev) {
      for (const key of ['expenses', 'advances']) {
        if (Array.isArray(prev[key]) || Array.isArray(item[key])) {
          const mergedSub = mergeAppendOnlyById(prev[key] || [], item[key] || []).map(row => {
            const del = Math.max(Number(prev[key]?.find(x => x.id === row.id)?.deletedAt) || 0, Number(item[key]?.find(x => x.id === row.id)?.deletedAt) || 0);
            return del ? { ...row, deletedAt: del, updatedAt: Math.max(del, Number(row.updatedAt) || 0) } : row;
          });
          winner = { ...winner, [key]: mergedSub };
        }
      }
    }
    map.set(item.id, winner);
  }
  return [...map.values()].sort((a, b) => cleanNum(b.updatedAt || b.createdAt) - cleanNum(a.updatedAt || a.createdAt));
}

function snapshotFor(id, collection, local, incoming) {
  const a = local[collection].find(record => record.id === id);
  const b = incoming[collection].find(record => record.id === id);
  return b && (!a || cleanNum(b.updatedAt || b.createdAt) >= cleanNum(a.updatedAt || a.createdAt)) ? incoming : local;
}

function invoiceCollections(state, invoice) {
  const voided = new Set(state.khataEvents.filter(ev => ev.kind === 'void').map(ev => ev.voidOfId));
  const eventIds = new Set(state.khataEvents.map(ev => ev.id));
  const anonymousPayments = (state.businessPayments || []).reduce((sum, ev) =>
    !ev.deletedAt && !ev.voidedAt && !eventIds.has(ev.id) && !voided.has(ev.id) && (ev.documentId === invoice.id || (invoice.quotationId && ev.quotationId === invoice.quotationId)) ? sum + cleanNum(ev.amount) : sum, 0);
  return state.khataEvents.reduce((sum, ev) => {
    if (ev.kind !== 'payment_in' || voided.has(ev.id)) return sum;
    const matches = (ev.refType === 'invoice_payment' && ev.refId === invoice.id) ||
      (invoice.projectId && ev.refType === 'project_advance' && ev.refId === invoice.projectId) ||
      (invoice.quotationId && ev.refType === 'business_quote_payment' && ev.refId === invoice.quotationId);
    return matches ? sum + cleanNum(ev.amount) : sum;
  }, anonymousPayments);
}

// Derived bookkeeping metadata is stored behind the existing project summary.
function updateProjectCollections(state) {
  const voided = new Set(state.khataEvents.filter(event => event.kind === 'void').map(event => event.voidOfId));
  const projects = state.projects.map(project => {
    const invoices = state.invoices.filter(invoice => !invoice.deletedAt && invoice.projectId === project.id);
    if (!invoices.length) return project;
    const ids = new Set(invoices.map(invoice => invoice.id));
    const explicitPayments = state.khataEvents.reduce((sum, event) =>
      event.kind === 'payment_in' && event.refType === 'invoice_payment' && ids.has(event.refId) && !voided.has(event.id)
        ? sum + cleanNum(event.amount) : sum, 0);
    const advances = (project.advances || []).filter(a => !a.deletedAt).reduce((sum, advance) => sum + cleanNum(advance.amount), 0);
    const paid = invoices.reduce((sum, invoice) => sum + cleanNum(invoice.paidAmount), 0);
    return { ...project, invoicePaymentsTotal: roundMoney(Math.max(0, explicitPayments, paid - advances)) };
  });
  return { ...state, projects };
}

function mergeAppendOnlyById(localEvents = [], incomingEvents = []) {
  const map = new Map();
  for (const ev of [...(localEvents || []), ...(incomingEvents || [])]) {
    if (ev?.id && !map.has(ev.id)) map.set(ev.id, ev);
  }
  return [...map.values()].sort((a, b) => cleanNum(b.timestamp) - cleanNum(a.timestamp));
}

/**
 * Conflict-safe offline backup restore / multi-device merge.
 * Mutable records resolve by latest timestamp; append-only Khata & stock logs merge by immutable id union.
 */
export function mergeBizStates(localState, rawBackupOrState) {
  const parsed = typeof rawBackupOrState === 'string' ? JSON.parse(rawBackupOrState) : rawBackupOrState;
  if (parsed?.format != null && (parsed.format !== 'mitra-biz-backup' || parsed.version !== 1)) throw new Error('Invalid BizMitra backup payload.');
  const incoming = parsed?.format === 'mitra-biz-backup' ? parsed.state : parsed;
  const base = createEmptyBizState();
  const a = normalizeBizState(localState || base);
  const b = normalizeBizState(incoming);
  const mergeBusinessRecords = (local, remote) => mergeByIdLatest(local, remote).map(row => {
    const deletedAt = Math.max(Number(local.find(item => item.id === row.id)?.deletedAt) || 0, Number(remote.find(item => item.id === row.id)?.deletedAt) || 0);
    return deletedAt ? { ...row, deletedAt, updatedAt: Math.max(deletedAt, Number(row.updatedAt) || 0) } : row;
  });
  const merged = {
    ...base,
    businessProfile: {
      ...a.businessProfile,
      ...Object.fromEntries(Object.entries(b.businessProfile || {}).filter(([, v]) => Boolean(String(v || '').trim()))),
    },
    businessDrafts: mergeBusinessRecords(a.businessDrafts, b.businessDrafts),
    businessPayments: mergeBusinessRecords(a.businessPayments, b.businessPayments),
    parties: mergeBusinessRecords(a.parties, b.parties),
    items: mergeBusinessRecords(a.items, b.items),
    quotations: mergeBusinessRecords(a.quotations, b.quotations),
    projects: mergeBusinessRecords(a.projects, b.projects),
    invoices: mergeBusinessRecords(a.invoices, b.invoices),
    purchaseBills: mergeBusinessRecords(a.purchaseBills, b.purchaseBills),
    khataEvents: mergeAppendOnlyById(a.khataEvents, b.khataEvents),
    stockMovements: mergeAppendOnlyById(a.stockMovements, b.stockMovements),
    nextQuoteSeq: Math.max(cleanNum(a.nextQuoteSeq) || 1, cleanNum(b.nextQuoteSeq) || 1),
    nextInvoiceSeq: Math.max(cleanNum(a.nextInvoiceSeq) || 1, cleanNum(b.nextInvoiceSeq) || 1),
    nextPurchaseSeq: Math.max(cleanNum(a.nextPurchaseSeq) || 1, cleanNum(b.nextPurchaseSeq) || 1),
  };
  merged.businessDrafts = merged.businessDrafts.filter(draft => !merged.quotations.some(quote => quote.id === `quote-${draft.id}`));
  // Add only movements missing from the selected snapshot, keeping repeated imports idempotent.
  merged.items = merged.items.map(item => {
    const snapshot = snapshotFor(item.id, 'items', a, b);
    const movementTotal = state => state.stockMovements.reduce((sum, movement) =>
      movement.itemId === item.id ? sum + cleanNum(movement.deltaQty) : sum, 0);
    return { ...item, stockQty: roundMoney(item.stockQty + movementTotal(merged) - movementTotal(snapshot)) };
  });
  merged.invoices = merged.invoices.map(invoice => {
    const snapshot = snapshotFor(invoice.id, 'invoices', a, b);
    const paidAmount = roundMoney(Math.min(invoice.total, Math.max(0,
      cleanNum(invoice.paidAmount) + invoiceCollections(merged, invoice) - invoiceCollections(snapshot, invoice))));
    return { ...invoice, paidAmount, status: paidAmount >= invoice.total ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid' };
  });
  return updateProjectCollections(merged);
}
