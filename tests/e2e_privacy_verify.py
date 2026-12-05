"""Real-browser regressions for retention, session keys, offline cache and MV3 frames.
Requires: pip install playwright pillow; python -m playwright install chromium.
"""
import functools
import json
import shutil
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def serve(directory):
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(directory)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f'http://127.0.0.1:{server.server_port}'


def seed(page, stale=False):
    page.evaluate('''async stale => {
      const req = indexedDB.open('FormMitraScanDB', 3);
      const db = await new Promise((resolve, reject) => { req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error); });
      const tx=db.transaction(['batches','pendingChunks','ocrCache','trayState'],'readwrite');
      const now=Date.now(), timestamp=stale ? now-3600001 : now;
      tx.objectStore('batches').put({id:'private-batch',updatedAt:timestamp,pages:[{id:'private-page',name:'PRIVATE-STALE',bytes:new ArrayBuffer(2),mimeType:'image/jpeg'}]});
      tx.objectStore('pendingChunks').put({batchId:'private-partial',createdAt:timestamp});
      tx.objectStore('ocrCache').put({key:'private-text',savedAt:stale ? now-86400001:now,ocrResult:{text:'PRIVATE'}});
      tx.objectStore('trayState').put({id:'active_workspace',workspaceId:'private-workspace',updatedAt:timestamp,aadhaarState:{data:{name:'PRIVATE'}}});
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);}); db.close();
    }''', stale)


def counts(page):
    return page.evaluate('''async () => {
      const req=indexedDB.open('FormMitraScanDB',3);const db=await new Promise(r=>req.onsuccess=()=>r(req.result));
      const result={}; await Promise.all([...db.objectStoreNames].map(name=>new Promise(resolve=>{
        const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>{result[name]=q.result.filter(row=>row.id!=='customer_epoch').length;resolve();};
      })));db.close();return result;
    }''')


def verify_web(browser, url):
    context = browser.new_context(viewport={'width': 1100, 'height': 850})
    page = context.new_page()
    page.goto(url + '/?tool=photo', wait_until='networkidle')
    page.get_by_role('button', name='Clear & Next', exact=True).wait_for()
    seed(page, stale=True)
    context.add_init_script('''window.__staleCustomerRead=false;
      for(const name of ['get','getAll']) {
        const original=IDBObjectStore.prototype[name];
        IDBObjectStore.prototype[name]=function(...args) {
          const req=original.apply(this,args);
          if(this.name==='batches') req.addEventListener('success',()=>{
            const rows=Array.isArray(req.result)?req.result:[req.result];
            if(rows.some(row=>row && row.updatedAt < Date.now()-3600000)) window.__staleCustomerRead=true;
          }); return req;
        };
      }''')
    page.goto(url + '/?tool=scanner', wait_until='networkidle')
    page.wait_for_timeout(700)
    assert not page.evaluate('window.__staleCustomerRead'), 'Scanner read expired customer bytes before startup cleanup'
    assert counts(page) == {'batches': 0, 'ocrCache': 0, 'pendingChunks': 0, 'trayState': 0}
    print('PASS startup expiry precedes scanner restoration', flush=True)

    page.goto(url + '/?tool=photo', wait_until='networkidle')
    seed(page)
    page.get_by_role('button', name='Clear & Next', exact=True).click()
    page.get_by_role('button', name='Clear & Next', exact=True).wait_for()
    page.wait_for_timeout(500)
    assert counts(page) == {'batches': 0, 'ocrCache': 0, 'pendingChunks': 0, 'trayState': 0}
    print('PASS Clear & Next removes every active IndexedDB store', flush=True)

    page.evaluate("localStorage.setItem('fm_user_gemini_key','legacy-secret')")
    page.goto(url + '/?tool=note_excel', wait_until='networkidle')
    assert page.evaluate("localStorage.getItem('fm_user_gemini_key')") is None
    # AI options reveal the key input.
    page.locator('input[type=checkbox]').first.check()
    key = page.get_by_placeholder('Gemini API key (this session only)')
    key.fill('session-test-key')
    page.wait_for_timeout(200)
    assert page.evaluate("sessionStorage.getItem('fm_user_gemini_key')") == 'session-test-key'
    assert page.evaluate("localStorage.getItem('fm_user_gemini_key')") is None
    page.reload(wait_until='networkidle')
    assert page.evaluate("sessionStorage.getItem('fm_user_gemini_key')") == 'session-test-key'
    print('PASS Gemini key migration and session-only persistence', flush=True)

    page.evaluate('navigator.serviceWorker.ready')
    page.reload(wait_until='networkidle')
    assert page.evaluate('Boolean(navigator.serviceWorker.controller)')
    keys = page.evaluate("caches.open('formmitra-assets-v1').then(async c=>(await c.keys()).map(r=>r.url))")
    for path in ['eng.traineddata.gz','hin.traineddata.gz','worker.min.js','.wasm','NotoSansDevanagari-Regular.ttf','.onnx','tabAutofill-']:
        assert any(path in key for key in keys), f'Not precached: {path}'
    context.set_offline(True)
    page.goto(url + '/?tool=photo&workspace=offline-test', wait_until='networkidle')
    page.get_by_role('button', name='Clear & Next', exact=True).wait_for()
    assert page.evaluate("fetch('/tesseract/eng.traineddata.gz').then(r=>r.ok)")
    assert page.evaluate("fetch('/assets/no-such-file.js').then(r=>r.status)") == 503
    print('PASS offline query navigation and prewarmed OCR/model/chunks', flush=True)
    context.close()


