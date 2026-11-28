import React, { useState, useRef } from 'react';
import { FileDown, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { renderPdfToCanvases, loadImageFileToCanvas } from '../utils/pdfRenderer';
import { shrinkCanvasesToPdf } from '../utils/pdfShrinker';

const SIZE_OPTIONS = [100, 200, 500];

export default function PdfShrinkTool({ t }) {
  const [targetKB, setTargetKB] = useState(200);
  const [filesInfo, setFilesInfo] = useState('');
  const [canvases, setCanvases] = useState([]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const inputRef = useRef(null);

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setBusy(true);
    setError('');
    setResult(null);

    try {
      const collected = [];
      for (const file of files) {
        if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          const res = await renderPdfToCanvases(file, '', 2.0, 12);
          if (res.needsPassword) {
            setError('Password-protected PDFs cannot be shrunk directly. Unlock first.');
            continue;
          }
          collected.push(...res.canvases);
        } else if (file.type.startsWith('image/')) {
          const c = await loadImageFileToCanvas(file, 2200);
          collected.push(c);
        }
      }

      if (collected.length > 0) {
        setCanvases(collected);
        setFilesInfo(`${files.length} file(s) • ${collected.length} page(s) ready`);
        const shrunk = await shrinkCanvasesToPdf(collected, targetKB);
        setResult(shrunk);
      }
    } catch (err) {
      setError(err.message || 'Failed to read documents.');
    } finally {
      setBusy(false);
    }
  };

  const reRun = async (kb) => {
    setTargetKB(kb);
    if (!canvases.length) return;
    setBusy(true);
    try {
      const shrunk = await shrinkCanvasesToPdf(canvases, kb);
      setResult(shrunk);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white border-2 border-[#FCA5A5] rounded-2xl overflow-hidden">
      {/* Header Strip */}
      <div className="bg-[#FEF2F2] border-b border-[#FECACA] px-3.5 py-2.5 flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-[#DC2626] text-white flex items-center justify-center shrink-0">
          <FileDown className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.pdfTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#991B1B] mt-0.5 leading-snug">{t.pdfSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        {/* Step 1: Target Size */}
        <div>
          <div className="text-xs font-extrabold uppercase tracking-wide text-[#DC2626] mb-2">
            {t.targetSize}
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {SIZE_OPTIONS.map((kb) => (
              <button
                key={kb}
                type="button"
                onClick={() => reRun(kb)}
                className={`py-3 px-2 rounded-xl text-xs sm:text-sm font-extrabold border-2 border-b-4 cursor-pointer active:translate-y-0.5 transition-all ${
                  targetKB === kb
                    ? 'bg-[#DC2626] text-white border-[#991B1B]'
                    : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:border-[#F87171]'
                }`}
              >
                &lt; {kb} KB
              </button>
            ))}
          </div>
        </div>

        {/* Step 2: Upload */}
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full border-2 border-dashed border-[#F87171] hover:border-[#DC2626] bg-[#F8FAFC] hover:bg-[#FEF2F2] rounded-2xl p-6 text-center cursor-pointer transition-colors"
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*,.pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <div className="w-12 h-12 rounded-2xl bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center mx-auto mb-2.5">
            <FileDown className="w-6 h-6" />
          </div>
          <p className="text-sm sm:text-base font-bold text-[#0F172A]">
            {busy ? t.processing : t.uploadPdfOrImg}
          </p>
          {filesInfo && <p className="text-xs text-[#059669] font-extrabold mt-1">{filesInfo}</p>}
        </button>

        {error && (
          <div className="p-3.5 bg-[#FEF2F2] border-2 border-[#FCA5A5] rounded-xl text-xs font-bold text-[#B91C1C]">
            {error}
          </div>
        )}

        {/* Step 3: Readability Preview & Save */}
        {result && (
          <div className="p-4 bg-[#F8FAFC] border-2 border-[#E2E8F0] rounded-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wide text-[#0F172A]">
                {t.previewLabel}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-extrabold ${
                  result.hitTarget ? 'text-[#059669]' : 'text-[#D97706]'
                }`}
              >
                {result.hitTarget ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
                {result.sizeKB} KB ({result.pageCount} page{result.pageCount > 1 ? 's' : ''})
              </span>
            </div>

            {!result.hitTarget && (
              <p className="text-xs text-[#92400E] font-semibold bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-2.5">
                Kept at {result.sizeKB} KB so text stays readable. Check preview below before uploading.
              </p>
            )}

            <div className="border-2 border-[#CBD5E1] rounded-xl overflow-hidden bg-white max-h-64 overflow-y-auto">
              <img src={result.previewUrl} alt="Page 1 Readability Preview" className="w-full h-auto" />
            </div>

            <a
              href={result.url}
              download={`document-${targetKB}kb.pdf`}
              className="w-full py-3.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] border-b-4 border-[#065F46] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>
                {t.downloadShrunk} ({result.sizeKB} KB)
              </span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
