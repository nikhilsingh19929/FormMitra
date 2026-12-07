chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error(error));

const DB_NAME = 'FormMitraScanDB';
const DB_VERSION = 3;
const STORE_NAME = 'batches';
const PENDING_CHUNKS_STORE = 'pendingChunks';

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
      if (!db.objectStoreNames.contains(PENDING_CHUNKS_STORE)) {
        db.createObjectStore(PENDING_CHUNKS_STORE, { keyPath: 'batchId' });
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

async function getCustomerEpoch() {
  const db = await openScanDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction('trayState').objectStore('trayState').get('customer_epoch');
      req.onsuccess = () => resolve(req.result?.epoch || 0);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}

async function putPendingChunk(batchId, index, total, source, pageObj, customerEpoch) {
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([PENDING_CHUNKS_STORE, 'trayState'], 'readwrite');
    const store = tx.objectStore(PENDING_CHUNKS_STORE);
    let finalCount = 0;
    const epochReq = tx.objectStore('trayState').get('customer_epoch');
    epochReq.onsuccess = () => {
      if (!Number.isInteger(customerEpoch) || customerEpoch !== (epochReq.result?.epoch || 0)) { tx.abort(); return; }
      const getReq = store.get(batchId);
    getReq.onsuccess = () => {
      const existing = getReq.result || {
        batchId,
        customerEpoch,
        total: Number(total) || 0,
        source: source || 'whatsapp',
        pagesByIndex: {},
        createdAt: Date.now(),
      };
      existing.total = Number(total) || existing.total;
      existing.updatedAt = Date.now();
      existing.pagesByIndex = existing.pagesByIndex || {};
      existing.pagesByIndex[index] = pageObj;
      finalCount = Object.keys(existing.pagesByIndex).length;
      store.put(existing);
    };
    };
    tx.oncomplete = () => {
      db.close();
      resolve(finalCount);
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('Customer cleared; transfer cancelled. Start a new scan.'));
    };
  });
}

