import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIZMITRA_STORAGE_KEY, createEmptyBizState, addOrUpdateInventoryItem,
  findItemByBarcodeOrSku, recordPurchaseBill, createQuotationFromNote,
  createInvoiceFromQuotation, recordInvoicePayment, computePartyBalances,
  ensurePartyByName, convertQuotationToProject, addProjectExpense,
  addProjectAdvance, recordStockMovement, exportBizBackup, mergeBizStates,
  loadBizState, saveBizState, summarizeProject,
} from '../../src/core/bizmitraStore.js';

function inventory() {
  return addOrUpdateInventoryItem(createEmptyBizState(), {
    name: 'MCB Switch 16A', sku: 'MCB-16', barcode: '8901234567890',
    unit: 'pcs', purchaseRate: 60, sellingRate: 100, stockQty: 10,
  });
}

function invoiced() {
  const state = inventory();
  const quote = createQuotationFromNote(state, {
    partyName: 'Sharma', rows: [{ itemId: state.items[0].id,
      item: 'MCB Switch 16A', qty: 2, unit: 'pcs', rate: 100 }],
  });
  return createInvoiceFromQuotation(quote.state, quote.quotation.id);
}

function memoryStorage() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key) };
}

test('inventory identifiers take precedence over another product name', () => {
  let state = addOrUpdateInventoryItem(inventory(), { name: 'MCB-16', stockQty: 3 });
  assert.equal(findItemByBarcodeOrSku(state, 'MCB-16').name, 'MCB Switch 16A');
});

test('item matching tolerates spacing and Unicode variants without guessing sizes or ambiguous products', () => {
  const state = inventory();
  assert.equal(findItemByBarcodeOrSku(state, '  ＭＣＢ   Switch 16A ').id, state.items[0].id);
  assert.equal(findItemByBarcodeOrSku(state, 'MCB Switch 6A'), null);
  const ambiguous = addOrUpdateInventoryItem(state, { name: 'mcb switch 16a', sku: 'OTHER' });
  assert.equal(findItemByBarcodeOrSku(ambiguous, 'mcb switch 16a'), null);
});

test('purchase matching tries a valid barcode when the supplier SKU is unknown', () => {
  const state = inventory();
  const out = recordPurchaseBill(state, { supplierName: 'Patel', billNo: 'P-1', items: [
    { name: 'Supplier MCB description', sku: 'SUPPLIER-CODE', barcode: '8901234567890', qty: 2, unit: 'pcs', rate: 60 },
  ] });
  assert.equal(out.state.items.length, 1);
  assert.equal(out.state.items[0].stockQty, 12);
  assert.equal(out.bill.items[0].itemId, state.items[0].id);
});

test('purchase imports do not merge products counted in incompatible units', () => {
  const state = inventory();
  const out = recordPurchaseBill(state, { items: [{ name: 'MCB Switch 16A', qty: 2, unit: 'boxes', rate: 600 }] });
  assert.equal(out.state.items.length, 2);
  assert.equal(out.state.items.find(item => item.id === state.items[0].id).stockQty, 10);
});

test('repeating the same scanned purchase does not repost stock or supplier debt', () => {
  const payload = { supplierName: 'Patel', sourceDocKey: 'scan-content-1', items: [
    { name: 'MCB Switch 16A', qty: 2, unit: 'pcs', rate: 60 },
  ] };
  const first = recordPurchaseBill(inventory(), payload);
  const again = recordPurchaseBill(first.state, payload);
  assert.equal(again.bill.id, first.bill.id);
  assert.equal(again.state, first.state);
  assert.equal(again.state.items[0].stockQty, 12);
  assert.equal(computePartyBalances(again.state).totalPayable, 120);
});

