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
