chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error(error));

const DB_NAME = 'FormMitraScanDB';
const DB_VERSION = 2;
const STORE_NAME = 'batches';

// Temporary staging buffer while chunks for a batch arrive from whatsappContent.js
const pendingBatches = new Map();

function openScanDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('ocrCache')) {
        db.createObjectStore('ocrCache', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('trayState')) {
        db.createObjectStore('trayState', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function base64ToArrayBuffer(b64) {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function saveBatchToDb(batch) {
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(batch);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function setActiveBatchMeta(meta) {
  try {
    if (chrome.storage?.session) {
      await chrome.storage.session.set({ fm_active_batch: meta });
      return;
    }
  } catch {
    // Fallback below
  }
  if (chrome.storage?.local) {
    await chrome.storage.local.set({ fm_active_batch: meta });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'FM_OPEN_SIDE_PANEL') {
    const tabId = sender?.tab?.id;
    if (tabId && chrome.sidePanel?.open) {
      chrome.sidePanel
        .open({ tabId })
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'sidePanel.open failed' }));
      return true;
    }
    sendResponse({ ok: false, error: 'No tabId' });
    return false;
  }

  if (msg.type === 'FM_OPEN_SCANNER_TAB') {
    const url = chrome.runtime.getURL('index.html?view=scanner');
    chrome.tabs.query({ url }, (tabs) => {
      if (tabs && tabs.length > 0 && tabs[0].id) {
        chrome.tabs.update(tabs[0].id, { active: true });
        if (tabs[0].windowId) chrome.windows.update(tabs[0].windowId, { focused: true });
        sendResponse({ ok: true, reused: true });
      } else {
        chrome.tabs.create({ url }, () => sendResponse({ ok: true, reused: false }));
      }
    });
    return true;
  }

  if (msg.type === 'FM_WA_ADD_PAGE') {
    const { batchId, index, name, mimeType, base64 } = msg;
    if (!batchId || !base64) {
      sendResponse({ ok: false, error: 'Invalid page payload' });
      return false;
    }
    if (!pendingBatches.has(batchId)) {
      pendingBatches.set(batchId, []);
    }
    pendingBatches.get(batchId)[index] = {
      id: `${batchId}-p${index + 1}`,
      name: name || `whatsapp-page-${index + 1}.jpg`,
      mimeType: mimeType || 'image/jpeg',
      bytes: base64ToArrayBuffer(base64),
      rotationDeg: 0,
      scanMode: 'magic-color',
      kind: 'document-page',
      source: 'whatsapp',
    };
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'FM_WA_COMMIT_BATCH') {
    const { batchId, source = 'whatsapp' } = msg;
    const pages = (pendingBatches.get(batchId) || []).filter(Boolean);
    pendingBatches.delete(batchId);
    if (!pages.length) {
      sendResponse({ ok: false, error: 'Empty batch' });
      return false;
    }

    const batch = {
      id: batchId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      source,
      activePageId: pages[0].id,
      pages,
    };

    saveBatchToDb(batch)
      .then(async () => {
        await setActiveBatchMeta({ batchId, count: pages.length, updatedAt: batch.updatedAt, source });
        chrome.runtime.sendMessage({ type: 'FM_WA_BATCH_READY', batchId }).catch(() => {});
        sendResponse({ ok: true, batchId, count: pages.length });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err?.message || 'IndexedDB save failed' });
      });
    return true;
  }

  return false;
});
