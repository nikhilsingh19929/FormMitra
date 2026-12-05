# FormMitra Architecture & Development Notes

Concise map of decisions, storage schemas, pipelines, and test fixtures so new sessions can start immediately without re-scanning the repository.

## 1. Architecture Decisions
- **Private by default & offline-first:** Document processing, OCR (`tesseract.js` + local runtime/traineddata copied from npm packages by Vite), corner detection (`docaligner` ONNX + pure-JS fallback + manual drag), QR parsing (`jsqr` + `pako`), and exports (`pdf-lib`, `@pdf-lib/fontkit`, `xlsx`, `docx`) execute locally in the browser/extension.
- **No `opencv.js`:** Avoids the 8–10 MB WASM payload. Corner detection uses `docaligner` ONNX (`src/utils/docPrep.js`) with a lightweight ~500 px pure-JS Sobel/Otsu largest-convex-quad fallback (`detectQuadFromRgba`) and manual corner drag handles (`src/components/ScannerTool.jsx`).
- **Dual build targets (`vite.config.js`):**
  - Web / Android PWA -> `dist/` (includes `public/manifest.webmanifest` with `share_target`, `public/sw.js`, `public/fonts/NotoSansDevanagari-Regular.ttf`).
  - Chrome MV3 Extension (Side Panel + WhatsApp Web batch capture + Autofill) -> `dist-extension/` (`extension/manifest.json`, `extension/background.js`, `extension/content.js`, `extension/whatsappContent.js`).
- **Optional opt-in AI:** Disabled by default. Only runs when the user explicitly opts in (Note/Bill to Excel via the server-side `/api/read-note` proxy, or local `document-reader` opt-in in Read & Fill).

## 2. IndexedDB Schema (`FormMitraScanDB`, Version 3)
Shared across PWA/Extension (`src/utils/whatsappBatchStore.js`), Extension Service Worker (`extension/background.js`), and PWA Service Worker (`public/sw.js`):
- `batches` (keyPath: `id`): WhatsApp/Android/local batches (`{ id, pages: [{ id, name, mimeType, bytes }], source, createdAt, updatedAt }`).
- `ocrCache` (keyPath: `key`): OCR/table results (`{ key, ocrResult, savedAt }`) keyed by content SHA-256, page, crop, language and mode.
- `trayState` (keyPath: `id`): `active_workspace`, legacy `current_tray`, and explicitly `parked_customers` snapshots with files/corrections and timestamps. `active_batch` carries atomically committed WhatsApp metadata; `customer_epoch` is a non-customer cancellation counter retained across wipes so old transfers cannot recreate erased data.
- `pendingChunks` (keyPath: `batchId`): Partial WhatsApp transfers (`pagesByIndex`, `total`, `createdAt`, `updatedAt`).
- Startup expires batches, pending chunks and workspaces after **1 hour** of inactivity; OCR cache after **24 hours**. Parked customers expire individually from `parkedAt`. Missing/invalid timestamps expire. Cleanup finishes before recovery/restore.
- **Clear & Next** awaits an atomic wipe of active batches, pending chunks, OCR cache and active tray records, removes both Chrome metadata locations and cancels delayed writes. Explicitly parked workspaces and their referenced batches remain resumable until expiry. Separate web/extension origins have separate databases.
- `tests/unit/db-schema-sync.test.mjs` executes all three actual `openScanDb` implementations against IndexedDB and compares DB name/version/store key paths.

## Privacy and offline runtime
- Autofill discovery carries no applicant data. Delivery pins verified top/same-origin **document IDs**, with origin checks inside handlers and no broadcast fallback.
- Generic content scripts are removed; `activeTab` handles invocation. The side-panel **Allow access to this site** button asks for optional host access on switched tabs (Chrome 133+). Older Chrome uses the extension toolbar action. WhatsApp capture remains limited to `web.whatsapp.com`.
- Note/Bill AI goes through `api/read-note.js` -> `server/ai-rotation.mjs` (multi-provider key rotation, origin allowlist, per-IP and daily caps). No AI key is ever present in the browser or extension.
- Local reader accepts only the exact configured app origin and pinned extension ID. An optional bearer token also protects originless clients. See `.env.example` and `DOCUMENT-READER.md`.
- Vite generates an offline manifest containing all emitted chunks, fonts, OCR assets, WASM and model files with SHA-256 revisions. Worker installation rejects incomplete caching; query navigations use `/index.html`. Unchanged assets reuse a revisioned cache across builds. First installation requires connectivity and enough browser storage.
- Production builds retain `console.error`/`console.warn`; `esbuild` is a declared build dependency. `public/tesseract` and Python bytecode are generated, not source files.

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
- `npm run test:privacy`: Real Chromium tests for startup expiry, all-store active wipe, no-browser-API-key check, offline query navigation/asset availability, and actual MV3 frame routing. The isolated frame harness explicitly grants test hosts; native permission-prompt UI still requires a manual Chrome check. Install browser-test prerequisites with `python -m pip install playwright pillow` and `python -m playwright install chromium`.
- `npm test`: Full pipeline (`test:unit` + `build:all` + `tests/e2e_verify.py` Playwright verification against synthetic fixtures).
