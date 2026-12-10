import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBusinessType, docFormatOptions, INVOCATIONS } from '../../src/core/businessTypes.js';
import { createEmptyBizState, loadBizState, saveBizState } from '../../src/core/bizmitraStore.js';

test('business presets suggest terms but do not change the business work type', () => {
  const first = applyBusinessType({ name: 'My Shop' }, 'hardware', 'en');
  assert.equal(first.businessCategory, 'hardware');
  assert.equal(first.workType, undefined);

  const changedPreset = applyBusinessType(first, 'garments', 'hi');
  assert.equal(changedPreset.businessCategory, 'garments');
  assert.equal(changedPreset.workType, undefined);
  assert.notEqual(changedPreset.terms, first.terms);

  const custom = applyBusinessType({ ...changedPreset, workType: 'My tailoring shop', terms: 'Custom terms' }, 'kirana');
  assert.equal(custom.workType, 'My tailoring shop');
  assert.equal(custom.terms, 'Custom terms');

  const cleared = applyBusinessType(custom, '');
  assert.equal(cleared.businessCategory, '');
  assert.equal(cleared.workType, 'My tailoring shop');
  assert.equal(cleared.terms, 'Custom terms');
});

test('selected business category survives local BizMitra save and reload', () => {
  const state = createEmptyBizState();
  state.businessProfile = applyBusinessType(state.businessProfile, 'pharmacy', 'hi');
  state.businessProfile.invocation = 'ॐ';
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  };

  assert.equal(saveBizState(state, storage), true);
  assert.equal(loadBizState(storage).businessProfile.businessCategory, 'pharmacy');
  assert.equal(loadBizState(storage).businessProfile.invocation, 'ॐ');
});

test('document format options use the selected business preset and localized alternatives', () => {
  assert.deepEqual(docFormatOptions('quotation', 'contractor', 'en')[0], { id: '', label: 'Work Quotation' });
  assert.ok(docFormatOptions('quotation', 'contractor', 'en').some(option => option.id === 'estimate' && option.label === 'Estimate'));
  assert.deepEqual(docFormatOptions('invoice', 'kirana', 'hi')[0], { id: '', label: 'कैश मेमो' });
  assert.deepEqual(docFormatOptions('quotation', '', 'en')[0], { id: '', label: 'Quotation' });
});

test('unsupported numeric invocation is not offered as a header line', () => {
  assert.equal(INVOCATIONS.includes('786'), false);
});