test('manual duplicate protection includes supplier and content while preserving distinct bills', () => {
  const payload = { supplierName: 'Patel', billNo: 'P-1', items: [{ name: 'MCB Switch 16A', qty: 2, rate: 60 }] };
  const first = recordPurchaseBill(inventory(), payload);
  const again = recordPurchaseBill(first.state, { ...payload, supplierName: '  PATEL ' });
  assert.equal(again.state, first.state);
  const different = recordPurchaseBill(first.state, { ...payload, supplierName: 'Another Supplier' });
  assert.equal(different.state.purchaseBills.length, 2);
  const unnumbered = recordPurchaseBill(first.state, { ...payload, billNo: '', sourceDocKey: 'different-photo' });
  assert.equal(unnumbered.state.purchaseBills.length, 2);
});

test('one party can be a customer and supplier without splitting or mislabelling its account', () => {
  const first = ensurePartyByName(createEmptyBizState(), 'Patel  Traders', '9876543210', 'customer');
  const vendor = ensurePartyByName(first.state, ' PATEL Traders ', '9876543210', 'vendor');
  assert.equal(vendor.state.parties.length, 1);
  assert.equal(vendor.party.id, first.party.id);
  assert.equal(vendor.party.kind, 'both');
  const other = ensurePartyByName(vendor.state, 'Patel Traders', '9988776655', 'customer');
  assert.equal(other.state.parties.length, 2);
});

test('invoice creation moves matched inventory once and repeated conversion returns the same invoice', () => {
  const first = invoiced();
  assert.equal(first.state.items[0].stockQty, 8);
  assert.equal(first.state.stockMovements.filter(m => m.refType === 'invoice').length, 1);
  const again = createInvoiceFromQuotation(first.state, first.invoice.quotationId);
  assert.equal(again.invoice.id, first.invoice.id);
  assert.equal(again.state, first.state);
  assert.equal(computePartyBalances(again.state).totalReceivable, 200);
});

test('service-only invoices continue to work without creating stock items', () => {
  const q = createQuotationFromNote(createEmptyBizState(), { rows: [{ item: 'Installation labour', qty: 1, rate: 500 }] });
  const out = createInvoiceFromQuotation(q.state, q.quotation.id);
  assert.equal(out.invoice.total, 500);
  assert.equal(out.state.items.length, 0);
  assert.equal(out.state.stockMovements.length, 0);
});

test('invoice payments post only the outstanding amount and paid invoices ignore repeated payments', () => {
  const { state, invoice } = invoiced();
  const paid = recordInvoicePayment(state, invoice.id, { amount: 500 });
  assert.equal(paid.invoices[0].paidAmount, 200);
  assert.equal(computePartyBalances(paid).byParty[invoice.partyId].balance, 0);
  const again = recordInvoicePayment(paid, invoice.id, { amount: 200 });
  assert.equal(again, paid);
});

test('document numbering skips occupied numbers after a stale backup sequence', () => {
  const first = invoiced();
  const q = createQuotationFromNote({ ...first.state, nextInvoiceSeq: 1 }, { rows: [{ item: 'Service', rate: 10 }] });
  const second = createInvoiceFromQuotation(q.state, q.quotation.id);
  assert.equal(second.invoice.invoiceNo, 'INV-0002');
});

test('malformed backups are rejected without changing current business records', () => {
  const state = inventory();
  const before = JSON.stringify(state);
  for (const invalid of [{}, [], { format: 'unrelated', state },
    { ...state, invoices: 'wrong' }, { ...state, items: [{ id: 'broken', stockQty: 'NaN' }] },
    { format: 'mitra-biz-backup', version: 99, state }]) {
    assert.throws(() => mergeBizStates(state, invalid));
  }
  assert.equal(JSON.stringify(state), before);
});