async function getPendingBatch(batchId) {
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PENDING_CHUNKS_STORE, 'readonly');
    const req = tx.objectStore(PENDING_CHUNKS_STORE).get(batchId);
    req.onsuccess = () => {
      db.close();
      resolve(req.result || null);
    };
    req.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function deletePendingBatch(batchId) {
  const db = await openScanDb();
  return new Promise((resolve) => {
    const tx = db.transaction(PENDING_CHUNKS_STORE, 'readwrite');
    tx.objectStore(PENDING_CHUNKS_STORE).delete(batchId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}

async function saveBatchToDb(batch, customerEpoch) {
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_NAME, PENDING_CHUNKS_STORE, 'trayState'], 'readwrite');
    // Revalidate inside the same transaction as the write and pending-chunk removal.
    const epoch = tx.objectStore('trayState').get('customer_epoch');
    epoch.onsuccess = () => {
      if (!Number.isInteger(customerEpoch) || customerEpoch !== (epoch.result?.epoch || 0)) { tx.abort(); return; }
      const pending = tx.objectStore(PENDING_CHUNKS_STORE).get(batch.id);
      pending.onsuccess = () => {
        if (!pending.result || pending.result.customerEpoch !== customerEpoch) { tx.abort(); return; }
        tx.objectStore(STORE_NAME).put(batch);
        tx.objectStore(PENDING_CHUNKS_STORE).delete(batch.id);
        tx.objectStore('trayState').put({ id: 'active_batch', updatedAt: batch.updatedAt,
          meta: { batchId: batch.id, count: batch.pages.length, updatedAt: batch.updatedAt, source: batch.source } });
      };
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('Customer cleared; transfer cancelled. Start a new scan.'));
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

  if (msg.type === 'FM_WA_BEGIN_BATCH') {
    getCustomerEpoch().then(customerEpoch => sendResponse({ ok: true, customerEpoch }))
      .catch(() => sendResponse({ ok: false, error: 'Customer storage unavailable' }));
    return true;
  }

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
    const suffix = msg.batchId
      ? `index.html?view=scanner&tool=scanner&layout=fulltab&batch=${encodeURIComponent(msg.batchId)}`
      : 'index.html?view=scanner&tool=scanner&layout=fulltab';
    const url = chrome.runtime.getURL(suffix);
    chrome.tabs.query({ url: chrome.runtime.getURL('index.html*') }, (tabs) => {
      const existing = (tabs || []).find((t) => t.url && t.url.includes('view=scanner'));
      if (existing?.id) {
        chrome.tabs.update(existing.id, { url, active: true });
        if (existing.windowId) chrome.windows.update(existing.windowId, { focused: true });
        sendResponse({ ok: true, reused: true });
      } else {
        chrome.tabs.create({ url }, () => sendResponse({ ok: true, reused: false }));
      }
    });
    return true;
  }

  if (msg.type === 'FM_WA_QUERY_PENDING') {
    const { batchId } = msg;
    if (!batchId) {
      sendResponse({ ok: false, error: 'Missing batchId' });
      return false;
    }
    getPendingBatch(batchId)
      .then((pending) => {
        const received = pending ? Object.keys(pending.pagesByIndex || {}).map(Number) : [];
        sendResponse({ ok: true, batchId, receivedIndices: received, total: pending?.total || 0 });
      })
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Query failed' }));
    return true;
  }

  if (msg.type === 'FM_WA_ADD_PAGE') {
    const { batchId, index, total, name, mimeType, base64, contentHash = '', source = 'whatsapp' } = msg;
    if (!batchId || typeof index !== 'number' || !base64) {
      sendResponse({ ok: false, error: 'Invalid page payload' });
      return false;
    }
    const pageObj = {
      id: `${batchId}-p${index + 1}`,
      name: name || `whatsapp-page-${index + 1}.jpg`,
      mimeType: mimeType || 'image/jpeg',
      bytes: base64ToArrayBuffer(base64),
      contentHash,
      rotationDeg: 0,
      scanMode: 'magic-color',
      kind: 'document-page',
      source,
    };

    // Persist incoming chunk BEFORE sending ack so MV3 worker restarts never drop accepted pages
    putPendingChunk(batchId, index, total, source, pageObj, msg.customerEpoch)
      .then((receivedCount) => sendResponse({ ok: true, batchId, index, receivedCount }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Chunk persist failed' }));
    return true;
  }

  if (msg.type === 'FM_WA_COMMIT_BATCH') {
    const { batchId, total, source = 'whatsapp' } = msg;
    if (!batchId) {
      sendResponse({ ok: false, error: 'Missing batchId' });
      return false;
    }

    getPendingBatch(batchId)
      .then(async (pending) => {
        if (!pending) {
          sendResponse({ ok: false, incomplete: true, missingIndices: [], error: 'Pending batch missing in storage' });
          return;
        }
        const expectedTotal = Number(total || pending.total || 0);
        const byIdx = pending.pagesByIndex || {};
        const missingIndices = [];
        const pages = [];
        for (let i = 0; i < expectedTotal; i++) {
          if (byIdx[i]) pages.push(byIdx[i]);
          else missingIndices.push(i);
        }

        if (!expectedTotal || missingIndices.length > 0 || pages.length !== expectedTotal) {
          sendResponse({
            ok: false,
            incomplete: true,
            missingIndices,
            error: `Incomplete WhatsApp batch (${pages.length}/${expectedTotal} received)`,
          });
          return;
        }

        const batch = {
          id: batchId,
          createdAt: pending.createdAt || Date.now(),
          updatedAt: Date.now(),
          source,
          activePageId: pages[0].id,
          pages,
        };
        await saveBatchToDb(batch, msg.customerEpoch);
        chrome.runtime.sendMessage({ type: 'FM_WA_BATCH_READY', batchId }).catch(() => {});
        sendResponse({ ok: true, batchId, count: pages.length });
      })
      .catch((err) => {
        sendResponse({ ok: false, error: err?.message || 'Commit failed' });
      });
    return true;
  }

  if (msg.type === 'FM_WEB_BRIDGE') {
    const action = msg.action;
    if (action === 'FILL_PORTAL_TAB') {
      const { profile, replaceExisting = false, targetUrl = '' } = msg.payload || {};
      (async () => {
        const tabs = await chrome.tabs.query({ currentWindow: true });
        const portalTab = (tabs || [])
          .filter((t) => {
            const u = t?.url || '';
            if (!/^https?:\/\//i.test(u)) return false;
            if (u.startsWith('https://form-mitra-three.vercel.app')) return false;
            if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(u)) return false;
            if (targetUrl) {
              try {
                return new URL(u).origin === new URL(targetUrl).origin;
              } catch {
                return false;
              }
            }
            return true;
          })
          .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];

        if (!portalTab?.id) {
          sendResponse({ ok: false, reason: 'no_portal_tab' });
          return;
        }

        try {
          await chrome.scripting.executeScript({ target: { tabId: portalTab.id }, files: ['content.js'] });
        } catch {
          sendResponse({ ok: false, reason: 'permission_required' });
          return;
        }

        const fillResp = await chrome.tabs.sendMessage(portalTab.id, {
          type: 'FORMMITRA_FILL',
          profile: profile || {},
          replaceExisting: Boolean(replaceExisting),
          async: true,
        }).catch(() => null);

        if (fillResp?.ok) {
          await chrome.tabs.update(portalTab.id, { active: true }).catch(() => {});
          sendResponse(fillResp);
        } else {
          sendResponse(fillResp || { ok: false, reason: 'no_matching_fields' });
        }
      })();
      return true;
    }

    if (action === 'UNDO_PORTAL_TAB') {
      (async () => {
        const tabs = await chrome.tabs.query({ currentWindow: true });
        const portalTab = (tabs || [])
          .filter((t) => /^https?:\/\//i.test(t?.url || '') && !t.url.startsWith('https://form-mitra-three.vercel.app') && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(t.url))
          .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
        if (!portalTab?.id) {
          sendResponse({ ok: false, reason: 'no_portal_tab' });
          return;
        }
        const res = await chrome.tabs.sendMessage(portalTab.id, { type: 'FORMMITRA_UNDO' }).catch(() => null);
        sendResponse(res || { ok: false, reason: 'no_matching_fields' });
      })();
      return true;
    }

    return false;
  }

  return false;
});
