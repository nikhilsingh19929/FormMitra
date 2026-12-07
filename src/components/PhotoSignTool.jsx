import React, { useState, useRef, useEffect } from 'react';
import { Camera, PenTool, Download, AlertTriangle, CheckCircle2, Scissors } from 'lucide-react';
import { loadImageFileToCanvas } from '../utils/pdfRenderer';
import { EXAM_PRESETS, processExamPhoto, processExamSignature } from '../utils/imageProcessor';
import { PhotoCandyIcon, ExamEmblem } from './AppIcons';
import CardCropModal from './CardCropModal';

function makeCenteredPortraitQuad(canvas, targetAspect) {
  if (!canvas) return null;
  const imgAspect = canvas.width / canvas.height;
  let wFrac = 0.72;
  let hFrac = (wFrac * imgAspect) / targetAspect;
  if (hFrac > 0.85) {
    hFrac = 0.85;
    wFrac = (hFrac * targetAspect) / imgAspect;
  }
  const x0 = Math.max(0.04, (1 - wFrac) / 2);
  const x1 = Math.min(0.96, x0 + wFrac);
  const y0 = 0.08;
  const y1 = Math.min(0.96, y0 + hFrac);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

export default function PhotoSignTool({
  t,
  customerFiles,
  triggerKey,
  active = true,
  selectedPresetId,
  setSelectedPresetId,
  customSpec,
  setCustomSpec,
  onPreparedFiles,
  onBusyChange = () => {},
}) {
  const [addDate, setAddDate] = useState(false);
  const [dateText, setDateText] = useState(() => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}-${mm}-${d.getFullYear()}`;
  });
  const [cleanSignBg, setCleanSignBg] = useState(true);

  const [photoRawCanvas, setPhotoRawCanvas] = useState(null);
  const [signRawCanvas, setSignRawCanvas] = useState(null);
  const [photoSrcCanvas, setPhotoSrcCanvas] = useState(null);
  const [signSrcCanvas, setSignSrcCanvas] = useState(null);
  const [photoFramed, setPhotoFramed] = useState(false);
  const [signFramed, setSignFramed] = useState(false);

  const [photoResult, setPhotoResult] = useState(null);
  const [signResult, setSignResult] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    onBusyChange(Boolean(busy));
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  const [cropMode, setCropMode] = useState(null); // 'photo' | 'sign' | null

  const photoInputRef = useRef(null);
  const signInputRef = useRef(null);

  const basePreset = EXAM_PRESETS.find((p) => p.id === selectedPresetId) || EXAM_PRESETS[0];
  const effectivePhotoSpec =
    selectedPresetId === 'custom'
      ? { ...customSpec, desc: `${customSpec.minKB}–${customSpec.maxKB} KB • ${customSpec.width}×${customSpec.height} px` }
      : basePreset.photo;
  const effectiveSignSpec =
    selectedPresetId === 'custom'
      ? { ...customSpec, desc: `${customSpec.minKB}–${customSpec.maxKB} KB • ${customSpec.width}×${customSpec.height} px` }
      : basePreset.sign;

  const emitPreparedFile = (kind, res) => {
    if (!onPreparedFiles || !res?.blob) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        onPreparedFiles(kind, {
          name: kind === 'signature' ? `signature-${res.width}x${res.height}.jpg` : `photo-${res.width}x${res.height}.jpg`,
          mimeType: 'image/jpeg',
          sizeKB: res.sizeKB,
          dataUrl: reader.result,
        });
      }
    };
    reader.readAsDataURL(res.blob);
  };

  const runPhotoProcess = async (canvas, pSpec, useDate, dStr, framed = photoFramed) => {
    if (!canvas) return;
    setBusy(true);
    try {
      const res = await processExamPhoto(canvas, pSpec, { addDate: useDate, dateText: dStr, alreadyFramed: framed });
      setPhotoResult((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return res;
      });
      emitPreparedFile('photo', res);
    } finally {
      setBusy(false);
    }
  };

  const runSignProcess = async (canvas, sSpec, whiten, framed = signFramed) => {
    if (!canvas) return;
    setBusy(true);
    try {
      const res = await processExamSignature(canvas, sSpec, { cleanBg: whiten, alreadyFramed: framed });
      setSignResult((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return res;
      });
      emitPreparedFile('signature', res);
    } finally {
      setBusy(false);
    }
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
    const imgFiles = (customerFiles || []).filter((f) => !f.isPdf);
    if (!imgFiles.length) {
      setPhotoRawCanvas(null);
      setSignRawCanvas(null);
      setPhotoSrcCanvas(null);
      setSignSrcCanvas(null);
      setPhotoFramed(false);
      setSignFramed(false);
      setPhotoResult(null);
      setSignResult(null);
      return;
    }

    let cancelled = false;
    (async () => {
      const c0 = await loadImageFileToCanvas(imgFiles[0].file, 2000);
      if (cancelled) return;
      if (imgFiles.length === 1 && c0.width > c0.height * 1.45) {
        setSignRawCanvas(c0);
        setSignSrcCanvas(c0);
        setSignFramed(false);
        await runSignProcess(c0, effectiveSignSpec, cleanSignBg, false);
      } else {
        setPhotoRawCanvas(c0);
        setPhotoSrcCanvas(c0);
        setPhotoFramed(false);
        await runPhotoProcess(c0, effectivePhotoSpec, addDate, dateText, false);
        if (imgFiles.length >= 2) {
          const c1 = await loadImageFileToCanvas(imgFiles[1].file, 2000);
          if (cancelled) return;
          setSignRawCanvas(c1);
          setSignSrcCanvas(c1);
          setSignFramed(false);
          await runSignProcess(c1, effectiveSignSpec, cleanSignBg, false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerKey, customerFiles.length, wake]);

  const handlePresetChange = (id) => {
    setSelectedPresetId(id);
    const nextBase = EXAM_PRESETS.find((p) => p.id === id);
    const nextPhoto = id === 'custom' ? customSpec : nextBase.photo;
    const nextSign = id === 'custom' ? customSpec : nextBase.sign;
    if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, nextPhoto, addDate, dateText);
    if (signSrcCanvas) runSignProcess(signSrcCanvas, nextSign, cleanSignBg);
  };

  const handleCustomSpecChange = (field, val) => {
    const num = Math.max(1, Number(val) || 1);
    const updated = { ...customSpec, [field]: num };
    setCustomSpec(updated);
    if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, updated, addDate, dateText);
    if (signSrcCanvas) runSignProcess(signSrcCanvas, updated, cleanSignBg);
  };

  const handleManualPhoto = async (file) => {
    if (!file) return;
    const canvas = await loadImageFileToCanvas(file, 2000);
    setPhotoRawCanvas(canvas);
    setPhotoSrcCanvas(canvas);
    setPhotoFramed(false);
    runPhotoProcess(canvas, effectivePhotoSpec, addDate, dateText, false);
  };

  const handleManualSign = async (file) => {
    if (!file) return;
    const canvas = await loadImageFileToCanvas(file, 2000);
    setSignRawCanvas(canvas);
    setSignSrcCanvas(canvas);
    setSignFramed(false);
    runSignProcess(canvas, effectiveSignSpec, cleanSignBg, false);
  };

  const handleCropApply = (flatCanvas) => {
    const mode = cropMode;
    setCropMode(null);
    if (!flatCanvas || !mode) return;
    if (mode === 'photo') {
      setPhotoSrcCanvas(flatCanvas);
      setPhotoFramed(true);
      runPhotoProcess(flatCanvas, effectivePhotoSpec, addDate, dateText, true);
    } else {
      setSignSrcCanvas(flatCanvas);
      setSignFramed(true);
      runSignProcess(flatCanvas, effectiveSignSpec, cleanSignBg, true);
    }
  };

  const downloadBlob = (url, filename) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  };

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      <div className="bg-gradient-to-r from-[#FFEDD5]/80 to-[#FFF7ED] border-b border-[#FED7AA]/60 px-4 py-3 flex items-center gap-3">
        <PhotoCandyIcon className="w-10 h-10 shrink-0 drop-shadow-xs" />
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.photoTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#C2410C] mt-0.5 leading-snug">{t.photoSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#EA580C] mb-1.5">
            {t.selectExam}
          </div>
          <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 gap-2">
            {EXAM_PRESETS.map((p) => {
              const active = selectedPresetId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePresetChange(p.id)}
                  className={`p-2 rounded-2xl text-left transition-all cursor-pointer active:scale-95 flex items-center gap-2 ${
                    active
                      ? 'bg-[#EA580C] text-white shadow-[0_4px_12px_rgba(234,88,12,0.28)]'
                      : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] hover:border-[#FB923C]'
                  }`}
                >
                  <ExamEmblem id={p.id} />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold leading-tight truncate">{p.label}</div>
                    <div className={`text-[10px] font-semibold mt-0.5 truncate ${active ? 'text-[#FFEDD5]' : 'text-[#64748B]'}`}>
                      {p.photo.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] font-medium text-[#64748B] mt-2 px-1">{basePreset.note}</p>
        </div>

        {/* Custom / Fix Rejected Upload Controls */}
        {selectedPresetId === 'custom' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 bg-[#FFF7ED] border border-[#FDBA74] rounded-2xl">
            <label className="text-[11px] font-bold text-[#9A3412]">
              {t.widthPxLabel}
              <input
                type="number"
                value={customSpec.width}
                onChange={(e) => handleCustomSpecChange('width', e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 bg-white border border-[#FDBA74] rounded-lg text-xs font-bold text-[#0F172A]"
              />
            </label>
            <label className="text-[11px] font-bold text-[#9A3412]">
              {t.heightPxLabel}
              <input
                type="number"
                value={customSpec.height}
                onChange={(e) => handleCustomSpecChange('height', e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 bg-white border border-[#FDBA74] rounded-lg text-xs font-bold text-[#0F172A]"
              />
            </label>
            <label className="text-[11px] font-bold text-[#9A3412]">
              {t.minKbLabel}
              <input
                type="number"
                value={customSpec.minKB}
                onChange={(e) => handleCustomSpecChange('minKB', e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 bg-white border border-[#FDBA74] rounded-lg text-xs font-bold text-[#0F172A]"
              />
            </label>
            <label className="text-[11px] font-bold text-[#9A3412]">
              {t.maxKbLabel}
              <input
                type="number"
                value={customSpec.maxKB}
                onChange={(e) => handleCustomSpecChange('maxKB', e.target.value)}
                className="mt-1 w-full px-2.5 py-1.5 bg-white border border-[#FDBA74] rounded-lg text-xs font-bold text-[#0F172A]"
              />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Photo Card */}
          <div className="border border-[#E2E8F0] rounded-2xl p-3.5 bg-[#F8FAFC] flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-[#EA580C]" /> {t.photoCardLabel}
              </span>
              <span className="text-[10px] font-bold text-[#64748B]">{effectivePhotoSpec.desc}</span>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="flex-1 py-2.5 px-3 rounded-2xl bg-white hover:bg-[#FFF7ED] border border-[#FDBA74] text-xs font-extrabold text-[#0F172A] cursor-pointer active:scale-95 transition-all"
              >
                {t.uploadPhoto}
              </button>
              {(photoRawCanvas || photoSrcCanvas) && (
                <button
                  type="button"
                  onClick={() => setCropMode('photo')}
                  className="px-3 py-2.5 rounded-2xl bg-[#FFEDD5] hover:bg-[#FED7AA] text-[#9A3412] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Scissors className="w-3.5 h-3.5" /> {t.cropBtn || 'Crop'}
                </button>
              )}
            </div>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleManualPhoto(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={addDate}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAddDate(next);
                  if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, effectivePhotoSpec, next, dateText);
                }}
                className="w-4 h-4 accent-[#EA580C] rounded"
              />
              <span>{t.addDateStamp}</span>
            </label>

            {addDate && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#64748B]">{t.photoDateLabel}</span>
                <input
                  type="text"
                  value={dateText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDateText(val);
                    if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, effectivePhotoSpec, true, val);
                  }}
                  className="flex-1 px-3 py-1.5 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
                />
              </div>
            )}

            {photoResult && <ImageResultBlock result={photoResult} busy={busy} label={t.downloadPhoto} onDownload={() => downloadBlob(photoResult.previewUrl, `${selectedPresetId}-photo.jpg`)} />}
          </div>

          {/* Signature Card */}
          <div className="border border-[#E2E8F0] rounded-2xl p-3.5 bg-[#F8FAFC] flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                <PenTool className="w-4 h-4 text-[#EA580C]" /> {t.signCardLabel}
              </span>
              <span className="text-[10px] font-bold text-[#64748B]">{effectiveSignSpec.desc}</span>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => signInputRef.current?.click()}
                className="flex-1 py-2.5 px-3 rounded-2xl bg-white hover:bg-[#FFF7ED] border border-[#FDBA74] text-xs font-extrabold text-[#0F172A] cursor-pointer active:scale-95 transition-all"
              >
                {t.uploadSign}
              </button>
              {(signRawCanvas || signSrcCanvas) && (
                <button
                  type="button"
                  onClick={() => setCropMode('sign')}
                  className="px-3 py-2.5 rounded-2xl bg-[#FFEDD5] hover:bg-[#FED7AA] text-[#9A3412] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Scissors className="w-3.5 h-3.5" /> {t.cropBtn || 'Crop'}
                </button>
              )}
            </div>
            <input
              ref={signInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleManualSign(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={cleanSignBg}
                onChange={(e) => {
                  const next = e.target.checked;
                  setCleanSignBg(next);
                  if (signSrcCanvas) runSignProcess(signSrcCanvas, effectiveSignSpec, next);
                }}
                className="w-4 h-4 accent-[#EA580C] rounded"
              />
              <span>{t.cleanSignBg}</span>
            </label>

            {signResult && <ImageResultBlock result={signResult} busy={busy} label={t.downloadSign} onDownload={() => downloadBlob(signResult.previewUrl, `${selectedPresetId}-signature.jpg`)} />}
          </div>
        </div>
      </div>

      <CardCropModal
        open={Boolean(cropMode)}
        title={cropMode === 'photo' ? t.uploadPhoto : t.uploadSign}
        sourceCanvas={cropMode === 'photo' ? photoRawCanvas || photoSrcCanvas : signRawCanvas || signSrcCanvas}
        initialCorners={
          cropMode === 'photo'
            ? makeCenteredPortraitQuad(photoRawCanvas || photoSrcCanvas, effectivePhotoSpec.width / effectivePhotoSpec.height)
            : null
        }
        fixedAspect={cropMode === 'photo' ? effectivePhotoSpec.width / effectivePhotoSpec.height : null}
        targetWidth={
          cropMode === 'photo'
            ? Math.max(effectivePhotoSpec.width * 2, 800)
            : Math.max(effectiveSignSpec.width * 2, 1000)
        }
        showEAadhaarShortcuts={false}
        showScanModes={cropMode !== 'photo'}
        defaultScanMode={cropMode === 'photo' ? 'original' : 'magic-color'}
        t={t}
        onCancel={() => setCropMode(null)}
        onApply={handleCropApply}
      />
    </div>
  );
}

function ImageResultBlock({ result, busy, label, onDownload }) {
  const ok = result.validation?.passed;
  return (
    <div className="pt-2.5 border-t border-[#E2E8F0] flex flex-col items-center">
      <img
        src={result.previewUrl}
        alt="Formatted Preview"
        className="max-h-28 w-auto border border-[#CBD5E1] rounded-xl bg-white object-contain p-1"
      />
      <div
        className={`mt-2 text-xs font-extrabold inline-flex items-center gap-1 ${
          ok ? 'text-[#059669]' : 'text-[#B45309]'
        }`}
      >
        {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
        <span>
          {result.width}×{result.height}px • {result.dpi || 200} DPI • {result.sizeKB} KB
        </span>
      </div>

      {!ok && result.validation?.issues?.length > 0 && (
        <div className="mt-1.5 w-full bg-[#FFFBEB] border border-[#FCD34D] rounded-xl p-2 text-[11px] font-semibold text-[#92400E] space-y-0.5">
          {result.validation.issues.map((iss, idx) => (
            <div key={idx}>• {iss}</div>
          ))}
        </div>
      )}

      <button
        type="button"
        disabled={busy}
        onClick={onDownload}
        className={`mt-2 w-full py-2.5 px-4 rounded-2xl text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all shadow-sm ${
          ok ? 'bg-gradient-to-r from-[#10B981] to-[#059669]' : 'bg-[#D97706] hover:bg-[#B45309]'
        }`}
      >
        <Download className="w-4 h-4" /> {label}
      </button>
    </div>
  );
}
