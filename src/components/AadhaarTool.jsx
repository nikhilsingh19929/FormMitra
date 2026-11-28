import React, { useState, useRef, useEffect } from 'react';
import { Upload, Copy, Check, Zap, Camera, X } from 'lucide-react';
import { fillActiveChromeTab } from '../utils/tabAutofill';
import { AadhaarCandyIcon } from './AppIcons';

export default function AadhaarTool({
  t,
  isExtension,
  sessionData,
  setSessionData,
  onRunFiles,
  isBusy,
  onInstallExt,
}) {
  const [mode, setMode] = useState('single');
  const [autoFillOnScan, setAutoFillOnScan] = useState(true);
  const [copiedKey, setCopiedKey] = useState('');

  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraTarget, setCameraTarget] = useState('single');
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const fileRef = useRef(null);
  const frontRef = useRef(null);
  const backRef = useRef(null);

  const data = sessionData.aadhaar;
  const coRole = sessionData.coRole || 'father';
  const fillStatus = sessionData.fillStatus || '';

  useEffect(() => () => stopCameraStream(), []);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const openCamera = async (target) => {
    setCameraTarget(target);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 60);
    } catch {
      alert('Camera blocked or not available. Use file upload instead.');
    }
  };

  const snapCameraPhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCameraStream();
    setCameraOpen(false);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `camera-${cameraTarget}.jpg`, { type: 'image/jpeg' });
      if (cameraTarget === 'single') onRunFiles([file], '', autoFillOnScan);
      else if (cameraTarget === 'front') setFrontFile(file);
      else if (cameraTarget === 'back') setBackFile(file);
    }, 'image/jpeg', 0.92);
  };

  const triggerFill = async (docData, role) => {
    if (!isExtension) {
      onInstallExt();
      return;
    }
    const payload = {
      ...docData,
      fatherName: role === 'father' ? docData.careOf : '',
      husbandName: role === 'husband' ? docData.careOf : '',
    };
    const resp = await fillActiveChromeTab(payload);
    let msg = '';
    if (resp.ok) msg = `${t.fillDone} (${resp.filledCount} fields)`;
    else if (resp.reason === 'invalid_tab') msg = 'Switch to a form website tab first.';
    else msg = 'No matching input boxes found on this page — use Copy buttons below.';
    setSessionData((prev) => ({ ...prev, fillStatus: msg }));
  };

  const updateField = (key, value) => {
    setSessionData((prev) => ({
      ...prev,
      aadhaar: { ...prev.aadhaar, [key]: value },
    }));
  };

  const handleCopy = (key, val) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1500);
  };

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      {/* Header Strip */}
      <div className="bg-gradient-to-r from-[#E0F2FE]/80 to-[#EFF6FF] border-b border-[#BAE6FD]/60 px-4 py-3 flex items-center gap-3">
        <AadhaarCandyIcon className="w-10 h-10 shrink-0 drop-shadow-xs" />
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.aadhaarTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#0369A1] mt-0.5 leading-snug">{t.aadhaarSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        {/* Upload Mode Switchers */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setMode('single')}
            className={`py-2 px-2 rounded-2xl text-[11px] sm:text-xs font-bold cursor-pointer transition-all active:scale-95 truncate ${
              mode === 'single'
                ? 'bg-[#0284C7] text-white shadow-[0_4px_12px_rgba(2,132,199,0.3)]'
                : 'bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]'
            }`}
          >
            {t.aadhaarModeSingle}
          </button>
          <button
            type="button"
            onClick={() => setMode('dual')}
            className={`py-2 px-2 rounded-2xl text-[11px] sm:text-xs font-bold cursor-pointer transition-all active:scale-95 truncate ${
              mode === 'dual'
                ? 'bg-[#0284C7] text-white shadow-[0_4px_12px_rgba(2,132,199,0.3)]'
                : 'bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]'
            }`}
          >
            {t.aadhaarModeDual}
          </button>
          <button
            type="button"
            onClick={() => openCamera(mode === 'single' ? 'single' : 'front')}
            className="py-2 px-2 rounded-2xl bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all truncate"
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Camera</span>
          </button>
        </div>

        {/* Auto-Fill Toggle (Extension Only) */}
        {isExtension && (
          <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] cursor-pointer select-none">
            <span className="text-xs font-bold text-[#166534] inline-flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#16A34A] fill-[#16A34A]" />
              {t.autoFillToggle}
            </span>
            <input
              type="checkbox"
              checked={autoFillOnScan}
              onChange={(e) => setAutoFillOnScan(e.target.checked)}
              className="w-4 h-4 accent-[#16A34A] rounded cursor-pointer"
            />
          </label>
        )}

        {/* Dropzone */}
        {mode === 'single' ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) onRunFiles([f], '', autoFillOnScan);
            }}
            className="w-full border-2 border-dashed border-[#7DD3FC] hover:border-[#0284C7] bg-[#F8FAFC] hover:bg-[#F0F9FF] disabled:opacity-60 rounded-2xl p-4 text-center cursor-pointer transition-all active:scale-[0.99]"
          >
            <input
              ref={fileRef}
              type="file"
              accept="image/*,.pdf"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onRunFiles([f], '', autoFillOnScan);
                e.target.value = '';
              }}
            />
            <div className="w-10 h-10 rounded-2xl bg-[#E0F2FE] text-[#0284C7] flex items-center justify-center mx-auto mb-1.5">
              <Upload className="w-5 h-5" />
            </div>
            <p className="text-xs sm:text-sm font-bold text-[#0F172A]">{t.aadhaarDrop}</p>
            <p className="text-[11px] font-medium text-[#64748B] mt-0.5">
              QR • PDF • Phone Photo • B&W Xerox
            </p>
          </button>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#0F172A]">Front Side</span>
                  <button
                    type="button"
                    onClick={() => openCamera('front')}
                    className="text-xs font-bold text-[#0284C7] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" /> Camera
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => frontRef.current?.click()}
                  className="py-2.5 px-3 rounded-xl bg-white border border-[#CBD5E1] text-xs font-bold text-[#0F172A] truncate cursor-pointer shadow-2xs"
                >
                  {frontFile ? `✓ ${frontFile.name}` : t.aadhaarFrontBtn}
                </button>
                <input
                  ref={frontRef}
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => setFrontFile(e.target.files?.[0] || null)}
                />
              </div>

              <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#0F172A]">Back Side</span>
                  <button
                    type="button"
                    onClick={() => openCamera('back')}
                    className="text-xs font-bold text-[#0284C7] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" /> Camera
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => backRef.current?.click()}
                  className="py-2.5 px-3 rounded-xl bg-white border border-[#CBD5E1] text-xs font-bold text-[#0F172A] truncate cursor-pointer shadow-2xs"
                >
                  {backFile ? `✓ ${backFile.name}` : t.aadhaarBackBtn}
                </button>
                <input
                  ref={backRef}
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => setBackFile(e.target.files?.[0] || null)}
                />
              </div>
            </div>

            <button
              type="button"
              disabled={(!frontFile && !backFile) || isBusy}
              onClick={() => onRunFiles([frontFile, backFile], '', autoFillOnScan)}
              className="w-full py-3 px-4 rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] disabled:bg-[#CBD5E1] text-white text-sm font-extrabold cursor-pointer active:scale-[0.98] transition-all shadow-[0_6px_16px_rgba(2,132,199,0.28)]"
            >
              {t.aadhaarRunDual}
            </button>
          </div>
        )}

        {/* Top-Pinned Fill Button + Review Fields */}
        {data && (
          <div className="pt-3 border-t border-black/[0.06] space-y-3">
            <div>
              <button
                type="button"
                onClick={() => triggerFill(data, coRole)}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] hover:from-[#059669] hover:to-[#047857] text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all shadow-[0_8px_20px_-4px_rgba(16,185,129,0.45)]"
              >
                <Zap className="w-4 h-4 fill-white" />
                <span>{t.fillActiveTab}</span>
              </button>
              {fillStatus && (
                <p className="text-xs text-center text-[#059669] font-extrabold mt-1.5">{fillStatus}</p>
              )}
              {!isExtension && (
                <p className="text-[11px] text-center text-[#64748B] font-medium mt-1.5">{t.fillNoExt}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#059669]">
                {t.step3Review}
              </div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#ECFDF5] text-[#047857]">
                ✓ {data.format}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <EditableField label="Full Name" value={data.name} onChange={(v) => updateField('name', v)} onCopy={() => handleCopy('name', data.name)} copied={copiedKey === 'name'} t={t} />
              <EditableField label="Date of Birth" value={data.dob} onChange={(v) => updateField('dob', v)} onCopy={() => handleCopy('dob', data.dob)} copied={copiedKey === 'dob'} t={t} />
              <EditableField label="Gender" value={data.gender} onChange={(v) => updateField('gender', v)} onCopy={() => handleCopy('gender', data.gender)} copied={copiedKey === 'gender'} t={t} />
              <EditableField label="Pincode" value={data.pincode} onChange={(v) => updateField('pincode', v)} onCopy={() => handleCopy('pincode', data.pincode)} copied={copiedKey === 'pincode'} t={t} />
            </div>

            <div className="p-3 bg-[#F0F9FF] border border-[#BAE6FD] rounded-2xl space-y-2">
              <div className="text-xs font-extrabold text-[#0369A1]">{t.aadhaarCoPrompt}</div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={data.careOf || ''}
                  onChange={(e) => updateField('careOf', e.target.value)}
                  placeholder="Father / Husband Name"
                  className="flex-1 px-3 py-1.5 text-sm font-bold bg-white border border-[#7DD3FC] rounded-xl text-[#0F172A]"
                />
                <button
                  type="button"
                  onClick={() => handleCopy('careOf', data.careOf)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-[#CBD5E1] text-xs font-bold cursor-pointer"
                >
                  {copiedKey === 'careOf' ? t.copied : t.copy}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSessionData((p) => ({ ...p, coRole: 'father' }))}
                  className={`py-1.5 px-3 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                    coRole === 'father' ? 'bg-[#0284C7] text-white' : 'bg-white text-[#1E293B] border border-[#CBD5E1]'
                  }`}
                >
                  {t.useAsFather}
                </button>
                <button
                  type="button"
                  onClick={() => setSessionData((p) => ({ ...p, coRole: 'husband' }))}
                  className={`py-1.5 px-3 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                    coRole === 'husband' ? 'bg-[#0284C7] text-white' : 'bg-white text-[#1E293B] border border-[#CBD5E1]'
                  }`}
                >
                  {t.useAsHusband}
                </button>
              </div>
            </div>

            <EditableField label="Full Address" value={data.fullAddress} onChange={(v) => updateField('fullAddress', v)} onCopy={() => handleCopy('address', data.fullAddress)} copied={copiedKey === 'address'} t={t} />

            <div className="grid grid-cols-2 gap-2">
              <EditableField label="District" value={data.district} onChange={(v) => updateField('district', v)} onCopy={() => handleCopy('dist', data.district)} copied={copiedKey === 'dist'} t={t} />
              <EditableField label="State" value={data.state} onChange={(v) => updateField('state', v)} onCopy={() => handleCopy('state', data.state)} copied={copiedKey === 'state'} t={t} />
            </div>
          </div>
        )}
      </div>

      {/* Camera Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#0F172A]">Point Camera at Aadhaar</span>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setCameraOpen(false);
                }}
                className="p-1.5 rounded-full bg-[#F1F5F9] text-[#0F172A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <video ref={videoRef} autoPlay playsInline className="w-full rounded-2xl bg-black max-h-80 object-cover" />
            <button
              type="button"
              onClick={snapCameraPhoto}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#0284C7] text-white text-sm font-extrabold cursor-pointer"
            >
              Capture & Read Now
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function EditableField({ label, value, onChange, onCopy, copied, t }) {
  return (
    <div className="flex items-center justify-between gap-2 py-2 px-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl">
      <div className="min-w-0 flex-1">
        <label className="block text-[10px] font-bold text-[#64748B] uppercase tracking-wide">{label}</label>
        <input
          type="text"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="—"
          className="w-full bg-transparent text-sm font-bold text-[#0F172A] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#38BDF8] rounded px-1 -ml-1"
        />
      </div>
      {value && (
        <button
          type="button"
          onClick={onCopy}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD5E1] hover:border-[#0284C7] text-xs font-bold text-[#1E293B] cursor-pointer active:scale-95 transition-all shadow-2xs"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#10B981]" />
              <span className="text-[#059669]">{t.copied}</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-[#64748B]" />
              <span>{t.copy}</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
