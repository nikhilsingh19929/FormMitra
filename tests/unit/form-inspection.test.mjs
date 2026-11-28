import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

function inspect(labels) {
  let listener;
  const inputs = labels.map((label, index) => ({ id: `field_${index}`, type: 'text', name: '', required: index === 0, value: 'PRESERVE THIS', getAttribute: () => '', closest: () => null }));
  const context = { window: {}, CSS: { escape: x => x }, chrome: { runtime: { onMessage: { addListener: fn => { listener = fn; } } } }, document: {
    querySelector: selector => { const index = Number(selector.match(/field_(\d+)/)?.[1]); return Number.isInteger(index) ? { innerText: labels[index] } : null; },
    querySelectorAll: () => inputs,
  } };
  vm.runInNewContext(readFileSync(new URL('../../extension/content.js', import.meta.url), 'utf8'), context);
  let result; listener({ type: 'FORMMITRA_INSPECT' }, {}, response => { result = response; });
  assert.ok(inputs.every(input => input.value === 'PRESERVE THIS'));
  return JSON.parse(JSON.stringify(result));
}

test('Name as per PAN means applicant name, never PAN number', () => {
  const result = inspect(['Name as per PAN', 'PAN Number', 'Billing Name']);
  assert.deepEqual(result.fields, [{ key: 'name', required: true }, { key: 'panNumber', required: false }]);
});

test('required Hindi relationship fields are identified without reading applicant values', () => {
  const result = inspect(['पिता का नाम', 'पिन कोड']);
  assert.deepEqual(result.fields, [{ key: 'fatherName', required: true }, { key: 'pincode', required: false }]);
});
