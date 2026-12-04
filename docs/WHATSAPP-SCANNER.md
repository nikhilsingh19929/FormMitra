# WhatsApp Web Document Scanner (FormMitra)

All WhatsApp image capture, perspective correction, enhancement, OCR, and multi-page PDF assembly run **100% locally on-device** with zero external uploads.

## 1. Content-Script Flow (`extension/whatsappContent.js`)

- **Origin & `blob:` URLs:** WhatsApp Web renders media via `blob:https://web.whatsapp.com/...` URLs that cannot be fetched from the extension side panel's origin. `whatsappContent.js` runs directly on `https://web.whatsapp.com/*`, fetches each selected `blob:` URL, checks EXIF orientation (`createImageBitmap(blob, { imageOrientation: 'from-image' })`), and streams base64-encoded bytes to `extension/background.js`.
- **User Gesture for Side Panel:** Clicking **Scan** (on a single image) or **Scan in FormMitra** (in the multi-select tray) immediately sends `FM_OPEN_SIDE_PANEL` before async fetches so `background.js` can call `chrome.sidePanel.open({ tabId })` while the user gesture is active.
- **Batch Handoff & Sync:** `background.js` converts received payloads back to `ArrayBuffer` and stores the batch in Extension `IndexedDB` (`FormMitraScanDB` -> `batches` store) + `chrome.storage.session` (`fm_active_batch`), avoiding Chrome runtime message size limits.
- **Side Panel ↔ Full Tab Sync:** The Side Panel (`index.html`) and Full Tab (`index.html?view=scanner`, triggered by **Expand to Full Tab**) share the same extension origin, IndexedDB store, and `BroadcastChannel('formmitra-scanner-sync')` so corner edits, rotations, filters, and page ordering stay live across both views.

## 2. Documented WhatsApp Selectors (Maintenance Notes)

WhatsApp Web rotates obfuscated CSS class names frequently, so `whatsappContent.js` avoids class-based selectors and relies on structure and attributes instead:

- **Primary selector:** `img[src^="blob:"]` observed via `MutationObserver` (`childList`, `subtree`, `attributes: ['src']`) throttled with `requestAnimationFrame`.
- **Exclusions:** Skips elements inside `[data-testid*="avatar"]`, `[data-testid*="sticker"]`, `[data-testid*="emoji"]`, emoji-only `alt` text, circular small thumbnails (`borderRadius === '50%'` under `160px`), and images smaller than `88px` rendered or `140px` natural size.
- **If WhatsApp changes DOM markup:** Check whether chat/viewer images still use `blob:` URLs or change `data-testid` attributes on avatars/stickers, and adjust `isEligibleDocumentImage()` / `attachOverlayToImage()` in `extension/whatsappContent.js`.

## 3. Permissions & Privacy

- `host_permissions`: `https://web.whatsapp.com/*` for reading `blob:` chat photos locally (plus `http://127.0.0.1:8787/*` for the optional local reader server).
- `permissions`: `sidePanel`, `activeTab`, `scripting`, `storage` (for `chrome.storage.session` batch metadata).
- Fallback file picker & drag-and-drop inside the **WA Scan** tab work completely offline even without WhatsApp Web open.

## 4. 3-Tier Corner Detection & Enhancement Fallback

1. **Primary (DocAligner ONNX):** `detectDocumentCornersNeural` in `src/utils/neuralDocDetector.js` runs on 256×256 input with strict convexity/area validation.
2. **Pure-JS Edge Quad Fallback:** If DocAligner returns `null`, `detectEdgesQuadFallback` in `src/utils/docPrep.js` downscales to ~500px, runs grayscale → 3×3 Gaussian blur → Sobel gradient → convex hull reduction to 4 corners (`edge-quad-v1`).
3. **Manual Corner Handles:** If edge detection fails on cluttered/low-contrast backgrounds, it falls back cleanly to heuristic/full-frame bounds where users drag the 4 handles (best done in **Expand to Full Tab**).
4. **WhatsApp JPEG & OCR Tuning:** Uses gentle unsharp masking (`gentleSharpen`) during Magic Color / B&W enhancement to avoid amplifying ~1600px JPEG block artifacts, and upscales 1.5–2× (`upscaleCanvasForOcr` in `src/utils/scannerExport.js`) before local Tesseract OCR and `pdf-lib` searchable PDF generation.

