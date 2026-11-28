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
    <div className="bg-white border-2 border-[#6EE7B7] rounded-2xl overflow-hidden">
      {/* Header Strip */}
      <div className="bg-[#ECFDF5] border-b border-[#A7F3D0] px-3.5 py-2.5 flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
          <Printer className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.pvcTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#065F46] mt-0.5 leading-snug">{t.pvcSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={() => frontRef.current?.click()}
            className="border-2 border-dashed border-[#34D399] hover:border-[#059669] bg-[#F8FAFC] hover:bg-[#ECFDF5] rounded-2xl p-5 text-center cursor-pointer transition-colors"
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
              <img src={frontPreview} alt="Front ID" className="h-32 w-full object-contain rounded-xl" />
            ) : (
              <div className="py-4">
                <div className="w-11 h-11 rounded-xl bg-[#D1FAE5] text-[#059669] flex items-center justify-center mx-auto mb-2">
                  <Upload className="w-5 h-5" />
                </div>
                <span className="text-xs sm:text-sm font-extrabold text-[#0F172A]">{t.uploadFront}</span>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => backRef.current?.click()}
            className="border-2 border-dashed border-[#34D399] hover:border-[#059669] bg-[#F8FAFC] hover:bg-[#ECFDF5] rounded-2xl p-5 text-center cursor-pointer transition-colors"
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
              <img src={backPreview} alt="Back ID" className="h-32 w-full object-contain rounded-xl" />
            ) : (
              <div className="py-4">
                <div className="w-11 h-11 rounded-xl bg-[#D1FAE5] text-[#059669] flex items-center justify-center mx-auto mb-2">
                  <Upload className="w-5 h-5" />
                </div>
                <span className="text-xs sm:text-sm font-extrabold text-[#0F172A]">{t.uploadBack}</span>
              </div>
            )}
          </button>
        </div>

        <label className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#334155] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enhance}
            onChange={(e) => {
              setEnhance(e.target.checked);
              setPdfOut(null);
            }}
            className="w-4 h-4 rounded"
          />
          <span>{t.enhanceScan}</span>
        </label>

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            disabled={(!frontCanvas && !backCanvas) || busy}
            onClick={handleBuild}
            className="flex-1 py-3.5 px-4 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:bg-[#CBD5E1] border-b-4 border-black disabled:border-[#94A3B8] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:translate-y-0.5 transition-all"
          >
            <Printer className="w-4 h-4" />
            <span>{busy ? t.processing : t.generatePrintPdf}</span>
          </button>

          {pdfOut && (
            <a
              href={pdfOut.url}
              download="id-card-a4-print.pdf"
              className="flex-1 py-3.5 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] border-b-4 border-[#065F46] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2"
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