test('merging an older project preserves independent expenses and advances from both devices', () => {
  const q = createQuotationFromNote(createEmptyBizState(), { partyName: 'Sharma', rows: [{ item: 'Work', rate: 1000 }] });
  const p = convertQuotationToProject(q.state, q.quotation.id);
  let a = addProjectExpense(p.state, p.project.id, { description: 'Labour', amount: 100 });
  let b = addProjectExpense(p.state, p.project.id, { description: 'Transport', amount: 50 });
  a.projects[0].updatedAt = 20;
  b.projects[0].updatedAt = 10;
  const merged = mergeBizStates(a, exportBizBackup(b));
  assert.equal(merged.projects[0].expenses.length, 2);
  assert.equal(merged.projects[0].expenses.reduce((sum, entry) => sum + entry.amount, 0), 150);
  assert.equal(mergeBizStates(merged, exportBizBackup(b)).projects[0].expenses.length, 2);
});

test('offline inventory merge applies independent movements once in either merge direction', () => {
  const base = inventory();
  const id = base.items[0].id;
  const a = recordStockMovement(base, { itemId: id, kind: 'sale_out', deltaQty: 2, timestamp: 20 });
  const b = recordStockMovement(base, { itemId: id, kind: 'purchase_in', deltaQty: 5, timestamp: 10 });
  const ab = mergeBizStates(a, exportBizBackup(b));
  const ba = mergeBizStates(b, exportBizBackup(a));
  assert.equal(ab.items[0].stockQty, 13);
  assert.equal(ba.items[0].stockQty, 13);
  assert.equal(mergeBizStates(ab, exportBizBackup(b)).items[0].stockQty, 13);
});

test('offline invoice merge retains independent collections and their matching khata entries', () => {
  const base = invoiced();
  const a = recordInvoicePayment(base.state, base.invoice.id, { amount: 50 });
  const b = recordInvoicePayment(base.state, base.invoice.id, { amount: 60 });
  const merged = mergeBizStates(a, exportBizBackup(b));
  assert.equal(merged.invoices[0].paidAmount, 110);
  assert.equal(computePartyBalances(merged).totalReceivable, 90);
  assert.equal(mergeBizStates(merged, exportBizBackup(b)).invoices[0].paidAmount, 110);
});

test('business storage recovers its previous valid snapshot when the current JSON is damaged', () => {
  const storage = memoryStorage();
  const first = inventory();
  saveBizState(first, storage);
  saveBizState({ ...first, businessProfile: { ...first.businessProfile, name: 'New name' } }, storage);
  storage.setItem(BIZMITRA_STORAGE_KEY, '{damaged');
  const recovered = loadBizState(storage);
  assert.equal(recovered.items[0].stockQty, 10);
  assert.equal(recovered.businessProfile.name, '');
});

test('failed storage writes report failure and preserve already persisted business data', () => {
  const storage = memoryStorage();
  const first = inventory();
  assert.equal(saveBizState(first, storage), true);
  const full = { getItem: storage.getItem, setItem() { throw new Error('QuotaExceededError'); } };
  assert.equal(saveBizState(createEmptyBizState(), full), false);
  assert.equal(loadBizState(storage).items.length, 1);
});

test('backup restore remains compatible with genuine v1 data and repeated imports', () => {
  const state = inventory();
  const restored = mergeBizStates(createEmptyBizState(), exportBizBackup(state));
  assert.equal(restored.items[0].stockQty, 10);
  assert.equal(mergeBizStates(restored, exportBizBackup(state)).stockMovements.length, 1);
});

test('purchase name matching distinguishes identical names by unit without treating names as SKUs', () => {
  let state = addOrUpdateInventoryItem(inventory(), { name: 'MCB-16', unit: 'pcs', stockQty: 5 });
  const named = state.items[0];
  const out = recordPurchaseBill(state, { items: [{ name: 'MCB-16', qty: 2, unit: 'pcs', rate: 10 }] });
  assert.equal(out.bill.items[0].itemId, named.id);
  state = addOrUpdateInventoryItem(inventory(), { name: 'MCB Switch 16A', unit: 'box', stockQty: 3 });
  const boxes = state.items[0];
  const boxed = recordPurchaseBill(state, { items: [{ name: 'MCB Switch 16A', qty: 2, unit: 'box', rate: 600 }] });
  assert.equal(boxed.state.items.length, 2);
  assert.equal(boxed.bill.items[0].itemId, boxes.id);
});

