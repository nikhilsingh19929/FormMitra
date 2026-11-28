# Document Reader Implementation Plan

> **For agentic workers:** Use executing-plans inline; no subagents, per user preference.

**Goal:** Read identity documents with fewer operator actions, preserving local QR-first speed and adding an explicitly enabled vision reader.

**Architecture:** Existing React workspace remains. A small dependency-free Node service calls OpenAI Responses with structured image extraction. Local QR wins; opted-in AI replaces the expensive local OCR step, with a visible local fallback if unavailable. A single final action confirms displayed extracted fields and fills the portal. Read-only portal inspection limits missing-field questions.

**Tech Stack:** Existing React/Vite/MV3, Node HTTP/fetch, OpenAI Responses, node:test.

**Spec:** User approval in chat: apply previously discussed changes with minimum steps and credit usage. No additional tools, deployment, or live document uploads are authorized beyond this implementation.

## Global Constraints
- Keep QR first, API disabled until operator enables it.
- No new dependencies, no API key bundled in browser or extension.
- One request per image batch, bounded size, cancellation, cache for repeated scans.
- API output is extracted, never cryptographically verified; missing/unreadable values stay empty and get native-language prompts.
- Do not overwrite concurrent source changes; apply only changed files after hash comparison.

## Review Focus
- Correct back-side QR must avoid all API/OCR work.
- Cancellation must not start a local fallback or repopulate a cleared customer.
- Missing key/network failures must retain local functionality and show one explanation.
- Invalid dates/IDs, inferred relationships and invented name splits must not enter fill payloads.
- Form inspection unavailable: keep extracted values available and avoid hiding required questions when known.

## Execution
- [x] Write failing unit tests for routing, normalization, merged confirmation, cancellation, service request handling and form inspection.
- [x] Implement reader service/client, one-action UI, form context and truthful privacy copy in one focused pass.
- [x] Run fast unit checks, then one full build/e2e check. Inspect final interface once only if needed.
- [ ] Review diff, record limitations, hash-check originals and apply the concrete patch through filesystem approval.

## Ledger
- Working in a writable isolated copy because the requested Downloads project is outside the session write root. Existing dependencies are reused through an approved junction.
- Existing crop/perspective improvements were already present at copy time; preserve them. This patch concentrates on reading, reduced clicks, and requested-field awareness.
- Use gpt-4.1-mini as a configurable baseline; no accuracy/latency claim before a real API test. No key has been provided, so service tests use synthetic responses.

- Verification: 19 unit tests passed; both Vite builds passed. Full browser run passed existing tool stages and exposed the new PAN-name inspection issue, fixed with a red/green regression test. Its AI stage then passed through extraction/cache but used the desktop Clear label on a mobile viewport. The corrected complete AI stage passed standalone in 7 seconds. Full npm test was invoked once; only failed checks were rerun. No live API request or real identity-document upload performed.
- Review: performed inline because project directives prohibit subagents and the user requests minimum usage. Verified original hashes unchanged, bounded request size, cancellation, no API key in bundles, no invented C/O relationship, missing-value handling, and mobile UI once.
- Limits: existing local OCR and crop quality are not claimed fixed for all photographs; AI accuracy/latency awaits a supplied key and a real-photo comparison. UIDAI signature verification and service-specific portal adapters are not implemented in this patch.
