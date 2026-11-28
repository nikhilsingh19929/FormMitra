import React, { useState, useRef, useEffect } from 'react';
import { Camera, PenTool, Download } from 'lucide-react';
import { loadImageFileToCanvas } from '../utils/pdfRenderer';
import { EXAM_PRESETS, processExamPhoto, processExamSignature } from '../utils/imageProcessor';
import { PhotoCandyIcon, ExamEmblem } from './AppIcons';

export default function PhotoSignTool({ t, initialCanvases, initialSubType }) {
  const [selectedPresetId, setSelectedPresetId] = useState('ssc');
  const [addDate, setAddDate] = useState(false);
  const [dateText, setDateText] = useState(() => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}-${mm}-${d.getFullYear()}`;
  });
  const [cleanSignBg, setCleanSignBg] = useState(true);

  const [photoSrcCanvas, setPhotoSrcCanvas] = useState(null);
  const [signSrcCanvas, setSignSrcCanvas] = useState(null);
  const [photoResult, setPhotoResult] = useState(null);
  const [signResult, setSignResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const photoInputRef = useRef(null);
  const signInputRef = useRef(null);

  const preset = EXAM_PRESETS.find((p) => p.id === selectedPresetId) || EXAM_PRESETS[0];

  // Auto-load image handed off by Home Smart Auto-Detect!
  useEffect(() => {
    if (!initialCanvases?.length) return;
    const c0 = initialCanvases[0];
    if (initialSubType === 'sign') {
      setSignSrcCanvas(c0);
      runSignProcess(c0, preset.sign, cleanSignBg);
    } else {
      setPhotoSrcCanvas(c0);
      runPhotoProcess(c0, preset.photo, addDate, dateText);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCanvases, initialSubType]);

  const runPhotoProcess = async (canvas, pSpec, useDate, dStr) => {
    if (!canvas) return;
    setBusy(true);
    try {
      const res = await processExamPhoto(canvas, pSpec, { addDate: useDate, dateText: dStr });
      setPhotoResult(res);
    } finally {
      setBusy(false);
    }
  };

  const runSignProcess = async (canvas, sSpec, whiten) => {
    if (!canvas) return;
    setBusy(true);
    try {
      const res = await processExamSignature(canvas, sSpec, { cleanBg: whiten });
      setSignResult(res);
    } finally {
      setBusy(false);
    }
  };

  const handlePresetChange = (id) => {
    setSelectedPresetId(id);
    const next = EXAM_PRESETS.find((p) => p.id === id);
    if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, next.photo, addDate, dateText);
    if (signSrcCanvas) runSignProcess(signSrcCanvas, next.sign, cleanSignBg);
  };

  const handlePhotoUpload = async (file) => {
    if (!file) return;
    const canvas = await loadImageFileToCanvas(file, 2000);
    setPhotoSrcCanvas(canvas);
    runPhotoProcess(canvas, preset.photo, addDate, dateText);
  };

  const handleSignUpload = async (file) => {
    if (!file) return;
    const canvas = await loadImageFileToCanvas(file, 2000);
    setSignSrcCanvas(canvas);
    runSignProcess(canvas, preset.sign, cleanSignBg);
  };

  const downloadBlob = (url, filename) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  };

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      {/* Glossy Tangerine Header Strip */}
      <div className="bg-gradient-to-r from-[#FFEDD5]/80 to-[#FFF7ED] border-b border-[#FED7AA]/60 px-4 py-3 flex items-center gap-3">
        <PhotoCandyIcon className="w-11 h-11 shrink-0 drop-shadow-xs" />
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.photoTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#C2410C] mt-0.5 leading-snug">{t.photoSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-4">
        {/* Step 1: Official-Styled Exam Emblem Pills */}
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#EA580C] mb-2">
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
                  className={`p-2.5 rounded-2xl text-left transition-all cursor-pointer active:scale-95 flex items-center gap-2.5 ${
                    active
                      ? 'bg-[#EA580C] text-white shadow-[0_6px_16px_rgba(234,88,12,0.3)]'
                      : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] hover:border-[#FB923C]'
                  }`}
                >
                  <ExamEmblem id={p.id} />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold leading-tight truncate">{p.label}</div>
                    <div
                      className={`text-[10px] font-semibold mt-0.5 truncate ${
                        active ? 'text-[#FFEDD5]' : 'text-[#64748B]'
                      }`}
                    >
                      {p.photo.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 2: Big Photo & Sign Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Photo Card */}
          <div className="border border-[#E2E8F0] rounded-2xl p-3.5 bg-[#F8FAFC] flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-[#EA580C]" /> Photo
              </span>
              <span className="text-[10px] font-bold text-[#64748B]">{preset.photo.desc}</span>
            </div>

            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-2xl bg-white hover:bg-[#FFF7ED] border border-[#FDBA74] shadow-xs text-xs sm:text-sm font-extrabold text-[#0F172A] cursor-pointer active:scale-95 transition-all"
            >
              {t.uploadPhoto}
            </button>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handlePhotoUpload(e.target.files?.[0]);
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
                  if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, preset.photo, next, dateText);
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
                    if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, preset.photo, true, val);
                  }}
                  className="flex-1 px-3 py-1.5 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
                />
              </div>
            )}

            {photoResult && (
              <div className="pt-2.5 border-t border-[#E2E8F0] flex flex-col items-center">
                <img
                  src={photoResult.previewUrl}
                  alt="Formatted Exam Photo"
                  className="h-32 w-auto border border-[#CBD5E1] rounded-xl bg-white object-contain"
                />
                <div className="text-xs font-extrabold text-[#059669] mt-1.5">
                  ✓ {photoResult.width}×{photoResult.height}px • {photoResult.sizeKB} KB
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => downloadBlob(photoResult.previewUrl, `${selectedPresetId}-photo.jpg`)}
                  className="mt-2 w-full py-2.5 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all shadow-sm"
                >
                  <Download className="w-4 h-4" /> {t.downloadPhoto}
                </button>
              </div>
            )}
          </div>

          {/* Signature Card */}
          <div className="border border-[#E2E8F0] rounded-2xl p-3.5 bg-[#F8FAFC] flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                <PenTool className="w-4 h-4 text-[#EA580C]" /> Signature
              </span>
              <span className="text-[10px] font-bold text-[#64748B]">{preset.sign.desc}</span>
            </div>

            <button
              type="button"
              onClick={() => signInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-2xl bg-white hover:bg-[#FFF7ED] border border-[#FDBA74] shadow-xs text-xs sm:text-sm font-extrabold text-[#0F172A] cursor-pointer active:scale-95 transition-all"
            >
              {t.uploadSign}
            </button>
            <input
              ref={signInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                handleSignUpload(e.target.files?.[0]);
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
                  if (signSrcCanvas) runSignProcess(signSrcCanvas, preset.sign, next);
                }}
                className="w-4 h-4 accent-[#EA580C] rounded"
              />
              <span>{t.cleanSignBg}</span>
            </label>

            {signResult && (
              <div className="pt-2.5 border-t border-[#E2E8F0] flex flex-col items-center">
                <img
                  src={signResult.previewUrl}
                  alt="Formatted Signature"
                  className="h-24 w-full border border-[#CBD5E1] rounded-xl bg-white object-contain p-1.5"
                />
                <div className="text-xs font-extrabold text-[#059669] mt-1.5">
                  ✓ {signResult.width}×{signResult.height}px • {signResult.sizeKB} KB
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => downloadBlob(signResult.previewUrl, `${selectedPresetId}-signature.jpg`)}
                  className="mt-2 w-full py-2.5 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all shadow-sm"
                >
                  <Download className="w-4 h-4" /> {t.downloadSign}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
