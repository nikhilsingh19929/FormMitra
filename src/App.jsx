import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Zap, ArrowLeft, Home, Lock, AlertCircle, Loader2, X } from 'lucide-react';
import { STRINGS } from './i18n/strings';
import HeaderBar from './components/HeaderBar';
import HomeHub from './components/HomeHub';
import AadhaarTool from './components/AadhaarTool';
import PhotoSignTool from './components/PhotoSignTool';
import PvcPrintTool from './components/PvcPrintTool';
import PdfShrinkTool from './components/PdfShrinkTool';
import ProModal from './components/ProModal';
import { ChromeLogoIcon, WhatsAppIcon } from './components/AppIcons';
import { smartDetectAndProcess } from './utils/autoDetect';
import { renderPdfToCanvases, loadImageFileToCanvas } from './utils/pdfRenderer';
import { extractAadhaarFromCanvases } from './utils/aadhaarQr';
import { extractAadhaarViaOcr } from './utils/aadhaarOcr';
import { fillActiveChromeTab } from './utils/tabAutofill';

export default function App() {
  const [lang, setLang] = useState('en');
  const [activeTool, setActiveTool] = useState(null);
  const [resetKey, setResetKey] = useState(0);
  const [sessionData, setSessionData] = useState({ aadhaar: null, coRole: 'father', fillStatus: '' });
  const [sharedMedia, setSharedMedia] = useState({ canvases: null, files: null, detected: null });
  const [proOpen, setProOpen] = useState(false);
  const [extNotice, setExtNotice] = useState(false);

  // Persistent top-level background job state (survives clicks / tool switches!)
  const [job, setJob] = useState({ active: false, stage: '', progress: 0, error: '' });
  const [pwdPrompt, setPwdPrompt] = useState(null); // { files, mode: 'smart' | 'aadhaar', incorrect }
  const [pwdInput, setPwdInput] = useState('');
  const jobIdRef = useRef(0);

  // Global Home Camera Modal
  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const isExtension =
    typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);

  const t = STRINGS[lang] || STRINGS.en;

  useEffect(() => {
    if (isExtension) return;
    const handlePopState = (e) => {
      setActiveTool(e.state?.tool || null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isExtension]);

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const openHomeCamera = async () => {
    setJob((j) => ({ ...j, error: '' }));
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
      setJob((j) => ({ ...j, error: 'Camera blocked or not available. Use Upload File instead.' }));
    }
  };

  const snapHomeCamera = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCamera();
    setCameraOpen(false);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `snap-${Date.now()}.jpg`, { type: 'image/jpeg' });
      runSmartUpload([file]);
    }, 'image/jpeg', 0.92);
  };

  const openTool = useCallback(
    (toolId) => {
      setActiveTool(toolId);
      if (!isExtension && window.history?.pushState) {
        window.history.pushState({ tool: toolId }, '', `#${toolId}`);
      }
    },
    [isExtension]
  );

  const goBackHome = useCallback(() => {
    setActiveTool(null);
    if (!isExtension && window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [isExtension]);

  const handleClearAll = () => {
    jobIdRef.current += 1; // cancel any pending async UI update
    setJob({ active: false, stage: '', progress: 0, error: '' });
    setPwdPrompt(null);
    setPwdInput('');
    setSessionData({ aadhaar: null, coRole: 'father', fillStatus: '' });
    setSharedMedia({ canvases: null, files: null, detected: null });
    setActiveTool(null);
    setResetKey((k) => k + 1);
  };

  const cancelCurrentJob = () => {
    jobIdRef.current += 1;
    setJob({ active: false, stage: '', progress: 0, error: '' });
  };

  const tryExtensionAutoFill = async (docData, role) => {
    if (!isExtension) return '';
    const payload = {
      ...docData,
      fatherName: role === 'father' ? docData.careOf : '',
      husbandName: role === 'husband' ? docData.careOf : '',
    };
    const resp = await fillActiveChromeTab(payload);
    if (resp.ok) return `${t.fillDone} (${resp.filledCount} fields)`;
    if (resp.reason === 'invalid_tab') return 'Switch to a form website tab first.';
    return 'No matching input boxes found on this page — use Copy buttons below.';
  };

  /**
   * Top-level persistent Smart Auto-Detect runner (survives clicks & screen switches)
   */
  const runSmartUpload = async (fileList, password = '') => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;

    const myJobId = ++jobIdRef.current;
    setPwdPrompt(null);
    setJob({ active: true, stage: t.stageLoading, progress: 0, error: '' });

    try {
      const res = await smartDetectAndProcess(files, {
        password,
        onStage: (st) => {
          if (jobIdRef.current !== myJobId) return;
          const label = st === 'qr' ? t.stageQr : st === 'ocr' ? t.stageOcr : t.stageLoading;
          setJob((j) => ({ ...j, stage: label, progress: st === 'ocr' ? 10 : 0 }));
        },
        onProgress: (pct) => {
          if (jobIdRef.current !== myJobId) return;
          setJob((j) => ({ ...j, progress: pct }));
        },
      });

      if (jobIdRef.current !== myJobId) return;

      if (res.needsPassword) {
        setJob({ active: false, stage: '', progress: 0, error: res.incorrect ? 'Wrong PDF password.' : '' });
        setPwdPrompt({ files: res.pendingFiles, mode: 'smart', incorrect: res.incorrect });
        return;
      }

      setSharedMedia({
        canvases: res.canvases,
        files: res.files,
        detected: { type: res.detectedType, reason: res.reason, photoSubType: res.photoSubType },
      });

      if (res.detectedType === 'aadhaar' && res.aadhaarData) {
        const role = res.aadhaarData.careOfRaw?.toUpperCase().startsWith('W/O') ? 'husband' : 'father';
        const statusMsg = await tryExtensionAutoFill(res.aadhaarData, role);
        if (jobIdRef.current !== myJobId) return;
        setSessionData({ aadhaar: res.aadhaarData, coRole: role, fillStatus: statusMsg });
      }

      setJob({ active: false, stage: '', progress: 0, error: '' });
      openTool(res.detectedType);
    } catch (err) {
      if (jobIdRef.current !== myJobId) return;
      setJob({ active: false, stage: '', progress: 0, error: err.message || 'Could not process file.' });
    }
  };

  /**
   * Top-level persistent Aadhaar-only runner (used when manually inside AadhaarTool)
   */
  const runAadhaarFiles = async (fileList, password = '', shouldAutoFill = true) => {
    const validFiles = Array.from(fileList || []).filter(Boolean);
    if (!validFiles.length) return;

    const myJobId = ++jobIdRef.current;
    setPwdPrompt(null);
    setJob({ active: true, stage: t.aadhaarScanning, progress: 0, error: '' });

    try {
      const loadedCanvases = [];
      for (const file of validFiles) {
        if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          const r = await renderPdfToCanvases(file, password, 3.0, 2);
          if (r.needsPassword) {
            if (jobIdRef.current !== myJobId) return;
            setJob({ active: false, stage: '', progress: 0, error: r.incorrect ? 'Wrong PDF password.' : '' });
            setPwdPrompt({ files: validFiles, mode: 'aadhaar', incorrect: r.incorrect });
            return;
          }
          loadedCanvases.push(...r.canvases);
        } else {
          loadedCanvases.push(await loadImageFileToCanvas(file, 2600));
        }
      }

      if (jobIdRef.current !== myJobId) return;

      let extracted = await extractAadhaarFromCanvases(loadedCanvases);
      if (!extracted) {
        if (jobIdRef.current !== myJobId) return;
        setJob((j) => ({ ...j, stage: t.aadhaarOcrRunning, progress: 5 }));
        extracted = await extractAadhaarViaOcr(loadedCanvases, (pct) => {
          if (jobIdRef.current === myJobId) setJob((j) => ({ ...j, progress: pct }));
        });
      }

      if (jobIdRef.current !== myJobId) return;

      setSharedMedia((prev) => ({
        ...prev,
        canvases: loadedCanvases,
        files: validFiles,
      }));

      const hasData =
        extracted &&
        (extracted.name || extracted.dob || extracted.fullAddress || extracted.aadhaarNumber || extracted.pincode);

      if (!hasData) {
        setJob({ active: false, stage: '', progress: 0, error: t.aadhaarNotFound });
        setSessionData({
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
          coRole: 'father',
          fillStatus: '',
        });
      } else {
        const role = extracted.careOfRaw?.toUpperCase().startsWith('W/O') ? 'husband' : 'father';
        let statusMsg = '';
        if (isExtension && shouldAutoFill) {
          statusMsg = await tryExtensionAutoFill(extracted, role);
        }
        if (jobIdRef.current !== myJobId) return;
        setSessionData({ aadhaar: extracted, coRole: role, fillStatus: statusMsg });
        setJob({ active: false, stage: '', progress: 0, error: '' });
      }
    } catch (err) {
      if (jobIdRef.current !== myJobId) return;
      setJob({ active: false, stage: '', progress: 0, error: err.message || 'Could not process document.' });
    }
  };

  const shareOnWhatsApp = () => {
    const url = window.location.href.split('#')[0];
    const text = `Free Exam Form & Cyber Cafe Tools (Aadhaar Reader, SSC Photo/Sign Resizer, PVC Print Sheet, PDF Shrinker) — 100% Free & Safe: ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className={`min-h-screen flex flex-col bg-gradient-to-b from-[#F4F7FB] to-[#EBF0F7] ${
        !isExtension && activeTool ? 'pb-18 sm:pb-6' : 'pb-4'
      }`}
    >
      <HeaderBar
        lang={lang}
        setLang={setLang}
        t={t}
        onClearAll={handleClearAll}
        activeTool={activeTool}
        onBack={goBackHome}
      />

      <main className="flex-1 max-w-3xl w-full mx-auto px-3 sm:px-5 py-3 space-y-3">
        {/* Persistent Live Background Job Card (NEVER disappears when clicking around!) */}
        {job.active && (
          <div className="bg-white border border-[#93C5FD] shadow-[0_8px_24px_-6px_rgba(37,99,235,0.22)] rounded-2xl p-3 flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-[#2563EB] animate-spin shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-xs font-extrabold text-[#0F172A]">
                <span className="truncate">{job.stage}</span>
                {job.progress > 0 && <span className="text-[#2563EB] ml-2">{job.progress}%</span>}
              </div>
              <div className="mt-1.5 h-1.5 w-full bg-[#E2E8F0] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#2563EB] rounded-full transition-all duration-200"
                  style={{ width: `${Math.max(15, job.progress)}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={cancelCurrentJob}
              className="px-2.5 py-1 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[11px] font-bold text-[#475569] cursor-pointer shrink-0"
            >
              {t.cancelJob}
            </button>
          </div>
        )}

        {/* Password Prompt for Locked e-Aadhaar PDF */}
        {pwdPrompt && (
          <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-2xl p-3.5 space-y-2 shadow-sm">
            <div className="flex items-start gap-2 text-xs text-[#92400E] font-bold">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t.aadhaarPassPrompt}</span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={pwdInput}
                onChange={(e) => setPwdInput(e.target.value)}
                placeholder="e.g. RAVI1995"
                className="flex-1 px-3 py-2 text-sm font-bold bg-white border border-[#D97706] rounded-xl focus:outline-none uppercase"
              />
              <button
                type="button"
                onClick={() => {
                  const p = pwdInput.trim();
                  if (pwdPrompt.mode === 'smart') runSmartUpload(pwdPrompt.files, p);
                  else runAadhaarFiles(pwdPrompt.files, p);
                }}
                className="px-4 py-2 bg-[#D97706] hover:bg-[#B45309] text-white text-xs sm:text-sm font-bold rounded-xl cursor-pointer"
              >
                {t.aadhaarUnlock}
              </button>
            </div>
          </div>
        )}

        {/* Global Error */}
        {job.error && (
          <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl p-3 flex items-start gap-2 text-xs font-semibold text-[#BE123C]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="flex-1">{job.error}</span>
            <button
              type="button"
              onClick={() => setJob((j) => ({ ...j, error: '' }))}
              className="text-[#BE123C] font-bold cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Auto-Detected Quick Switch Bar (When inside a tool after Smart Upload) */}
        {activeTool && sharedMedia.canvases && (
          <div className="bg-white/90 border border-black/[0.06] rounded-2xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-bold text-[#059669]">
              {sharedMedia.detected ? `${t.detectedLabel} ${sharedMedia.detected.reason}` : t.switchToolLabel}
            </span>
            <div className="flex flex-wrap gap-1">
              {[
                ['aadhaar', t.cardAadhaarTitle],
                ['photo', t.cardPhotoTitle],
                ['pvc', t.cardPvcTitle],
                ['pdf', t.cardPdfTitle],
              ]
                .filter(([id]) => id !== activeTool)
                .map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => openTool(id)}
                    className="px-2.5 py-1 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] font-bold cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Main Screen */}
        <div key={resetKey}>
          {!activeTool && (
            <HomeHub
              t={t}
              onSelectTool={openTool}
              onQuickUpload={(files) => runSmartUpload(files)}
              onOpenCamera={openHomeCamera}
              isBusy={job.active}
            />
          )}
          {activeTool === 'aadhaar' && (
            <AadhaarTool
              t={t}
              isExtension={isExtension}
              sessionData={sessionData}
              setSessionData={setSessionData}
              onRunFiles={runAadhaarFiles}
              isBusy={job.active}
              onInstallExt={() => setExtNotice(true)}
            />
          )}
          {activeTool === 'photo' && (
            <PhotoSignTool
              t={t}
              initialCanvases={sharedMedia.canvases}
              initialSubType={sharedMedia.detected?.photoSubType}
            />
          )}
          {activeTool === 'pvc' && (
            <PvcPrintTool t={t} initialCanvases={sharedMedia.canvases} />
          )}
          {activeTool === 'pdf' && (
            <PdfShrinkTool t={t} initialCanvases={sharedMedia.canvases} />
          )}
        </div>

        {/* Home Footer: Chrome Extension Callout + Pro + WhatsApp */}
        {!activeTool && (
          <div className="space-y-2.5 pt-0.5">
            {!isExtension && (
              <div className="bg-white/90 backdrop-blur-md border border-black/[0.06] shadow-xs rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 text-xs font-semibold text-[#1E293B] min-w-0 flex-1">
                  <ChromeLogoIcon className="w-6 h-6 shrink-0" />
                  <span className="truncate sm:whitespace-normal">{t.installExtBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setExtNotice((v) => !v)}
                  className="px-3 py-1.5 rounded-full bg-[#0F172A] hover:bg-[#1E293B] active:scale-95 text-white text-[11px] font-bold cursor-pointer shrink-0"
                >
                  {t.installExtBtn}
                </button>
              </div>
            )}

            {extNotice && !isExtension && (
              <div className="bg-white rounded-2xl border border-black/[0.08] shadow-md p-3.5 text-xs text-[#334155] space-y-1">
                <div className="font-bold text-[#0F172A] flex items-center gap-2">
                  <ChromeLogoIcon className="w-4 h-4" />
                  <span>Add Chrome Side-Panel Extension (Desktop / Laptop):</span>
                </div>
                <p>1. Open <code className="bg-[#F1F5F9] px-1 rounded font-mono">chrome://extensions</code></p>
                <p>2. Turn on <strong>Developer mode</strong> $\rightarrow$ <strong>Load unpacked</strong> $\rightarrow$ select <code className="bg-[#F1F5F9] px-1 rounded font-mono">dist-extension</code>.</p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={() => setProOpen(true)}
                className="flex-1 text-left inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-[#FFFBEB] to-[#FEF3C7] border border-[#F59E0B]/40 shadow-xs hover:-translate-y-0.5 active:scale-[0.98] transition-all cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FBBF24] to-[#D97706] text-white flex items-center justify-center shrink-0">
                  <Zap className="w-4 h-4 fill-white" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-[#78350F] leading-tight">{t.proBtn}</div>
                  <div className="text-[11px] font-semibold text-[#B45309] mt-0.5">{t.proSub}</div>
                </div>
              </button>

              {!isExtension && (
                <button
                  type="button"
                  onClick={shareOnWhatsApp}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-white border border-black/[0.06] shadow-xs hover:-translate-y-0.5 active:scale-[0.98] text-[#0F172A] text-xs font-extrabold cursor-pointer transition-all"
                >
                  <WhatsAppIcon className="w-5 h-5 shrink-0" />
                  <span>Share on WhatsApp</span>
                </button>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Docked Pill (Mobile Web Only) */}
      {activeTool && !isExtension && (
        <div className="sm:hidden fixed bottom-3 inset-x-3 z-40 bg-white/90 backdrop-blur-xl border border-black/[0.08] shadow-[0_12px_32px_rgba(15,23,42,0.16)] rounded-2xl p-2 flex items-center gap-2">
          <button
            type="button"
            onClick={goBackHome}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#0F172A] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.backHome}</span>
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            className="py-2.5 px-4 rounded-xl bg-[#F1F5F9] text-[#0F172A] text-sm font-bold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Clear</span>
          </button>
        </div>
      )}

      {/* Home Live Camera Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#0F172A]">Point Camera at Any Document / Photo</span>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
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
              onClick={snapHomeCamera}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#2563EB] text-white text-sm font-extrabold cursor-pointer active:scale-95 transition-transform"
            >
              Capture & Auto-Detect Now
            </button>
          </div>
        </div>
      )}

      <ProModal open={proOpen} onClose={() => setProOpen(false)} />
    </div>
  );
}
