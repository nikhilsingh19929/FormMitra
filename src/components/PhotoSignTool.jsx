import React, { useState, useRef } from 'react';
import { Camera, PenTool, Download } from 'lucide-react';
import { loadImageFileToCanvas } from '../utils/pdfRenderer';
import { EXAM_PRESETS, processExamPhoto, processExamSignature } from '../utils/imageProcessor';

export default function PhotoSignTool({ t }) {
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
    <div className="bg-white border-2 border-[#FDBA74] rounded-2xl overflow-hidden">
      {/* Header Strip */}
      <div className="bg-[#FFF7ED] border-b border-[#FED7AA] px-3.5 py-2.5 flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-[#EA580C] text-white flex items-center justify-center shrink-0">
          <Camera className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.photoTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#9A3412] mt-0.5 leading-snug">{t.photoSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        {/* Step 1: Exam Picker */}
        <div>
          <div className="text-xs font-extrabold uppercase tracking-wide text-[#EA580C] mb-2">
            {t.selectExam}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {EXAM_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handlePresetChange(p.id)}
                className={`p-3 rounded-xl border-2 border-b-4 text-left transition-all cursor-pointer active:translate-y-0.5 ${
                  selectedPresetId === p.id
                    ? 'bg-[#EA580C] border-[#9A3412] text-white'
                    : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#0F172A] hover:border-[#FB923C]'
                }`}
              >
                <div className="text-xs sm:text-sm font-extrabold leading-tight">{p.label}</div>
                <div
                  className={`text-[11px] font-medium mt-1 ${
                    selectedPresetId === p.id ? 'text-[#FFEDD5]' : 'text-[#64748B]'
                  }`}
                >
                  {p.photo.desc}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Step 2: Big Photo & Sign Boxes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Photo Card */}
          <div className="border-2 border-[#E2E8F0] rounded-2xl p-4 bg-[#F8FAFC] flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-[#EA580C]" /> Photo
              </span>
              <span className="text-[11px] font-bold text-[#64748B]">{preset.photo.desc}</span>
            </div>

            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="w-full py-3.5 px-4 rounded-xl bg-white hover:bg-[#FFF7ED] border-2 border-b-4 border-[#FB923C] text-xs sm:text-sm font-extrabold text-[#0F172A] cursor-pointer active:translate-y-0.5 transition-all"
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

            <label className="flex items-center gap-2.5 text-xs font-semibold text-[#334155] cursor-pointer select-none py-1">
              <input
                type="checkbox"
                checked={addDate}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAddDate(next);
                  if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, preset.photo, next, dateText);
                }}
                className="w-4 h-4 rounded"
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
                  className="flex-1 px-3 py-1.5 text-xs font-bold bg-white border-2 border-[#CBD5E1] rounded-lg"
                />
              </div>
            )}

            {photoResult && (
              <div className="pt-3 border-t-2 border-[#E2E8F0] flex flex-col items-center">
                <img
                  src={photoResult.previewUrl}
                  alt="Formatted Exam Photo"
                  className="h-36 w-auto border-2 border-[#CBD5E1] rounded-xl bg-white object-contain"
                />
                <div className="text-xs font-extrabold text-[#059669] mt-2">
                  ✓ {photoResult.width}×{photoResult.height}px • {photoResult.sizeKB} KB
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => downloadBlob(photoResult.previewUrl, `${selectedPresetId}-photo.jpg`)}
                  className="mt-2.5 w-full py-3 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] border-b-4 border-[#065F46] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:translate-y-0.5 transition-all"
                >
                  <Download className="w-4 h-4" /> {t.downloadPhoto}
                </button>
              </div>
            )}
          </div>

          {/* Signature Card */}
          <div className="border-2 border-[#E2E8F0] rounded-2xl p-4 bg-[#F8FAFC] flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                <PenTool className="w-4 h-4 text-[#EA580C]" /> Signature
              </span>
              <span className="text-[11px] font-bold text-[#64748B]">{preset.sign.desc}</span>
            </div>

            <button
              type="button"
              onClick={() => signInputRef.current?.click()}
              className="w-full py-3.5 px-4 rounded-xl bg-white hover:bg-[#FFF7ED] border-2 border-b-4 border-[#FB923C] text-xs sm:text-sm font-extrabold text-[#0F172A] cursor-pointer active:translate-y-0.5 transition-all"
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

            <label className="flex items-center gap-2.5 text-xs font-semibold text-[#334155] cursor-pointer select-none py-1">
              <input
                type="checkbox"
                checked={cleanSignBg}
                onChange={(e) => {
                  const next = e.target.checked;
                  setCleanSignBg(next);
                  if (signSrcCanvas) runSignProcess(signSrcCanvas, preset.sign, next);
                }}
                className="w-4 h-4 rounded"
              />
              <span>{t.cleanSignBg}</span>
            </label>

            {signResult && (
              <div className="pt-3 border-t-2 border-[#E2E8F0] flex flex-col items-center">
                <img
                  src={signResult.previewUrl}
                  alt="Formatted Signature"
                  className="h-28 w-full border-2 border-[#CBD5E1] rounded-xl bg-white object-contain p-1.5"
                />
                <div className="text-xs font-extrabold text-[#059669] mt-2">
                  ✓ {signResult.width}×{signResult.height}px • {signResult.sizeKB} KB
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => downloadBlob(signResult.previewUrl, `${selectedPresetId}-signature.jpg`)}
                  className="mt-2.5 w-full py-3 px-4 rounded-xl bg-[#059669] hover:bg-[#047857] border-b-4 border-[#065F46] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer active:translate-y-0.5 transition-all"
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
