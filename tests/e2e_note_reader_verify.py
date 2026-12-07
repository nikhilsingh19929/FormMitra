"""Focused mobile/desktop converter regressions; all AI requests are intercepted."""
import json
import re
import socket
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / "tests" / "artifacts"
ARTIFACTS.mkdir(parents=True, exist_ok=True)
FIXTURE = ARTIFACTS / "synthetic-note.png"
from PIL import Image, ImageDraw
fixture_image = Image.new("RGB", (1000, 500), "white")
ImageDraw.Draw(fixture_image).text((40, 40), "SYNTHETIC QUOTATION: Test work SFT 10 x 100 = 1000", fill="black", font_size=30)
fixture_image.save(FIXTURE)
BASE = "http://127.0.0.1:4191"
results = []
def record(message):
    results.append(message)
    print('PASS: ' + message, flush=True)
server = subprocess.Popen(["node", "node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", "4191", "--strictPort"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def data_for_pages(count):
    return {"ok": True, "provider": "synthetic", "data": {
        "kind": "table", "paragraphs": [], "header": {"title": "Synthetic quotation"},
        "rows": [{"page": p, "sr": p, "item": f"Synthetic work {p}", "unit": "SFT", "qty": 10, "rateMin": 100, "amount": 1000} for p in range(1, count + 1)],
        "sectionTotals": [], "footer": {"grandTotal": count * 1000},
    }}

try:
    for _ in range(50):
        try:
            with socket.create_connection(("127.0.0.1", 4191), timeout=0.2):
                break
        except OSError:
            time.sleep(0.1)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        for mobile in [True, False]:
            context = browser.new_context(viewport={"width": 390 if mobile else 1280, "height": 900}, is_mobile=mobile, has_touch=mobile, service_workers="block")
            calls = []
            errors = []
            def route_request(route):
                if "/api/read-note" in route.request.url:
                    body = route.request.post_data_json
                    calls.append(body)
                    route.fulfill(status=200, content_type="application/json", body=json.dumps(data_for_pages(len(body["images"]))))
                elif "/api/" in route.request.url:
                    route.fulfill(status=503, content_type="application/json", body='{"error":"Synthetic API unavailable"}')
                elif route.request.url.startswith(BASE):
                    route.continue_()
                else:
                    route.abort()
            context.route("**/*", route_request)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(BASE, wait_until="networkidle")
            excel_mode = page.get_by_role("button", name="Excel Table", exact=True)
            expect(excel_mode).to_have_class(re.compile(r"bg-\[#059669\]"))
            page.get_by_role("button", name=re.compile("Note.*Excel")).first.click()
            page.locator("input[type='file'][multiple]").first.set_input_files([str(FIXTURE), str(FIXTURE)])
            expect(page.get_by_text("Table Rows (2)", exact=True)).to_be_visible(timeout=45000)
            assert len(calls) == 1 and len(calls[0]["images"]) == 2, calls
            assert page.get_by_role("button", name="Page 1: ocr").count() == 1
            assert page.get_by_role("button", name="Page 2: ocr").count() == 1
            title = page.get_by_placeholder("No heading found - type one")
            title.fill("Retained customer edit")
            page.get_by_role("button", name="Remove row 1").click()
            expect(page.get_by_text("Table Rows (1)", exact=True)).to_be_visible()
            page.get_by_role("button", name="Undo", exact=True).click()
            expect(page.get_by_text("Table Rows (2)", exact=True)).to_be_visible()
            page.get_by_role("button", name="Reset to Raw OCR", exact=True).click()
            expect(page.get_by_placeholder("No heading found - type one")).not_to_have_value("Retained customer edit")
            page.get_by_role("button", name="Undo", exact=True).click()
            expect(page.get_by_placeholder("No heading found - type one")).to_have_value("Retained customer edit")
            page.get_by_role("button", name="Editable Word", exact=True).click()
            page.get_by_role("button", name="Photo & Sign").click()
            page.wait_for_timeout(700)
            page.reload(wait_until="networkidle")
            expect(page.get_by_text("Table Rows (2)", exact=True)).to_be_visible(timeout=15000)
            expect(page.get_by_placeholder("No heading found - type one")).to_have_value("Retained customer edit")
            expect(page.get_by_role("button", name="Excel Table", exact=True)).to_have_class(re.compile(r"bg-\[#059669\]"))
            assert "tool=note_excel" in page.url
            assert len(calls) == 1, "Reload should reuse the successful extraction cache"
            with page.expect_download() as download_info:
                page.get_by_role("button", name="Excel", exact=True).click()
            assert download_info.value.suggested_filename.endswith(".xlsx")
            with page.expect_download() as download_info:
                page.get_by_role("button", name="Word", exact=True).click()
            assert download_info.value.suggested_filename.endswith(".docx")
            with page.expect_response("**/api/read-note", timeout=45000):
                page.get_by_role("button", name="Re-Scan", exact=True).click()
            expect(page.get_by_text("Table Rows (2)", exact=True)).to_be_visible(timeout=45000)
            expect(page.get_by_role("button", name="Re-Scan", exact=True)).to_be_enabled()
            assert len(calls) == 2, "Re-Scan must make a fresh request"
            record(f"{'Mobile' if mobile else 'Desktop'}: two-page API read, reload defaults, saved edits/cache, fresh retry, XLSX/DOCX export")

            # A decoding failure must show its reason without relying on hover.
            clear_button = page.get_by_role("button", name=re.compile(r"^Clear(?: & Next)?$"))
            clear_button.click()
            expect(page.get_by_role("button", name="Tap again to erase")).to_be_visible()
            page.get_by_role("button", name="Tap again to erase").click()
            page.get_by_role("button", name=re.compile("Note.*Excel")).first.click()
            page.locator("input[type='file'][multiple]").first.set_input_files({"name": "broken.png", "mimeType": "image/png", "buffer": b"invalid image data"})
            alert = page.get_by_role("alert")
            expect(alert).to_be_visible(timeout=15000)
            assert "Page 1:" in alert.inner_text() and len(alert.inner_text()) > 25
            expect(alert.get_by_role("button", name="Retry reading", exact=True)).to_be_visible()
            alert.get_by_role("button", name="Retry reading", exact=True).click()
            expect(alert).to_be_visible(timeout=15000)
            assert not errors, errors
            record(f"{'Mobile' if mobile else 'Desktop'}: page error details and retry visible without hover")

            # Tray removal must be reversible, including the original file preview.
            clear_button = page.get_by_role("button", name=re.compile(r"^Clear(?: & Next)?$"))
            clear_button.click()
            page.get_by_role("button", name="Tap again to erase").click()
            page.get_by_role("button", name="Photo & Sign").click()
            page.locator("input[type='file'][multiple]").first.set_input_files(str(FIXTURE))
            remove_file = page.get_by_role("button", name="Remove synthetic-note.png")
            expect(remove_file).to_be_visible(timeout=15000)
            remove_file.click()
            expect(page.get_by_text("Removed synthetic-note.png. Undo available for 6 seconds.", exact=True)).to_be_visible()
            page.get_by_role("button", name="Undo", exact=True).click()
            expect(page.get_by_role("button", name="Remove synthetic-note.png")).to_be_visible()
            record(f"{'Mobile' if mobile else 'Desktop'}: tray file removal restores file and preview within undo window")
            context.close()

        # A fresh explicit scanner link continues to open the scanner.
        context = browser.new_context(service_workers="block")
        page = context.new_page()
        page.goto(BASE + "/?tool=scanner&layout=fulltab", wait_until="networkidle")
        assert "layout=fulltab" in page.url
        assert page.get_by_role("button", name="Excel Table", exact=True).count() == 0
        page.reload(wait_until="networkidle")
        expect(page.get_by_role("button", name="Excel Table", exact=True)).to_be_visible()
        assert "tool=note_excel" in page.url and "layout=fulltab" not in page.url
        record("Fresh scanner deep link preserved; reload returns to converter")
        context.close()
        browser.close()
    print(json.dumps({"passed": results, "failed": []}, indent=2))
    (ARTIFACTS / "note-reader-report.json").write_text(json.dumps({"passed": results, "failed": []}, indent=2), encoding="utf-8")
finally:
    server.terminate()
    server.wait(timeout=5)
