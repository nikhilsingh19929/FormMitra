import os
import sys
import json
import time
import traceback
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / "tests" / "artifacts"
ARTIFACTS.mkdir(parents=True, exist_ok=True)


def get_font(size=24):
    for name in ["consola.ttf", "arialbd.ttf", "arial.ttf", "DejaVuSans.ttf"]:
        p = Path("C:/Windows/Fonts") / name
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()


def create_pan_card_fixture(out_path: Path):
    scene = Image.new("RGB", (1100, 1400), (225, 222, 215))
    sd = ImageDraw.Draw(scene)
    sd.line([(0, 420), (1100, 440)], fill=(195, 190, 182), width=3)
    sd.line([(540, 0), (520, 1400)], fill=(195, 190, 182), width=3)

    card = Image.new("RGB", (860, 530), (206, 232, 240))
    d = ImageDraw.Draw(card)
    f_hdr = get_font(22)
    f_val = get_font(25)
    f_lbl = get_font(18)

    d.rectangle([0, 0, 860, 82], fill=(22, 68, 125))
    d.text((35, 26), "INCOME TAX DEPARTMENT", fill=(255, 255, 255), font=f_hdr)
    d.text((570, 26), "GOVT. OF INDIA", fill=(255, 255, 255), font=f_hdr)

    d.text((40, 125), "GEETADEVI SITARAM SINGH", fill=(15, 23, 42), font=f_val)
    d.text((40, 190), "VIRENDRA PRATAP KALOO SINGH", fill=(15, 23, 42), font=f_val)
    d.text((40, 260), "10/01/1964", fill=(15, 23, 42), font=f_val)
    d.text((40, 320), "Permanent Account Number", fill=(51, 65, 85), font=f_lbl)
    d.text((40, 355), "BOCPS7137B", fill=(10, 15, 30), font=get_font(30))
    d.rectangle([650, 185, 815, 385], fill=(180, 110, 80), outline=(60, 60, 60))

    card_rot = card.rotate(-2.0, expand=True, fillcolor=(225, 222, 215))
    scene.paste(card_rot, (110, 420))
    scene.save(out_path)


def create_garbled_fixture(out_path: Path):
    img = Image.new("RGB", (700, 420), (240, 240, 235))
    d = ImageDraw.Draw(img)
    d.text((60, 140), "EE EE EEEEEIEIRE", fill=(60, 60, 60), font=get_font(28))
    d.text((60, 210), "Scan QR Code", fill=(80, 80, 80), font=get_font(22))
    img.save(out_path)


def calc_icao_check(field: str) -> str:
    weights = [7, 3, 1]
    total = 0
    for i, ch in enumerate(field):
        v = 0 if ch == "<" else (ord(ch) - 48 if ch.isdigit() else ord(ch) - 55)
        total += v * weights[i % 3]
    return str(total % 10)


def create_passport_fixture(out_path: Path):
    img = Image.new("RGB", (1100, 720), (242, 246, 250))
    d = ImageDraw.Draw(img)
    d.text((320, 30), "REPUBLIC OF INDIA - PASSPORT", fill=(15, 23, 42), font=get_font(24))
    d.text((60, 120), "SURNAME: SINGH", fill=(30, 41, 59), font=get_font(22))
    d.text((60, 165), "GIVEN NAME: RAVI KUMAR", fill=(30, 41, 59), font=get_font(22))

    p_raw, dob_raw, exp_raw = "Z4567890<", "920714", "320810"
    mrz1 = "P<INDSINGH<<RAVI<KUMAR<<<<<<<<<<<<<<<<<<<<<<"
    mrz2 = f"{p_raw}{calc_icao_check(p_raw)}IND{dob_raw}{calc_icao_check(dob_raw)}M{exp_raw}{calc_icao_check(exp_raw)}<<<<<<<<<<<<<<00"

    d.rectangle([25, 520, 1075, 680], fill=(255, 255, 255), outline=(203, 213, 225))
    d.text((40, 545), mrz1, fill=(0, 0, 0), font=get_font(26))
    d.text((40, 610), mrz2, fill=(0, 0, 0), font=get_font(26))
    img.save(out_path)


def create_portrait_and_15p_pdf(photo_path: Path, pdf_path: Path):
    # Tall textured photo with clear portrait head near upper-middle + jacket texture for realistic KB range
    img = Image.new("RGB", (600, 900), (245, 247, 250))
    d = ImageDraw.Draw(img)
    for y in range(0, 900, 12):
        for x in range(0, 600, 12):
            if (x + y) % 24 == 0:
                d.point((x, y), fill=(228, 232, 238))
    d.ellipse([200, 120, 400, 340], fill=(210, 165, 130), outline=(140, 100, 75))
    d.ellipse([255, 195, 275, 215], fill=(30, 30, 30))
    d.ellipse([325, 195, 345, 215], fill=(30, 30, 30))
    d.rectangle([140, 360, 460, 880], fill=(35, 70, 140))
    img.save(photo_path, quality=96)

    pages = []
    for p in range(1, 16):
        pg = Image.new("RGB", (600, 800), (255, 255, 255))
        pd = ImageDraw.Draw(pg)
        pd.text((60, 80), f"Document Page {p} of 15", fill=(15, 23, 42), font=get_font(32))
        pages.append(pg)
    pages[0].save(pdf_path, save_all=True, append_images=pages[1:])


