import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

function worker(fetchImpl, buildAssets) {
  const events = {}, stores = new Map();
  const absolute = input => new URL(typeof input === 'string' ? input : input.url, 'https://app.example').href;
  const caches = { open: async name => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return { match: async key => store.get(absolute(key))?.clone(), put: async (key, res) => store.set(absolute(key), res.clone()),
      addAll: async keys => { for (const key of keys) { const res = await fetchImpl(key); if (!res.ok) throw new Error('precache failed'); store.set(absolute(key), res); } },
      keys: async () => [...store.keys()].map(key => new Request(key)), delete: async key => store.delete(absolute(key)) };
  }, keys: async () => [...stores.keys()], delete: async name => stores.delete(name), match: async key => {
    for (const store of stores.values()) if (store.has(absolute(key))) return store.get(absolute(key)).clone();
  } };
  const context = { self: { location: { origin: 'https://app.example' }, clients: { claim: async () => {} }, addEventListener: (name, fn) => { events[name] = fn; } },
    caches, URL, Request, Response, fetch: fetchImpl, console };
  let source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
  if (buildAssets) source = source.replace("'__FM_PRECACHE_ASSETS__'", JSON.stringify(buildAssets));
  vm.runInNewContext(source, context);
  async function dispatch(name, extra = {}) {
    const waits = []; let response;
    events[name]({ ...extra, waitUntil: p => waits.push(p), respondWith: p => { response = p; } });
    const result = await response; await Promise.all(waits); return result;
  }
  return { dispatch, stores };
}

test('offline install warms font, OCR and model; unchanged assets are reused', async () => {
  const requests = [];
  const w = worker(async url => { requests.push(String(url)); return new Response('asset'); });
  await w.dispatch('install');
  for (const path of ['/fonts/NotoSansDevanagari-Regular.ttf', '/tesseract/worker.min.js', '/tesseract/tesseract-core-lstm.wasm', '/tesseract/eng.traineddata.gz', '/tesseract/hin.traineddata.gz', '/models/lcnet100_h_e_bifpn_256_fp32.onnx']) assert.ok(requests.includes(path), path);
  requests.length = 0;
  await w.dispatch('install');
  assert.ok(!requests.includes('/tesseract/eng.traineddata.gz'));
});

test('an active worker keeps its shell paired with its precached build while an update waits', async () => {
  let deployed = 'old';
  const w = worker(async url => new Response(String(url).includes('.js') ? deployed + '-script' : deployed + '-shell'), [{ url: '/assets/old.js', revision: 'old' }]);
  await w.dispatch('install');
  deployed = 'new';
  const request = { url: 'https://app.example/?tool=photo', method: 'GET', mode: 'navigate', headers: new Headers({ accept: 'text/html' }) };
  assert.equal(await (await w.dispatch('fetch', { request })).text(), 'old-shell');
  assert.equal(await (await w.dispatch('fetch', { request: new Request('https://app.example/assets/old.js') })).text(), 'old-script');
});

test('failed prewarming rejects installation instead of advertising an incomplete offline cache', async () => {
  const w = worker(async url => { if (String(url).includes('tesseract')) throw new Error('network unavailable'); return new Response('shell'); });
  await assert.rejects(w.dispatch('install'), /network unavailable/);
});

test('query-string navigation updates only canonical shell; missing assets never receive HTML', async () => {
  let offline = false;
  const w = worker(async () => {
    if (offline) throw new Error('offline');
    const response = new Response('shell');
    Object.defineProperty(response, 'type', { value: 'basic' });
    return response;
  });
  await w.dispatch('install');
  const navigation = url => ({ url, method: 'GET', mode: 'navigate', headers: new Headers({ accept: 'text/html' }) });
  await w.dispatch('fetch', { request: navigation('https://app.example/?tool=scanner&batch=private') });
  for (const store of w.stores.values()) for (const key of store.keys()) assert.ok(!key.includes('batch=private'));
  offline = true;
  assert.equal(await (await w.dispatch('fetch', { request: navigation('https://app.example/?tool=word') })).text(), 'shell');
  assert.equal(await w.dispatch('fetch', { request: navigation('https://app.example/fm-gate-94k7x.html') }), undefined);
  assert.equal(await w.dispatch('fetch', { request: new Request('https://app.example/formmitra-extension.zip') }), undefined);
  assert.equal((await w.dispatch('fetch', { request: new Request('https://app.example/assets/missing.js') })).status, 503);
});
