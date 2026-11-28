import React, { useState, useRef, useEffect } from 'react';
import { Printer, Upload, Download, ArrowLeftRight } from 'lucide-react';
import { loadImageFileToCanvas, openPdfDocument, renderSinglePdfPage } from '../utils/pdfRenderer';
import { buildPvcPrintSheet } from '../utils/pvcSheet';
import { PvcCandyIcon } from './AppIcons';

export default function PvcPrintTool({ t, customerFiles, triggerKey, onNeedPassword }) {
  const [frontCanvas, setFrontCanvas] = useState(null);
  const [backCanvas, setBackCanvas] = useState(null);
  const [frontPreview, setFrontPreview] = useState('');
  const [backPreview, setBackPreview] = useState('');
  const [enhance, setEnhance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pdfOut, setPdfOut] = useState(null);

  const frontRef = useRef(null);
  const backRef = useRef(null);

  const loadEntryToCanvas = async (entry) => {
    const file = entry.file || entry;
    if (entry.isPdf || file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const opened = await openPdfDocument(file, entry.password || '');
      if (opened.needsPassword) {
        onNeedPassword?.(entry.id, file.name, opened.incorrect);
        return null;
      }
      return await renderSinglePdfPage(opened.pdf, 1, 2.5);
    }
    return await loadImageFileToCanvas(file, 2000);
  };

  useEffect(() => {
    if (!customerFiles?.length) {
      setFrontCanvas(null);
      setBackCanvas(null);
      setFrontPreview('');
      setBackPreview('');
      setPdfOut(null);
      return;
    }

    let cancelled = false;
    (async () => {
      const c0 = await loadEntryToCanvas(customerFiles[0]);
      if (cancelled || !c0) return;
      const c1 = customerFiles[1] ? await loadEntryToCanvas(customerFiles[1]) : null;
      if (cancelled) return;

      setFrontCanvas(c0);
      setFrontPreview(c0.toDataURL('image/jpeg', 0.75));
      if (c1) {
        setBackCanvas(c1);
        setBackPreview(c1.toDataURL('image/jpeg', 0.75));
      } else {
        setBackCanvas(null);
        setBackPreview('');
      }
      const res = await buildPvcPrintSheet(c0, c1, enhance);
      if (!cancelled) setPdfOut(res);
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerKey, customerFiles.length]);

  const loadManualSide = async (file, side) => {
    if (!file) return;
    const canvas = await loadEntryToCanvas({ file, password: '' });
    if (!canvas) return;
    const preview = canvas.toDataURL('image/jpeg', 0.75);
    const nextFront = side === 'front' ? canvas : frontCanvas;
    const nextBack = side === 'back' ? canvas : backCanvas;

    if (side === 'front') {
      setFrontCanvas(canvas);
      setFrontPreview(preview);
    } else {
      setBackCanvas(canvas);
      setBackPreview(preview);
    }
    const res = await buildPvcPrintSheet(nextFront, nextBack, enhance);
    setPdfOut(res);
  };

  const handleSwap = async () => {
    const fC = backCanvas;
    const bC = frontCanvas;
    const fP = backPreview;
    const bP = frontPreview;
    setFrontCanvas(fC);
    setBackCanvas(bC);
    setFrontPreview(fP);
    setBackPreview(bP);
    if (fC || bC) {
      const res = await buildPvcPrintSheet(fC, bC, enhance);
      setPdfOut(res);
    }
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
      <div className="bg-gradient-to-r from-[#D1FAE5]/80 to-[#ECFDF5] border-b border-[#A7F3D0]/60 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <PvcCandyIcon className="w-10 h-10 shrink-0 drop-shadow-xs" />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
              {t.pvcTitle}
            </h2>
            <p className="text-[11px] font-medium text-[#047857] mt-0.5 leading-snug">{t.pvcSub}</p>
          </div>
        </div>

        {(frontCanvas || backCanvas) && (
          <button
            type="button"
            onClick={handleSwap}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white border border-[#6EE7B7] text-[#047857] text-[11px] font-bold cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">{t.swapSides}</span>
          </button>
        )}
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => frontRef.current?.click()}
            className="border-2 border-dashed border-[#6EE7B7] hover:border-[#059669] bg-[#F8FAFC] hover:bg-[#ECFDF5] rounded-2xl p-3.5 text-center cursor-pointer transition-all"
          >
            <input
              ref={frontRef}
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => {
                loadManualSide(e.target.files?.[0], 'front');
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
                <span className="text-xs font-extrabold text-[#0F172A]">{t.uploadFront}</span>
              </div>
            )}
          </button>

          <button
            type="button"
            onClick={() => backRef.current?.click()}
            className="border-2 border-dashed border-[#6EE7B7] hover:border-[#059669] bg-[#F8FAFC] hover:bg-[#ECFDF5] rounded-2xl p-3.5 text-center cursor-pointer transition-all"
          >
            <input
              ref={backRef}
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => {
                loadManualSide(e.target.files?.[0], 'back');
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
                <span className="text-xs font-extrabold text-[#0F172A]">{t.uploadBack}</span>
              </div>
            )}
          </button>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enhance}
            onChange={(e) => {
              const next = e.target.checked;
              setEnhance(next);
              if (frontCanvas || backCanvas) buildPvcPrintSheet(frontCanvas, backCanvas, next).then(setPdfOut);
            }}
            className="w-4 h-4 accent-[#059669] rounded"
          />
          <span>{t.enhanceScan}</span>
        </label>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            disabled={(!frontCanvas && !backCanvas) || busy}
            onClick={handleBuild}
            className="flex-1 py-3 px-4 rounded-2xl bg-[#0F172A] hover:bg-[#1E293B] disabled:bg-[#CBD5E1] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{busy ? t.processing : t.generatePrintPdf}</span>
          </button>

          {pdfOut && (
            <a
              href={pdfOut.url}
              download="id-card-a4-print.pdf"
              className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm"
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
