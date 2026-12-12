import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyBizState, recordPurchaseBill, addProjectExpense, deletePurchaseBill, mergeBizStates, exportBizBackup } from '../../src/core/bizmitraStore.js';

test('a purchase bill keeps the reviewed total and deleting it removes its project expense', () => {
  const base = { ...createEmptyBizState(), projects: [{ id: 'p1', name: 'Site', expenses: [], advances: [], createdAt: 1 }] };
  const { state, bill } = recordPurchaseBill(base, { supplierName: 'Anupam', items: [{ item: 'Shutter', amount: 1000 }], billTotal: 1180, sourceDocKey: 'doc' });
  assert.equal(bill.total, 1180);
  const logged = addProjectExpense(state, 'p1', { description: 'Anupam', amount: bill.total, sourceDocKey: 'doc', purchaseBillId: bill.id });
  assert.equal(logged.projects[0].expenses[0].sourceDocKey, 'doc');
  assert.ok(deletePurchaseBill(logged, bill.id).projects[0].expenses[0].deletedAt);
  assert.equal(mergeBizStates(createEmptyBizState(), exportBizBackup(logged)).projects[0].expenses[0].sourceDocKey, 'doc');
});
