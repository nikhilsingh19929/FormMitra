/**
 * Original scan files kept as proof for saved business records, keyed by the record's sourceDocKey.
 * A separate database: FormMitraScanDB is wiped on Clear & Next, these must survive it.
 * Files stay on this device; they are not part of cloud sync or the JSON backup.
 */
const DB_NAME = 'FormMitraBizFiles';
const STORE = 'files';

function run(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'key' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export async function saveAttachments(key, files = []) {
  if (!key || !files.length) return;
  // Read the bytes before opening the transaction; IndexedDB closes it across other awaits.
  const stored = await Promise.all(files.map(async (file, index) => ({
    name: file.name || `original-${index + 1}`,
    type: file.type || 'application/octet-stream',
    bytes: await file.arrayBuffer(),
  })));
  await run('readwrite', store => store.put({ key, files: stored, savedAt: Date.now() }));
  globalThis.dispatchEvent?.(new Event('formmitra:attachments'));
}

export async function loadAttachments(key) {
  if (!key || typeof indexedDB === 'undefined') return [];
  return (await run('readonly', store => store.get(key)))?.files || [];
}
