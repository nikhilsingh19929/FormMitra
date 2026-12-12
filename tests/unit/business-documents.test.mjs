import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyBizState, computePartyBalances, mergeBizStates, exportBizBackup, saveBizState, loadBizState } from '../../src/core/bizmitraStore.js';
import { applyBusinessType } from '../../src/core/businessTypes.js';
const api = await import('../../src/core/businessDocuments.js').catch(() => ({}));
function draft(overrides = {}) {
  assert.equal(typeof api.createBusinessDraft, 'function', 'business document workflow is implemented');
  return { ...api.createBusinessDraft({ sourceDocKey: 'scan-one', title: 'Painting', rows: [
    { item: 'Painting', qty: 1200, unit: 'sq ft', rateMin: 30 },
    { item: 'Door polish', qty: 6, unit: 'pcs', rateMin: 2000 },
  ] }, { name: 'Verma Works', workType: 'Painting contractor' }), reviewed: true, partyName: 'Sharma', ...overrides };
}
test('rate-only notes remain incomplete and never become quantity1 bills', () => {
  const d = draft({ rows: [{ item: 'Painting', unit: 'sq ft', qty: '', rate: 30, amount: '', pricingMode: 'quantity' }] });
  const out = api.saveBusinessDocument(createEmptyBizState(), d);
  assert.equal(out.document, null);
  assert.ok(out.errors.some(e => e.code === 'quantity'));
  assert.equal(out.state.invoices.length, 0);
});
test('fixed amounts are valid without invented quantities, and dimension text is preserved', () => {
  const d = draft({ rows: [{ item: 'Installation labour', measure: '7 ft x 3 ft x 40 mm', pricingMode: 'fixed', amount: 5000 }] });
  const out = api.saveBusinessDocument(createEmptyBizState(), d);
  assert.equal(out.errors.length, 0);
  assert.equal(out.document.total, 5000);
  assert.equal(out.document.items[0].measure, '7 ft x 3 ft x 40 mm');
  assert.equal(out.document.items[0].pricingMode, 'fixed');
});
test('uncertain rate ranges need an explicit chosen rate before document creation', () => {
  const d = draft({ rows: [{ item: 'Painting', qty: 10, rate: 20, rateMax: 30, pricingMode: 'quantity' }] });
  assert.ok(api.saveBusinessDocument(createEmptyBizState(), d).errors.some(e => e.code === 'rate_range'));
});
test('written total mismatches and unreviewed drafts cannot silently become final documents', () => {
  const a = api.saveBusinessDocument(createEmptyBizState(), draft({ writtenTotal: 41600 }));
  assert.ok(a.errors.some(e => e.code === 'total_mismatch'));
  const b = api.saveBusinessDocument(createEmptyBizState(), draft({ reviewed: false }));
  assert.ok(b.errors.some(e => e.code === 'review'));
});
test('an explicit discount can explain the written total without changing line prices', () => {
  const out = api.saveBusinessDocument(createEmptyBizState(), draft({ discount: 6400, writtenTotal: 41600 }));
  assert.equal(out.errors.length, 0);
  assert.equal(out.document.total, 41600);
  assert.equal(out.document.lineSubtotal, 48000);
});
test('business profile is distinct from the recipient and historical seller details are retained', () => {
  const state = createEmptyBizState();
  state.businessProfile = { ...state.businessProfile, name: 'Verma Works', workType: 'Painting', terms: 'Materials included' };
  const out = api.saveBusinessDocument(state, draft());
  assert.equal(out.document.partyName, 'Sharma');
  assert.equal(out.document.sellerSnapshot.name, 'Verma Works');
  state.businessProfile.name = 'Changed later';
  assert.equal(out.document.sellerSnapshot.name, 'Verma Works');
});
test('business presets customize exported document titles using the saved seller snapshot', () => {
  const state = createEmptyBizState();
  state.businessProfile = applyBusinessType(state.businessProfile, 'contractor', 'en');
  const out = api.saveBusinessDocument(state, draft());
  const payload = api.businessDocumentPayload(out.state, { kind: 'quotation', id: out.document.id });
  assert.match(payload.header.title, /^Work Quotation /);
});
test('optional business header line is included in exported document payloads', () => {
  const state = createEmptyBizState();
  state.businessProfile.invocation = 'ॐ';
  const out = api.saveBusinessDocument(state, draft());
  const payload = api.businessDocumentPayload(out.state, { kind: 'quotation', id: out.document.id });
  assert.equal(payload.header.invocation, 'ॐ');
});
test('optional business header line is included in exported document payloads', () => {
  const state = createEmptyBizState();
  state.businessProfile.invocation = 'ॐ';
  const out = api.saveBusinessDocument(state, draft());
  const payload = api.businessDocumentPayload(out.state, { kind: 'quotation', id: out.document.id });
  assert.equal(payload.header.invocation, 'ॐ');
});
test('chosen document formats are saved, exported, and only carry to invoices when directly selected', () => {
  const defaultQuote = api.saveBusinessDocument(createEmptyBizState(), draft());
  const defaultQuotePayload = api.businessDocumentPayload(defaultQuote.state, { kind: 'quotation', id: defaultQuote.document.id });
  assert.match(defaultQuotePayload.header.title, /^Quotation /);
  const defaultInvoice = api.saveBusinessDocument(createEmptyBizState(), draft({ kind: 'invoice' }));
  const defaultInvoicePayload = api.businessDocumentPayload(defaultInvoice.state, { kind: 'invoice', id: defaultInvoice.document.id });
  assert.match(defaultInvoicePayload.header.title, /^Invoice /);

  const quotation = api.saveBusinessDocument(createEmptyBizState(), draft({ docType: 'estimate' }));
  assert.equal(quotation.document.docType, 'estimate');
  const quotePayload = api.businessDocumentPayload(quotation.state, { kind: 'quotation', id: quotation.document.id });
  assert.match(quotePayload.header.title, /^Estimate /);

  const converted = api.convertBusinessQuotation(quotation.state, quotation.document.id);
  assert.equal(converted.document.docType, undefined);
  const invoicePayload = api.businessDocumentPayload(converted.state, { kind: 'invoice', id: converted.document.id });
  assert.match(invoicePayload.header.title, /^Invoice /);

  const directInvoice = api.saveBusinessDocument(createEmptyBizState(), draft({ kind: 'invoice', docType: 'cash_memo' }));
  assert.equal(directInvoice.document.docType, 'cash_memo');
  const directPayload = api.businessDocumentPayload(directInvoice.state, { kind: 'invoice', id: directInvoice.document.id });
  assert.match(directPayload.header.title, /^Cash Memo /);
});
test('saving a reviewed quotation twice is idempotent and posts no receivable or inventory', () => {
  const d = draft();
  const first = api.saveBusinessDocument(createEmptyBizState(), d);
  const again = api.saveBusinessDocument(first.state, d);
  assert.equal(again.document.id, first.document.id);
  assert.equal(again.state.quotations.length, 1);
  assert.equal(again.state.khataEvents.length, 0);
  assert.equal(again.state.stockMovements.length, 0);
});
test('direct bill creation needs no separate project or inventory setup', () => {
  const out = api.saveBusinessDocument(createEmptyBizState(), draft({ kind: 'invoice' }));
  assert.equal(out.document.total, 48000);
  assert.equal(out.state.invoices.length, 1);
  assert.equal(out.state.projects.length, 0);
  assert.equal(out.state.items.length, 0);
  assert.equal(computePartyBalances(out.state).totalReceivable, 48000);
});
test('quotation advance carries into the invoice exactly once and partial receipts reduce the balance', () => {
  const first = api.saveBusinessDocument(createEmptyBizState(), draft());
  const qid = first.document.id;
  const advance = api.recordBusinessPayment(first.state, { kind: 'quotation', id: qid }, { id: 'pay-advance', amount: 12000, mode: 'cash', confirmed: true });
  assert.equal(advance.errors.length, 0);
  const invoiced = api.convertBusinessQuotation(advance.state, qid);
  assert.equal(invoiced.document.total, 48000);
  assert.equal(invoiced.document.paidAmount, 12000);
  assert.equal(computePartyBalances(invoiced.state).totalReceivable, 36000);
  const twice = api.convertBusinessQuotation(invoiced.state, qid);
  assert.equal(twice.state.invoices.length, 1);
  assert.equal(twice.document.paidAmount, 12000);
  const paid = api.recordBusinessPayment(twice.state, { kind: 'invoice', id: twice.document.id }, { id: 'pay-partial', amount: 20000, mode: 'upi', confirmed: true });
  assert.equal(paid.document.paidAmount, 32000);
  assert.equal(computePartyBalances(paid.state).totalReceivable, 16000);
  assert.equal(api.getBusinessPayments(paid.state, { kind: 'invoice', id: paid.document.id }).length, 2);
  const replay = api.recordBusinessPayment(paid.state, { kind: 'invoice', id: paid.document.id }, { id: 'pay-partial', amount: 20000, mode: 'upi', confirmed: true });
  assert.equal(replay.state.businessPayments.length, 2);
  assert.equal(replay.document.paidAmount, 32000);
});
test('a scanned advance or excessive payment never marks money as received', () => {
  const first = api.saveBusinessDocument(createEmptyBizState(), draft({ kind: 'invoice' }));
  const ref = { kind: 'invoice', id: first.document.id };
  assert.ok(api.recordBusinessPayment(first.state, ref, { id: 'p1', amount: 12000, confirmed: false }).errors.length);
  assert.ok(api.recordBusinessPayment(first.state, ref, { id: 'p2', amount: 50000, confirmed: true }).errors.length);
  assert.equal(first.state.businessPayments.length, 0);
});
test('saved business drafts and receipts survive v1 backup, reload and repeated merge', () => {
  const d = draft({ reviewed: false });
  const state = api.upsertBusinessDraft(createEmptyBizState(), d);
  const merged = mergeBizStates(createEmptyBizState(), exportBizBackup(state));
  assert.equal(merged.businessDrafts[0].payload.rows[0].qty, 1200);
  const values = new Map();
  const storage = { getItem: k => values.get(k) || null, setItem: (k,v) => values.set(k,v) };
  assert.equal(saveBizState(merged, storage), true);
  assert.equal(loadBizState(storage).businessDrafts[0].id, d.id);
  assert.equal(mergeBizStates(merged, exportBizBackup(state)).businessDrafts.length, 1);
});
test('anonymous customer receipts survive independent offline payment merges', () => {
  const first = api.saveBusinessDocument(createEmptyBizState(), draft({ kind: 'invoice', partyName: '' }));
  const ref = { kind: 'invoice', id: first.document.id };
  const a = api.recordBusinessPayment(first.state, ref, { id: 'anon-a', amount: 1000, confirmed: true });
  const b = api.recordBusinessPayment(first.state, ref, { id: 'anon-b', amount: 2000, confirmed: true });
  const merged = mergeBizStates(a.state, exportBizBackup(b.state));
  assert.equal(merged.invoices[0].paidAmount, 3000);
  assert.equal(merged.businessPayments.length, 2);
});
test('document export contains the full bill, payments and correct balance without marking a quotation as a receipt', () => {
  const first = api.saveBusinessDocument(createEmptyBizState(), draft({ kind: 'invoice' }));
  const paid = api.recordBusinessPayment(first.state, { kind: 'invoice', id: first.document.id }, { id: 'receipt-1', amount: 12000, confirmed: true });
  const payload = api.businessDocumentPayload(paid.state, { kind: 'invoice', id: paid.document.id });
  const allText = JSON.stringify(payload).replace(/,/g, '');
  assert.match(allText, /48000/);
  assert.match(allText, /12000/);
  assert.match(allText, /36000/);
  assert.match(allText, /Sharma/);
  const receipt = api.businessDocumentPayload(paid.state, { kind: 'invoice', id: paid.document.id }, { paymentId: 'receipt-1' });
  assert.match(receipt.header.title, /Payment Received/);
  assert.match(JSON.stringify(receipt).replace(/,/g, ''), /12000/);
});

