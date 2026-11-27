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
    <div className="bg-white border border-[#CBD5E1] rounded-xl p-4 sm:p-5">
      <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">{t.photoTitle}</h2>
      <p className="text-xs sm:text-sm text-[#475569] mt-1">{t.photoSub}</p>

      {/* Preset Selector */}
      <div className="mt-4">
        <div className="text-xs font-semibold text-[#334155] mb-2">{t.selectExam}</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {EXAM_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handlePresetChange(p.id)}
              className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                selectedPresetId === p.id
                  ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1E40AF]'
                  : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#334155] hover:border-[#94A3B8]'
              }`}
            >
              <div className="text-xs font-bold leading-tight">{p.label}</div>
              <div className="text-[10px] text-[#64748B] mt-1">{p.photo.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Photo & Signature Upload Boxes */}
      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Photo Box */}
        <div className="border border-[#E2E8F0] rounded-xl p-3.5 bg-[#F8FAFC] flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5">
              <Camera className="w-4 h-4 text-[#1D4ED8]" /> Photo
            </span>
            <span className="text-[11px] text-[#64748B]">{preset.photo.desc}</span>
          </div>

          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="w-full py-2 px-3 rounded-lg bg-white border border-[#CBD5E1] hover:border-[#1D4ED8] text-xs font-semibold text-[#0F172A] cursor-pointer"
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

          {/* Date Stamp Checkbox */}
          <label className="mt-2.5 flex items-center gap-2 text-xs text-[#334155] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={addDate}
              onChange={(e) => {
                const next = e.target.checked;
                setAddDate(next);
                if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, preset.photo, next, dateText);
              }}
              className="rounded border-[#CBD5E1]"
            />
            <span>{t.addDateStamp}</span>
          </label>

          {addDate && (
            <div className="mt-2 flex items-center gap-2">
              <span className="text-[11px] text-[#64748B]">{t.photoDateLabel}</span>
              <input
                type="text"
                value={dateText}
                onChange={(e) => {
                  const val = e.target.value;
                  setDateText(val);
                  if (photoSrcCanvas) runPhotoProcess(photoSrcCanvas, preset.photo, true, val);
                }}
                className="w-28 px-2 py-1 text-xs bg-white border border-[#CBD5E1] rounded"
              />
            </div>
          )}

          {photoResult && (
            <div className="mt-3 pt-3 border-t border-[#E2E8F0] flex flex-col items-center">
              <img
                src={photoResult.previewUrl}
                alt="Formatted Exam Photo"
                className="h-32 w-auto border border-[#CBD5E1] rounded bg-white object-contain"
              />
              <div className="text-[11px] font-semibold text-[#047857] mt-1.5">
                {photoResult.width}×{photoResult.height}px • {photoResult.sizeKB} KB
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => downloadBlob(photoResult.previewUrl, `${selectedPresetId}-photo.jpg`)}
                className="mt-2 w-full py-2 px-3 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> {t.downloadPhoto}
              </button>
            </div>
          )}
        </div>

        {/* Signature Box */}
        <div className="border border-[#E2E8F0] rounded-xl p-3.5 bg-[#F8FAFC] flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5">
              <PenTool className="w-4 h-4 text-[#1D4ED8]" /> Signature
            </span>
            <span className="text-[11px] text-[#64748B]">{preset.sign.desc}</span>
          </div>

          <button
            type="button"
            onClick={() => signInputRef.current?.click()}
            className="w-full py-2 px-3 rounded-lg bg-white border border-[#CBD5E1] hover:border-[#1D4ED8] text-xs font-semibold text-[#0F172A] cursor-pointer"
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

          <label className="mt-2.5 flex items-center gap-2 text-xs text-[#334155] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={cleanSignBg}
              onChange={(e) => {
                const next = e.target.checked;
                setCleanSignBg(next);
                if (signSrcCanvas) runSignProcess(signSrcCanvas, preset.sign, next);
              }}
              className="rounded border-[#CBD5E1]"
            />
            <span>{t.cleanSignBg}</span>
          </label>

          {signResult && (
            <div className="mt-3 pt-3 border-t border-[#E2E8F0] flex flex-col items-center">
              <img
                src={signResult.previewUrl}
                alt="Formatted Signature"
                className="h-24 w-full border border-[#CBD5E1] rounded bg-white object-contain p-1"
              />
              <div className="text-[11px] font-semibold text-[#047857] mt-1.5">
                {signResult.width}×{signResult.height}px • {signResult.sizeKB} KB
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => downloadBlob(signResult.previewUrl, `${selectedPresetId}-signature.jpg`)}
                className="mt-2 w-full py-2 px-3 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> {t.downloadSign}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
