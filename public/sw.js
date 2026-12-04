/* FormMitra PWA Service Worker — Android Share Target (/share-receive) + Offline Shell */

const CACHE_NAME = 'formmitra-pwa-v1';
const DB_NAME = 'FormMitraScanDB';
const DB_VERSION = 2;
const STORE_NAME = 'batches';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(['/', '/index.html', '/manifest.webmanifest']).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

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

async function handleShareTarget(request) {
  try {
    const formData = await request.formData();
    const sharedFiles = [];
    for (const [, value] of formData.entries()) {
      if (value && typeof value === 'object' && typeof value.arrayBuffer === 'function') {
        sharedFiles.push(value);
      }
    }

    if (sharedFiles.length > 0) {
      const batchId = `share-${Date.now()}`;
      const pages = [];
      for (let i = 0; i < sharedFiles.length; i++) {
        const f = sharedFiles[i];
        const bytes = await f.arrayBuffer();
        const isPdf = f.type === 'application/pdf' || (f.name || '').toLowerCase().endsWith('.pdf');
        pages.push({
          id: `${batchId}-p${i + 1}`,
          name: f.name || `shared-${i + 1}.${isPdf ? 'pdf' : 'jpg'}`,
          mimeType: f.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
          isPdf,
          bytes,
          rotationDeg: 0,
          scanMode: 'magic-color',
          kind: 'document-page',
          source: 'android-share',
        });
      }

      const db = await openScanDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({
          id: batchId,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          source: 'android-share',
          activePageId: pages[0].id,
          pages,
        });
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
  } catch (err) {
    console.error('[FormMitra SW] share_target error:', err);
  }
  return Response.redirect('/?view=scanner&shared=1', 303);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.method === 'POST' && url.pathname === '/share-receive') {
    event.respondWith(handleShareTarget(event.request));
    return;
  }

  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('/index.html')))
  );
});