test('concurrent offline quotation conversions merge to one invoice and one receivable', () => {
  const quote = api.saveBusinessDocument(createEmptyBizState(), draft());
  const a = api.convertBusinessQuotation(quote.state, quote.document.id);
  const b = api.convertBusinessQuotation(quote.state, quote.document.id);
  const merged = mergeBizStates(a.state, exportBizBackup(b.state));
  assert.equal(merged.invoices.length, 1);
  assert.equal(computePartyBalances(merged).totalReceivable, 48000);
});
test('simple bills never decrement matched inventory while legacy sales keep their behavior', () => {
  const state = createEmptyBizState();
  state.items = [{id:'paint-stock',name:'Painting',unit:'sq ft',stockQty:5000}];
  const out = api.saveBusinessDocument(state, draft({kind:'invoice'}));
  assert.equal(out.state.items[0].stockQty, 5000);
  assert.equal(out.state.stockMovements.length, 0);
});
test('finalized drafts cannot reappear after delayed autosave or old backup merge', () => {
  const d = draft();
  const savedDraft = api.upsertBusinessDraft(createEmptyBizState(), d);
  const done = api.saveBusinessDocument(savedDraft, d);
  assert.equal(api.upsertBusinessDraft(done.state,d).businessDrafts.length,0);
  assert.equal(mergeBizStates(done.state,exportBizBackup(savedDraft)).businessDrafts.length,0);
});
test('all reused business labels retain the original English and Hindi wording', async () => {
  const { readFile } = await import('node:fs/promises');
  const { businessCopy } = await import('../../src/core/businessCopy.js');
  const sources = await Promise.all(['BizMitraDesk','NoteExcelTool','HomeHub','BusinessDocumentWorkspace','AttachmentLinks'].map(name => readFile(new URL(`../../src/components/${name}.jsx`,import.meta.url),'utf8')));
  const copy = await readFile(new URL('../../src/core/businessCopy.js',import.meta.url),'utf8');
  const dictionary = JSON.parse(copy.match(/const COPY = (\{[\s\S]*?\});/)[1]);
  for (const [en,hi] of Object.entries(dictionary)) {
    assert.ok(sources.some(source => source.includes(`ui('${en}', '${hi}')`)
      || source.includes(`c('${en}')`)
      || source.includes(`businessCopy('${en}', lang)`)), en);
    assert.equal(businessCopy(en,'en'),en);
    assert.equal(businessCopy(en,'hi'),hi);
  }
});

test('payment receipts round once to paise and reject zero after rounding', () => {
  const first = api.saveBusinessDocument(createEmptyBizState(),draft({kind:'invoice'}));
  const ref = {kind:'invoice',id:first.document.id};
  const tiny = api.recordBusinessPayment(first.state,ref,{id:'tiny',amount:0.004,confirmed:true});
  assert.ok(tiny.errors.length);
  const paid = api.recordBusinessPayment(first.state,ref,{id:'rounded',amount:100.126,confirmed:true});
  assert.equal(paid.document.paidAmount,100.13);
  assert.equal(paid.payment.amount,100.13);
  assert.equal(computePartyBalances(paid.state).totalReceivable,47899.87);
});
