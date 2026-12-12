import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyBizState, mergeBizStates, exportBizBackup } from '../../src/core/bizmitraStore.js';
import * as business from '../../src/core/businessDocuments.js';
import { formatPrecomputedAiNote, rowCheckReasons } from '../../src/utils/noteToTable.js';
import { mergePageMeta, localizeNote } from '../../src/utils/noteMeta.js';
const sync = await import('../../src/core/noteDocument.js').catch(() => ({}));

// Financial structure from the supplied photograph. Descriptions are the existing
// screenshot's OCR output, not a claim that its English transcription was correct.
// Recipient/header strings below are synthetic preservation probes, not inferred names.
export const example = () => ({
  kind: 'table', sourceDocKey: 'handwritten-99000',
  header: { invocation: 'श्री गणेशाय नमः', title: '', subtitle: 'Original header line', date: '11-12-26',
    customerName: 'Original customer — ग्राहक', customerAddress: 'Original address', customerPhone: '' },
  rows: [
    { id: 'wardrobe', sr: 1, item: 'Children wardrobe cupboard', measure: `7\'-0"x6\'-0"`, qty: null, rateMin: null, amount: 71000 },
    { id: 'tempo', sr: 2, item: 'Tempo and loading - unloading charge below\n6 pcs drawer', qty: 6, rateMin: null, amount: 3000 },
    { id: 'tiles', sr: 1, section: 'Flooring tiles dining area and -', item: 'Tiles removal hotel S cutting with ivory color with sand cement and - old tiles demolition with debris throwing', qty: null, rateMin: null, amount: 25000 },
  ], footer: { phone: '', grandTotal: 99000 }, docBlocks: [],
});
const sourceScan = () => ({ ...example(), writtenTotal: 99000 });

test('measured size stays a measurement and never invents a quantity', () => {
  const note = formatPrecomputedAiNote(example());
  assert.equal(note.rows[0].qty, null);
  assert.equal(note.rows[0].measure, `7\'-0"x6\'-0"`);
  assert.equal(note.rows[0].flag, false);
});

test('a written lump sum is valid with a quantity and no rate', () => {
  const draft = { ...business.createBusinessDraft(sourceScan(), {}), reviewed: true };
  assert.equal(draft.rows[1].pricingMode, 'fixed');
  const checked = business.checkBusinessDraft(draft);
  assert.equal(checked.total, 99000);
  assert.deepEqual(checked.errors, []);
  assert.deepEqual(rowCheckReasons({ item: 'Work', qty: 6, amount: 3000, rateMin: null }), []);
});

test('a section heading is preserved without forcing it to become a separately priced item', () => {
  const raw = example();
  raw.rows.splice(2, 0, { item:'Flooring tiles dining area and -',qty:null,rateMin:null,amount:null });
  const note = formatPrecomputedAiNote(raw);
  const draft = { ...business.createBusinessDraft({ ...note, writtenTotal:99000 }, {}), reviewed:true };
  assert.equal(draft.rows[2].pricingMode,'description');
  assert.equal(business.checkBusinessDraft(draft).total,99000);
  assert.deepEqual(business.checkBusinessDraft(draft).errors,[]);
});

test('blank numeric fields stay absent while a written zero remains zero', () => {
  const raw=example();raw.rows[0]={item:'Included work',qty:'',rateMin:'',amount:0};
  const note=formatPrecomputedAiNote(raw);
  assert.equal(note.rows[0].rateMin,null);
  assert.equal(note.rows[0].qty,null);
  assert.equal(note.rows[0].amount,0);
});

test('a new scan never borrows a pharmacy title and carries source recipient/header/date', () => {
  const draft = business.createBusinessDraft(sourceScan(), { workType: 'Medical / Pharmacy', invocation: 'OLD' });
  assert.equal(draft.title, '');
  assert.equal(draft.partyName, 'Original customer — ग्राहक');
  assert.equal(draft.customerAddress, 'Original address');
  assert.equal(draft.header.invocation, 'श्री गणेशाय नमः');
  assert.equal(draft.header.date, '11-12-26');
  const merged = mergePageMeta([example()]);
  assert.equal(merged.header.customerName, 'Original customer — ग्राहक');
});