def verify_extension(playwright):
    with tempfile.TemporaryDirectory(prefix='formmitra-privacy-') as tmp:
        folder = Path(tmp)
        ext = folder / 'extension'
        ext.mkdir()
        (ext / 'manifest.json').write_text(json.dumps({'manifest_version':3,'name':'FormMitra regression harness','version':'1.0',
          'permissions':['scripting','tabs'],'host_permissions':['http://127.0.0.1/*','http://localhost/*'],
          'background':{'service_worker':'background.js'}}))
        (ext / 'background.js').write_text('chrome.runtime.onInstalled.addListener(()=>{});')
        (ext / 'harness.html').write_text('<html><body>FormMitra test harness</body></html>')
        shutil.copyfile(ROOT / 'src/utils/tabAutofill.js', ext / 'tabAutofill.js')
        shutil.copyfile(ROOT / 'extension/content.js', ext / 'content.js')
        forms = folder / 'forms'
        forms.mkdir()
        server, portal_url = serve(forms)
        context = None
        try:
            (forms / 'index.html').write_text(f'<label>Name<input name="fullName"></label><iframe src="/frame.html" id="same"></iframe><iframe src="{portal_url.replace("127.0.0.1","localhost")}/frame.html" id="ad"></iframe>')
            (forms / 'frame.html').write_text('<label>Name<input name="fullName"></label><script>window.events=[];document.querySelector("input").addEventListener("input",e=>events.push(e.target.value));</script>')
            context = playwright.chromium.launch_persistent_context(str(folder / 'profile'), channel='chromium', headless=True,
              args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
            worker = context.service_workers[0] if context.service_workers else context.wait_for_event('serviceworker')
            ext_id = worker.url.split('/')[2]
            harness = context.new_page()
            harness.goto(f'chrome-extension://{ext_id}/harness.html')
            page = context.new_page()
            page.goto(portal_url, wait_until='networkidle')
            result = harness.evaluate("async () => (await import(chrome.runtime.getURL('tabAutofill.js'))).fillActiveChromeTab({name:'APPLICANT-PRIVATE'})")
            assert result['filledCount'] == 2, result
            assert page.locator('input').input_value() == 'APPLICANT-PRIVATE'
            assert page.frame_locator('#same').locator('input').input_value() == 'APPLICANT-PRIVATE'
            assert page.frame_locator('#ad').locator('input').input_value() == ''
            assert page.frames[2].evaluate('window.events') == []
            print('PASS real MV3 scripting fills top/same-origin; cross-origin iframe receives no data', flush=True)
        finally:
            if context:
                context.close()
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    server, url = serve(ROOT / 'dist')
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True)
            verify_web(browser, url)
            browser.close()
            verify_extension(playwright)
    finally:
        server.shutdown()
        server.server_close()
