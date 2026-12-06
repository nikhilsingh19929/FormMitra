# Handwritten & Mixed Devanagari OCR Engine Evaluation Plan (Q6)

## Scope & Current Baseline
FormMitra currently runs:
1. Client-side Tesseract.js (`4.0.0_best_int`, `eng` + `hin`, local extension assets) for zero-cost printed ID & fast pre-checks.
2. Multi-provider vision AI (`server/ai-rotation.mjs` & `server/ai-router/index.mjs`) for handwritten Hindi/English bills, estimates, letters, and blurry pages.

## Candidate Alternatives Under Evaluation (No Dependencies Added Yet)
1. **PaddleOCR (PP-OCRv4 / Server API or ONNX/WASM)**:
   - Measure word error rate (WER) and digit accuracy on 30 real handwritten Hindi+English shop estimates (with user permission on device, never stored in git).
   - Compare cold-start bundle size vs Chrome MV3 extension package cap and WebAssembly memory overhead on 4GB RAM Windows machines.
2. **Google Document AI (Layout + Form Parser)**:
   - Measure p50/p95 latency, per-1000-page cost vs Gemini Flash vision API, bounding-box fidelity on ruled notebooks, and strict DPDP/privacy retention guarantees (`zero-data-retention` configuration).

## Exit Criteria Before Adopting Either
- `>= 15%` lower digit/amount error rate on handwritten Devanagari numerals compared to primary vision AI router v2.
- Zero regression on printed Aadhaar/PAN offline speed (`< 1.5s` per card).
- Signed owner approval before adding any new npm package, model asset, or third-party billing endpoint.
