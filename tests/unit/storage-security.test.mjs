import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import * as storage from '../../src/utils/whatsappBatchStore.js';

function open() {
  return new Promise((resolve, reject) => { const req = indexedDB.open('FormMitraScanDB', 3); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}
async function seed(records) {
  const db = await open();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(Object.keys(records), 'readwrite');
    for (const [name, rows] of Object.entries(records)) for (const row of rows) tx.objectStore(name).put(row);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  }); db.close();
}
async function all(name) {
  const db = await open();
  const result = await new Promise(resolve => { const req = db.transaction(name).objectStore(name).getAll(); req.onsuccess = () => resolve(req.result); });
  db.close(); return result.filter(row => row.id !== 'customer_epoch');
}
async function setup(t) {
  globalThis.indexedDB = new IDBFactory();
  t.after(() => { delete globalThis.indexedDB; delete globalThis.chrome; });
  await storage.getLatestBatch();
}

test('startup expiry removes stale data with 1h/24h TTLs and filters parked customers individually', async t => {
  await setup(t);
  const now = Date.now(), hour = 3600000;
  await seed({
    batches: [{ id: 'old', updatedAt: now - hour }, { id: 'new', updatedAt: now - 10 }, { id: 'undated' }],
    pendingChunks: [{ batchId: 'partial', updatedAt: now - hour }, { batchId: 'fresh', createdAt: now }],
    ocrCache: [{ key: 'old', savedAt: now - 24 * hour }, { key: 'fresh', savedAt: now - hour }],
    trayState: [{ id: 'active_workspace', updatedAt: now - hour }, { id: 'current_tray' },
      { id: 'parked_customers', updatedAt: now, items: [{ id: 'old', parkedAt: now - hour }, { id: 'new', parkedAt: now }] }],
  });
  assert.equal(typeof storage.expireCustomerData, 'function');
  await storage.expireCustomerData(now);
  assert.deepEqual((await all('batches')).map(x => x.id), ['new']);
  assert.deepEqual((await all('pendingChunks')).map(x => x.batchId), ['fresh']);
  assert.deepEqual((await all('ocrCache')).map(x => x.key), ['fresh']);
  const trays = await all('trayState');
  assert.equal(trays.length, 1); assert.equal(trays[0].items.length, 1); assert.equal(trays[0].items[0].id, 'new');
});

test('Clear & Next wipes active stores and both metadata locations while retaining explicit parked records', async t => {
  await setup(t);
  const removed = [];
  globalThis.chrome = { storage: { session: { remove: async key => removed.push('session:' + key) }, local: { remove: async key => removed.push('local:' + key) } } };
  await seed({ batches: [{ id: 'active' }, { id: 'parked-batch' }], pendingChunks: [{ batchId: 'partial' }], ocrCache: [{ key: 'text' }],
    trayState: [{ id: 'active_workspace' }, { id: 'current_tray' }, { id: 'parked_customers', items: [{ activeBatchId: 'parked-batch' }] }] });
  assert.equal(typeof storage.wipeActiveCustomerData, 'function');
  await storage.wipeActiveCustomerData();
  assert.deepEqual((await all('batches')).map(x => x.id), ['parked-batch']);
  assert.deepEqual(await all('pendingChunks'), []); assert.deepEqual(await all('ocrCache'), []);
  assert.deepEqual((await all('trayState')).map(x => x.id), ['parked_customers']);
  assert.deepEqual(removed.sort(), ['local:fm_active_batch', 'session:fm_active_batch']);
});

test('a workspace serialization started before wipe cannot recreate customer data', async t => {
  await setup(t);
  assert.equal(typeof storage.wipeActiveCustomerData, 'function');
  let finish;
  const file = { name: 'private.jpg', arrayBuffer: () => new Promise(resolve => { finish = resolve; }) };
  const saving = storage.saveWorkspaceSnapshot({ workspaceId: 'old', files: [{ file }] });
  await storage.wipeActiveCustomerData();
  finish(new ArrayBuffer(2)); await saving;
  assert.deepEqual(await all('trayState'), []);
});
