"""Real MV3 checks using deterministic cached scans; never calls paid OCR."""
import hashlib, io, json, tempfile
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / 'tests' / 'artifacts'
ARTIFACTS.mkdir(exist_ok=True)

def seed_scan(page, rows, total, serial):
    stream=io.BytesIO()
    Image.new('RGB',(64,64),(255,255,serial)).save(stream,format='PNG')
    data=stream.getvalue()
    file_hash=hashlib.sha256(data).hexdigest()
    doc_hash=hashlib.sha256(file_hash.encode()).hexdigest()
    key=f'doc-structured-v14:{doc_hash}:p1:full:eng+hin:ai'
    result={'header':{'title':'Painting','date':''},'rows':rows,'footer':{'grandTotal':total},'docBlocks':[],
      'pageReports':[],'pagePreviews':{},'sectionTotals':[]}
    page.evaluate('''async ({key,result}) => {
      const req=indexedDB.open('FormMitraScanDB',3);
      const db=await new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
      const tx=db.transaction('ocrCache','readwrite');
      tx.objectStore('ocrCache').put({key,ocrResult:result,savedAt:Date.now()});
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject}); db.close();
    }''',{'key':key,'result':result})
    # Explicit selection bypasses auto-routing, exercising the original NoteExcel extraction/cache path.
    page.locator('nav[aria-label="Tools"] button').first.click()
    page.locator('input[type=file][accept="image/*"][multiple]').first.set_input_files(
      {'name':f'note-{serial}.png','mimeType':'image/png','buffer':data})
    expect(page.get_by_test_id('business-draft')).to_be_visible(timeout=15000)

def state(page):
    return page.evaluate("JSON.parse(localStorage.getItem('fm_bizmitra_v1'))")

