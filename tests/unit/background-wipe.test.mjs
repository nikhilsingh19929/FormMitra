import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';
import * as storage from '../../src/utils/whatsappBatchStore.js';

test('an in-flight WhatsApp commit cannot restore a batch after Clear & Next', async t => {
  const factory = new IDBFactory();
  globalThis.indexedDB = factory;
  t.after(() => { delete globalThis.indexedDB; delete globalThis.chrome; });
  await storage.getLatestBatch();
  const db = await new Promise(resolve => { const req = factory.open(storage.DB_NAME, 3); req.onsuccess = () => resolve(req.result); });
  await new Promise(resolve => {
    const tx = db.transaction('pendingChunks', 'readwrite');
    tx.objectStore('pendingChunks').put({ batchId: 'private', customerEpoch: 0, createdAt: Date.now(), total: 1, pagesByIndex: { 0: { id: 'p1', bytes: new ArrayBuffer(2) } } });
    tx.oncomplete = resolve;
  }); db.close();
  let calls = 0, release, markPaused;
  const paused = new Promise(resolve => { markPaused = resolve; });
  const wrapper = { open(...args) {
    const req = factory.open(...args);
    if (++calls !== 2) return req;
    return new Proxy(req, { get: (target, key) => Reflect.get(target, key, target), set(target, key, value) {
      if (key === 'onsuccess') { target.onsuccess = () => { release = () => value(); markPaused(); }; return true; }
      return Reflect.set(target, key, value, target);
    } });
  } };
  let listener;
  const chrome = { sidePanel: { setPanelBehavior: async () => {} }, runtime: { onMessage: { addListener: fn => { listener = fn; } }, sendMessage: async () => {} },
    storage: { session: { set: async () => {}, remove: async () => {} }, local: { remove: async () => {} } } };
  globalThis.chrome = chrome;
  const context = { chrome, indexedDB: wrapper, console, atob, Uint8Array };
  vm.runInNewContext(readFileSync(new URL('../../extension/background.js', import.meta.url), 'utf8'), context);
  const ack = new Promise(resolve => listener({ type: 'FM_WA_COMMIT_BATCH', batchId: 'private', customerEpoch: 0, total: 1 }, {}, resolve));
  await paused;
  await storage.wipeActiveCustomerData();
  release();
  assert.equal((await ack).ok, false);
  assert.equal(await storage.getBatchById('private'), null);
  await assert.rejects(context.putPendingChunk('private', 0, 1, 'whatsapp', { id: 'p1' }, 0), /customer|cancel/i);
});
