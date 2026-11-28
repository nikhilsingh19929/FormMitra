# Optional AI document reading

1. Copy `.env.example` to `.env.local`. Enter your OpenAI key there.
2. Run `npm run dev:ai` (Node 22+). Open the local Vite address printed in the terminal, or reload the unpacked `dist-extension` in Chrome after `npm run build:ext`.
3. Enable **AI reading** once. The switch explains that documents are sent to the AI reader. Upload front and back together. Review the extracted values and use **Confirm & Fill** once.

Readable QR data stays local and bypasses AI. In AI mode, one request handles up to four images; re-scanning an unchanged batch reuses the current customer's result. New Customer clears that cache and cancels active AI requests. API failures show one explanation and fall back to existing local OCR. No key is required for local tools.

The baseline model is configurable using OPENAI_DOCUMENT_MODEL. Its accuracy and latency on real café photos have not been measured. AI output is a transcription, not identity authentication. QR decoding currently does not verify UIDAI signatures; the UI says so.

The reader binds to localhost for the pilot. A published website needs a hosted reader and VITE_DOCUMENT_READER_URL configured at build time; this change does not deploy a service. Keep the Node reader running when testing the extension. No API key is included in browser builds. API responses use store:false; that setting is not a promise of zero provider retention.
