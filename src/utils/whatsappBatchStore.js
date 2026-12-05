/**
 * Shared batch, workspace, OCR cache, and pending-chunk IndexedDB store (`FormMitraScanDB` v3).
 * Used identically by Extension (sidepanel/fulltab/background) and Web/PWA (app + sw.js),
 * with origin-isolated browser databases using the exact same schema.
 */

export const DB_NAME = 'FormMitraScanDB';
export const DB_VERSION = 3;
export const STORE_NAME = 'batches';
export const OCR_CACHE_STORE = 'ocrCache';
export const TRAY_STORE = 'trayState';
export const PENDING_CHUNKS_STORE = 'pendingChunks';
const CHANNEL_NAME = 'formmitra-scanner-sync';
const MAX_STORED_BATCHES = 8;
export const CUSTOMER_TTL_MS = 60 * 60 * 1000;
export const OCR_TTL_MS = 24 * CUSTOMER_TTL_MS;
let customerGeneration = 0;
export const getCustomerGeneration = () => customerGeneration;

const expired = (timestamp, ttl, now) => !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > now || now - timestamp >= ttl;

// Resolve only after commit; a failed/aborted wipe must be visible to the operator.
async function changeCustomerStores(change) {
  const db = await openScanDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NAME, PENDING_CHUNKS_STORE, OCR_CACHE_STORE, TRAY_STORE], 'readwrite');
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Customer storage transaction aborted'));
      change(tx);
    });
  } finally { db.close(); }
}

export async function expireCustomerData(now = Date.now()) {
  await changeCustomerStores(tx => {
    for (const name of [STORE_NAME, PENDING_CHUNKS_STORE, OCR_CACHE_STORE, TRAY_STORE]) {
      const req = tx.objectStore(name).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const row = cursor.value;
        if (name === TRAY_STORE && row.id === 'customer_epoch') { cursor.continue(); return; }
        if (name === TRAY_STORE && row.id === 'parked_customers') {
          const items = (row.items || []).filter(item => !expired(item.parkedAt, CUSTOMER_TTL_MS, now));
          if (!items.length) cursor.delete();
          else if (items.length !== row.items.length) cursor.update({ ...row, items });
        } else {
          const timestamp = name === OCR_CACHE_STORE ? row.savedAt : row.updatedAt || row.createdAt;
          if (expired(timestamp, name === OCR_CACHE_STORE ? OCR_TTL_MS : CUSTOMER_TTL_MS, now)) cursor.delete();
        }
        cursor.continue();
      };
    }
  });
  const meta = await getActiveBatchMeta();
  if (meta && (expired(meta.updatedAt, CUSTOMER_TTL_MS, now) || !await getBatchById(meta.batchId))) await setActiveBatchMeta(null);
}

