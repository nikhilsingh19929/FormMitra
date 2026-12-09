/**
 * Isolated BizMitra local-first data model and append-only accounting helpers.
 * Strictly separated from FormMitra applicant/identity stores (`FormMitraScanDB` / `fm_operator_ledger_v1`).
 */

export const BIZMITRA_STORAGE_KEY = 'fm_bizmitra_v1';

export function createEmptyBizState() {
  return {
    version: 1,
    businessProfile: {
      name: '',
      phone: '',
      upiId: '',
      gstin: '',
      invoicePrefix: 'INV',
      quotePrefix: 'QT',
    },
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

export function loadBizState(storage = safeStorage()) {
  const empty = createEmptyBizState();
  if (!storage) return empty;
  try {
    const raw = storage.getItem(BIZMITRA_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      ...empty,
      ...parsed,
      businessProfile: { ...empty.businessProfile, ...(parsed.businessProfile || {}) },
      parties: Array.isArray(parsed.parties) ? parsed.parties : [],
      items: Array.isArray(parsed.items) ? parsed.items : [],
      quotations: Array.isArray(parsed.quotations) ? parsed.quotations : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      purchaseBills: Array.isArray(parsed.purchaseBills) ? parsed.purchaseBills : [],
      khataEvents: Array.isArray(parsed.khataEvents) ? parsed.khataEvents : [],
      stockMovements: Array.isArray(parsed.stockMovements) ? parsed.stockMovements : [],
    };
  } catch {
    return empty;
  }
}

export function saveBizState(state, storage = safeStorage()) {
  if (!storage || !state) return;
  try {
    storage.setItem(BIZMITRA_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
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
  const hit = state.parties.find((p) => p.name.toLowerCase() === cleanName.toLowerCase());
  if (hit) return { state, party: hit };
  const nextState = addOrUpdateParty(state, { name: cleanName, phone, kind });
  return { state: nextState, party: nextState.parties[0] };
}

export function normalizeQuoteItems(rows = []) {
  return (rows || [])
    .map((r, idx) => {
      const qty = r.qty != null && r.qty !== '' ? cleanNum(r.qty) : null;
      const rate = r.rateMin != null && r.rateMin !== '' ? cleanNum(r.rateMin) : cleanNum(r.rate);
      const rawAmt = r.amount != null && r.amount !== '' ? cleanNum(r.amount) : null;
      const computedAmt = rawAmt != null && rawAmt > 0
        ? rawAmt
        : qty != null && rate > 0
          ? roundMoney(qty * rate)
          : rate > 0
            ? rate
            : 0;
      return {
        id: r.id || `qi-${idx + 1}`,
        section: String(r.section || '').trim(),
        item: String(r.item || r.description || '').trim(),
        measure: String(r.measure || '').trim(),
        unit: String(r.unit || '').trim(),
        qty: qty ?? 1,
        rate: roundMoney(rate),
        amount: roundMoney(computedAmt),
      };
    })
    .filter((r) => r.item || r.amount > 0);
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
  const seq = Number(nextState.nextQuoteSeq) || 1;
  const prefix = nextState.businessProfile?.quotePrefix || 'QT';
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

export function convertQuotationToProject(state, quotationId) {
  const qt = state.quotations.find((q) => q.id === quotationId);
  if (!qt) return { state, project: null };
  if (qt.projectId) {
    const existing = state.projects.find((p) => p.id === qt.projectId);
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

export function addProjectExpense(state, projectId, { category = 'material', description = '', qty = 1, unit = '', amount = 0, paid = true, note = '', timestamp = Date.now() } = {}) {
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
  };
  const projects = state.projects.map((p) =>
    p.id === projectId
      ? { ...p, expenses: [entry, ...(p.expenses || [])], updatedAt: Date.now() }
      : p
  );
  return { ...state, projects };
}

export function addProjectAdvance(state, projectId, { amount = 0, mode = 'cash', note = '', timestamp = Date.now() } = {}) {
  const amt = Math.max(0, roundMoney(amount));
  if (amt <= 0) return state;
  const proj = state.projects.find((p) => p.id === projectId);
  if (!proj) return state;
  const adv = {
    id: makeId('adv'),
    amount: amt,
    mode: ['cash', 'upi', 'bank'].includes(mode) ? mode : 'cash',
    note: String(note || '').trim().slice(0, 120),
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
  }
  return nextState;
}

export function summarizeProject(project) {
  if (!project) return { quotedTotal: 0, expenseTotal: 0, advanceTotal: 0, netProfit: 0, remainingToCollect: 0 };
  const quotedTotal = roundMoney(project.quotedTotal);
  const expenseTotal = roundMoney((project.expenses || []).reduce((sum, e) => sum + cleanNum(e.amount), 0));
  const advanceTotal = roundMoney((project.advances || []).reduce((sum, a) => sum + cleanNum(a.amount), 0));
  return {
    quotedTotal,
    expenseTotal,
    advanceTotal,
    netProfit: roundMoney(quotedTotal - expenseTotal),
    remainingToCollect: roundMoney(Math.max(0, quotedTotal - advanceTotal)),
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
  const byParty = {};
  for (const p of state.parties || []) {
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

export function createInvoiceFromQuotation(state, quotationId, { gstRate = null, taxType = null, postToKhata = true } = {}) {
  const qt = state.quotations.find((q) => q.id === quotationId);
  if (!qt) return { state, invoice: null };
  const effectiveGst = gstRate != null ? cleanNum(gstRate) : cleanNum(qt.gstRate);
  const effectiveTax = taxType || qt.taxType || 'none';
  const tax = computeInvoiceTax({ subtotal: qt.subtotal, gstRate: effectiveGst, taxType: effectiveTax });
  const seq = Number(state.nextInvoiceSeq) || 1;
  const prefix = state.businessProfile?.invoicePrefix || 'INV';
  const invoiceNo = `${prefix}-${String(seq).padStart(4, '0')}`;
  const now = Date.now();
  const linkedProject = qt.projectId ? state.projects.find((p) => p.id === qt.projectId) : null;
  const projectAdvance = linkedProject ? summarizeProject(linkedProject).advanceTotal : 0;
  const initialPaid = roundMoney(Math.min(tax.total, Math.max(0, projectAdvance)));
  const initialStatus = initialPaid >= tax.total ? 'paid' : initialPaid > 0 ? 'partial' : 'unpaid';
  const invoice = {
    id: makeId('inv'),
    invoiceNo,
    partyId: qt.partyId || '',
    partyName: qt.partyName || 'Walk-in Customer',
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
  return { state: nextState, invoice };
}

export function recordInvoicePayment(state, invoiceId, { amount = 0, mode = 'upi', note = '' } = {}) {
  const amt = Math.max(0, roundMoney(amount));
  const inv = state.invoices.find((i) => i.id === invoiceId);
  if (!inv || amt <= 0) return state;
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
  return nextState;
}

/**
 * Deterministic Hindi/Hinglish/English parser for quick business messages.
 * Example: "Aaj Sharma ji ke project mein 12 cement bags, 8 labour hours aur 1500 transport laga"
 */
export function parseBusinessEntryText(rawText, { parties = [], projects = [] } = {}) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const lower = text.toLowerCase();
  const matchedParty = parties.find((p) => lower.includes(p.name.toLowerCase())) || null;
  const matchedProject = projects.find((pr) =>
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

export function findItemByBarcodeOrSku(state, query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  return (state.items || []).find(
    (it) =>
      (it.sku && it.sku.toLowerCase() === q) ||
      (it.barcode && it.barcode.toLowerCase() === q) ||
      it.name.toLowerCase() === q
  ) || null;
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
  { supplierName = '', phone = '', billNo = '', items = [], paidNow = false, mode = 'cash', sourceDocKey = '' } = {}
) {
  let nextState = state;
  let supplier = null;
  if (String(supplierName || '').trim()) {
    const ensured = ensurePartyByName(nextState, supplierName.trim(), phone, 'vendor');
    nextState = ensured.state;
    supplier = ensured.party;
  }

  const now = Date.now();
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

    let itemHit = rawLine.itemId
      ? (nextState.items || []).find((it) => it.id === rawLine.itemId)
      : findItemByBarcodeOrSku(nextState, rawLine.sku || rawLine.barcode || lineName);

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
      refId: billNo || '',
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

  const seq = Number(nextState.nextPurchaseSeq) || 1;
  const resolvedBillNo = String(billNo || '').trim() || `PB-${String(seq).padStart(4, '0')}`;
  const bill = {
    id: makeId('pb'),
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
  const items = state.items || [];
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
  const totalBilledRevenue = roundMoney((state.invoices || []).reduce((s, inv) => s + cleanNum(inv.total), 0));
  const totalCollected = roundMoney((state.invoices || []).reduce((s, inv) => s + cleanNum(inv.paidAmount), 0));
  const totalPurchaseSpend = roundMoney((state.purchaseBills || []).reduce((s, pb) => s + cleanNum(pb.total), 0));
  const projectSummaries = (state.projects || []).map((p) => summarizeProject(p));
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
  const map = new Map();
  for (const item of localArr || []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of incomingArr || []) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev || cleanNum(item.updatedAt || item.createdAt) >= cleanNum(prev.updatedAt || prev.createdAt)) {
      if (prev && Array.isArray(prev.expenses) && Array.isArray(item.expenses)) {
        map.set(item.id, {
          ...item,
          expenses: mergeByIdLatest(prev.expenses, item.expenses),
          advances: mergeByIdLatest(prev.advances, item.advances),
        });
      } else {
        map.set(item.id, item);
      }
    }
  }
  return [...map.values()].sort((a, b) => cleanNum(b.updatedAt || b.createdAt) - cleanNum(a.updatedAt || a.createdAt));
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
  const incoming = parsed?.format === 'mitra-biz-backup' && parsed?.state ? parsed.state : parsed;
  if (!incoming || typeof incoming !== 'object') throw new Error('Invalid BizMitra backup payload.');
  const base = createEmptyBizState();
  const a = { ...base, ...(localState || {}) };
  const b = { ...base, ...incoming };
  return {
    ...base,
    businessProfile: {
      ...a.businessProfile,
      ...Object.fromEntries(Object.entries(b.businessProfile || {}).filter(([, v]) => Boolean(String(v || '').trim()))),
    },
    parties: mergeByIdLatest(a.parties, b.parties),
    items: mergeByIdLatest(a.items, b.items),
    quotations: mergeByIdLatest(a.quotations, b.quotations),
    projects: mergeByIdLatest(a.projects, b.projects),
    invoices: mergeByIdLatest(a.invoices, b.invoices),
    purchaseBills: mergeByIdLatest(a.purchaseBills, b.purchaseBills),
    khataEvents: mergeAppendOnlyById(a.khataEvents, b.khataEvents),
    stockMovements: mergeAppendOnlyById(a.stockMovements, b.stockMovements),
    nextQuoteSeq: Math.max(cleanNum(a.nextQuoteSeq) || 1, cleanNum(b.nextQuoteSeq) || 1),
    nextInvoiceSeq: Math.max(cleanNum(a.nextInvoiceSeq) || 1, cleanNum(b.nextInvoiceSeq) || 1),
    nextPurchaseSeq: Math.max(cleanNum(a.nextPurchaseSeq) || 1, cleanNum(b.nextPurchaseSeq) || 1),
  };
}
