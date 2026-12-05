import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fillActiveChromeTab } from '../../src/utils/tabAutofill.js';

test('applicant payload is delivered only to verified, immutable document IDs', async t => {
  const calls = [];
  globalThis.chrome = {
    runtime: {},
    tabs: { query: (_q, cb) => cb([{ id: 4, url: 'https://portal.example/form' }]), sendMessage: () => assert.fail('unscoped fallback') },
    scripting: { executeScript: (options, cb) => {
      calls.push(options);
      if (calls.length === 1) return cb([
        { frameId: 0, documentId: 'top-doc', result: { allowed: true, origin: 'https://portal.example' } },
        { frameId: 1, documentId: 'same-doc', result: { allowed: true, origin: 'https://portal.example' } },
        { frameId: 2, documentId: 'ad-doc', result: { allowed: false, origin: 'https://ad.example' } },
      ]);
      assert.deepEqual(options.target.documentIds, ['top-doc', 'same-doc']);
      assert.equal(options.target.allFrames, undefined);
      cb(options.files ? [] : [{ result: { ok: true, filledCount: 2 } }]);
    } },
  };
  t.after(() => { delete globalThis.chrome; });
  const result = await fillActiveChromeTab({ name: 'APPLICANT' });
  assert.equal(calls[0].args, undefined);
  assert.equal(result.filledCount, 2);
});

test('injection failure never broadcasts applicant data', async t => {
  globalThis.chrome = { runtime: {}, tabs: { query: (_q, cb) => cb([{ id: 4 }]), sendMessage: () => assert.fail('broadcast leak') },
    scripting: { executeScript: (_o, cb) => { chrome.runtime.lastError = { message: 'denied' }; cb(); delete chrome.runtime.lastError; } } };
  t.after(() => { delete globalThis.chrome; });
  assert.equal((await fillActiveChromeTab({ name: 'PRIVATE' })).reason, 'permission_required');
});

test('cross-origin and opaque child frames never install a customer-data handler', () => {
  const source = readFileSync(new URL('../../extension/content.js', import.meta.url), 'utf8');
  for (const origin of ['https://ads.example', 'null']) {
    const child = { origin, location: { origin }, top: { location: { origin: 'https://portal.example' } } };
    vm.runInNewContext(source, { window: child, chrome: { runtime: { onMessage: { addListener: () => assert.fail('unsafe handler installed') } } } });
    assert.equal(child.__formMitraHandle, undefined);
  }
});

test('unreachable child frames do not prevent safe top-document filling', async t => {
  globalThis.chrome = { runtime: {}, tabs: { query: (_q, cb) => cb([{ id: 4 }]) }, scripting: { executeScript: (options, cb) => {
    if (options.target.allFrames) {
      chrome.runtime.lastError = { message: 'Cannot access a child frame' }; cb(); delete chrome.runtime.lastError; return;
    }
    if (options.target.frameIds) return cb([{ frameId: 0, documentId: 'top', result: { allowed: true, origin: 'https://portal.example' } }]);
    assert.deepEqual(options.target.documentIds, ['top']);
    cb(options.files ? [] : [{ result: { ok: true, filledCount: 1 } }]);
  } } };
  t.after(() => { delete globalThis.chrome; });
  assert.equal((await fillActiveChromeTab({ name: 'PRIVATE' })).filledCount, 1);
});
