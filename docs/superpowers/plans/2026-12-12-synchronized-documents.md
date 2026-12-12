# Synchronized document repair implementation plan

> **For agentic workers:** Use superpowers:executing-plans. Execute inline under the user's existing approval.

**Goal:** Keep scan, quotation, editable Word and Excel content consistent without losing existing features or wording.
**Architecture:** Canonical note edits remain owned by NoteExcelTool and persisted through existing onUpdateEdits. Pure adapters map business edits and preserve source/translation metadata. Saved documents export their reviewed snapshots through existing exporters.
**Tech Stack:** React, Node test runner, existing docx/ExcelJS/pdf-lib exporters.
**Spec:** ../specs/2026-12-12-synchronized-documents-design.md

## Global Constraints

- No existing UI wording changes or removed features.
- No Playwright or browser automation; do not run npm test/test:e2e/test:privacy.
- Local changes first; no GitHub writes in this pass.
- Preserve originals, independent translations, optional fields, payment/invoice/inventory behavior.

## Review Focus

- Blank versus zero, quantity plus lump sum, rate ranges, and deliberate total mismatch.
- Reopening/rescanning, changing source files, stale cached edits, locale changes, and draft restoration.
- Original-language names, multiline descriptions, section numbering, dimensions, dates and corrections.
- Quote deletion followed by offline merge; invoices/payments never orphaned.
- Actual DOCX/XLSX/PDF output carries the same rows, source metadata and totals.

### Task 1: Source metadata and contractor pricing

Files: noteToTable.js, noteMeta.js, businessDocuments.js, server/ai-rotation.mjs, regression tests.
- [ ] Write failing tests for measured size with null qty, qty+amount without rate, metadata preservation and no profile-title fallback.
- [ ] Run node --test tests/unit/contractor-document-sync.test.mjs; expect failures at existing incorrect behavior.
- [ ] Preserve customer/source header/date through extraction and business drafts; keep original values; append precise extraction rules; distinguish amount pricing.
- [ ] Run targeted regressions; expect pricing/metadata tests green.

### Task 2: Shared editing and saved exports

Files: new src/core/noteDocument.js, NoteExcelTool.jsx, BusinessDocumentWorkspace.jsx, businessDocuments.js, tableExport.js, tests.
Interfaces: synchronizeNote(note), applyBusinessDraftToNote(note,draft,lang), businessDraftFromDocument(document), and structured Word block editing update the same note.
- [ ] Add failing tests for Excel/Word/business round trips, translations, zero/blank, descriptions and all export payloads.
- [ ] Implement pure adapters and bidirectional React callbacks, source revision checks, table editing plus retained prose editing, saved-document reopening, DOCX/XLSX controls using existing labels.
- [ ] Verify targeted tests and actual editable export contents.

### Task 3: Deletion and non-browser verification

Files: businessDocuments.js, bizmitraStore.js, BusinessDocumentWorkspace.jsx, BizMitraDesk.jsx, tests.
- [ ] Add failing deletion/restore/linked-invoice/payment tests.
- [ ] Implement deletion tombstones, confirmation with existing copy, active-list filtering and linked-record protection.
- [ ] Run npm run test:unit, npm run build:ext, npm run build:web; expect exit 0.
- [ ] Run the original handwritten photo through one configured reader attempt; inspect expected amounts 71000 + 25000 + corrected 3000 = 99000 and source metadata. Record uncertainty faithfully.
- [ ] Inspect real exported documents and copy-preservation diff, review final branch, and show local results with any remaining limitations.
