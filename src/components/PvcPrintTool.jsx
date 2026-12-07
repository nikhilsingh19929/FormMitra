import React, { useState, useRef, useEffect } from 'react';
import { Printer, Upload, Download, ArrowLeftRight, Scissors, RotateCw } from 'lucide-react';
import { loadImageFileToCanvas, openPdfDocument, renderSinglePdfPage } from '../utils/pdfRenderer';
import { buildPvcPrintSheet, prepareCardForPvc, prepareCardForPvcAsync } from '../utils/pvcSheet';
import { rotateCanvas90, detectDocumentCornersAsync } from '../utils/docPrep';
import { PvcCandyIcon } from './AppIcons';
import CardCropModal from './CardCropModal';

export default function PvcPrintTool({
  t,
  customerFiles,
  triggerKey,
  active = true,
  onNeedPassword,
  getPreparedFile = null,
  onPreparedFile = null,
  onBusyChange = () => {},
}) {
  const [frontRawCanvas, setFrontRawCanvas] = useState(null);
  const [backRawCanvas, setBackRawCanvas] = useState(null);
  const [frontCanvas, setFrontCanvas] = useState(null);
  const [backCanvas, setBackCanvas] = useState(null);
  const [frontIsPdf, setFrontIsPdf] = useState(false);
  const [backIsPdf, setBackIsPdf] = useState(false);

  const [frontPreview, setFrontPreview] = useState('');
  const [backPreview, setBackPreview] = useState('');
  const [enhance, setEnhance] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    onBusyChange(Boolean(busy));
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  const [pdfOut, setPdfOut] = useState(null);
  const [cropTarget, setCropTarget] = useState(null); // { side: 'front'|'back', initialCorners } | null

  const frontRef = useRef(null);
  const backRef = useRef(null);
  const runIdRef = useRef(0);

  const loadEntryToCanvas = async (entry) => {
    const sharedFile = entry?.id && getPreparedFile ? getPreparedFile(entry.id) : null;
    const file = sharedFile || entry.file || entry;
    const isPdf = !sharedFile && (entry.isPdf || file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'));
    if (isPdf) {
      const opened = await openPdfDocument(file, entry.password || '');
      if (opened.needsPassword) {
        onNeedPassword?.(entry.id, file.name, opened.incorrect);
        return { canvas: null, isPdf: true, alreadyPrepared: false };
      }
      const c = await renderSinglePdfPage(opened.pdf, 1, 2.5);
      await opened.pdf.destroy?.();
      return { canvas: c, isPdf: true, alreadyPrepared: false };
    }
    return { canvas: await loadImageFileToCanvas(file, 2200), isPdf: false, alreadyPrepared: Boolean(sharedFile) };
  };

  // Stays mounted while another tool is open (so results are not lost); work waits until it is shown again.
  const activeRef = useRef(active);
  activeRef.current = active;
  const pendingWakeRef = useRef(false);
  const [wake, setWake] = useState(0);
  useEffect(() => {
    if (active && pendingWakeRef.current) {
      pendingWakeRef.current = false;
      setWake((w) => w + 1);
    }
  }, [active]);

  useEffect(() => {
    if (!activeRef.current) {
      pendingWakeRef.current = true;
      return undefined;
    }
    const myRun = ++runIdRef.current;
    if (!customerFiles?.length) {
      setFrontRawCanvas(null);
      setBackRawCanvas(null);
      setFrontCanvas(null);
      setBackCanvas(null);
      setFrontPreview('');
      setBackPreview('');
      setPdfOut(null);
      return;
    }

    let cancelled = false;
    (async () => {
      const r0 = await loadEntryToCanvas(customerFiles[0]);
      if (cancelled || runIdRef.current !== myRun || !r0.canvas) return;
      const r1 = customerFiles[1] ? await loadEntryToCanvas(customerFiles[1]) : { canvas: null, isPdf: false, alreadyPrepared: false };
      if (cancelled || runIdRef.current !== myRun) return;

      const fPrepared = await prepareCardForPvcAsync(r0.canvas, enhance, { alreadyPrepared: r0.alreadyPrepared });
      if (cancelled || runIdRef.current !== myRun) return;
      const bPrepared = r1.canvas ? await prepareCardForPvcAsync(r1.canvas, enhance, { alreadyPrepared: r1.alreadyPrepared }) : null;
      if (cancelled || runIdRef.current !== myRun) return;

      setFrontRawCanvas(r0.canvas);
      setFrontIsPdf(r0.isPdf);
      setFrontCanvas(fPrepared);
      setFrontPreview(fPrepared.toDataURL('image/jpeg', 0.8));

      if (bPrepared) {
        setBackRawCanvas(r1.canvas);
        setBackIsPdf(r1.isPdf);
        setBackCanvas(bPrepared);
        setBackPreview(bPrepared.toDataURL('image/jpeg', 0.8));
      } else {
        setBackRawCanvas(null);
        setBackIsPdf(false);
        setBackCanvas(null);
        setBackPreview('');
      }
      const res = await buildPvcPrintSheet(fPrepared, bPrepared, enhance);
      if (!cancelled && runIdRef.current === myRun) setPdfOut(res);
    })();

    return () => {
      cancelled = true;
      runIdRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerKey, customerFiles.length, wake]);

  const loadManualSide = async (file, side) => {
    if (!file) return;
    const myRun = ++runIdRef.current;
    const { canvas, isPdf } = await loadEntryToCanvas({ file, password: '' });
    if (runIdRef.current !== myRun || !canvas) return;
    const prep = await prepareCardForPvcAsync(canvas, enhance);
    if (runIdRef.current !== myRun) return;
    const preview = prep.toDataURL('image/jpeg', 0.8);

    const nextFront = side === 'front' ? prep : frontCanvas;
    const nextBack = side === 'back' ? prep : backCanvas;

    if (side === 'front') {
      setFrontRawCanvas(canvas);
      setFrontIsPdf(isPdf);
      setFrontCanvas(prep);
      setFrontPreview(preview);
    } else {
      setBackRawCanvas(canvas);
      setBackIsPdf(isPdf);
      setBackCanvas(prep);
      setBackPreview(preview);
    }
    const res = await buildPvcPrintSheet(nextFront, nextBack, enhance);
    if (runIdRef.current === myRun) setPdfOut(res);
  };

  const handleSwap = async () => {
    const nextF = backCanvas;
    const nextB = frontCanvas;
    setFrontRawCanvas(backRawCanvas);
    setBackRawCanvas(frontRawCanvas);
    setFrontIsPdf(backIsPdf);
    setBackIsPdf(frontIsPdf);
    setFrontCanvas(nextF);
    setBackCanvas(nextB);
    setFrontPreview(backPreview);
    setBackPreview(frontPreview);
    if (nextF || nextB) {
      const res = await buildPvcPrintSheet(nextF, nextB, enhance);
      setPdfOut(res);
    }
  };

  const handleQuickRotate = async (side) => {
    const cur = side === 'front' ? frontCanvas : backCanvas;
    if (!cur) return;
    const rot = rotateCanvas90(cur, 90);
    const prep = prepareCardForPvc(rot, enhance);
    const prevUrl = prep.toDataURL('image/jpeg', 0.8);
    const nextF = side === 'front' ? prep : frontCanvas;
    const nextB = side === 'back' ? prep : backCanvas;
    if (side === 'front') {
      setFrontCanvas(prep);
      setFrontPreview(prevUrl);
    } else {
      setBackCanvas(prep);
      setBackPreview(prevUrl);
    }
    const res = await buildPvcPrintSheet(nextF, nextB, enhance);
    setPdfOut(res);
  };

  const handleCropApply = async (flatCanvas, meta) => {
    const side = cropTarget?.side;
    setCropTarget(null);
    if (!side || !flatCanvas) return;
    const myRun = ++runIdRef.current;
    const targetEntry = side === 'front' ? customerFiles?.[0] : customerFiles?.[1];
    if (targetEntry?.id && onPreparedFile) {
      const blob = await new Promise((resolve) => flatCanvas.toBlob(resolve, 'image/jpeg', 0.94));
      if (runIdRef.current !== myRun) return;
      if (blob) {
        onPreparedFile(targetEntry.id, new File([blob], `prepared-${targetEntry.id}.jpg`, { type: 'image/jpeg' }));
      }
    }
    const prep = prepareCardForPvc(flatCanvas, enhance, { alreadyPrepared: true });
    const prevUrl = prep.toDataURL('image/jpeg', 0.8);
    const nextF = side === 'front' ? prep : frontCanvas;
    const nextB = side === 'back' ? prep : backCanvas;
    if (side === 'front') {
      if (meta?.sourceCanvas) setFrontRawCanvas(meta.sourceCanvas);
      setFrontCanvas(prep);
      setFrontPreview(prevUrl);
    } else {
      if (meta?.sourceCanvas) setBackRawCanvas(meta.sourceCanvas);
      setBackCanvas(prep);
      setBackPreview(prevUrl);
    }
    const res = await buildPvcPrintSheet(nextF, nextB, enhance);
    if (runIdRef.current === myRun) setPdfOut(res);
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
          {/* Front Side */}
          <div className="border-2 border-dashed border-[#6EE7B7] bg-[#F8FAFC] rounded-2xl p-3 flex flex-col gap-2">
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
              <>
                <img src={frontPreview} alt="Front ID" className="h-32 w-full object-contain rounded-xl bg-white" />
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const src = frontRawCanvas || frontCanvas;
                      const det = src ? await detectDocumentCornersAsync(src, 'id-card') : null;
                      setCropTarget({ side: 'front', initialCorners: det?.corners || null });
                    }}
                    className="py-1.5 px-2 rounded-xl bg-[#E0F2FE] text-[#0369A1] text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Scissors className="w-3 h-3" /> {t.cropBtn || 'Crop'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickRotate('front')}
                    className="py-1.5 px-2 rounded-xl bg-white border border-[#CBD5E1] text-[#334155] text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" /> 90°
                  </button>
                  <button
                    type="button"
                    onClick={() => frontRef.current?.click()}
                    className="py-1.5 px-2 rounded-xl bg-white border border-[#CBD5E1] text-[#334155] text-[11px] font-bold cursor-pointer"
                  >
                    {t.changeFileBtn || 'Change'}
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => frontRef.current?.click()}
                className="py-4 text-center cursor-pointer hover:bg-[#ECFDF5] rounded-xl"
              >
                <div className="w-10 h-10 rounded-2xl bg-[#D1FAE5] text-[#059669] flex items-center justify-center mx-auto mb-1.5">
                  <Upload className="w-5 h-5" />
                </div>
                <span className="text-xs font-extrabold text-[#0F172A]">{t.uploadFront}</span>
              </button>
            )}
          </div>

          {/* Back Side */}
          <div className="border-2 border-dashed border-[#6EE7B7] bg-[#F8FAFC] rounded-2xl p-3 flex flex-col gap-2">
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
              <>
                <img src={backPreview} alt="Back ID" className="h-32 w-full object-contain rounded-xl bg-white" />
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const src = backRawCanvas || backCanvas;
                      const det = src ? await detectDocumentCornersAsync(src, 'id-card') : null;
                      setCropTarget({ side: 'back', initialCorners: det?.corners || null });
                    }}
                    className="py-1.5 px-2 rounded-xl bg-[#E0F2FE] text-[#0369A1] text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Scissors className="w-3 h-3" /> {t.cropBtn || 'Crop'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickRotate('back')}
                    className="py-1.5 px-2 rounded-xl bg-white border border-[#CBD5E1] text-[#334155] text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" /> 90°
                  </button>
                  <button
                    type="button"
                    onClick={() => backRef.current?.click()}
                    className="py-1.5 px-2 rounded-xl bg-white border border-[#CBD5E1] text-[#334155] text-[11px] font-bold cursor-pointer"
                  >
                    {t.changeFileBtn || 'Change'}
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => backRef.current?.click()}
                className="py-4 text-center cursor-pointer hover:bg-[#ECFDF5] rounded-xl"
              >
                <div className="w-10 h-10 rounded-2xl bg-[#D1FAE5] text-[#059669] flex items-center justify-center mx-auto mb-1.5">
                  <Upload className="w-5 h-5" />
                </div>
                <span className="text-xs font-extrabold text-[#0F172A]">{t.uploadBack}</span>
              </button>
            )}
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enhance}
            onChange={async (e) => {
              const next = e.target.checked;
              const myRun = ++runIdRef.current;
              setEnhance(next);
              const fSrc = frontRawCanvas || frontCanvas;
              const bSrc = backRawCanvas || backCanvas;
              const nextF = fSrc ? await prepareCardForPvcAsync(fSrc, next) : null;
              if (runIdRef.current !== myRun) return;
              const nextB = bSrc ? await prepareCardForPvcAsync(bSrc, next) : null;
              if (runIdRef.current !== myRun) return;
              if (nextF) {
                setFrontCanvas(nextF);
                setFrontPreview(nextF.toDataURL('image/jpeg', 0.8));
              }
              if (nextB) {
                setBackCanvas(nextB);
                setBackPreview(nextB.toDataURL('image/jpeg', 0.8));
              }
              if (nextF || nextB) {
                const res = await buildPvcPrintSheet(nextF, nextB, next);
                if (runIdRef.current === myRun) setPdfOut(res);
              }
            }}
            className="w-4 h-4 accent-[#059669] rounded"
          />
          <span>{t.enhanceScan}</span>
        </label>

        {/* Live Visual A4 Print Sheet Preview */}
        {pdfOut?.previewUrl && (
          <div className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-2xl space-y-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#047857]">
              {t.a4PreviewLabel || 'A4 Sheet Print Preview (CR80 Size: 85.6 × 54 mm)'}
            </div>
            <img
              src={pdfOut.previewUrl}
              alt="A4 Print Sheet Preview"
              className="w-full max-h-64 object-contain rounded-xl bg-white border border-[#E2E8F0] shadow-xs"
            />
          </div>
        )}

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

      <CardCropModal
        open={Boolean(cropTarget)}
        title={cropTarget?.side === 'front' ? t.uploadFront : t.uploadBack}
        sourceCanvas={cropTarget?.side === 'front' ? frontRawCanvas || frontCanvas : backRawCanvas || backCanvas}
        initialCorners={cropTarget?.initialCorners || null}
        fixedAspect={1.585}
        targetWidth={1012}
        showEAadhaarShortcuts={cropTarget?.side === 'front' ? frontIsPdf : backIsPdf}
        t={t}
        onCancel={() => setCropTarget(null)}
        onApply={handleCropApply}
      />
    </div>
  );
}