test('unknown supplier codes can use a unique matching name, while ambiguous barcodes cannot select a product', () => {
  const state = inventory();
  const out = recordPurchaseBill(state, { items: [{ name: 'MCB Switch 16A', sku: 'SUPPLIER-ONLY', qty: 2, rate: 60 }] });
  assert.equal(out.state.items.length, 1);
  const ambiguous = addOrUpdateInventoryItem(state, { name: 'Other switch', barcode: '8901234567890' });
  const protectedResult = recordPurchaseBill(ambiguous, { items: [
    { name: 'Uncertain product', sku: 'MCB-16', barcode: '8901234567890', qty: 2, rate: 60 },
  ] });
  assert.equal(protectedResult.state.items.find(item => item.id === state.items[0].id).stockQty, 10);
});

test('an incorrect invoice pointer cannot return an unrelated customer invoice', () => {
  const first = invoiced();
  const q = createQuotationFromNote(first.state, { partyName: 'Another customer', rows: [{ item: 'Service', rate: 25 }] });
  q.state.quotations[0] = { ...q.state.quotations[0], invoiceId: first.invoice.id };
  const result = createInvoiceFromQuotation(q.state, q.quotation.id);
  assert.equal(result.invoice.partyName, 'Another customer');
  assert.equal(result.invoice.total, 25);
});

test('a negative quotation quantity does not consume physical stock', () => {
  const state = inventory();
  const q = createQuotationFromNote(state, { rows: [{ itemId: state.items[0].id, item: 'MCB Switch 16A', qty: -1, rate: 100 }] });
  const result = createInvoiceFromQuotation(q.state, q.quotation.id);
  assert.equal(result.state.items[0].stockQty, 10);
});

test('recovery snapshots do not prevent a primary save when storage has limited capacity', () => {
  const base = memoryStorage();
  const first = inventory();
  base.setItem(BIZMITRA_STORAGE_KEY, JSON.stringify(first));
  const limited = {
    getItem: base.getItem, removeItem: base.removeItem,
    setItem(key, value) {
      if (key === BIZMITRA_STORAGE_KEY && base.getItem(`${BIZMITRA_STORAGE_KEY}:recovery`)) throw new Error('QuotaExceededError');
      base.setItem(key, value);
    },
  };
  assert.equal(saveBizState({ ...first, businessProfile: { ...first.businessProfile, name: 'Saved' } }, limited), true);
  assert.equal(loadBizState(limited).businessProfile.name, 'Saved');
});

test('backup merge keeps existing immutable project transactions when an incoming copy conflicts', () => {
  const q = createQuotationFromNote(createEmptyBizState(), { rows: [{ item: 'Work', rate: 1000 }] });
  const p = convertQuotationToProject(q.state, q.quotation.id);
  const state = addProjectExpense(p.state, p.project.id, { description: 'Labour', amount: 100 });
  const incoming = structuredClone(state);
  incoming.projects[0].expenses[0].amount = 1;
  assert.equal(mergeBizStates(state, incoming).projects[0].expenses[0].amount, 100);
});

test('advances received after invoicing and final payments stay consistent across project and khata', () => {
  const q = createQuotationFromNote(createEmptyBizState(), { partyName: 'Sharma', rows: [{ item: 'Work', rate: 1000 }] });
  const p = convertQuotationToProject(q.state, q.quotation.id);
  const advanced = addProjectAdvance(p.state, p.project.id, { amount: 200 });
  const inv = createInvoiceFromQuotation(advanced, q.quotation.id);
  const later = addProjectAdvance(inv.state, p.project.id, { amount: 100 });
  assert.equal(later.invoices[0].paidAmount, 300);
  const settled = recordInvoicePayment(later, inv.invoice.id, { amount: 700 });
  assert.equal(computePartyBalances(settled).totalReceivable, 0);
  assert.equal(summarizeProject(settled.projects[0]).remainingToCollect, 0);
});
