/* FormMitra PWA Service Worker — Android Share Target (/share-receive) + Build-Specific Offline Shell */

const CACHE_NAME = 'formmitra-pwa-__FM_BUILD_VERSION__';
const ASSET_CACHE = 'formmitra-assets-v1';
// Replaced by Vite with every emitted chunk/runtime asset and its content digest.
const BUILD_ASSETS = '__FM_PRECACHE_ASSETS__';
const PRECACHE_ASSETS = Array.isArray(BUILD_ASSETS) ? BUILD_ASSETS : [
  '/fonts/NotoSansDevanagari-Regular.ttf',
  '/models/lcnet100_h_e_bifpn_256_fp32.onnx',
  '/tesseract/worker.min.js', '/tesseract/tesseract-core-lstm.wasm.js',
  '/tesseract/tesseract-core-lstm.wasm', '/tesseract/eng.traineddata.gz', '/tesseract/hin.traineddata.gz',
].map(url => ({ url, revision: 'development' }));
const assetsByPath = new Map(PRECACHE_ASSETS.map(asset => [asset.url, asset]));
function assetKey(asset) {
  const key = new URL(asset.url, self.location.origin);
  key.searchParams.set('__fm_revision', asset.revision);
  return key.href;
}
async function warmAssets() {
  const cache = await caches.open(ASSET_CACHE);
  const pending = [...PRECACHE_ASSETS];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (pending.length) {
      const asset = pending.shift();
      const key = assetKey(asset);
      if (await cache.match(key)) continue;
      const response = await fetch(asset.url, { cache: 'no-cache' });
      if (!response.ok || (response.headers.get('content-type') || '').includes('text/html')) {
        throw new Error(`Offline asset unavailable: ${asset.url}`);
      }
      await cache.put(key, response);
    }
  }));
}
const DB_NAME = 'FormMitraScanDB';
const DB_VERSION = 3;
const STORE_NAME = 'batches';

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then(cache => cache.addAll(['/', '/index.html', '/manifest.webmanifest'])),
      warmAssets(),
    ]).then(() => (typeof self.skipWaiting === 'function' ? self.skipWaiting() : undefined))
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter(key => key.startsWith('formmitra-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key)));
      const cache = await caches.open(ASSET_CACHE);
      const current = new Set(PRECACHE_ASSETS.map(assetKey));
      await Promise.all((await cache.keys()).filter(request => !current.has(request.url)).map(request => cache.delete(request)));
      await self.clients.claim();
    })()
  );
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

  if (url.pathname === '/fm-gate-94k7x.html' || url.pathname.endsWith('.apk') || url.pathname.endsWith('.zip')) {
    return;
  }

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

  event.respondWith((async () => {
    const asset = assetsByPath.get(url.pathname);
    const cache = await caches.open(isNavigation ? CACHE_NAME : ASSET_CACHE);
    const key = isNavigation ? '/index.html' : asset ? assetKey(asset) : null;
    // Keep an installed shell paired with its asset manifest until the user activates an update.
    if (isNavigation || asset) {
      const cached = await cache.match(key);
      if (cached) return cached;
    }
    try {
      const response = await fetch(event.request);
      if (response.ok && key) await cache.put(key, response.clone());
      return response;
    } catch {
      const cached = key ? await cache.match(key) : null;
      if (cached) return cached;
      return new Response('Required offline asset unavailable', { status: 503, statusText: 'Service Unavailable' });
    }
  })());
});