export async function wipeActiveCustomerData() {
  customerGeneration += 1; // Invalidate serializers before opening the wipe transaction.
  await changeCustomerStores(tx => {
    tx.objectStore(OCR_CACHE_STORE).clear();
    tx.objectStore(PENDING_CHUNKS_STORE).clear();
    const tray = tx.objectStore(TRAY_STORE);
    const epoch = tray.get('customer_epoch');
    epoch.onsuccess = () => tray.put({ id: 'customer_epoch', epoch: (epoch.result?.epoch || 0) + 1 });
    const parked = tray.get('parked_customers');
    parked.onsuccess = () => {
      const keepIds = new Set((parked.result?.items || []).map(item => item.activeBatchId).filter(Boolean));
      const batches = tx.objectStore(STORE_NAME).openCursor();
      batches.onsuccess = () => {
        const cursor = batches.result;
        if (!cursor) return;
        if (!keepIds.has(cursor.key)) cursor.delete();
        cursor.continue();
      };
    };
    const rows = tray.openCursor();
    rows.onsuccess = () => {
      const cursor = rows.result;
      if (!cursor) return;
      if (!['parked_customers', 'customer_epoch'].includes(cursor.key)) cursor.delete();
      cursor.continue();
    };
  });
  await setActiveBatchMeta(null);
  broadcastBatchSync({ type: 'CUSTOMER_WIPED' });
}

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
      if (!db.objectStoreNames.contains(PENDING_CHUNKS_STORE)) {
        db.createObjectStore(PENDING_CHUNKS_STORE, { keyPath: 'batchId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Computes a deterministic SHA-256 hex digest of ArrayBuffer / Uint8Array / Blob / File content.
 */
export async function computeContentSha256(input) {
  let bytes;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (input && typeof input.arrayBuffer === 'function') {
    bytes = new Uint8Array(await input.arrayBuffer());
  } else if (typeof input === 'string') {
    bytes = new TextEncoder().encode(input);
  } else {
    return 'empty';
  }

  try {
    if (globalThis.crypto?.subtle?.digest) {
      const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall back to deterministic 64-bit FNV-1a mix if subtle crypto unavailable
  }

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}-${bytes.length}`;
}

export function buildOcrCacheKey({
  contentHash,
  pageIndex = 0,
  crop = null,
  lang = 'eng',
  mode = 'default',
  kind = 'ocr',
}) {
  const cropSig = crop ? JSON.stringify(crop) : 'full';
  return `${kind}:${contentHash || 'none'}:p${pageIndex}:${cropSig}:${lang}:${mode}`;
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

export async function getLatestBatch(preferredBatchId = null) {
  if (preferredBatchId) {
    const explicit = await getBatchById(preferredBatchId);
    if (explicit) return explicit;
  }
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

export async function saveBatch(batch, senderTabTag = 'local', generation = customerGeneration) {
  if (!batch?.id) return;
  const updated = { ...batch, updatedAt: Date.now() };
  const db = await openScanDb();
  if (generation !== customerGeneration) { db.close(); return; }
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await pruneOldBatches(db, updated.id).catch(() => {});
  db.close();
  if (generation !== customerGeneration) return;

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
  const meta = await getActiveBatchMeta();
  if (!meta?.batchId || meta.batchId === batchId) {
    await setActiveBatchMeta(null);
  }
  broadcastBatchSync({ type: 'BATCH_CLEARED', batchId });
}

export async function getActiveBatchMeta() {
  try {
    const db = await openScanDb();
    const meta = await new Promise((resolve, reject) => {
      const req = db.transaction(TRAY_STORE).objectStore(TRAY_STORE).get('active_batch');
      req.onsuccess = () => resolve(req.result?.meta || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (meta) return meta;
  } catch { /* Legacy Chrome metadata fallback below. */ }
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
  if (!meta) {
    const db = await openScanDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(TRAY_STORE, 'readwrite');
      tx.objectStore(TRAY_STORE).delete('active_batch');
      tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error);
    });
    db.close();
    await Promise.all([
      globalThis.chrome?.storage?.session?.remove('fm_active_batch'),
      globalThis.chrome?.storage?.local?.remove('fm_active_batch'),
    ]);
    return;
  }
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
    ch.onmessage = (ev) => {
      if (ev.data?.type === 'CUSTOMER_WIPED') customerGeneration += 1;
      handler?.(ev.data);
    };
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
  const contentHash = await computeContentSha256(bytes);
  return {
    id: `local-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    name: file.name || `scan-page-${index + 1}.jpg`,
    mimeType: file.type || 'image/jpeg',
    bytes,
    contentHash,
    rotationDeg: 0,
    scanMode: 'magic-color',
    kind: 'document-page',
    source: 'local',
  };
}

export async function saveCachedOcrResult(cacheKey, ocrResult, generation = customerGeneration) {
  if (!cacheKey || !ocrResult) return;
  try {
    const db = await openScanDb();
    if (generation !== customerGeneration) { db.close(); return; }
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
      req.onsuccess = () => resolve(req.result && !expired(req.result.savedAt, OCR_TTL_MS, Date.now()) ? req.result.ocrResult : null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

async function serializeTrayFiles(entries = []) {
  const serialized = [];
  for (const e of entries) {
    if (!e?.file || typeof e.file.arrayBuffer !== 'function') continue;
    const bytes = await e.file.arrayBuffer();
    const contentHash = e.contentHash || (await computeContentSha256(bytes));
    serialized.push({
      id: e.id,
      name: e.name || e.file.name,
      mimeType: e.file.type || (e.isPdf ? 'application/pdf' : 'image/jpeg'),
      isPdf: Boolean(e.isPdf),
      password: e.password || '',
      contentHash,
      bytes,
    });
  }
  return serialized;
}

function hydrateTrayFiles(items = []) {
  return (items || []).map((item) => {
    const file = new File([item.bytes], item.name, { type: item.mimeType || 'image/jpeg' });
    return {
      id: item.id,
      file,
      name: item.name,
      isPdf: Boolean(item.isPdf),
      previewUrl: item.isPdf ? '' : URL.createObjectURL(file),
      password: item.password || '',
      contentHash: item.contentHash || '',
    };
  });
}

async function serializeFileMapEntries(entries = []) {
  const out = [];
  for (const [id, file] of entries || []) {
    if (!file || typeof file.arrayBuffer !== 'function') continue;
    out.push({
      id,
      name: file.name || `${id}.jpg`,
      mimeType: file.type || 'image/jpeg',
      bytes: await file.arrayBuffer(),
    });
  }
  return out;
}

function hydrateFileMapEntries(items = []) {
  return (items || []).map((item) => [
    item.id,
    new File([item.bytes], item.name, { type: item.mimeType || 'image/jpeg' }),
  ]);
}

/**
 * Persists a complete isolated customer workspace snapshot in IndexedDB (`trayState` -> `'active_workspace'`).
 * Retains original files separately from cropped/rectified files, user corrections, active tool, and batch link.
 */
export async function saveWorkspaceSnapshot(snapshot) {
  const generation = customerGeneration;
  if (!snapshot?.workspaceId) return;
  try {
    const files = await serializeTrayFiles(snapshot.files || []);
    const croppedFiles = await serializeFileMapEntries(snapshot.croppedEntries || []);
    const rectifiedFiles = await serializeFileMapEntries(snapshot.rectifiedEntries || []);
    const record = {
      id: 'active_workspace',
      workspaceId: snapshot.workspaceId,
      customerLabel: snapshot.customerLabel || '',
      activeTool: snapshot.activeTool || 'aadhaar',
      layout: snapshot.layout || 'panel',
      activeBatchId: snapshot.activeBatchId || '',
      selectedFileIds: Array.isArray(snapshot.selectedFileIds) ? snapshot.selectedFileIds : [],
      croppedFileIds: Array.isArray(snapshot.croppedFileIds) ? snapshot.croppedFileIds : [],
      aadhaarState: snapshot.aadhaarState || null,
      perEntryDocs: snapshot.perEntryDocs || [],
      roleAssignments: snapshot.roleAssignments || {},
      whatsAppText: snapshot.whatsAppText || '',
      noteEditsByDocKey: snapshot.noteEditsByDocKey || {},
      converterMode: snapshot.converterMode || 'excel',
      files,
      croppedFiles,
      rectifiedFiles,
      updatedAt: Date.now(),
    };

    const db = await openScanDb();
    if (generation !== customerGeneration) { db.close(); return; }
    await new Promise((resolve) => {
      const tx = db.transaction(TRAY_STORE, 'readwrite');
      tx.objectStore(TRAY_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch (error) {
    console.error('Could not save customer workspace', error);
  }
}

export async function loadWorkspaceSnapshot() {
  try {
    const db = await openScanDb();
    const rec = await new Promise((resolve) => {
      const tx = db.transaction(TRAY_STORE, 'readonly');
      const req = tx.objectStore(TRAY_STORE).get('active_workspace');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    if (!rec) return null;
    return {
      ...rec,
      files: hydrateTrayFiles(rec.files || []),
      croppedEntries: hydrateFileMapEntries(rec.croppedFiles || []),
      rectifiedEntries: hydrateFileMapEntries(rec.rectifiedFiles || []),
    };
  } catch {
    return null;
  }
}

export async function clearWorkspaceSnapshot() {
  try {
    const db = await openScanDb();
    await new Promise((resolve) => {
      const tx = db.transaction(TRAY_STORE, 'readwrite');
      const store = tx.objectStore(TRAY_STORE);
      store.delete('active_workspace');
      store.delete('current_tray');
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function saveParkedCustomersToDb(parkedList = []) {
  try {
    const serialized = [];
    for (const p of parkedList) {
      serialized.push({
        id: p.id,
        workspaceId: p.workspaceId || p.id,
        label: p.label || 'Customer',
        activeTool: p.activeTool || 'aadhaar',
        activeBatchId: p.activeBatchId || '',
        selectedFileIds: p.selectedFileIds || [],
        croppedFileIds: p.croppedFileIds || [],
        aadhaarState: p.aadhaarState || null,
        perEntryDocs: p.perEntryDocs || [],
        roleAssignments: p.roleAssignments || {},
        whatsAppText: p.whatsAppText || '',
        noteEditsByDocKey: p.noteEditsByDocKey || {},
        converterMode: p.converterMode || 'excel',
        files: await serializeTrayFiles(p.files || []),
        croppedFiles: await serializeFileMapEntries(p.croppedEntries || []),
        rectifiedFiles: await serializeFileMapEntries(p.rectifiedEntries || []),
        parkedAt: p.parkedAt || Date.now(),
      });
    }
    const db = await openScanDb();
    await new Promise((resolve) => {
      const tx = db.transaction(TRAY_STORE, 'readwrite');
      tx.objectStore(TRAY_STORE).put({ id: 'parked_customers', items: serialized, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function loadParkedCustomersFromDb() {
  try {
    const db = await openScanDb();
    const rec = await new Promise((resolve) => {
      const tx = db.transaction(TRAY_STORE, 'readonly');
      const req = tx.objectStore(TRAY_STORE).get('parked_customers');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return (rec?.items || []).map((p) => ({
      ...p,
      files: hydrateTrayFiles(p.files || []),
      croppedEntries: hydrateFileMapEntries(p.croppedFiles || []),
      rectifiedEntries: hydrateFileMapEntries(p.rectifiedFiles || []),
    }));
  } catch {
    return [];
  }
}

// Legacy thin aliases preserved for backward compatibility
export async function saveTrayFilesToDb(entries = []) {
  const generation = customerGeneration;
  const files = await serializeTrayFiles(entries);
  try {
    const db = await openScanDb();
    if (generation !== customerGeneration) { db.close(); return; }
    await new Promise((resolve) => {
      const tx = db.transaction(TRAY_STORE, 'readwrite');
      tx.objectStore(TRAY_STORE).put({ id: 'current_tray', items: files, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore
  }
}

export async function loadTrayFilesFromDb() {
  const ws = await loadWorkspaceSnapshot();
  if (ws?.files?.length) return ws.files;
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
    return hydrateTrayFiles(rec.items);
  } catch {
    return [];
  }
}
