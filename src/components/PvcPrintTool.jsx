import React, { useState, useRef, useEffect } from 'react';
import { Printer, Upload, Download } from 'lucide-react';
import { loadImageFileToCanvas, renderPdfToCanvases } from '../utils/pdfRenderer';
import { buildPvcPrintSheet } from '../utils/pvcSheet';
import { PvcCandyIcon } from './AppIcons';

export default function PvcPrintTool({ t, initialCanvases }) {
  const [frontCanvas, setFrontCanvas] = useState(null);
  const [backCanvas, setBackCanvas] = useState(null);
  const [frontPreview, setFrontPreview] = useState('');
  const [backPreview, setBackPreview] = useState('');
  const [enhance, setEnhance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pdfOut, setPdfOut] = useState(null);

  const frontRef = useRef(null);
  const backRef = useRef(null);

  useEffect(() => {
    if (!initialCanvases?.length) return;
    const f = initialCanvases[0];
    const b = initialCanvases[1] || null;
    setFrontCanvas(f);
    setFrontPreview(f.toDataURL('image/jpeg', 0.75));
    if (b) {
      setBackCanvas(b);
      setBackPreview(b.toDataURL('image/jpeg', 0.75));
    }
    buildPvcPrintSheet(f, b, enhance).then(setPdfOut);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCanvases]);

  const loadSide = async (file, side) => {
    if (!file) return;
    let canvas;
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const res = await renderPdfToCanvases(file, '', 2.5, 1);
      if (res.needsPassword || !res.canvases?.length) return;
      canvas = res.canvases[0];
    } else {
      canvas = await loadImageFileToCanvas(file, 2000);
    }

    const preview = canvas.toDataURL('image/jpeg', 0.75);
    if (side === 'front') {
      setFrontCanvas(canvas);
      setFrontPreview(preview);
    } else {
      setBackCanvas(canvas);
      setBackPreview(preview);
    }
    setPdfOut(null);
  };

  const handleBuild = async () => {
    if (!frontCanvas && !backCanvas) return;
    setBusy(true);
    try {
      const res = await buildPvcPrintSheet(frontCanvas, backCanvas, enhance);
      setPdfOut(res);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      {/* Glossy Mint Header Strip */}
      <div className="bg-gradient-to-r from-[#D1FAE5]/80 to-[#ECFDF5] border-b border-[#A7F3D0]/60 px-4 py-3 flex items-center gap-3">
        <PvcCandyIcon className="w-11 h-11 shrink-0 drop-shadow-xs" />
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.pvcTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#047857] mt-0.5 leading-snug">{t.pvcSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => frontRef.current?.click()}
            className="border-2 border-dashed border-[#6EE7B7] hover:border-[#059669] bg-[#F8FAFC] hover:bg-[#ECFDF5] rounded-2xl p-4 text-center cursor-pointer transition-all active:scale-[0.98]"
          >
            <input
              ref={frontRef}
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => {
                loadSide(e.target.files?.[0], 'front');
                e.target.value = '';
              }}
            />
            {frontPreview ? (
              <img src={frontPreview} alt="Front ID" className="h-28 w-full object-contain rounded-xl" />
            ) : (
              <div className="py-3">
                <div className="w-10 h-10 rounded-2xl bg-[#D1FAE5] text-[#059669] flex items-center justify-center mx-auto mb-1.5">
                  <Upload className="w-5 h-5" />
                </div>
                <span className="text-xs sm:text-sm font-extrabold text-[#0F172A]">{t.uploadFront}</span>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => backRef.current?.click()}
            className="border-2 border-dashed border-[#6EE7B7] hover:border-[#059669] bg-[#F8FAFC] hover:bg-[#ECFDF5] rounded-2xl p-4 text-center cursor-pointer transition-all active:scale-[0.98]"
          >
            <input
              ref={backRef}
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => {
                loadSide(e.target.files?.[0], 'back');
                e.target.value = '';
              }}
            />
            {backPreview ? (
              <img src={backPreview} alt="Back ID" className="h-28 w-full object-contain rounded-xl" />
            ) : (
              <div className="py-3">
                <div className="w-10 h-10 rounded-2xl bg-[#D1FAE5] text-[#059669] flex items-center justify-center mx-auto mb-1.5">
                  <Upload className="w-5 h-5" />
                </div>
                <span className="text-xs sm:text-sm font-extrabold text-[#0F172A]">{t.uploadBack}</span>
              </div>
            )}
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enhance}
            onChange={(e) => {
              setEnhance(e.target.checked);
              setPdfOut(null);
            }}
            className="w-4 h-4 accent-[#059669] rounded"
          />
          <span>{t.enhanceScan}</span>
        </label>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            disabled={(!frontCanvas && !backCanvas) || busy}
            onClick={handleBuild}
            className="flex-1 py-3 px-4 rounded-2xl bg-[#0F172A] hover:bg-[#1E293B] disabled:bg-[#CBD5E1] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all shadow-sm"
          >
            <Printer className="w-4 h-4" />
            <span>{busy ? t.processing : t.generatePrintPdf}</span>
          </button>

          {pdfOut && (
            <a
              href={pdfOut.url}
              download="id-card-a4-print.pdf"
              className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>
                {t.downloadPrintPdf} ({pdfOut.sizeKB} KB)
              </span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
