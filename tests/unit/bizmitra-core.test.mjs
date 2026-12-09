import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addKhataEvent,
  addProjectAdvance,
  addProjectExpense,
  buildPartyWhatsAppReminder,
  computeInvoiceTax,
  computePartyBalances,
  convertQuotationToProject,
  createEmptyBizState,
  createInvoiceFromQuotation,
  createQuotationFromNote,
  ensurePartyByName,
  parseBusinessEntryText,
  recordInvoicePayment,
  summarizeProject,
  voidKhataEvent,
} from '../../src/core/bizmitraStore.js';

test('Note -> Quotation -> Project -> Expenses & Advances computes profit and Party Khata balance', () => {
  let state = createEmptyBizState();
  state.businessProfile.name = 'Verma Fabrication';
  state.businessProfile.upiId = 'verma@upi';

  const qRes = createQuotationFromNote(state, {
    title: 'Kitchen Woodwork',
    partyName: 'Sharma Ji',
    phone: '9876543210',
    gstRate: 18,
    taxType: 'cgst_sgst',
    rows: [
      { item: 'Base Cabinet', qty: 10, rateMin: 1000, amount: 10000 },
      { item: 'Wall Loft', qty: 5, rateMin: 800, amount: 4000 },
    ],
  });
  state = qRes.state;
  assert.equal(qRes.quotation.quoteNo, 'QT-0001');
  assert.equal(qRes.quotation.subtotal, 14000);
  assert.equal(qRes.quotation.taxTotal, 2520);
  assert.equal(qRes.quotation.total, 16520);

  const pRes = convertQuotationToProject(state, qRes.quotation.id);
  state = pRes.state;
  assert.equal(pRes.project.quotedTotal, 16520);

  state = addProjectExpense(state, pRes.project.id, {
    category: 'material',
    description: 'Plywood sheets',
    amount: 6500,
  });
  state = addProjectExpense(state, pRes.project.id, {
    category: 'labour',
    description: 'Carpenter 2 days',
    amount: 2000,
  });
  state = addProjectAdvance(state, pRes.project.id, {
    amount: 5000,
    mode: 'upi',
  });

  const proj = state.projects.find((p) => p.id === pRes.project.id);
  const sum = summarizeProject(proj);
  assert.equal(sum.expenseTotal, 8500);
  assert.equal(sum.advanceTotal, 5000);
  assert.equal(sum.netProfit, 8020);
  assert.equal(sum.remainingToCollect, 11520);

  // Advance automatically posted a payment_in Khata event (-5000 balance)
  let balances = computePartyBalances(state);
  assert.equal(balances.rows[0].balance, -5000);

  // Convert quotation to invoice (posts +16520 debit to Khata -> net +11520 receivable)
  const invRes = createInvoiceFromQuotation(state, qRes.quotation.id);
  state = invRes.state;
  assert.equal(invRes.invoice.invoiceNo, 'INV-0001');
  assert.equal(invRes.invoice.cgst, 1260);
  assert.equal(invRes.invoice.sgst, 1260);
  assert.equal(invRes.invoice.igst, 0);

  balances = computePartyBalances(state);
  assert.equal(balances.totalReceivable, 11520);

  const reminder = buildPartyWhatsAppReminder({
    party: balances.rows[0].party,
    balance: 11520,
    businessProfile: state.businessProfile,
    lang: 'en',
  });
  assert.ok(reminder.includes('verma@upi'));
  assert.ok(reminder.includes('11,520'));

  state = recordInvoicePayment(state, invRes.invoice.id, { amount: 11520, mode: 'upi' });
  const updatedInv = state.invoices.find((i) => i.id === invRes.invoice.id);
  assert.equal(updatedInv.status, 'paid');
  assert.equal(computePartyBalances(state).totalReceivable, 0);
});

test('Append-only Party Khata voiding reverses entry without deleting history', () => {
  let state = createEmptyBizState();
  const ensured = ensurePartyByName(state, 'Gupta Traders', '9988776655', 'customer');
  state = ensured.state;
  const pid = ensured.party.id;

  state = addKhataEvent(state, { partyId: pid, kind: 'debit', amount: 3000, note: 'Supply' });
  const evId = state.khataEvents[0].id;
  state = addKhataEvent(state, { partyId: pid, kind: 'payment_in', amount: 1000, mode: 'cash' });
  assert.equal(computePartyBalances(state).byParty[pid].balance, 2000);

  state = voidKhataEvent(state, evId, 'Wrong party');
  assert.equal(state.khataEvents.length, 3);
  assert.equal(computePartyBalances(state).byParty[pid].balance, -1000);
});

