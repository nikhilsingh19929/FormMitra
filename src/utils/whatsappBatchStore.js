/**
 * Shared batch storage & cross-view sync between Chrome Side Panel and Full Tab scanner views.
 * Both views share the same extension/app origin, so IndexedDB + BroadcastChannel keep edits live.
 */

const DB_NAME = 'FormMitraScanDB';
const DB_VERSION = 2;
const STORE_NAME = 'batches';
const OCR_CACHE_STORE = 'ocrCache';
const TRAY_STORE = 'trayState';
const CHANNEL_NAME = 'formmitra-scanner-sync';
const MAX_STORED_BATCHES = 5;

function openScanDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(OCR_CACHE_STORE)) {
        db.createObjectStore(OCR_CACHE_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(TRAY_STORE)) {
        db.createObjectStore(TRAY_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getBatchById(batchId) {
  if (!batchId) return null;
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(batchId);
    req.onsuccess = () => {
      db.close();
      resolve(req.result || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function getLatestBatch() {
  const meta = await getActiveBatchMeta();
  if (meta?.batchId) {
    const direct = await getBatchById(meta.batchId);
    if (direct) return direct;
  }
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => {
      db.close();
      const all = (req.result || []).sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
      resolve(all[0] || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

async function pruneOldBatches(db, keepId) {
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  const all = await new Promise((res) => {
    const req = store.getAll();
    req.onsuccess = () => res(req.result || []);
    req.onerror = () => res([]);
  });
  const sorted = all.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  for (let i = MAX_STORED_BATCHES; i < sorted.length; i++) {
    if (sorted[i].id !== keepId) {
      store.delete(sorted[i].id);
    }
  }
}

export async function saveBatch(batch, senderTabTag = 'local') {
  if (!batch?.id) return;
  const updated = { ...batch, updatedAt: Date.now() };
  const db = await openScanDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await pruneOldBatches(db, updated.id).catch(() => {});
  db.close();

  await setActiveBatchMeta({
    batchId: updated.id,
    count: updated.pages?.length || 0,
    updatedAt: updated.updatedAt,
    source: updated.source || 'local',
  });
  broadcastBatchSync({ type: 'BATCH_UPDATED', batchId: updated.id, sender: senderTabTag });
  return updated;
}

export async function deleteBatch(batchId) {
  if (!batchId) return;
  const db = await openScanDb();
  await new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(batchId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  db.close();
  await setActiveBatchMeta(null);
  broadcastBatchSync({ type: 'BATCH_CLEARED', batchId });
}

export async function getActiveBatchMeta() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      const res = await chrome.storage.session.get('fm_active_batch');
      if (res?.fm_active_batch) return res.fm_active_batch;
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const res = await chrome.storage.local.get('fm_active_batch');
      if (res?.fm_active_batch) return res.fm_active_batch;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export async function setActiveBatchMeta(meta) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      if (meta) await chrome.storage.session.set({ fm_active_batch: meta });
      else await chrome.storage.session.remove('fm_active_batch');
      return;
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      if (meta) await chrome.storage.local.set({ fm_active_batch: meta });
      else await chrome.storage.local.remove('fm_active_batch');
    }
  } catch {
    // Ignore storage write errors
  }
}

export function broadcastBatchSync(payload) {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore
  }
}

export function subscribeBatchSync(handler) {
  let ch = null;
  if (typeof BroadcastChannel !== 'undefined') {
    ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev) => handler?.(ev.data);
  }
  const onRuntimeMsg = (msg) => {
    if (msg?.type === 'FM_WA_BATCH_READY') {
      handler?.({ type: 'BATCH_UPDATED', batchId: msg.batchId, sender: 'whatsapp' });
    }
  };
  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener(onRuntimeMsg);
  }
  return () => {
    ch?.close();
    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.removeListener(onRuntimeMsg);
    }
  };
}

/**
 * Decodes stored ArrayBuffer/Blob image bytes into an HTMLCanvasElement while honoring EXIF orientation.
 */
export async function decodeImageBytesToCanvas(bytes, mimeType = 'image/jpeg', maxDim = 2400) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mimeType || 'image/jpeg' });

  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close?.();
      return canvas;
    } catch {
      // Fall through to HTMLImageElement fallback
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

export async function fileToBatchPageEntry(file, index = 0) {
  const bytes = await file.arrayBuffer();
  return {
    id: `local-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    name: file.name || `scan-page-${index + 1}.jpg`,
    mimeType: file.type || 'image/jpeg',
    bytes,
    rotationDeg: 0,
    scanMode: 'magic-color',
    kind: 'document-page',
    source: 'local',
  };
}

/**
 * Caches OCR results per image/page key in IndexedDB so switching tiles or re-exporting never repeats OCR.
 */
export async function saveCachedOcrResult(cacheKey, ocrResult) {
  if (!cacheKey || !ocrResult) return;
  try {
    const db = await openScanDb();
    await new Promise((resolve) => {
      const tx = db.transaction(OCR_CACHE_STORE, 'readwrite');
      tx.objectStore(OCR_CACHE_STORE).put({ key: cacheKey, ocrResult, savedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore cache write failures
  }
}

export async function getCachedOcrResult(cacheKey) {
  if (!cacheKey) return null;
  try {
    const db = await openScanDb();
    const res = await new Promise((resolve) => {
      const tx = db.transaction(OCR_CACHE_STORE, 'readonly');
      const req = tx.objectStore(OCR_CACHE_STORE).get(cacheKey);
      req.onsuccess = () => resolve(req.result?.ocrResult || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

/**
 * Persists Customer Files tray in IndexedDB so Android Chrome tab kills never lose loaded photos.
 */
export async function saveTrayFilesToDb(entries = []) {
  try {
    const serialized = [];
    for (const e of entries) {
      if (!e?.file || typeof e.file.arrayBuffer !== 'function') continue;
      const bytes = await e.file.arrayBuffer();
      serialized.push({
        id: e.id,
        name: e.name || e.file.name,
        mimeType: e.file.type || 'image/jpeg',
        isPdf: Boolean(e.isPdf),
        password: e.password || '',
        bytes,
      });
    }
    const db = await openScanDb();
    await new Promise((resolve) => {
      const tx = db.transaction(TRAY_STORE, 'readwrite');
      tx.objectStore(TRAY_STORE).put({ id: 'current_tray', items: serialized, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function loadTrayFilesFromDb() {
  try {
    const db = await openScanDb();
    const rec = await new Promise((resolve) => {
      const tx = db.transaction(TRAY_STORE, 'readonly');
      const req = tx.objectStore(TRAY_STORE).get('current_tray');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    if (!rec?.items?.length) return [];
    return rec.items.map((item) => {
      const file = new File([item.bytes], item.name, { type: item.mimeType || 'image/jpeg' });
      return {
        id: item.id,
        file,
        name: item.name,
        isPdf: Boolean(item.isPdf),
        previewUrl: item.isPdf ? '' : URL.createObjectURL(file),
        password: item.password || '',
      };
    });
  } catch {
    return [];
  }
}
