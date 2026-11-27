import React, { useState, useRef } from 'react';
import { Printer, Upload, Download } from 'lucide-react';
import { loadImageFileToCanvas, renderPdfToCanvases } from '../utils/pdfRenderer';
import { buildPvcPrintSheet } from '../utils/pvcSheet';

export default function PvcPrintTool({ t }) {
  const [frontCanvas, setFrontCanvas] = useState(null);
  const [backCanvas, setBackCanvas] = useState(null);
  const [frontPreview, setFrontPreview] = useState('');
  const [backPreview, setBackPreview] = useState('');
  const [enhance, setEnhance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pdfOut, setPdfOut] = useState(null);

  const frontRef = useRef(null);
  const backRef = useRef(null);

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
    <div className="bg-white border border-[#CBD5E1] rounded-xl p-4 sm:p-5">
      <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">{t.pvcTitle}</h2>
      <p className="text-xs sm:text-sm text-[#475569] mt-1">{t.pvcSub}</p>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {/* Front Side */}
        <div
          onClick={() => frontRef.current?.click()}
          className="border-2 border-dashed border-[#94A3B8] hover:border-[#1D4ED8] bg-[#F8FAFC] rounded-xl p-4 text-center cursor-pointer transition-colors"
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
            <img src={frontPreview} alt="Front ID" className="h-28 w-full object-contain rounded" />
          ) : (
            <div className="py-4">
              <Upload className="w-6 h-6 text-[#1D4ED8] mx-auto mb-1.5" />
              <span className="text-xs font-semibold text-[#0F172A]">{t.uploadFront}</span>
            </div>
          )}
        </div>

        {/* Back Side */}
        <div
          onClick={() => backRef.current?.click()}
          className="border-2 border-dashed border-[#94A3B8] hover:border-[#1D4ED8] bg-[#F8FAFC] rounded-xl p-4 text-center cursor-pointer transition-colors"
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
            <img src={backPreview} alt="Back ID" className="h-28 w-full object-contain rounded" />
          ) : (
            <div className="py-4">
              <Upload className="w-6 h-6 text-[#1D4ED8] mx-auto mb-1.5" />
              <span className="text-xs font-semibold text-[#0F172A]">{t.uploadBack}</span>
            </div>
          )}
        </div>
      </div>

      <label className="mt-3.5 flex items-center gap-2 text-xs text-[#334155] cursor-pointer select-none">
        <input
          type="checkbox"
          checked={enhance}
          onChange={(e) => {
            setEnhance(e.target.checked);
            setPdfOut(null);
          }}
        />
        <span>{t.enhanceScan}</span>
      </label>

      <div className="mt-4 flex flex-wrap gap-2.5">
        <button
          type="button"
          disabled={(!frontCanvas && !backCanvas) || busy}
          onClick={handleBuild}
          className="flex-1 py-2.5 px-4 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] disabled:bg-[#CBD5E1] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>{busy ? t.processing : t.generatePrintPdf}</span>
        </button>

        {pdfOut && (
          <a
            href={pdfOut.url}
            download="id-card-a4-print.pdf"
            className="flex-1 py-2.5 px-4 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>
              {t.downloadPrintPdf} ({pdfOut.sizeKB} KB)
            </span>
          </a>
        )}
      </div>
    </div>
  );
}