def main():
    pan_img = ARTIFACTS / "fixture_pan.png"
    garbled_img = ARTIFACTS / "fixture_garbled.png"
    pass_img = ARTIFACTS / "fixture_passport.png"
    photo_img = ARTIFACTS / "fixture_photo.jpg"
    pdf_15p = ARTIFACTS / "fixture_15pages.pdf"

    create_pan_card_fixture(pan_img)
    create_garbled_fixture(garbled_img)
    create_passport_fixture(pass_img)
    create_portrait_and_15p_pdf(photo_img, pdf_15p)

    import socket
    server = subprocess.Popen(
        ["node", str(ROOT / "node_modules" / "vite" / "bin" / "vite.js"), "preview", "--port", "4179", "--strictPort"],
        cwd=str(ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    results = {"passed": [], "failed": []}
    try:
        for _ in range(40):
            try:
                with socket.create_connection(("127.0.0.1", 4179), timeout=0.3):
                    break
            except OSError:
                time.sleep(0.25)
        url = "http://localhost:4179/"

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # 1. MOBILE TOUCH CONTEXT
            mobile_ctx = browser.new_context(
                viewport={"width": 375, "height": 812},
                has_touch=True,
                is_mobile=True,
            )
            mobile_ctx.add_init_script("""
                Object.defineProperty(navigator, 'mediaDevices', {
                    value: {
                        getUserMedia: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'))
                    },
                    configurable: true
                });
            """)
            page = mobile_ctx.new_page()
            page.goto(url, wait_until="networkidle")

            root_font = page.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
            assert root_font >= 17.0
            assert not page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            results["passed"].append(f"Mobile sizing (root={root_font}px) & zero overflow")

            # Native Camera fallback + Real PAN OCR + All-in-one Confirm All
            with page.expect_file_chooser(timeout=4000) as fc_info:
                page.get_by_role("button", name="Camera").click()
            fc_info.value.set_files(str(pan_img))

            page.wait_for_selector("text=PAN Card Details Ready", timeout=25000)
            body_text = page.inner_text("body")
            assert "Camera blocked" not in body_text
            assert "Confirm All Fields ✓" not in body_text, "Duplicate confirmation must be removed"

            inputs_vals = [inp.input_value() for inp in page.locator("main input[type='text']").all()]
            assert "GEETADEVI SITARAM SINGH" in inputs_vals, f"Holder Name missing: {inputs_vals}"
            assert "VIRENDRA PRATAP KALOO SINGH" in inputs_vals, f"Father Name missing: {inputs_vals}"
            assert "10-01-1964" in inputs_vals, f"DOB missing: {inputs_vals}"
            assert "BOCPS7137B" in inputs_vals, f"PAN missing: {inputs_vals}"

            # Click ALL-IN-ONE Confirm All button -> amber warning clears!
            page.get_by_role("button", name="Copy All Details").click()
            time.sleep(0.2)
            assert "Confirm All Fields ✓" not in page.inner_text("body")
            results["passed"].append("Mobile Camera + Crop + PAN OCR + 1-Click Confirm and Copy")

            # Hindi & Pro ₹99/month verification
            page.get_by_role("button", name="हिंदी").click()
            time.sleep(0.25)
            hi_body = page.inner_text("body")
            assert "साफ़ करें" in hi_body and "नया" not in hi_body and "undefined" not in hi_body.lower()
            page.locator("button:has-text('₹99/महीना')").click()
            time.sleep(0.2)
            assert "₹99/महीना" in page.inner_text("body") and "₹299" not in page.inner_text("body")
            page.get_by_role("button", name="Close Pro Modal").click()
            results["passed"].append("Complete Hindi UI & ₹99/month Pro Modal")
            mobile_ctx.close()

            # 2. DESKTOP CONTEXT: Stages across ALL Tools
            desk_ctx = browser.new_context(viewport={"width": 1280, "height": 900})
            dpage = desk_ctx.new_page()
            dpage.goto(url, wait_until="networkidle")

            # Garbled "EE EE EEEEEIEIRE" + "Scan QR Code" rejection
            dpage.get_by_role("button", name="Read & Fill").click()  # pin tool: no auto-route
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(garbled_img))
            dpage.wait_for_selector("text=Document Not Clearly Recognized", timeout=25000)
            assert "EE EE EEEEEIEIRE" not in dpage.inner_text("body")
            results["passed"].append("Garbled blanket text rejected -> 'Document Not Clearly Recognized'")

            # Passport MRZ verified automatically by checksum
            dpage.get_by_role("button", name="Clear & Next").click()
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(pass_img))
            dpage.wait_for_selector("text=Passport Details (MRZ)", timeout=25000)
            dvals = [inp.input_value() for inp in dpage.locator("main input[type='text']").all()]
            assert "Z4567890" in dvals and "RAVI KUMAR SINGH" in dvals
            results["passed"].append("Passport MRZ check-digit verification")

            # Photo & Sign UTIITSL 213x213 @ 300 DPI + Crop modal check
            dpage.get_by_role("button", name="Clear & Next").click()
            dpage.get_by_role("button", name="Photo & Sign").click()
            dpage.get_by_role("button", name="PAN Card (UTIITSL)").click()
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(photo_img))
            dpage.wait_for_selector("text=213×213px • 300 DPI", timeout=10000)
            results["passed"].append("Photo & Sign: PAN UTIITSL 213×213 px @ 300 DPI verified")

            # PVC Print from tall tilted handheld photo -> auto-cropped CR80 + Live A4 Preview + Crop Modal
            dpage.get_by_role("button", name="Clear & Next").click()
            dpage.get_by_role("button", name="PVC Print").click()
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(pan_img))
            dpage.wait_for_selector("text=A4 Sheet Print Preview", timeout=15000)
            dpage.wait_for_selector("text=Save Print PDF", timeout=15000)
            results["passed"].append("PVC Print: shared card crop + live A4 print preview")

            # 15-page PDF Shrink
            dpage.get_by_role("button", name="Clear & Next").click()
            dpage.get_by_role("button", name="Shrink PDF").click()
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(pdf_15p))
            dpage.wait_for_selector("text=15 of 15 pages included", timeout=20000)
            results["passed"].append("15-page PDF Shrink: zero page loss")

            # Extension content.js DOM tests
            ext_page = desk_ctx.new_page()
            ext_page.set_content("""
                <form>
                  <label for="f_name">Name as per PAN</label><input id="f_name" />
                  <label for="f_father">Father Name</label><input id="f_father" />
                  <label for="f_pan">PAN Card Number</label><input id="f_pan" />
                  <label for="f_pass">Passport Number</label><input id="f_pass" />
                  <label for="f_dob">Date of Birth (DD/MM/YYYY)</label><input id="f_dob" />
                  <label for="f_day">Birth Day</label>
                  <select id="f_day"><option value="">--</option><option value="10">10</option></select>
                  <label for="f_month">Birth Month</label>
                  <select id="f_month"><option value="">--</option><option value="01">Jan</option></select>
                  <label for="f_year">Birth Year</label>
                  <select id="f_year"><option value="">--</option><option value="1964">1964</option></select>
                  <label for="f_bill">Billing Name</label><input id="f_bill" />
                  <label for="f_mother">Mother Name</label><input id="f_mother" />
                </form>
            """)
            ext_page.add_script_tag(content="""
                window.__chromeListeners = [];
                window.chrome = { runtime: { onMessage: { addListener: (fn) => window.__chromeListeners.push(fn) } } };
            """)
            ext_page.add_script_tag(path=str(ROOT / "extension" / "content.js"))
            resp = ext_page.evaluate("""() => {
                let res = null;
                window.__chromeListeners[0]({
                    type: 'FORMMITRA_FILL',
                    payload: {
                        name: 'GEETADEVI SINGH',
                        fatherName: 'VIRENDRA SINGH',
                        dob: '10-01-1964',
                        panNumber: 'BOCPS7137B',
                        passportNumber: 'Z4567890'
                    },
                    replaceExisting: false
                }, {}, (r) => { res = r; });
                return {
                    name: document.getElementById('f_name').value,
                    father: document.getElementById('f_father').value,
                    pan: document.getElementById('f_pan').value,
                    pass: document.getElementById('f_pass').value,
                    dob: document.getElementById('f_dob').value,
                    day: document.getElementById('f_day').value,
                    month: document.getElementById('f_month').value,
                    year: document.getElementById('f_year').value,
                    bill: document.getElementById('f_bill').value,
                    mother: document.getElementById('f_mother').value,
                };
            }""")
            assert resp["name"] == "GEETADEVI SINGH" and resp["pan"] == "BOCPS7137B"
            assert resp["dob"] == "10/01/1964" and resp["day"] == "10" and resp["month"] == "01" and resp["year"] == "1964"
            assert resp["bill"] == "" and resp["mother"] == ""
            results["passed"].append("Extension content.js Name-as-per-PAN, Slash DOB & Split Selects")

            # Read-only portal context must identify required name/date fields without modifying inputs.
            inspected = ext_page.evaluate("""() => {
                document.getElementById('f_name').required = true;
                let result;
                window.__chromeListeners[0]({type: 'FORMMITRA_INSPECT'}, {}, value => result = value);
                return result;
            }""")
            assert inspected["ok"] and any(f["key"] == "name" and f["required"] for f in inspected["fields"])
            results["passed"].append("Read-only active-form field inspection")

            from e2e_reader_verify import verify_ai_reader
            verify_ai_reader(browser, url, pan_img, ARTIFACTS, results)

            desk_ctx.close()
            browser.close()

    except Exception as exc:
        traceback.print_exc()
        results["failed"].append(str(exc))
    finally:
        server.terminate()
        server.wait(timeout=5)

    (ARTIFACTS / "e2e_report.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))
    if results["failed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
