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
    <div className="bg-white border border-[#CBD5E1] rounded-xl p-4 sm:p-5">
      <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">{t.pdfTitle}</h2>
      <p className="text-xs sm:text-sm text-[#475569] mt-1">{t.pdfSub}</p>

      {/* Target Size Chips */}
      <div className="mt-4">
        <div className="text-xs font-semibold text-[#334155] mb-2">{t.targetSize}</div>
        <div className="flex flex-wrap gap-2">
          {SIZE_OPTIONS.map((kb) => (
            <button
              key={kb}
              type="button"
              onClick={() => reRun(kb)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                targetKB === kb
                  ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                  : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:border-[#94A3B8]'
              }`}
            >
              Under {kb} KB
            </button>
          ))}
        </div>
      </div>

      {/* Upload Box */}
      <div
        onClick={() => inputRef.current?.click()}
        className="mt-4 border-2 border-dashed border-[#94A3B8] hover:border-[#1D4ED8] bg-[#F8FAFC] rounded-xl p-5 text-center cursor-pointer transition-colors"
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
        <FileDown className="w-7 h-7 text-[#1D4ED8] mx-auto mb-1.5" />
        <p className="text-sm font-semibold text-[#0F172A]">
          {busy ? t.processing : t.uploadPdfOrImg}
        </p>
        {filesInfo && <p className="text-xs text-[#047857] font-semibold mt-1">{filesInfo}</p>}
      </div>

      {error && (
        <div className="mt-3 p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Readability Preview & Download */}
      {result && (
        <div className="mt-4 p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <span className="text-xs font-bold text-[#0F172A]">{t.previewLabel}</span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-bold ${
                result.hitTarget ? 'text-[#047857]' : 'text-[#D97706]'
              }`}
            >
              {result.hitTarget ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5" />
              )}
              Final Size: {result.sizeKB} KB ({result.pageCount} page{result.pageCount > 1 ? 's' : ''})
            </span>
          </div>

          {!result.hitTarget && (
            <p className="text-[11px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded p-2 mb-2.5">
              This multi-page document stayed at {result.sizeKB} KB to keep text readable. Check the preview below before uploading.
            </p>
          )}

          <div className="border border-[#CBD5E1] rounded-lg overflow-hidden bg-white max-h-64 overflow-y-auto">
            <img src={result.previewUrl} alt="Page 1 Readability Preview" className="w-full h-auto" />
          </div>

          <a
            href={result.url}
            download={`document-${targetKB}kb.pdf`}
            className="mt-3 w-full py-2.5 px-4 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>
              {t.downloadShrunk} ({result.sizeKB} KB)
            </span>
          </a>
        </div>
      )}
    </div>
  );
}
