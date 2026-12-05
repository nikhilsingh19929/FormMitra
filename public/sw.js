/* FormMitra PWA Service Worker — Android Share Target (/share-receive) + Build-Specific Offline Shell */

const CACHE_NAME = 'formmitra-pwa-__FM_BUILD_VERSION__';
const DB_NAME = 'FormMitraScanDB';
const DB_VERSION = 3;
const STORE_NAME = 'batches';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(['/', '/index.html', '/manifest.webmanifest']).catch(() => {}))
  );
  // Wait for user confirmation via SKIP_WAITING message so active work is never interrupted mid-session
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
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
      if (!db.objectStoreNames.contains('pendingChunks')) {
        db.createObjectStore('pendingChunks', { keyPath: 'batchId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function handleShareTarget(request) {
  let sharedBatchId = '';
  try {
    const formData = await request.formData();
    const sharedFiles = [];
    for (const [, value] of formData.entries()) {
      if (value && typeof value === 'object' && typeof value.arrayBuffer === 'function') {
        sharedFiles.push(value);
      }
    }

    if (sharedFiles.length > 0) {
      sharedBatchId = `share-${Date.now()}`;
      const pages = [];
      for (let i = 0; i < sharedFiles.length; i++) {
        const f = sharedFiles[i];
        const bytes = await f.arrayBuffer();
        const isPdf = f.type === 'application/pdf' || (f.name || '').toLowerCase().endsWith('.pdf');
        pages.push({
          id: `${sharedBatchId}-p${i + 1}`,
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
          id: sharedBatchId,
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
  const dest = sharedBatchId
    ? `/?tool=scanner&batch=${encodeURIComponent(sharedBatchId)}&shared=1`
    : '/?tool=scanner&shared=1';
  return Response.redirect(dest, 303);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.method === 'POST' && url.pathname === '/share-receive') {
    event.respondWith(handleShareTarget(event.request));
    return;
  }

  if (event.request.method !== 'GET') return;

  const isNavigation =
    event.request.mode === 'navigate' ||
    (event.request.headers.get('accept') || '').includes('text/html');

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request).catch(
        () => new Response(JSON.stringify({ error: 'Offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } })
      )
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (isNavigation) {
          const shell = await caches.match('/index.html');
          if (shell) return shell;
        }
        // Missing JS/WASM/fonts/OCR assets must return an explicit HTTP error, never app HTML
        return new Response('Required offline asset unavailable', {
          status: 503,
          statusText: 'Service Unavailable',
        });
      })
  );
});
