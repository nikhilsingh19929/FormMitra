# FormMitra Architecture & Development Notes

Concise map of decisions, storage schemas, pipelines, and test fixtures so new sessions can start immediately without re-scanning the repository.

## 1. Architecture Decisions
- **Private by default & offline-first:** Document processing, OCR (`tesseract.js` + local traineddata in `public/tesseract/`), corner detection (`docaligner` ONNX + pure-JS fallback + manual drag), QR parsing (`jsqr` + `pako`), and exports (`pdf-lib`, `@pdf-lib/fontkit`, `xlsx`, `docx`) execute locally in the browser/extension.
- **No `opencv.js`:** Avoids the 8–10 MB WASM payload. Corner detection uses `docaligner` ONNX (`src/utils/docPrep.js`) with a lightweight ~500 px pure-JS Sobel/Otsu largest-convex-quad fallback (`detectQuadFromRgba`) and manual corner drag handles (`src/components/ScannerTool.jsx`).
- **Dual build targets (`vite.config.js`):**
  - Web / Android PWA -> `dist/` (includes `public/manifest.webmanifest` with `share_target`, `public/sw.js`, `public/fonts/NotoSansDevanagari-Regular.ttf`).
  - Chrome MV3 Extension (Side Panel + WhatsApp Web batch capture + Autofill) -> `dist-extension/` (`extension/manifest.json`, `extension/background.js`, `extension/content.js`, `extension/whatsappContent.js`).
- **Optional opt-in AI:** Disabled by default. Only runs when the user explicitly opts in (`aiEnabled` + user-provided Gemini API key in Note/Bill to Excel, or local `document-reader` opt-in in Read & Fill).

## 2. IndexedDB Schema (`FormMitraScanDB`, Version 2)
Shared across PWA/Extension (`src/utils/whatsappBatchStore.js`), Extension Service Worker (`extension/background.js`), and PWA Service Worker (`public/sw.js`):
- `batches` (keyPath: `id`): WhatsApp Web batch and Android PWA `share_target` incoming image/PDF buffers (`{ id, files: [{ name, type, buffer }], source, createdAt }`).
- `ocrCache` (keyPath: `hash`): Cached OCR/table extraction outputs keyed by image buffer SHA-256 + mode hash so repeat tile runs avoid re-running Tesseract.
- `trayState` (keyPath: `id`): Persistent `customerFiles` tray buffers on Android Chrome / extension reload so background tab kills do not drop uploads.

## 3. Core Modules & File Map
- **WhatsApp Capture & Scanner (`WA Scan`):**
  - `extension/whatsappContent.js`: Structural selector `img[src^="blob:"]` + `MutationObserver`, multi-select `Scan` controls, `fetch(blob:)` inside page origin -> `FormMitraScanDB.batches` -> `chrome.sidePanel.open()`.
  - `src/components/ScannerTool.jsx` & `src/utils/scannerExport.js`: Corner adjust, 2-up PVC / A4 exports, WhatsApp-compressed JPG/PDF, `BarcodeDetector` + `jsqr` QR scan, and IndexedDB OCR cache (`getCachedOcrResult` / `saveCachedOcrResult`).
- **Read & Fill OCR (`src/components/AadhaarTool.jsx`, `src/utils/aadhaarOcr.js`, `src/utils/indianPincode.js`):**
  - `preprocessForXeroxOcr`: 2x upscale, illumination flatten, saturation-guarded warm/green marker highlight neutralization (preserves dark-blue PAN headers).
  - `extractColumnAddressFromWords`: word-box x-column split (`Address:` / `पत्ता` label anchor -> 6-digit PIN stop), Devanagari strip on English pass, short-token allowlist, and offline pincode validation/area restore (`PIN_LOCALITY_MAP`).
  - Supports Aadhaar, PAN, Voter ID, Driving Licence, Passport, Birth Certificate, Passing Certificate, and mixed customer uploads.
- **Note / Bill to Excel (`src/components/NoteExcelTool.jsx`, `src/utils/noteToTable.js`, `src/utils/tableExport.js`):**
  - Tight crop (`prepareDocumentAsync`) + horizontal-projection / ruled-line row split (`splitRowsByHorizontalProjection`) + x-gap cell split (`splitRowCellsByXGaps`) + per-cell digit/Hindi OCR -> `parseQuotationRow` (`SFT`, `RFT`, `L/S`, `NOS`, `NAG`, `नग`, rate ranges, math mismatch flags) -> Review Grid with row crop strip above row -> `.xlsx`, `.docx`, and Unicode Hindi `.pdf` (`NotoSansDevanagari-Regular.ttf` via `@pdf-lib/fontkit`).
- **App Shell & Live Camera (`src/App.jsx`, `src/components/HomeHub.jsx`, `src/i18n/strings.js`):**
  - Syncs incoming WhatsApp batches immediately into `customerFiles` and persists tray state to IndexedDB.
  - Camera modal uses `ImageCapture.takePhoto()` with torch toggle and hardware zoom slider when supported, falling back to video frame capture.

## 4. Verification & Test Fixtures
- `npm run test:unit`: Fast Node unit tests (`tests/unit/parsers.test.mjs`, `tests/unit/note-to-table.test.mjs`) covering parsers, pincode table, i18n EN/HI key parity, quotation row/table logic, projection splitting, and `.xlsx`/`.docx`/`.pdf` exports.
- `npm run build:all`: Builds both `dist/` and `dist-extension/` (`build` + `build:ext`).
- `npm test`: Full pipeline (`test:unit` + `build:all` + `tests/e2e_verify.py` Playwright verification against synthetic fixtures).