test('computeInvoiceTax handles IGST and zero tax cleanly', () => {
  const igst = computeInvoiceTax({ subtotal: 10000, gstRate: 18, taxType: 'igst' });
  assert.deepEqual(igst, { subtotal: 10000, cgst: 0, sgst: 0, igst: 1800, taxTotal: 1800, total: 11800 });

  const none = computeInvoiceTax({ subtotal: 10000, gstRate: 18, taxType: 'none' });
  assert.equal(none.total, 10000);
  assert.equal(none.taxTotal, 0);
});

test('parseBusinessEntryText extracts Hinglish project expenses and flags missing unit rates', () => {
  let state = createEmptyBizState();
  const p = ensurePartyByName(state, 'Sharma', '', 'customer');
  state = p.state;
  const q = createQuotationFromNote(state, { title: 'Sharma House', partyName: 'Sharma', rows: [{ item: 'Roof', qty: 1, rateMin: 50000 }] });
  state = convertQuotationToProject(q.state, q.quotation.id).state;

  const parsed = parseBusinessEntryText(
    'Aaj Sharma ji ke project mein 12 cement bags, 8 labour hours aur 1500 transport laga',
    { parties: state.parties, projects: state.projects }
  );
  assert.equal(parsed.actionKind, 'project_expense');
  assert.equal(parsed.partyName, 'Sharma');
  assert.ok(parsed.projectId);
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.items[0].qty, 12);
  assert.equal(parsed.items[1].category, 'labour');
  assert.equal(parsed.items[2].category, 'transport');
  assert.equal(parsed.items[2].amount, 1500);
  assert.ok(parsed.ambiguities.some((a) => /rate|amount/i.test(a)));
});

import {
  addOrUpdateInventoryItem,
  exportBizBackup,
  findItemByBarcodeOrSku,
  mergeBizStates,
  recordPurchaseBill,
  recordStockMovement,
  summarizeInventoryAndProfit,
} from '../../src/core/bizmitraStore.js';

test('Smart Inventory, Purchase Bills, Barcode Lookup, Profitability, and Conflict-Safe Backup Merge work end to end', () => {
  let state = createEmptyBizState();
  state = addOrUpdateInventoryItem(state, {
    name: 'MCB Switch 16A',
    sku: 'SKU-MCB-16',
    barcode: '8901234567890',
    unit: 'pcs',
    purchaseRate: 110,
    sellingRate: 160,
    stockQty: 4,
    lowStockThreshold: 5,
  });

  const hit = findItemByBarcodeOrSku(state, '8901234567890');
  assert.ok(hit);
  assert.equal(hit.name, 'MCB Switch 16A');

  const pbRes = recordPurchaseBill(state, {
    supplierName: 'Patel Electricals',
    billNo: 'PE-102',
    paidNow: false,
    items: [{ sku: '8901234567890', name: 'MCB Switch 16A', qty: 10, purchaseRate: 115 }],
  });
  state = pbRes.state;
  assert.equal(pbRes.bill.total, 1150);
  assert.equal(findItemByBarcodeOrSku(state, 'SKU-MCB-16').stockQty, 14);
  assert.equal(computePartyBalances(state).totalPayable, 1150);

  state = recordStockMovement(state, {
    itemId: hit.id,
    kind: 'sale_out',
    deltaQty: 2,
    unitRate: 160,
    note: 'Counter sale',
  });
  assert.equal(findItemByBarcodeOrSku(state, 'SKU-MCB-16').stockQty, 12);

  const summary = summarizeInventoryAndProfit(state);
  assert.equal(summary.totalSkus, 1);
  assert.equal(summary.lowStockCount, 0);
  assert.equal(summary.totalStockValueCost, 1380);
  assert.equal(summary.totalStockValueRetail, 1920);
  assert.equal(summary.totalPurchaseSpend, 1150);

  // Offline multi-device conflict-safe merge keeps immutable events from both devices
  const backupJson = exportBizBackup(state);
  let deviceB = createEmptyBizState();
  const partyB = ensurePartyByName(deviceB, 'Local Counter', '', 'customer');
  deviceB = addKhataEvent(partyB.state, { partyId: partyB.party.id, kind: 'debit', amount: 500, note: 'Device B entry' });

  const merged = mergeBizStates(deviceB, backupJson);
  assert.equal(merged.items.length, 1);
  assert.equal(merged.purchaseBills.length, 1);
  assert.equal(merged.khataEvents.length, 2);
  assert.equal(computePartyBalances(merged).totalReceivable, 500);
  assert.equal(computePartyBalances(merged).totalPayable, 1150);
});
