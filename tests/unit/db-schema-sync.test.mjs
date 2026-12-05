import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { IDBFactory } from 'fake-indexeddb';

test('app, extension background and PWA worker create identical DB v3 stores and key paths', async () => {
  const paths = ['src/utils/whatsappBatchStore.js', 'extension/background.js', 'public/sw.js'];
  for (const path of paths) {
    const source = readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
    const start = source.indexOf('function openScanDb()');
    const end = source.indexOf('\n}', start) + 2;
    const context = { indexedDB: new IDBFactory(), console,
      chrome: { sidePanel: { setPanelBehavior: () => Promise.resolve() } },
      self: { addEventListener: () => {} } };
    const db = await vm.runInNewContext(source.slice(0, end).replace(/\bexport /g, '') + '\nopenScanDb()', context);
    try {
      assert.equal(db.name, 'FormMitraScanDB', path);
      assert.equal(db.version, 3, path);
      const names = [...db.objectStoreNames];
      assert.deepEqual(names, ['batches', 'ocrCache', 'pendingChunks', 'trayState'], path);
      const tx = db.transaction(names);
      const actual = Object.fromEntries(names.map(name => [name, tx.objectStore(name).keyPath]));
      assert.deepEqual(actual, { batches: 'id', ocrCache: 'key', pendingChunks: 'batchId', trayState: 'id' }, path);
    } finally { db.close(); }
  }
});
