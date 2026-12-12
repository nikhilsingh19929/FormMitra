import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyBizState } from '../../src/core/bizmitraStore.js';
import {
  blankPurchaseDraft,
  createProjectWithoutQuotation,
  hasBillExpense,
  linkDocumentToProject,
  linkLoggedExpensesToBill,
  purchaseDraftFromBill,
} from '../../src/core/projectLinks.js';

test('a project can start without a quotation and optionally add its customer', () => {
  const result = createProjectWithoutQuotation(createEmptyBizState(), { name: 'Kitchen remodel', partyName: 'Asha' });

  assert.equal(result.project.name, 'Kitchen remodel');
  assert.equal(result.project.quotedTotal, 0);
  assert.equal(result.project.quotationId, '');
  assert.ok(result.project.partyId);
  assert.equal(result.state.parties[0].name, 'Asha');
});

test('linking a quotation keeps its invoice linked and does not change quoted total', () => {
  const state = {
    ...createEmptyBizState(),
    projects: [{ id: 'project-1', name: 'Kitchen', quotationId: '', quotedTotal: 0, expenses: [], advances: [] }],
    quotations: [{ id: 'quote-1', partyId: 'party-1', partyName: 'Asha', total: 500 }],
    invoices: [{ id: 'invoice-1', quotationId: 'quote-1' }],
  };

  const next = linkDocumentToProject(state, { kind: 'quotation', id: 'quote-1' }, 'project-1');

  assert.equal(next.quotations[0].projectId, 'project-1');
  assert.equal(next.invoices[0].projectId, 'project-1');
  assert.equal(next.projects[0].quotationId, 'quote-1');
  assert.equal(next.projects[0].quotedTotal, 0);
});

test('manual and saved purchase bills produce editable purchase drafts', () => {
  const state = createEmptyBizState();
  const blank = blankPurchaseDraft(state.businessProfile);
  const bill = {
    id: 'bill-1',
    billNo: 'PB-1',
    sourceDocKey: 'scan-1',
    supplierName: 'Supplier',
    items: [{ name: 'Timber', qty: 2, rate: 50, amount: 100 }],
    snapshot: {
      supplierName: 'Supplier',
      phone: '123',
      header: { date: '12/12/2026' },
      rows: [{ id: 'row-1', item: 'Timber', qty: 2, rate: 50, amount: 100 }],
      sourceNote: { header: {}, rows: [] },
    },
  };
  const editing = purchaseDraftFromBill(state, bill);

  assert.equal(blank.purchase, true);
  assert.match(blank.sourceDocKey, /^manual-/);
  assert.equal(editing.editsBillId, 'bill-1');
  assert.equal(editing.purchase, true);
  assert.equal(editing.supplierName, 'Supplier');
  assert.equal(editing.rows[0].item, 'Timber');
});

test('scan expenses are linked to a bill only once and deleted entries stay untouched', () => {
  const state = {
    ...createEmptyBizState(),
    projects: [{
      id: 'project-1',
      expenses: [
        { id: 'expense-1', sourceDocKey: 'scan-1', amount: 100 },
        { id: 'expense-2', sourceDocKey: 'scan-1', purchaseBillId: 'older-bill', amount: 100 },
        { id: 'expense-3', sourceDocKey: 'scan-1', deletedAt: 1, amount: 100 },
      ],
      advances: [],
    }],
  };

  const next = linkLoggedExpensesToBill(state, 'scan-1', 'bill-1');

  assert.equal(next.projects[0].expenses[0].purchaseBillId, 'bill-1');
  assert.equal(next.projects[0].expenses[1].purchaseBillId, 'older-bill');
  assert.equal(next.projects[0].expenses[2].purchaseBillId, undefined);
  assert.equal(hasBillExpense(next.projects[0], 'bill-1'), true);
  assert.equal(state.projects[0].expenses[0].purchaseBillId, undefined);
});