## 5. Address Parsing Rules & Offline Pincode Table (`src/utils/aadhaarOcr.js`, `src/utils/indianPincode.js`)

- **Word-box column separation (`extractColumnAddressFromWords`):** Reads Tesseract word bounding boxes rather than raw merged lines so two-column Aadhaar back cards (Hindi/Marathi on the left, English on the right) never interleave (`pres, ... Fp 00097 ...`).
- **Label-to-PIN anchor:** Anchors on `Address:` / `Addr:` (or falls back to the largest right/Latin column when Hindi `पत्ता` appears on the left) and truncates cleanly after the 6-digit Indian PIN code (`\b[1-9]\d{5}\b`), discarding footer text, stamps (such as reversed `COLOUR XEROX`), and phone numbers.
- **Noise filtering:** Drops tokens containing Devanagari characters from the English pass, words below 40% confidence, and stray 1–2 character tokens unless present in the allowlist (`no`, `nr`, `rd`, `st`, `at`, `po`, `fp`, `co`, `so`, `do`, `wo`, `fl`, `pt`).
- **Marker & glare preprocessing (`preprocessForXeroxOcr`):** Crops to card bounds, upscales ~2×, flattens uneven glare, and neutralizes high-saturation orange/green highlighter strokes while preserving dark-blue PAN headers (`B >= max(R, G) - 20`).
- **Offline pincode validation (`PIN_LOCALITY_MAP`):** Curated in-repo prefix + metro/city pincode dataset (`src/utils/indianPincode.js`) compiled from public India Post PIN directory ranges (Mumbai/Thane/Navi Mumbai, Pune, Nagpur, Delhi/NCR, major UP/Rajasthan/Gujarat/South/East metros). Verifies state and district, restores lost locality suffixes (e.g., `400097` → `Malad East`), and marks unknown PINs for operator review.

## 6. Note / Bill to Excel Pipeline (`src/utils/noteToTable.js`, `src/utils/tableExport.js`, `src/components/NoteExcelTool.jsx`)

1. **Warp & flatten:** Tight crop using `prepareDocumentAsync` (DocAligner / pure-JS quad fallback) with illumination flattening.
2. **Projection & gap splitting:** `splitRowsByHorizontalProjection` detects dark ink density valleys and ruled horizontal lines to slice horizontal row bands; `splitRowCellsByXGaps` splits each band along wide vertical whitespace gaps or ruled column lines.
3. **Structured quotation parsing (`parseQuotationRow`):** Uses digit-whitelisted (`0-9.-`) and Devanagari+English OCR (`eng+hin` / `hin`) per cell, recognizes common construction/quotation units (`SFT`, `RFT`, `L/S`, `NOS`, `NAG`, `नग`), parses rate ranges (`550 TO - 650/-` → `rateMin`, `rateMax`), extracts header (`title`, `date`) and footer (`phone`, `grandTotal`), and flags math discrepancies (`qty * rate != amount`, `rateMax < rateMin`, or column sum vs `grandTotal` mismatch).
4. **Review Grid & Exports:** Displays each cropped row strip directly above its editable row cells in `NoteExcelTool.jsx`. Exports directly on-device to `.xlsx` (`xlsx`), `.docx` (`docx`), and Unicode Hindi `.pdf` (`pdf-lib` + `@pdf-lib/fontkit` embedding `public/fonts/NotoSansDevanagari-Regular.ttf`).

## 7. Offline vs. Optional Opt-In AI Breakdown

| Capability | Default Offline Path (Zero Credits / Zero Upload) | Optional Opt-In AI Path (Explicit User Action Only) |
| --- | --- | --- |
| WhatsApp batch capture & Android PWA `share_target` | 100% local (`FormMitraScanDB` IndexedDB) | None |
| Corner detection, perspective warp & PVC/A4/WhatsApp PDF | 100% local (DocAligner ONNX + pure-JS fallback + `pdf-lib`) | None |
| Aadhaar QR, Read & Fill OCR, Column Address & Pincode lookup | 100% local (`jsqr`, `pako`, `tesseract.js`, `indianPincode.js`) | Optional local `document-reader` server (`http://127.0.0.1:8787`) when explicitly ticked |
| Note / Bill to Excel & Excel/Word/Hindi PDF export | 100% local (projection slicing + `tesseract.js` + `xlsx`/`docx`/`pdf-lib`) | Optional Gemini Vision pass only when user checks "AI handwriting" and supplies their own API key |