test('reviewed quotation and invoice retain measurements, optional blanks and original header', () => {
  const first = business.saveBusinessDocument(createEmptyBizState(), { ...business.createBusinessDraft(sourceScan(), {}), reviewed: true });
  assert.deepEqual(first.errors, []);
  assert.equal(first.document.total, 99000);
  assert.equal(first.document.items[1].qty, 6);
  assert.equal(first.document.items[1].rate, null);
  const payload = business.businessDocumentPayload(first.state, { kind: 'quotation', id: first.document.id });
  assert.equal(payload.header.invocation, 'श्री गणेशाय नमः');
  assert.equal(payload.header.date, '11-12-26');
  assert.equal(payload.rows[0].measure, `7\'-0"x6\'-0"`);
  assert.equal(payload.footer.grandTotal, 99000);
  const next = business.convertBusinessQuotation(first.state, first.document.id);
  assert.equal(next.document.header.invocation, 'श्री गणेशाय नमः');
  assert.equal(next.document.sourceNote.header.customerName, 'Original customer — ग्राहक');
});

test('Excel, structured Word and business edits round trip without rewriting originals or prose', () => {
  assert.equal(typeof sync.normalizeNoteDocument, 'function');
  let note = example();
  note.rows[0].itemEn = 'English wardrobe';
  note.docBlocks = [{ id: 'note', type: 'paragraph', text: 'Original free text\nsecond line' }];
  note = sync.normalizeNoteDocument(note);
  note = sync.updateNoteRow(note, 0, 'amount', '72000', 'hi');
  let table = note.docBlocks.find(b => b.sourceRows);
  assert.equal(table.rows[1][table.columns.indexOf('amount')], '72000');
  note = sync.editWordTableCell(note, table.id, 1, table.columns.indexOf('item'), 'English wardrobe edited', 'en');
  assert.equal(note.rows[0].item, 'Children wardrobe cupboard');
  assert.equal(note.rows[0].itemEn, 'English wardrobe edited');
  const draft = business.createBusinessDraft({ ...localizeNote(note, 'en'), sourceDocKey: note.sourceDocKey, sourceNote: note, writtenTotal: 99000 }, {});
  draft.partyName = 'Edited customer'; draft.rows[1].amount = '2000';
  note = sync.applyBusinessDraftToNote(note, draft, 'en');
  assert.equal(note.header.customerName, 'Edited customer');
  assert.equal(note.rows[1].amount, '2000');
  assert.equal(note.rows[0].item, 'Children wardrobe cupboard');
  assert.equal(note.docBlocks.find(b => b.id === 'note').text, 'Original free text\nsecond line');
});

test('deleting a quotation survives old offline backups without deleting invoices or payments', () => {
  const first = business.saveBusinessDocument(createEmptyBizState(), { ...business.createBusinessDraft(sourceScan(), {}), reviewed: true });
  assert.ok(first.document);
  assert.equal(typeof business.deleteBusinessDocument, 'function');
  const ref = { kind: 'quotation', id: first.document.id };
  const removed = business.deleteBusinessDocument(first.state, ref);
  assert.equal(business.findBusinessDocument(removed.state, ref), null);
  const merged = mergeBizStates(removed.state, exportBizBackup(first.state));
  assert.equal(business.findBusinessDocument(merged, ref), null);
  const invoice = business.convertBusinessQuotation(first.state, ref.id);
  const paid = business.recordBusinessPayment(invoice.state, { kind: 'invoice', id: invoice.document.id }, { id: 'payment', amount: 1000, confirmed: true });
  const archived = business.deleteBusinessDocument(paid.state, ref);
  assert.equal(archived.state.invoices[0].total, 99000);
  assert.equal(archived.state.invoices[0].paidAmount, 1000);
  assert.equal(archived.state.businessPayments.length, 1);
});

