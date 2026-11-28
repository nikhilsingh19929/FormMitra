import React, { useState, useRef, useEffect } from 'react';
import { FileDown, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { renderPdfToCanvases, loadImageFileToCanvas } from '../utils/pdfRenderer';
import { shrinkCanvasesToPdf } from '../utils/pdfShrinker';
import { PdfCandyIcon } from './AppIcons';

const SIZE_OPTIONS = [100, 200, 500];

export default function PdfShrinkTool({ t, initialCanvases }) {
  const [targetKB, setTargetKB] = useState(200);
  const [filesInfo, setFilesInfo] = useState('');
  const [canvases, setCanvases] = useState([]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const inputRef = useRef(null);

  useEffect(() => {
    if (!initialCanvases?.length) return;
    setCanvases(initialCanvases);
    setFilesInfo(`${initialCanvases.length} page(s) loaded`);
    setBusy(true);
    shrinkCanvasesToPdf(initialCanvases, targetKB)
      .then(setResult)
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCanvases]);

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
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      {/* Glossy Coral Header Strip */}
      <div className="bg-gradient-to-r from-[#FFE4E6]/80 to-[#FFF1F2] border-b border-[#FECDD3]/60 px-4 py-3 flex items-center gap-3">
        <PdfCandyIcon className="w-11 h-11 shrink-0 drop-shadow-xs" />
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.pdfTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#BE123C] mt-0.5 leading-snug">{t.pdfSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        {/* Step 1: Target Size Pills */}
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#E11D48] mb-1.5">
            {t.targetSize}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {SIZE_OPTIONS.map((kb) => (
              <button
                key={kb}
                type="button"
                onClick={() => reRun(kb)}
                className={`py-2.5 px-2 rounded-2xl text-xs sm:text-sm font-extrabold cursor-pointer active:scale-95 transition-all ${
                  targetKB === kb
                    ? 'bg-[#E11D48] text-white shadow-[0_4px_12px_rgba(225,29,72,0.3)]'
                    : 'bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]'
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
          className="w-full border-2 border-dashed border-[#FDA4AF] hover:border-[#E11D48] bg-[#F8FAFC] hover:bg-[#FFF1F2] rounded-2xl p-4 text-center cursor-pointer transition-all active:scale-[0.98]"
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
          <div className="w-10 h-10 rounded-2xl bg-[#FFE4E6] text-[#E11D48] flex items-center justify-center mx-auto mb-2">
            <FileDown className="w-5 h-5" />
          </div>
          <p className="text-xs sm:text-sm font-bold text-[#0F172A]">
            {busy ? t.processing : t.uploadPdfOrImg}
          </p>
          {filesInfo && <p className="text-xs text-[#059669] font-extrabold mt-1">{filesInfo}</p>}
        </button>

        {error && (
          <div className="p-3 bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl text-xs font-bold text-[#BE123C]">
            {error}
          </div>
        )}

        {/* Step 3: Readability Preview & Save */}
        {result && (
          <div className="p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F172A]">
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
              <p className="text-xs text-[#92400E] font-semibold bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-2">
                Kept at {result.sizeKB} KB so text stays readable. Check preview below before uploading.
              </p>
            )}

            <div className="border border-[#CBD5E1] rounded-xl overflow-hidden bg-white max-h-60 overflow-y-auto">
              <img src={result.previewUrl} alt="Page 1 Readability Preview" className="w-full h-auto" />
            </div>

            <a
              href={result.url}
              download={`document-${targetKB}kb.pdf`}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm"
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
