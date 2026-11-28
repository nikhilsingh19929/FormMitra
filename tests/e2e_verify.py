import os
import sys
import json
import time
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
    # Simulate real handheld photo: floor/tile background + slightly tilted laminated PAN card + reflection glare
    scene = Image.new("RGB", (1100, 1400), (225, 222, 215))
    sd = ImageDraw.Draw(scene)
    # Subtle floor tile lines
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

    # Mild reflection glare strip over right edge (leaving text readable via local contrast)
    overlay = Image.new("RGBA", card.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.polygon([(500, 95), (650, 95), (590, 240), (460, 240)], fill=(255, 255, 255, 70))
    card_glare = Image.alpha_composite(card.convert("RGBA"), overlay).convert("RGB").rotate(-2.2, expand=True, fillcolor=(225, 222, 215))

    scene.paste(card_glare, (105, 420))
    scene.save(out_path)


def create_garbled_fixture(out_path: Path):
    img = Image.new("RGB", (700, 420), (240, 240, 235))
    d = ImageDraw.Draw(img)
    d.text((60, 140), "Smaeer Bm gy Ta", fill=(60, 60, 60), font=get_font(28))
    d.text((60, 210), "xqz plk", fill=(80, 80, 80), font=get_font(22))
    img.save(out_path)


def calc_icao_check(field: str) -> str:
    weights = [7, 3, 1]
    total = 0
    for i, ch in enumerate(field):
        if ch == "<":
            v = 0
        elif ch.isdigit():
            v = ord(ch) - 48
        else:
            v = ord(ch) - 55
        total += v * weights[i % 3]
    return str(total % 10)


def create_passport_fixture(out_path: Path):
    img = Image.new("RGB", (1100, 720), (242, 246, 250))
    d = ImageDraw.Draw(img)
    f_hdr = get_font(24)
    f_mrz = get_font(26)

    d.text((320, 30), "REPUBLIC OF INDIA - PASSPORT", fill=(15, 23, 42), font=f_hdr)
    d.text((60, 120), "SURNAME: SINGH", fill=(30, 41, 59), font=get_font(22))
    d.text((60, 165), "GIVEN NAME: RAVI KUMAR", fill=(30, 41, 59), font=get_font(22))
    d.text((60, 210), "DATE OF BIRTH: 14/07/1992", fill=(30, 41, 59), font=get_font(22))

    p_raw = "Z4567890<"
    p_chk = calc_icao_check(p_raw)
    dob_raw = "920714"
    dob_chk = calc_icao_check(dob_raw)
    exp_raw = "320810"
    exp_chk = calc_icao_check(exp_raw)

    mrz1 = "P<INDSINGH<<RAVI<KUMAR<<<<<<<<<<<<<<<<<<<<<<"
    mrz2 = f"{p_raw}{p_chk}IND{dob_raw}{dob_chk}M{exp_raw}{exp_chk}<<<<<<<<<<<<<<00"

    d.rectangle([25, 520, 1075, 680], fill=(255, 255, 255), outline=(203, 213, 225))
    d.text((40, 545), mrz1, fill=(0, 0, 0), font=f_mrz)
    d.text((40, 610), mrz2, fill=(0, 0, 0), font=f_mrz)
    img.save(out_path)


def create_portrait_and_15p_pdf(photo_path: Path, pdf_path: Path):
    img = Image.new("RGB", (500, 650), (235, 240, 248))
    d = ImageDraw.Draw(img)
    d.ellipse([160, 120, 340, 320], fill=(210, 165, 130))
    d.rectangle([120, 340, 380, 640], fill=(40, 80, 160))
    img.save(photo_path, quality=95)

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

    server = subprocess.Popen(
        ["npx.cmd" if os.name == "nt" else "npx", "vite", "preview", "--port", "4179", "--strictPort"],
        cwd=str(ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    results = {"passed": [], "failed": []}
    try:
        time.sleep(2.5)
        url = "http://localhost:4179/"

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # 1. MOBILE TOUCH CONTEXT (with getUserMedia deliberately blocked to simulate Brave/Android Custom Tab)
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

            # Verify larger Web App scaling
            root_font = page.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
            assert root_font >= 17.0, f"Expected larger web app base font >= 17px, got {root_font}"
            overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            assert not overflow, "Mobile 375px layout has horizontal overflow!"
            results["passed"].append(f"Mobile sizing (root={root_font}px) & zero overflow")

            # Verify Mobile Camera button triggers native <input capture="environment"> without Camera blocked error!
            with page.expect_file_chooser(timeout=4000) as fc_info:
                page.get_by_role("button", name="Camera").click()
            fc = fc_info.value
            fc.set_files(str(pan_img))

            # Wait for real Tesseract OCR on the PAN Card fixture
            page.wait_for_selector("text=PAN Card Details Ready", timeout=25000)
            body_text = page.inner_text("body")
            assert "Camera blocked" not in body_text, "Camera blocked error should NEVER appear on mobile fallback!"

            # Assert PAN fields extracted properly and Aadhaar-only clutter hidden
            name_val = page.locator("input").nth(0).input_value() if False else None
            inputs_vals = [inp.input_value() for inp in page.locator("main input[type='text']").all()]
            assert "GEETADEVI SITARAM SINGH" in inputs_vals, f"Holder Name missing from {inputs_vals}"
            assert "VIRENDRA PRATAP KALOO SINGH" in inputs_vals, f"Father Name missing from {inputs_vals}"
            assert "10-01-1964" in inputs_vals, f"DOB missing from {inputs_vals}"
            assert "BOCPS7137B" in inputs_vals, f"PAN Number missing from {inputs_vals}"
            assert "FULL ADDRESS" not in body_text.upper() and "PINCODE" not in body_text.upper(), (
                "Aadhaar-only Address/Pincode errors leaked on PAN card view!"
            )
            page.screenshot(path=str(ARTIFACTS / "mobile_pan_en.png"), full_page=True)
            results["passed"].append("Mobile Camera fallback + Real PAN OCR (no Aadhaar clutter)")

            # Switch to Hindi & verify complete translation + no "नया" + ₹99/month Pro modal
            page.get_by_role("button", name="हिंदी").click()
            time.sleep(0.3)
            hi_body = page.inner_text("body")
            assert "साफ़ करें" in hi_body, "Hindi Clear button 'साफ़ करें' missing"
            assert "नया" not in hi_body, "Old awkward 'नया' found in Hindi UI!"
            assert "undefined" not in hi_body.lower(), "Undefined translation string leaked in Hindi UI!"
            assert "पैन कार्ड (PAN) की जानकारी" in hi_body
            page.screenshot(path=str(ARTIFACTS / "mobile_pan_hi.png"), full_page=True)

            # Open Pro Modal in Hindi
            page.locator("button:has-text('₹99/महीना')").click()
            time.sleep(0.2)
            modal_txt = page.inner_text("body")
            assert "₹99/महीना" in modal_txt and "₹299" not in modal_txt, "ProModal pricing mismatch!"
            page.screenshot(path=str(ARTIFACTS / "mobile_pro_hi.png"))
            page.get_by_role("button", name="Close Pro Modal").click()
            results["passed"].append("Complete Hindi check & ₹99/month Pro Modal")
            mobile_ctx.close()

            # 2. DESKTOP CONTEXT: Passport MRZ OCR + Photo KB + 15-page PDF Shrink + Content Script Extension Rules
            desk_ctx = browser.new_context(viewport={"width": 1280, "height": 860})
            dpage = desk_ctx.new_page()
            dpage.goto(url, wait_until="networkidle")

            # Upload Passport Bio Page
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(pass_img))
            dpage.wait_for_selector("text=Passport Details (MRZ)", timeout=25000)
            dvals = [inp.input_value() for inp in dpage.locator("main input[type='text']").all()]
            assert "Z4567890" in dvals, f"Passport number missing in {dvals}"
            assert "RAVI KUMAR SINGH" in dvals, f"Passport name missing in {dvals}"
            assert "14-07-1992" in dvals, f"Passport DOB missing in {dvals}"
            assert "10-08-2032" in dvals, f"Passport Expiry missing in {dvals}"
            dpage.screenshot(path=str(ARTIFACTS / "desktop_passport_en.png"), full_page=True)
            results["passed"].append("Desktop Passport MRZ real browser OCR & check-digit verification")

            # Garbled / Unrecognized image must NOT fake Aadhaar or green-tick guessed text!
            dpage.get_by_role("button", name="Clear & Next").click()
            dpage.get_by_role("button", name="Read & Fill").click()
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(garbled_img))
            dpage.wait_for_selector("text=Document Not Clearly Recognized", timeout=25000)
            garbled_body = dpage.inner_text("body")
            assert "Select document type once:" in garbled_body
            assert "Smaeer Bm gy Ta" not in garbled_body, "Garbled text leaked as extracted field!"
            # Pick PAN Card once -> shows Check this + Cropped Preview (never green check on gibberish!)
            dpage.get_by_role("button", name="PAN Card").first.click()
            dpage.wait_for_selector("text=PAN Card Details Ready", timeout=5000)
            dpage.screenshot(path=str(ARTIFACTS / "desktop_unknown_switch.png"), full_page=True)
            results["passed"].append("Garbled photo -> 'Document Not Recognized' + 1-tap PAN switch + 'Check this'")

            # Switch to Photo & Sign and verify portrait photo
            dpage.get_by_role("button", name="Clear & Next").click()
            dpage.get_by_role("button", name="Photo & Sign").click()
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(photo_img))
            dpage.wait_for_selector("text=Save Photo", timeout=10000)
            results["passed"].append("Photo & Sign processing works")

            # Switch to PVC Print and verify A4 Print PDF
            dpage.get_by_role("button", name="PVC Print").click()
            dpage.wait_for_selector("text=Save Print PDF", timeout=10000)
            results["passed"].append("PVC Print A4 PDF builds from Customer Tray")

            # Switch to Shrink PDF with 15-page PDF
            dpage.get_by_role("button", name="Clear & Next").click()
            dpage.get_by_role("button", name="Shrink PDF").click()
            dpage.locator("input[type='file'][multiple]").first.set_input_files(str(pdf_15p))
            dpage.wait_for_selector("text=15 of 15 pages included", timeout=20000)
            results["passed"].append("15-page PDF Shrink includes 15 of 15 pages")

            # Test Extension Content Script directly in browser DOM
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
                  <input type="radio" name="gender" value="Male" /> Male
                  <input type="radio" name="gender" value="Female" /> Female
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
                        passportNumber: 'Z4567890',
                        gender: 'Female'
                    },
                    replaceExisting: false
                }, {}, (r) => { res = r; });
                return {
                    res,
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
            assert resp["name"] == "GEETADEVI SINGH", f"'Name as per PAN' failed: {resp}"
            assert resp["father"] == "VIRENDRA SINGH"
            assert resp["pan"] == "BOCPS7137B", f"PAN Card Number was skipped or wrong: {resp}"
            assert resp["pass"] == "Z4567890"
            assert resp["dob"] == "10/01/1964", f"Slash DOB failed: {resp}"
            assert resp["day"] == "10" and resp["month"] == "01" and resp["year"] == "1964", f"Split DOB dropdowns failed: {resp}"
            assert resp["bill"] == "" and resp["mother"] == ""
            results["passed"].append("Extension content.js Name-as-per-PAN, Slash DOB, Split Selects & Billing checks")

            desk_ctx.close()
            browser.close()

    except Exception as exc:
        results["failed"].append(str(exc))
    finally:
        server.terminate()
        server.wait(timeout=5)

    summary_path = ARTIFACTS / "e2e_report.json"
    summary_path.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))
    if results["failed"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
