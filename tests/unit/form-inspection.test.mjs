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

test('empty child iframe does not hijack sendResponse over onMessage', () => {
  let listener;
  const topWin = { top: null };
  const childWin = { top: topWin };
  const context = {
    window: childWin,
    CSS: { escape: x => x },
    chrome: { runtime: { onMessage: { addListener: fn => { listener = fn; } } } },
    document: { querySelector: () => null, querySelectorAll: () => [] },
  };
  vm.runInNewContext(readFileSync(new URL('../../extension/content.js', import.meta.url), 'utf8'), context);
  let called = false;
  listener({ type: 'FORMMITRA_FILL', payload: { name: 'RAVI SHARMA' } }, {}, () => { called = true; });
  assert.equal(called, false);
  assert.equal(typeof childWin.__formMitraHandle, 'function');
});

test('inspects open shadow DOM, file upload inputs, fuzzy state abbrev match, and detects failed read-back resets', () => {
  let listener;
  const shadowInput = {
    id: 'sh_mob',
    tagName: 'INPUT',
    type: 'text',
    name: 'mobile',
    required: true,
    value: '',
    getAttribute: () => '',
    closest: () => null,
    dispatchEvent: () => {},
  };
  const fileInput = {
    id: 'up_photo',
    tagName: 'INPUT',
    type: 'file',
    name: 'photo_upload',
    required: true,
    value: '',
    getAttribute: () => '',
    closest: () => null,
  };
  const stateSelect = {
    id: 'st_sel',
    tagName: 'SELECT',
    type: 'select-one',
    name: 'state',
    value: '',
    options: [{ value: '', text: 'Select' }, { value: 'MH', text: 'MH' }],
    getAttribute: () => '',
    closest: () => null,
    dispatchEvent: () => {},
  };
  const hostWithShadow = {
    shadowRoot: {
      querySelectorAll: (sel) => (sel === '*' ? [] : [shadowInput]),
    },
  };
  const docQueryAll = (sel) => {
    if (sel === '*') return [hostWithShadow];
    return [fileInput, stateSelect];
  };
  const labels = { sh_mob: 'Mobile Number*', up_photo: 'Upload Photograph*', st_sel: 'State' };
  const context = {
    window: {
      HTMLInputElement: { prototype: {} },
      HTMLSelectElement: { prototype: {} },
      HTMLTextAreaElement: { prototype: {} },
    },
    Event: function (t) { this.type = t; },
    CSS: { escape: x => x },
    chrome: { runtime: { onMessage: { addListener: fn => { listener = fn; } } } },
    document: {
      querySelector: selector => {
        const id = selector.match(/label\[for="([^"]+)"\]/)?.[1];
        return id && labels[id] ? { innerText: labels[id] } : null;
      },
      querySelectorAll: docQueryAll,
    },
  };
  vm.runInNewContext(readFileSync(new URL('../../extension/content.js', import.meta.url), 'utf8'), context);

  let inspectRes;
  listener({ type: 'FORMMITRA_INSPECT' }, {}, r => { inspectRes = r; });
  assert.ok(inspectRes.fields.some(f => f.key === 'mobile'));
  assert.ok(inspectRes.fields.some(f => f.key === 'attachment' && f.attachmentHint === 'photo'));

  // Simulate React clearing shadowInput.value immediately via getter/setter to test Read-Back validation
  Object.defineProperty(shadowInput, 'value', { get: () => '', set: () => {}, configurable: true });
  let fillRes;
  listener({ type: 'FORMMITRA_FILL', payload: { mobile: '9876543210', state: 'Maharashtra' } }, {}, r => { fillRes = r; });
  assert.equal(stateSelect.value, 'MH');
  assert.equal(fillRes.filledCount, 1);
  assert.equal(fillRes.failedCount, 1);
});