def verify(page):
    workspace=page.get_by_test_id('business-document-workspace')
    expect(workspace).to_be_visible(timeout=20000)
    print('PASS extension starts with the business workflow',flush=True)
    page.get_by_role('textbox',name='Business / Shop Name',exact=True).fill('Verma Works')
    page.get_by_role('textbox',name='Main item / scope',exact=True).fill('Painting contractor')
    page.get_by_role('combobox',name='Business Operations',exact=True).select_option('business')
    dock=page.locator('nav[aria-label="Tools"] button')
    labels=dock.all_text_contents()
    assert len(labels)==4, labels
    assert 'Note' in labels[0] and 'Scan' in labels[1] and 'Read' in labels[2],labels
    page.get_by_role('combobox',name='Business Operations',exact=True).select_option('cafe')
    assert dock.count()==5
    page.get_by_role('button',name='More',exact=True).click()
    dialog=page.get_by_role('dialog')
    expect(dialog).to_be_visible()
    assert 'PVC' in dialog.inner_text() and 'Shrink' in dialog.inner_text(), dialog.inner_text()
    assert 'Cafe + Business' not in dialog.inner_text()
    page.keyboard.press('Escape')
    page.get_by_role('combobox',name='Business Operations',exact=True).select_option('business')
    print('PASS common tool order, cafe-only extras, no separate Both chooser',flush=True)

    rows=[{'item':'Painting','qty':1200,'unit':'sq ft','rateMin':30,'amount':36000},
          {'item':'Door polish','qty':6,'unit':'pcs','rateMin':2000,'amount':12000}]
    seed_scan(page,rows,48000,1)
    page.get_by_role('textbox',name='Customer name',exact=True).fill('Sharma')
    page.get_by_role('checkbox',name='Confirm & Save Entry',exact=True).check()
    page.get_by_role('button',name='Save as Business Quotation',exact=True).click()
    expect(page.get_by_test_id('business-document')).to_be_visible()
    assert len(state(page)['quotations'])==1 and len(state(page)['invoices'])==0
    page.get_by_role('textbox',name='Amount ₹',exact=True).fill('12000')
    page.get_by_role('button',name='Payment Received',exact=True).click()
    page.get_by_role('button',name='Make Invoice',exact=True).click()
    expect(page.get_by_test_id('business-document')).to_contain_text('₹36,000')
    assert state(page)['invoices'][0]['paidAmount']==12000
    page.get_by_role('textbox',name='Amount ₹',exact=True).fill('20000')
    page.get_by_role('button',name='Payment Received',exact=True).first.click()
    expect(page.get_by_test_id('business-document')).to_contain_text('₹16,000')
    assert state(page)['invoices'][0]['paidAmount']==32000
    with page.expect_download(timeout=20000) as download:
        page.get_by_test_id('business-document').get_by_role('button',name='PDF',exact=True).click()
    pdf=Path(download.value.path()).read_bytes()
    assert pdf.startswith(b'%PDF') and len(pdf)>1000
    with page.expect_download(timeout=20000) as receipt:
        page.get_by_test_id('business-document').get_by_role('button',name='Payment Received',exact=True).nth(1).click()
    assert Path(receipt.value.path()).read_bytes().startswith(b'%PDF')
    assert len(state(page)['businessPayments'])==2
    print('PASS quotation, advance, invoice, partial payment, document PDF and receipt PDF',flush=True)

    # Original converter controls remain reachable with their existing wording.
    page.get_by_role('button',name='Excel Table',exact=True).click()
    expect(page.get_by_test_id('business-document-workspace')).to_have_count(0)
    page.get_by_role('button',name='Quotation',exact=True).click()
    expect(workspace).to_be_visible()
    assert len(state(page)['businessDrafts'])==0
    expect(page.get_by_test_id('business-document')).to_be_visible()
    print('PASS original Excel converter remains available without duplicating a completed scan',flush=True)

    page.get_by_role('button',name='Clear & Next',exact=True).click()
    expect(page.get_by_test_id('business-draft')).to_have_count(0)
    assert len(state(page)['invoices'])==1 and len(state(page)['businessPayments'])==2
    seed_scan(page,[{'item':'Labour','qty':None,'rateMin':30,'unit':'sq ft','amount':None}],None,2)
    workspace.get_by_role('button',name='Invoices',exact=True).click()
    page.get_by_role('checkbox',name='Confirm & Save Entry',exact=True).check()
    page.get_by_role('button',name='Make Invoice',exact=True).click()
    assert page.locator('#business-0-qty').evaluate('(el)=>document.activeElement===el')
    assert len(state(page)['invoices'])==1
    page.locator('#business-0-qty').fill('10')
    page.get_by_role('checkbox',name='Confirm & Save Entry',exact=True).check()
    page.get_by_role('button',name='Make Invoice',exact=True).click()
    expect(page.get_by_test_id('business-document')).to_contain_text('₹300')
    assert len(state(page)['invoices'])==2
    assert state(page)['businessProfile']['workType']=='Painting contractor'
    page.reload(wait_until='domcontentloaded')
    expect(workspace).to_be_visible()
    assert len(state(page)['invoices'])==2
    assert len(state(page)['businessDrafts'])==0
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    # One final visual artifact for review, captured after the passing workflow.
    page.get_by_role('button',name='Clear & Next',exact=True).click()
    page.screenshot(path=str(ARTIFACTS/'business-documents-extension.png'),full_page=True)
    print('PASS missing-quantity rejection, direct invoice, persisted business history and mobile width',flush=True)

if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='formmitra-business-') as profile:
        with sync_playwright() as p:
            context=p.chromium.launch_persistent_context(profile,channel='chromium',headless=True,
              viewport={'width':375,'height':812},accept_downloads=True,
              args=[f'--disable-extensions-except={ROOT / "dist-extension"}',f'--load-extension={ROOT / "dist-extension"}'])
            context.route('https://**/*',lambda route:route.abort())
            worker=context.service_workers[0] if context.service_workers else context.wait_for_event('serviceworker')
            ext_id=worker.url.split('/')[2]
            page=context.new_page()
            failures=[]
            page.on('pageerror',lambda error:failures.append(str(error)))
            page.goto(f'chrome-extension://{ext_id}/index.html?tool=note_excel',wait_until='domcontentloaded')
            page.evaluate("localStorage.setItem('fm_lang',JSON.stringify('en'))")
            page.reload(wait_until='domcontentloaded')
            verify(page)
            assert not failures,failures
            context.close()