test('reopening an English quotation preserves heading translations and original units', () => {
  const note=example();note.header.invocationEn='English salutation';note.header.subtitleEn='English subheading';note.rows[1].unit='नग';
  const draft=business.createBusinessDraft({...localizeNote(note,'en'),sourceNote:note,outputLang:'en',sourceDocKey:'translated',writtenTotal:99000},{});
  const saved=business.saveBusinessDocument(createEmptyBizState(),{...draft,reviewed:true});
  const reopened=business.businessDraftFromDocument(saved.document);
  const next=sync.applyBusinessDraftToNote(saved.document.sourceNote,reopened,'en');
  assert.equal(next.header.invocationEn,'English salutation');
  assert.equal(next.header.subtitleEn,'English subheading');
  assert.equal(next.rows[1].unit,'नग');
});

test('accepting a calculated total preserves the distinct original written total',()=>{
  const note=example();note.footer.grandTotal=98000;
  const draft={...business.createBusinessDraft({...note,sourceNote:note,writtenTotal:99000},{}),sourceWrittenTotal:98000,totalConfirmed:true,reviewed:true};
  const saved=business.saveBusinessDocument(createEmptyBizState(),draft);
  assert.equal(saved.document.sourceWrittenTotal,98000);
  assert.equal(saved.document.sourceNote.footer.sourceWrittenTotal,98000);
  assert.equal(business.businessDraftFromDocument(saved.document).sourceWrittenTotal,98000);
  assert.equal(saved.document.total,99000);
});

test('editing a project quotation preserves project linkage and approval status',()=>{
  const saved=business.saveBusinessDocument(createEmptyBizState(),{...business.createBusinessDraft(sourceScan(),{}),reviewed:true});
  saved.document.projectId='linked-project';saved.document.status='approved';
  const reopened={...business.businessDraftFromDocument(saved.document),reviewed:true,title:'Edited title'};
  const updated=business.saveBusinessDocument(saved.state,reopened);
  assert.equal(updated.document.projectId,'linked-project');
  assert.equal(updated.document.status,'approved');
});

test('English business exports use English prose while retaining its original source',()=>{
  const note=example();note.docBlocks=[{id:'terms',type:'paragraph',text:'मूळ मजकूर',textEn:'Original English prose'}];
  const saved=business.saveBusinessDocument(createEmptyBizState(),{...business.createBusinessDraft({...note,sourceNote:note,writtenTotal:99000,outputLang:'en'},{}),reviewed:true});
  const payload=business.businessDocumentPayload(saved.state,{kind:'quotation',id:saved.document.id},{lang:'en'});
  assert.equal(payload.docBlocks.find(block=>block.id==='terms').text,'Original English prose');
  assert.equal(saved.document.sourceNote.docBlocks.find(block=>block.id==='terms').text,'मूळ मजकूर');
});

test('pre-save draft payload, blank optional customer/date, clean sections, and invoice/project deletion work cleanly',async()=>{
  const state = createEmptyBizState();
  state.businessProfile = { ...state.businessProfile, businessCategory: 'pharmacy', workType: 'Medical / Pharmacy' };
  const note = example();
  note.header = { ...note.header, customerName: '', date: '', title: 'साईट फार्चून 502', customerAddress: 'साईट फार्चून 502' };
  note.rows[0].item = `Children wardrobe cupboard 7\'-0"x6\'-0"`;
  note.rows.splice(2, 0, { id: 'sec-hd', item: 'Flooring tiles dining area and -', qty: null, rateMin: null, amount: null });
  const draft = business.createBusinessDraft({ ...note, sourceNote: note, writtenTotal: 99000 }, state.businessProfile);
  const draftPay = business.businessDraftPayload(state, draft, { lang: 'en' });
  const flatText = JSON.stringify(draftPay);
  assert.ok(!flatText.includes('Medical / Pharmacy'));
  assert.ok(!flatText.includes('Customer name: Customer name'));
  assert.equal(draftPay.header.date, '');
  assert.equal(draftPay.header.subtitle, 'Original header line');
  assert.ok(!flatText.includes('Paid: INR 0.00'));
  assert.match(draftPay.header.title, /^Quotation/);

  const saved = business.saveBusinessDocument(state, { ...draft, reviewed: true });
  const inv = business.convertBusinessQuotation(saved.state, saved.document.id);
  const blocked = business.deleteBusinessDocument(inv.state, { kind: 'quotation', id: saved.document.id }, { protectLinked: true });
  assert.ok(blocked.errors.some(e => e.code === 'linked_invoice'));

  const deletedInv = business.deleteBusinessDocument(inv.state, { kind: 'invoice', id: inv.document.id }, { protectLinked: true });
  assert.deepEqual(deletedInv.errors, []);
  assert.equal(business.findBusinessDocument(deletedInv.state, { kind: 'invoice', id: inv.document.id }), null);
  assert.equal(deletedInv.state.quotations[0].invoiceId, '');

  const { convertQuotationToProject, deleteProject } = await import('../../src/core/bizmitraStore.js');
  const projRes = convertQuotationToProject(deletedInv.state, saved.document.id);
  assert.ok(projRes.project);
  const delProj = deleteProject(projRes.state, projRes.project.id);
  assert.equal(delProj.deleted, true);
  assert.ok(delProj.state.projects[0].deletedAt);
  const mergedProj = mergeBizStates(delProj.state, exportBizBackup(projRes.state));
  assert.ok(mergedProj.projects[0].deletedAt);
});

