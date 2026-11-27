import React, { useState, useRef, useEffect } from 'react';
import { Upload, Copy, Check, Lock, Send, AlertCircle, Camera, X } from 'lucide-react';
import { renderPdfToCanvases, loadImageFileToCanvas } from '../utils/pdfRenderer';
import { extractAadhaarFromCanvases } from '../utils/aadhaarQr';
import { extractAadhaarViaOcr } from '../utils/aadhaarOcr';

export default function AadhaarTool({ t, isExtension, sessionData, setSessionData, onInstallExt }) {
  const [mode, setMode] = useState('single'); // 'single' | 'dual'
  const [statusText, setStatusText] = useState('');
  const [ocrProgress, setOcrProgress] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [pendingFile, setPendingFile] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [fillStatus, setFillStatus] = useState('');

  // Dual front/back state
  const [frontFile, setFrontFile] = useState(null);
  const [backFile, setBackFile] = useState(null);

  // Live camera modal state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraTarget, setCameraTarget] = useState('single'); // 'single' | 'front' | 'back'
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const fileRef = useRef(null);
  const frontRef = useRef(null);
  const backRef = useRef(null);

  const data = sessionData.aadhaar;
  const coRole = sessionData.coRole || 'father';

  useEffect(() => {
    return () => stopCameraStream();
  }, []);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const openCamera = async (target) => {
    setCameraTarget(target);
    setError('');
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
      setError('Camera permission denied or no webcam found. Use file upload instead.');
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
      if (cameraTarget === 'single') {
        runPipeline([file]);
      } else if (cameraTarget === 'front') {
        setFrontFile(file);
      } else if (cameraTarget === 'back') {
        setBackFile(file);
      }
    }, 'image/jpeg', 0.92);
  };

  const filesToCanvases = async (files, pwd = '') => {
    const allCanvases = [];
    for (const file of files) {
      if (!file) continue;
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const res = await renderPdfToCanvases(file, pwd, 3.0, 2);
        if (res.needsPassword) {
          return { needsPassword: true, incorrect: res.incorrect, pending: file };
        }
        allCanvases.push(...res.canvases);
      } else {
        const c = await loadImageFileToCanvas(file, 2600);
        allCanvases.push(c);
      }
    }
    return { needsPassword: false, canvases: allCanvases };
  };

  const runPipeline = async (files, pwd = '') => {
    const validFiles = files.filter(Boolean);
    if (!validFiles.length) return;

    setLoading(true);
    setError('');
    setFillStatus('');
    setOcrProgress(0);
    setStatusText(t.aadhaarScanning);

    try {
      const loaded = await filesToCanvases(validFiles, pwd);
      if (loaded.needsPassword) {
        setPendingFile(loaded.pending);
        setNeedsPassword(true);
        setLoading(false);
        if (loaded.incorrect) {
          setError('Incorrect password. Format: FIRST4NAME + BIRTHYEAR (e.g. RAVI1995)');
        }
        return;
      }

      setNeedsPassword(false);
      setPendingFile(null);

      // Layer 1: Try Fast Hardware BarcodeDetector + Multi-Angle QR
      let extracted = await extractAadhaarFromCanvases(loaded.canvases);

      // Layer 2: Automatic Xerox / Camera Photo OCR Fallback
      if (!extracted) {
        setStatusText(t.aadhaarOcrRunning);
        extracted = await extractAadhaarViaOcr(loaded.canvases, (pct) => setOcrProgress(pct));
      }

      const hasUsefulData =
        extracted &&
        (extracted.name || extracted.dob || extracted.fullAddress || extracted.aadhaarNumber || extracted.pincode);

      if (!hasUsefulData) {
        setError(t.aadhaarNotFound);
        // Provide blank editable template so operator is never blocked
        setSessionData((prev) => ({
          ...prev,
          aadhaar: {
            format: 'Manual Entry',
            sourceType: 'manual',
            name: '',
            dob: '',
            gender: '',
            careOf: '',
            pincode: '',
            district: '',
            state: '',
            fullAddress: '',
          },
        }));
      } else {
        setSessionData((prev) => ({
          ...prev,
          aadhaar: extracted,
          coRole: extracted.careOfRaw?.toUpperCase().startsWith('W/O') ? 'husband' : 'father',
        }));
      }
    } catch (err) {
      setError(err.message || 'Could not process document.');
    } finally {
      setLoading(false);
      setStatusText('');
      setOcrProgress(0);
    }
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

  const handleAutofillTab = () => {
    if (!isExtension) {
      onInstallExt();
      return;
    }
    const payload = {
      ...data,
      fatherName: coRole === 'father' ? data.careOf : '',
      husbandName: coRole === 'husband' ? data.careOf : '',
    };
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs[0]?.id) return;
      chrome.tabs.sendMessage(tabs[0].id, { type: 'FORMMITRA_FILL', payload }, (resp) => {
        if (chrome.runtime.lastError || !resp?.ok) {
          setFillStatus('Open a form webpage first, refresh it once, then click Fill.');
        } else {
          setFillStatus(`${t.fillDone} (${resp.filledCount} fields)`);
        }
      });
    });
  };

  return (
    <div className="bg-white border border-[#CBD5E1] rounded-xl p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#0F172A]">{t.aadhaarTitle}</h2>
          <p className="text-xs sm:text-sm text-[#475569] mt-1">{t.aadhaarSub}</p>
        </div>
      </div>

      {/* Mode Switcher: Single File/PDF vs Separate Front+Back Camera Photos */}
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setMode('single')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
            mode === 'single'
              ? 'bg-[#0F172A] text-white border-[#0F172A]'
              : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1]'
          }`}
        >
          {t.aadhaarModeSingle}
        </button>
        <button
          type="button"
          onClick={() => setMode('dual')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
            mode === 'dual'
              ? 'bg-[#0F172A] text-white border-[#0F172A]'
              : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1]'
          }`}
        >
          {t.aadhaarModeDual}
        </button>
        <button
          type="button"
          onClick={() => openCamera(mode === 'single' ? 'single' : 'front')}
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE] text-xs font-semibold cursor-pointer"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>{t.aadhaarCameraBtn}</span>
        </button>
      </div>

      {/* Single Upload Mode */}
      {mode === 'single' ? (
        <div
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) runPipeline([f]);
          }}
          className="mt-3 border-2 border-dashed border-[#94A3B8] hover:border-[#1D4ED8] bg-[#F8FAFC] hover:bg-[#EFF6FF] rounded-xl p-5 text-center cursor-pointer transition-colors"
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) runPipeline([f]);
              e.target.value = '';
            }}
          />
          <Upload className="w-7 h-7 text-[#1D4ED8] mx-auto mb-2" />
          <p className="text-sm font-semibold text-[#0F172A]">
            {loading ? statusText : t.aadhaarDrop}
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            {loading && ocrProgress > 0 ? `${ocrProgress}%` : 'QR, Photo, Scan, Xerox, or e-Aadhaar PDF'}
          </p>
        </div>
      ) : (
        /* Dual Front + Back Mode */
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F172A]">Front Side</span>
                <button
                  type="button"
                  onClick={() => openCamera('front')}
                  className="text-[11px] font-semibold text-[#1D4ED8] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Camera className="w-3 h-3" /> Camera
                </button>
              </div>
              <button
                type="button"
                onClick={() => frontRef.current?.click()}
                className="py-2 px-3 rounded-lg bg-white border border-[#CBD5E1] text-xs font-semibold text-[#0F172A] truncate cursor-pointer"
              >
                {frontFile ? frontFile.name : t.aadhaarFrontBtn}
              </button>
              <input
                ref={frontRef}
                type="file"
                accept="image/*,.pdf"
                className="hidden"
                onChange={(e) => setFrontFile(e.target.files?.[0] || null)}
              />
            </div>

            <div className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F172A]">Back Side</span>
                <button
                  type="button"
                  onClick={() => openCamera('back')}
                  className="text-[11px] font-semibold text-[#1D4ED8] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Camera className="w-3 h-3" /> Camera
                </button>
              </div>
              <button
                type="button"
                onClick={() => backRef.current?.click()}
                className="py-2 px-3 rounded-lg bg-white border border-[#CBD5E1] text-xs font-semibold text-[#0F172A] truncate cursor-pointer"
              >
                {backFile ? backFile.name : t.aadhaarBackBtn}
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
            disabled={(!frontFile && !backFile) || loading}
            onClick={() => runPipeline([frontFile, backFile])}
            className="w-full py-2.5 px-4 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#CBD5E1] text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            {loading ? `${statusText} ${ocrProgress > 0 ? ocrProgress + '%' : ''}` : t.aadhaarRunDual}
          </button>
        </div>
      )}

      {/* Password Prompt */}
      {needsPassword && (
        <div className="mt-4 p-3.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg">
          <div className="flex items-start gap-2 text-xs text-[#92400E] font-medium">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t.aadhaarPassPrompt}</span>
          </div>
          <div className="mt-2.5 flex gap-2">
            <input
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="e.g. RAVI1995"
              className="flex-1 px-3 py-1.5 text-sm bg-white border border-[#D97706] rounded-lg focus:outline-none uppercase"
            />
            <button
              type="button"
              onClick={() => runPipeline([pendingFile], password.trim())}
              className="px-4 py-1.5 bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              {t.aadhaarUnlock}
            </button>
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="mt-3 p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg flex items-start gap-2 text-xs text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Editable Extracted Data */}
      {data && (
        <div className="mt-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${
                data.sourceType === 'qr'
                  ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                  : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
              }`}
            >
              ✓ {data.format}
            </span>
            {(data.aadhaarNumber || data.aadhaarLast4) && (
              <span className="text-xs font-mono text-[#475569]">
                {data.aadhaarNumber || `XXXX-XXXX-${data.aadhaarLast4}`}
              </span>
            )}
          </div>

          <p className="text-[11px] text-[#64748B]">{t.aadhaarEditableHint}</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <EditableField label="Full Name" value={data.name} onChange={(v) => updateField('name', v)} onCopy={() => handleCopy('name', data.name)} copied={copiedKey === 'name'} t={t} />
            <EditableField label="Date of Birth" value={data.dob} onChange={(v) => updateField('dob', v)} onCopy={() => handleCopy('dob', data.dob)} copied={copiedKey === 'dob'} t={t} />
            <EditableField label="Gender" value={data.gender} onChange={(v) => updateField('gender', v)} onCopy={() => handleCopy('gender', data.gender)} copied={copiedKey === 'gender'} t={t} />
            <EditableField label="Pincode" value={data.pincode} onChange={(v) => updateField('pincode', v)} onCopy={() => handleCopy('pincode', data.pincode)} copied={copiedKey === 'pincode'} t={t} />
          </div>

          {/* C/O Guardrail */}
          <div className="p-3 bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg space-y-2">
            <div className="text-xs font-semibold text-[#1E40AF]">
              {t.aadhaarCoPrompt}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={data.careOf || ''}
                onChange={(e) => updateField('careOf', e.target.value)}
                placeholder="Father / Husband Name"
                className="flex-1 px-2.5 py-1.5 text-sm font-semibold bg-white border border-[#93C5FD] rounded-md text-[#0F172A]"
              />
              <button
                type="button"
                onClick={() => handleCopy('careOf', data.careOf)}
                className="px-2.5 py-1.5 rounded-md bg-white border border-[#CBD5E1] text-xs font-semibold cursor-pointer"
              >
                {copiedKey === 'careOf' ? t.copied : t.copy}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSessionData((p) => ({ ...p, coRole: 'father' }))}
                className={`px-3 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                  coRole === 'father'
                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                    : 'bg-white text-[#1E293B] border-[#CBD5E1]'
                }`}
              >
                {t.useAsFather}
              </button>
              <button
                type="button"
                onClick={() => setSessionData((p) => ({ ...p, coRole: 'husband' }))}
                className={`px-3 py-1 rounded-md text-xs font-semibold border cursor-pointer ${
                  coRole === 'husband'
                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                    : 'bg-white text-[#1E293B] border-[#CBD5E1]'
                }`}
              >
                {t.useAsHusband}
              </button>
            </div>
          </div>

          <EditableField label="Full Address" value={data.fullAddress} onChange={(v) => updateField('fullAddress', v)} onCopy={() => handleCopy('address', data.fullAddress)} copied={copiedKey === 'address'} t={t} />

          <div className="grid grid-cols-2 gap-2.5">
            <EditableField label="District" value={data.district} onChange={(v) => updateField('district', v)} onCopy={() => handleCopy('dist', data.district)} copied={copiedKey === 'dist'} t={t} />
            <EditableField label="State" value={data.state} onChange={(v) => updateField('state', v)} onCopy={() => handleCopy('state', data.state)} copied={copiedKey === 'state'} t={t} />
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={handleAutofillTab}
              className="w-full py-2.5 px-4 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Send className="w-4 h-4" />
              <span>{t.fillActiveTab}</span>
            </button>
            {fillStatus && (
              <p className="text-xs text-center text-[#047857] font-medium mt-1.5">{fillStatus}</p>
            )}
            {!isExtension && (
              <p className="text-[11px] text-center text-[#64748B] mt-1.5">{t.fillNoExt}</p>
            )}
          </div>
        </div>
      )}

      {/* Live Camera Snap Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#0F172A]">Point Camera at Aadhaar Card</span>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setCameraOpen(false);
                }}
                className="p-1 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <video ref={videoRef} autoPlay playsInline className="w-full rounded-lg bg-black max-h-80 object-cover" />
            <button
              type="button"
              onClick={snapCameraPhoto}
              className="w-full py-2.5 px-4 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold cursor-pointer"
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
    <div className="flex items-center justify-between gap-2 py-2 px-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
      <div className="min-w-0 flex-1">
        <label className="block text-[11px] font-medium text-[#64748B]">{label}</label>
        <input
          type="text"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="—"
          className="w-full bg-transparent text-sm font-semibold text-[#0F172A] focus:outline-none focus:bg-white focus:ring-1 focus:ring-[#1D4ED8] rounded px-1 -ml-1"
        />
      </div>
      {value && (
        <button
          type="button"
          onClick={onCopy}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white border border-[#CBD5E1] hover:border-[#1D4ED8] text-xs font-semibold text-[#1E293B] cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#047857]" />
              <span className="text-[#047857]">{t.copied}</span>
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
