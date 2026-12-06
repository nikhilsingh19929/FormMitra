# Note reader reliability and reload defaults

The deployed reader returned HTTP 503 for a synthetic quotation. Its attempts
included an overloaded Gemini model, retired OpenRouter/Groq/SambaNova models,
a retired NVIDIA endpoint, and rejected Cloudflare credentials.

The reader now uses current vision defaults for Groq (`qwen/qwen3.8-27b`),
OpenRouter (`google/gemini-3.8-flash`), and SambaNova (`gemma-4-31B-it`).
Gemini can fall back from `gemini-3.8-flash` to `gemini-3.5-flash-lite` when
the first model is overloaded. Explicit model settings remain first in line;
built-in alternatives follow if needed. HTTP 404/410 models are cooled down
across keys without consuming useful retry slots. Request IDs remain unique
when a retired-model attempt is refunded during concurrent fallback.
Four-page requests skip Groq because its current vision API accepts at most
three images. Deadlines and request limits remain bounded.

Normal reloads reopen Note → Excel in Excel mode while restoring workspace
files and edits. Fresh scanner/share links retain their requested destination.
Page failures show their actual reason and a retry button on touch screens.

Credential errors still require valid server-side credentials; no source change
can repair a revoked or invalid key. NVIDIA's retired public endpoint is skipped
on HTTP 410 rather than replaced with an unverified model.

Validation: `npm run test:unit`, `npm run build:ext`, `npm run build`,
`python tests/e2e_note_reader_verify.py`, and the existing browser checks.
Browser AI responses use synthetic fixtures and intercepted requests.

Model references checked on 2026-12-06:
- https://console.groq.com/docs/vision
- https://openrouter.ai/google/gemini-3.8-flash
- https://docs.sambanova.ai/docs/en/models/sambacloud-models
- https://aistudio.google.com/docs/models
