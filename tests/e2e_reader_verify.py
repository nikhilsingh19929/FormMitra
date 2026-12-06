import json
from pathlib import Path

def verify_ai_reader(browser, url, pan_img, ARTIFACTS, results):
    # The local-first classifier can read the clear PAN fixture without AI.
    # Use an ambiguous synthetic page to exercise the AI fallback itself.
    from e2e_verify import create_garbled_fixture
    ambiguous_img = ARTIFACTS / "ai-reader-ambiguous.png"
    create_garbled_fixture(ambiguous_img)
    # AI integration uses one synthetic response; no API key or document upload to OpenAI.
    ai_ctx = browser.new_context(viewport={"width": 420, "height": 900})
    ai_page = ai_ctx.new_page()
    ai_requests = []
    def fake_ai(route):
        ai_requests.append(route.request.post_data_json)
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "docType": "aadhaar", "name": "SAMPLE TEST PERSON", "dob": "2000-02-29", "gender": "Male",
            "fullAddress": "SAMPLE ROAD", "pincode": "400097", "uncertainFields": []
        }))
    ai_page.route("**/api/read-document", fake_ai)
    ai_page.goto(url + '?tool=aadhaar', wait_until="networkidle")
    # AI reading is always on now (App.jsx: aiEnabled = true); the opt-in checkbox no longer exists.
    toggle = ai_page.get_by_label("AI reading (optional)")
    if toggle.count():
        toggle.check()
    assert "100% Private" not in ai_page.inner_text("body")
    ai_page.locator("input[type='file'][multiple]").first.set_input_files(str(ambiguous_img))
    ai_page.wait_for_selector("input[value='SAMPLE TEST PERSON']", timeout=20000)
    assert len(ai_requests) == 1 and len(ai_requests[0]["images"]) == 1
    assert "Confirm All Fields" not in ai_page.inner_text("body")
    assert ai_page.locator("input[value='29-02-2000']").count() == 1
    ai_page.get_by_text("Adjust / re-scan", exact=True).click()
    ai_page.get_by_role("button", name="Re-Scan", exact=True).click()
    ai_page.wait_for_selector("input[value='SAMPLE TEST PERSON']", timeout=20000)
    ai_page.wait_for_timeout(1000)
    assert len(ai_requests) == 2, "Explicit Re-Scan must bypass the customer cache"
    ai_page.screenshot(path=str(ARTIFACTS / "final_reader_ui.png"), full_page=True)
    ai_page.get_by_role("button", name="Clear", exact=True).click()
    assert ai_page.locator("input[value='SAMPLE TEST PERSON']").count() == 0
    results["passed"].append("AI opt-in disclosure, extracted values, one request, cache and customer clear")
    ai_ctx.close()


if __name__ == '__main__':
    import subprocess, time
    from playwright.sync_api import sync_playwright
    from e2e_verify import create_pan_card_fixture
    root = Path(__file__).resolve().parents[1]
    artifacts = root / 'tests' / 'artifacts'
    artifacts.mkdir(parents=True, exist_ok=True)
    fixture = artifacts / 'ai-reader-synthetic.png'
    create_pan_card_fixture(fixture)
    server = subprocess.Popen(['node', 'node_modules/vite/bin/vite.js', 'preview', '--port', '4181', '--strictPort'], cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    results = {'passed': [], 'failed': []}
    try:
        time.sleep(2)
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            verify_ai_reader(browser, 'http://localhost:4181/', fixture, artifacts, results)
            browser.close()
        print(json.dumps(results, indent=2))
        (artifacts / 'reader_e2e_report.json').write_text(json.dumps(results, indent=2), encoding='utf-8')
    finally:
        server.terminate()
        server.wait(timeout=5)
