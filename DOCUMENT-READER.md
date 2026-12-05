> **Update:** Read & Fill's AI reading and the Note/Bill reader now both use the hosted, key-rotating endpoints `/api/read-document` and `/api/read-note` (Vercel `api/`, keys in Vercel env vars; see `.env.example`). No token or key is entered in the app. The local `npm run dev:ai` server below remains only as a development fallback.

# Optional AI document reading

1. Copy `.env.example` to `.env.local`. Enter your OpenAI key there. Set `FORMMITRA_APP_ORIGIN` to the exact app origin (default `http://localhost:5173`). For the extension, copy its ID from `chrome://extensions` into `FORMMITRA_EXTENSION_ID`; other extensions are rejected, and a blank ID disables extension access.
2. Run `npm run dev:ai` (Node 22+). Open the local Vite address printed in the terminal, or reload the unpacked `dist-extension` in Chrome after `npm run build:ext`.
3. Enable **AI reading** once. The switch explains that documents are sent to the AI reader. Upload front and back together. Review the extracted values and use **Confirm & Fill** once.

Optional: set `FORMMITRA_READER_TOKEN` to a strong random secret, then enter the same value in the app's **Local reader token** field. It is stored only in `sessionStorage` and sent as an Authorization bearer header, never a URL parameter. Restart the reader after changing settings. Requests from arbitrary localhost ports or unpinned extensions are rejected even with a valid token. Originless CLI requests require a valid configured token. Preflight requests are limited to the configured origins.

For the Note/Bill handwriting reader, the browser sends the cleaned page to FormMitra's own `/api/read-note` endpoint (Vercel function in `api/`). Provider keys (Gemini, OpenAI, OpenRouter, SambaNova, Groq, NVIDIA, Cloudflare Workers AI) are set only as Vercel environment variables (see `.env.example`) and rotate automatically with failover; users never enter a key. Local OCR runs first and the endpoint is called only when local OCR cannot read the page.

Readable QR data stays local and bypasses AI. In AI mode, one request handles up to four images; re-scanning an unchanged batch reuses the current customer's result. New Customer clears that cache and cancels active AI requests. API failures show one explanation and fall back to existing local OCR. No key is required for local tools.

The baseline model is configurable using OPENAI_DOCUMENT_MODEL. Its accuracy and latency on real café photos have not been measured. AI output is a transcription, not identity authentication. QR decoding currently does not verify UIDAI signatures; the UI says so.

The reader binds to localhost for the pilot. A published website needs a hosted reader and VITE_DOCUMENT_READER_URL configured at build time; this change does not deploy a service. Keep the Node reader running when testing the extension. No API key is included in browser builds. API responses use store:false; that setting is not a promise of zero provider retention.