test('delete and revert controls protect linked parties and reverse expenses, advances, payments, inventory, and purchase bills cleanly', async () => {
  const store = await import('../../src/core/bizmitraStore.js');
  let state = createEmptyBizState();
  state = store.addOrUpdateParty(state, { name: 'Alpha Traders', phone: '9876543210', kind: 'both' });
  const partyId = state.parties[0].id;
  const pb = store.recordPurchaseBill(state, { supplierName: 'Alpha Traders', billNo: 'PB-1', paidNow: true, items: [{ name: 'Cement', qty: 10, purchaseRate: 300 }] });
  state = pb.state;
  assert.equal(state.items[0].stockQty, 10);
  // Linked party cannot be deleted while purchase bill / khata exists.
  assert.equal(store.deleteParty(state, partyId, { protectLinked: true }).deleted, false);
  // Deleting purchase bill reverses stock and voids khata events.
  state = store.deletePurchaseBill(state, pb.bill.id);
  assert.ok(state.purchaseBills[0].deletedAt);
  assert.equal(state.items[0].stockQty, 0);
  assert.equal(store.computePartyBalances(state).totalPayable, 0);
  // Now party can be deleted cleanly and item can be deleted.
  const delParty = store.deleteParty(state, partyId, { protectLinked: true });
  assert.equal(delParty.deleted, true);
  state = store.deleteInventoryItem(delParty.state, state.items[0].id);
  assert.ok(state.items[0].deletedAt);

  // Project expense delete & advance revert + invoice payment void
  const q = store.createQuotationFromNote(createEmptyBizState(), { partyName: 'Ramesh', rows: [{ item: 'Painting', qty: 10, rateMin: 100, amount: 1000 }] });
  const p = store.convertQuotationToProject(q.state, q.quotation.id);
  let pState = store.addProjectExpense(p.state, p.project.id, { description: 'Primer', amount: 200 });
  pState = store.addProjectAdvance(pState, p.project.id, { amount: 400, mode: 'upi' });
  const inv = store.createInvoiceFromQuotation(pState, q.quotation.id);
  pState = inv.state;
  assert.equal(pState.invoices[0].paidAmount, 400);
  pState = store.deleteProjectExpense(pState, p.project.id, pState.projects[0].expenses[0].id);
  assert.equal(store.summarizeProject(pState.projects[0]).expenseTotal, 0);
  pState = store.revertProjectAdvance(pState, p.project.id, pState.projects[0].advances[0].id);
  assert.equal(store.summarizeProject(pState.projects[0]).advanceTotal, 0);
  assert.equal(pState.invoices[0].paidAmount, 0);

  const paid = business.recordBusinessPayment(pState, { kind: 'invoice', id: pState.invoices[0].id }, { id: 'pay-rev', amount: 500, mode: 'cash', confirmed: true });
  assert.equal(paid.document.paidAmount, 500);
  const voided = business.voidBusinessPayment(paid.state, { kind: 'invoice', id: pState.invoices[0].id }, 'pay-rev');
  assert.equal(voided.document.paidAmount, 0);
});
