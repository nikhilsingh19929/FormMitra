import React, { useState, useEffect, useRef } from 'react';
import { Zap, Lock, AlertCircle, Loader2, X } from 'lucide-react';
import { STRINGS } from './i18n/strings';
import HeaderBar from './components/HeaderBar';
import WorkspaceTop from './components/HomeHub';
import AadhaarTool from './components/AadhaarTool';
import PhotoSignTool from './components/PhotoSignTool';
import PvcPrintTool from './components/PvcPrintTool';
import PdfShrinkTool from './components/PdfShrinkTool';
import ProModal from './components/ProModal';
import CardCropModal from './components/CardCropModal';
import { prepareDocumentAsync, detectDocumentCornersAsync } from './utils/docPrep';
import { ChromeLogoIcon, WhatsAppIcon } from './components/AppIcons';
import { openPdfDocument, renderSinglePdfPage, loadImageFileToCanvas, extractDigitalPdfText } from './utils/pdfRenderer';
import { extractAadhaarFromCanvases } from './utils/aadhaarQr';
import { extractAadhaarViaOcr, parseAadhaarOcrText, mergeDocumentExtractions } from './utils/aadhaarOcr';
const loadTabAutofill = () => import('./utils/tabAutofill');
import { resolveUnknownFormLabels, saveCachedSiteFieldMap } from './utils/nanoFieldMapper';
import { readDocument, readVisionDocument } from './utils/documentReader';
import { detectDualCardRegions } from './utils/docPrep';
import {
  parseWhatsAppTextPacket,
  detectPortalWorkflow,
  computeFormSchemaHash,
} from './core/customerPacket';

function readPref(key, fallback) {
  try {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : fallback;
  } catch {
    return fallback;
  }
}

function writePref(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

export default function App() {
  // Remembered operator preferences (kept across Next Customer!)
  const [lang, setLang] = useState(() => readPref('fm_lang', 'en'));
  const [activeTool, setActiveTool] = useState(() => readPref('fm_tool', 'aadhaar'));
  const [examPreset, setExamPreset] = useState(() => readPref('fm_exam', 'ssc'));
  const [customSpec, setCustomSpec] = useState(() =>
    readPref('fm_custom_spec', { width: 350, height: 450, minKB: 20, maxKB: 50 })
  );
  const [pdfTargetKB, setPdfTargetKB] = useState(() => readPref('fm_pdf_kb', 200));

  const [aiEnabled, setAiEnabled] = useState(() => readPref('fm_ai_reading', false));
  const [formFields, setFormFields] = useState(null);
  const [activePageMeta, setActivePageMeta] = useState(null);
  const [learnedSiteMap, setLearnedSiteMap] = useState({});
  const [perEntryDocs, setPerEntryDocs] = useState([]);
  const [roleAssignments, setRoleAssignments] = useState({});
  const [whatsAppText, setWhatsAppText] = useState('');
  const [preparedAttachments, setPreparedAttachments] = useState({});
  const [parkedCustomers, setParkedCustomers] = useState([]);
  const visionAbortRef = useRef(null);
  const readerCacheRef = useRef(new Map());
  const localFileCacheRef = useRef(new Map());
  const croppedFilesRef = useRef(new Map());
  useEffect(() => writePref('fm_ai_reading', aiEnabled), [aiEnabled]);

  // Per-customer state (wiped cleanly on Next Customer)
  const [customerFiles, setCustomerFiles] = useState([]); // { id, file, name, isPdf, previewUrl, password }
  const [aadhaarState, setAadhaarState] = useState({
    data: null,
    coRole: '',
    fillStatus: '',
    canUndo: false,
  });
  const [pdfTriggerKey, setPdfTriggerKey] = useState(0);
  const [photoTriggerKey, setPhotoTriggerKey] = useState(0);
  const [pvcTriggerKey, setPvcTriggerKey] = useState(0);

  // Persistent background job state
  const [job, setJob] = useState({ active: false, stage: '', progress: 0, error: '' });
  const [pwdPrompt, setPwdPrompt] = useState(null); // { fileId, fileName, incorrect, retryAction }
  const [pwdInput, setPwdInput] = useState('');
  const jobIdRef = useRef(0);

  const [proOpen, setProOpen] = useState(false);
  const [extNotice, setExtNotice] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [aadhaarCropState, setAadhaarCropState] = useState(null); // { fileId, isPdf, canvas }
  const [croppedFileIds, setCroppedFileIds] = useState([]);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const isExtension =
    typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
  const t = STRINGS[lang] || STRINGS.en;

  useEffect(() => {
    document.documentElement.classList.toggle('fm-webapp', !isExtension);
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
  }, [isExtension, lang]);

  // Auto-sync side panel matched fields whenever user switches tabs or navigates portal steps
  useEffect(() => {
    if (!isExtension || typeof chrome === 'undefined' || !chrome.tabs) return undefined;
    let alive = true;
    const syncActiveTab = async () => {
      const { inspectActiveChromeTab } = await loadTabAutofill();
      const ctx = await inspectActiveChromeTab();
      if (!alive) return;
      if (ctx?.ok) {
        const schemaHash = computeFormSchemaHash(ctx.pageKey, ctx.fields);
        const workflow = detectPortalWorkflow(ctx.pageKey);
        const attachmentsNeeded = (ctx.fields || [])
          .filter((f) => f.key === 'attachment' && f.attachmentHint)
          .map((f) => f.attachmentHint);
        setFormFields(ctx.fields);
        setActivePageMeta({ pageKey: ctx.pageKey, schemaHash, workflow, attachmentsNeeded, unsupported: ctx.unsupported || [] });
        if (ctx.pageKey) {
          const mapped = await resolveUnknownFormLabels({
            pageKey: ctx.pageKey,
            schemaHash,
            unmatched: ctx.unmatched || [],
          });
          if (alive) setLearnedSiteMap(mapped);
        }
      } else {
        setFormFields(null);
        setActivePageMeta(null);
        setLearnedSiteMap({});
      }
    };
    const onActivated = () => syncActiveTab();
    const onUpdated = (_tabId, info) => {
      if (info?.status === 'complete' || info?.url) syncActiveTab();
    };
    syncActiveTab();
    chrome.tabs.onActivated?.addListener(onActivated);
    chrome.tabs.onUpdated?.addListener(onUpdated);
    window.addEventListener('focus', syncActiveTab);
    return () => {
      alive = false;
      chrome.tabs.onActivated?.removeListener(onActivated);
      chrome.tabs.onUpdated?.removeListener(onUpdated);
      window.removeEventListener('focus', syncActiveTab);
    };
  }, [isExtension]);

  useEffect(() => writePref('fm_lang', lang), [lang]);
  useEffect(() => writePref('fm_tool', activeTool), [activeTool]);
  useEffect(() => writePref('fm_exam', examPreset), [examPreset]);
  useEffect(() => writePref('fm_custom_spec', customSpec), [customSpec]);
  useEffect(() => writePref('fm_pdf_kb', pdfTargetKB), [pdfTargetKB]);

  // Global Ctrl+V Paste listener for WhatsApp Web images AND WhatsApp customer text messages
  useEffect(() => {
    const onPaste = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      const items = e.clipboardData?.items;
      const pastedFiles = [];
      if (items) {
        for (const it of items) {
          if (it.kind === 'file') {
            const f = it.getAsFile();
            if (f) pastedFiles.push(f);
          }
        }
      }
      if (pastedFiles.length) {
        handleIncomingFiles(pastedFiles);
        return;
      }
      const text = e.clipboardData?.getData('text/plain') || '';
      if (text.trim().length >= 8) {
        const parsed = parseWhatsAppTextPacket(text);
        if (Object.keys(parsed).length > 0) {
          handleWhatsAppTextChange(whatsAppText ? `${whatsAppText}\n${text.trim()}` : text.trim());
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool, customerFiles, whatsAppText]);

  useEffect(() => () => stopCamera(), []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const openCamera = async (fallbackNativePicker) => {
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
      if (typeof fallbackNativePicker === 'function') {
        fallbackNativePicker();
      } else {
        setJob((j) => ({ ...j, error: 'Camera blocked or not available. Use Upload Files instead.' }));
      }
    }
  };

  const snapCamera = () => {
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
      const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
      handleIncomingFiles([file]);
    }, 'image/jpeg', 0.92);
  };

  /**
   * Adds files to Customer Tray with instant thumbnail previews, then executes ONLY the active selected tool.
   */
  const handleIncomingFiles = (fileList) => {
    const valid = Array.from(fileList || []).filter(Boolean);
    if (!valid.length) return;

    const newEntries = valid.map((file, idx) => {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      return {
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        name: file.name,
        isPdf,
        previewUrl: isPdf ? '' : URL.createObjectURL(file),
        password: '',
      };
    });

    const nextTray = [...customerFiles, ...newEntries];
    setCustomerFiles(nextTray);
    runSelectedAction(activeTool, nextTray);
  };

  const handleRemoveFile = (id) => {
    const target = customerFiles.find((f) => f.id === id);
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    localFileCacheRef.current.delete(id);
    croppedFilesRef.current.delete(id);
    setCroppedFileIds((prev) => prev.filter((cid) => cid !== id));
    readerCacheRef.current.clear();
    const remaining = customerFiles.filter((f) => f.id !== id);
    setCustomerFiles(remaining);
    if (remaining.length === 0) {
      setAadhaarState({ data: null, coRole: '', fillStatus: '', canUndo: false });
    } else if (activeTool === 'aadhaar') {
      runAadhaarPipeline(remaining);
    }
  };

  const handleClearAll = () => {
    visionAbortRef.current?.abort();
    readerCacheRef.current.clear();
    localFileCacheRef.current.clear();
    croppedFilesRef.current.clear();
    setCroppedFileIds([]);
    setFormFields(null);
    setPerEntryDocs([]);
    setRoleAssignments({});
    setWhatsAppText('');
    setPreparedAttachments({});
    jobIdRef.current += 1; // Immediately cancel running work
    customerFiles.forEach((f) => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
    });
    setCustomerFiles([]);
    setJob({ active: false, stage: '', progress: 0, error: '' });
    setPwdPrompt(null);
    setPwdInput('');
    setAadhaarState({ data: null, coRole: '', fillStatus: '', canUndo: false });
  };

  const handleParkCurrent = () => {
    if (!customerFiles.length && !aadhaarState.data && !whatsAppText.trim()) return;
    const snap = {
      id: `cust-${Date.now()}`,
      label: aadhaarState.data?.name || customerFiles[0]?.name || 'Customer',
      files: customerFiles,
      aadhaarState,
      perEntryDocs,
      roleAssignments,
      whatsAppText,
      preparedAttachments,
      activeTool,
      croppedFileIds,
      localCacheEntries: Array.from(localFileCacheRef.current.entries()),
      croppedEntries: Array.from(croppedFilesRef.current.entries()),
    };
    setParkedCustomers((prev) => [snap, ...prev]);
    visionAbortRef.current?.abort();
    readerCacheRef.current.clear();
    localFileCacheRef.current.clear();
    croppedFilesRef.current.clear();
    setCroppedFileIds([]);
    setPerEntryDocs([]);
    setRoleAssignments({});
    setWhatsAppText('');
    setPreparedAttachments({});
    setCustomerFiles([]);
    setJob({ active: false, stage: '', progress: 0, error: '' });
    setAadhaarState({ data: null, coRole: '', fillStatus: '', canUndo: false });
  };

  const handleResumeParked = (parkId) => {
    const target = parkedCustomers.find((p) => p.id === parkId);
    if (!target) return;
    setParkedCustomers((prev) => prev.filter((p) => p.id !== parkId));
    localFileCacheRef.current = new Map(target.localCacheEntries || []);
    croppedFilesRef.current = new Map(target.croppedEntries || []);
    setCustomerFiles(target.files || []);
    setAadhaarState(target.aadhaarState || { data: null, coRole: '', fillStatus: '', canUndo: false });
    setPerEntryDocs(target.perEntryDocs || []);
    setRoleAssignments(target.roleAssignments || {});
    setWhatsAppText(target.whatsAppText || '');
    setPreparedAttachments(target.preparedAttachments || {});
    setCroppedFileIds(target.croppedFileIds || []);
    setActiveTool(target.activeTool || 'aadhaar');
  };

  const handleWhatsAppTextChange = (nextText) => {
    setWhatsAppText(nextText);
    const hints = parseWhatsAppTextPacket(nextText);
    if (perEntryDocs.length > 0) {
      const merged = mergeDocumentExtractions(perEntryDocs, { roleAssignments, textHints: hints });
      if (merged) setAadhaarState((prev) => ({ ...prev, data: merged }));
    } else if (Object.keys(hints).length > 0) {
      setAadhaarState((prev) => ({
        ...prev,
        data: {
          ...(prev.data || { docType: 'aadhaar', format: 'WhatsApp Note', sourceType: 'manual', fieldStatus: {} }),
          ...hints,
          fieldStatus: {
            ...(prev.data?.fieldStatus || {}),
            ...Object.fromEntries(Object.keys(hints).map((k) => [k, 'check'])),
          },
        },
      }));
    }
  };

  const handleAssignEntryRole = (entryId, role) => {
    const nextRoles = { ...roleAssignments, [entryId]: role };
    setRoleAssignments(nextRoles);
    if (perEntryDocs.length > 0) {
      const hints = parseWhatsAppTextPacket(whatsAppText);
      const merged = mergeDocumentExtractions(perEntryDocs, { roleAssignments: nextRoles, textHints: hints });
      if (merged) {
        setAadhaarState((prev) => ({ ...prev, data: merged, fillStatus: '' }));
      }
    }
  };

  const handleTeachField = async (mode, label = '', key = '') => {
    if (mode === 'pick') {
      const { pickFieldToTeachActiveTab } = await loadTabAutofill();
      const res = await pickFieldToTeachActiveTab();
      return res?.ok ? res.label : '';
    }
    if (mode === 'save' && label && key && activePageMeta?.pageKey) {
      const updated = saveCachedSiteFieldMap(
        activePageMeta.pageKey,
        { [label]: key },
        localStorage,
        activePageMeta.schemaHash || ''
      );
      setLearnedSiteMap(updated);
    }
    return '';
  };

  const cancelJob = () => {
    visionAbortRef.current?.abort();
    jobIdRef.current += 1;
    setJob({ active: false, stage: '', progress: 0, error: '' });
  };

  const handleSelectAction = (toolId) => {
    setActiveTool(toolId);
    if (customerFiles.length > 0) {
      // Only run Aadhaar automatically if we don't already have extracted data
      if (toolId === 'aadhaar' && !aadhaarState.data) {
        runAadhaarPipeline(customerFiles);
      } else if (toolId === 'photo') {
        setPhotoTriggerKey((k) => k + 1);
      } else if (toolId === 'pvc') {
        setPvcTriggerKey((k) => k + 1);
      } else if (toolId === 'pdf') {
        setPdfTriggerKey((k) => k + 1);
      }
    }
  };

  const runSelectedAction = (toolId, tray) => {
    if (toolId === 'aadhaar') {
      runAadhaarPipeline(tray);
    } else if (toolId === 'photo') {
      setPhotoTriggerKey((k) => k + 1);
    } else if (toolId === 'pvc') {
      setPvcTriggerKey((k) => k + 1);
    } else if (toolId === 'pdf') {
      setPdfTriggerKey((k) => k + 1);
    }
  };

  const runAadhaarPipeline = async (tray, cropOverride = null, readingMode = aiEnabled, forceFresh = false) => {
    const preCroppedCanvases = Array.isArray(cropOverride) ? cropOverride : null;
    const singleCropOverride = cropOverride && !Array.isArray(cropOverride) && cropOverride.canvas ? cropOverride : null;
    if (!tray.length && !preCroppedCanvases?.length && !singleCropOverride) return;
    visionAbortRef.current?.abort();
    const controller = new AbortController();
    visionAbortRef.current = controller;
    const myJobId = ++jobIdRef.current;
    setPwdPrompt(null);
    setJob({ active: true, stage: t.aadhaarScanning, progress: 0, error: '' });

    try {
      const context = isExtension ? await (await loadTabAutofill()).inspectActiveChromeTab() : null;
      if (jobIdRef.current !== myJobId) return;
      setFormFields(context?.ok ? context.fields : null);
      if (context?.ok && context.pageKey) {
        const schemaHash = computeFormSchemaHash(context.pageKey, context.fields);
        resolveUnknownFormLabels({ pageKey: context.pageKey, schemaHash, unmatched: context.unmatched || [] }).then((mapped) => {
          if (jobIdRef.current === myJobId) setLearnedSiteMap(mapped);
        });
      }

      const decodeEntryCanvases = async (entry) => {
        const effectiveFile = croppedFilesRef.current.get(entry.id) || entry.file;
        const usePdf = entry.isPdf && !croppedFilesRef.current.has(entry.id);
        const list = [];
        let digitalText = '';
        if (usePdf) {
          const opened = await openPdfDocument(effectiveFile, entry.password || '');
          if (opened.needsPassword) {
            return { needsPassword: true, incorrect: opened.incorrect, entry, canvases: [], digitalText: '' };
          }
          const pageCap = Math.min(opened.totalPages, 2);
          digitalText = await extractDigitalPdfText(opened.pdf, pageCap);
          for (let p = 1; p <= pageCap; p++) {
            list.push(await renderSinglePdfPage(opened.pdf, p, 2.8));
          }
          await opened.pdf.destroy?.();
        } else {
          const rawImg = await loadImageFileToCanvas(effectiveFile, 2400);
          const dualCards = !croppedFilesRef.current.has(entry.id) ? detectDualCardRegions(rawImg) : null;
          if (dualCards?.length === 2) {
            rawImg.width = 0;
            rawImg.height = 0;
            list.push(...dualCards);
          } else {
            list.push(rawImg);
          }
        }
        return { needsPassword: false, canvases: list, digitalText };
      };

      const runLocalRead = (pages, ocrOpts = {}) =>
        readDocument(pages, {
          aiEnabled: false,
          signal: controller.signal,
          readQr: async (pg) => {
            const qr = await extractAadhaarFromCanvases(pg);
            return qr ? { ...qr, docType: 'aadhaar', format: t.qrReadLabel } : null;
          },
          readLocal: (pg) => extractAadhaarViaOcr(pg, (pct) => {
            if (jobIdRef.current === myJobId) setJob(j => ({ ...j, progress: pct }));
          }, () => jobIdRef.current !== myJobId, { ocrLang: lang === 'hi' ? 'eng+hin' : 'eng', ...ocrOpts }),
          onStage: stage => {
            if (jobIdRef.current === myJobId) setJob(j => ({ ...j, stage: stage === 'local' ? t.aadhaarOcrRunning : t.aadhaarScanning }));
          },
        });

      let extracted = null;

      if (!readingMode && !preCroppedCanvases) {
        if (forceFresh) {
          tray.forEach((entry) => {
            localFileCacheRef.current.delete(entry.id);
            croppedFilesRef.current.delete(entry.id);
          });
          setCroppedFileIds([]);
        }
        const perEntryDocs = [];
        for (const entry of tray) {
          if (jobIdRef.current !== myJobId) return;
          if (singleCropOverride && entry.id === singleCropOverride.fileId) {
            const docRes = await runLocalRead([singleCropOverride.canvas]);
            singleCropOverride.canvas.width = 0;
            singleCropOverride.canvas.height = 0;
            if (jobIdRef.current !== myJobId) return;
            if (docRes) localFileCacheRef.current.set(entry.id, docRes);
            perEntryDocs.push(docRes);
            continue;
          }
          const cachedDoc = localFileCacheRef.current.get(entry.id);
          if (cachedDoc) {
            perEntryDocs.push(cachedDoc);
            continue;
          }
          const rawCanvases = await decodeEntryCanvases(entry);
          if (jobIdRef.current !== myJobId) {
            rawCanvases.canvases.forEach((c) => { c.width = 0; c.height = 0; });
            return;
          }
          if (rawCanvases.needsPassword) {
            setJob({ active: false, stage: '', progress: 0, error: rawCanvases.incorrect ? t.aadhaarWrongPass : '' });
            setPwdPrompt({ fileId: entry.id, fileName: entry.name, incorrect: rawCanvases.incorrect, retryAction: 'aadhaar' });
            return;
          }

          // Shortest Reliable Path: if digital PDF has clean extractable vector text, parse directly + QR without OCR distortion
          let docRes = null;
          if (rawCanvases.digitalText && rawCanvases.digitalText.length >= 60) {
            const vectorParsed = parseAadhaarOcrText(rawCanvases.digitalText, {});
            if (vectorParsed && vectorParsed.docType !== 'unknown' && (vectorParsed.name || vectorParsed.dob || vectorParsed.panNumber || vectorParsed.aadhaarNumber)) {
              const qrRes = await extractAadhaarFromCanvases(rawCanvases.canvases);
              docRes = qrRes
                ? { ...vectorParsed, ...qrRes, docType: 'aadhaar', format: t.qrReadLabel }
                : { ...vectorParsed, format: 'Digital PDF Text' };
              rawCanvases.canvases.forEach((c) => { c.width = 0; c.height = 0; });
            }
          }

          if (!docRes) {
            // Run single shared prepareDocumentAsync(image, 'id-card') per page and cache cropped card for PVC/Export reuse
            const preparedPages = [];
            const sourceWidths = [];
            let allPreparedCleanly = true;
            for (const rc of rawCanvases.canvases) {
              const prep = await prepareDocumentAsync(rc, 'id-card');
              preparedPages.push(prep.canvas);
              sourceWidths.push(prep.sourceWidth || rc.width);
              if (!prep.wasCropped) allPreparedCleanly = false;
              if (prep.wasCropped && prep.canvas !== rc) {
                rc.width = 0;
                rc.height = 0;
                if (!croppedFilesRef.current.has(entry.id)) {
                  const blob = await new Promise((resolve) => prep.canvas.toBlob(resolve, 'image/jpeg', 0.94));
                  if (blob) {
                    croppedFilesRef.current.set(entry.id, new File([blob], `prepared-${entry.id}.jpg`, { type: 'image/jpeg' }));
                  }
                }
              }
            }
            docRes = await readDocument(preparedPages, {
              aiEnabled: false,
              signal: controller.signal,
              readQr: async (pg) => {
                const qr = await extractAadhaarFromCanvases(pg);
                return qr ? { ...qr, docType: 'aadhaar', format: t.qrReadLabel } : null;
              },
              readLocal: (pg) => extractAadhaarViaOcr(pg, (pct) => {
                if (jobIdRef.current === myJobId) setJob(j => ({ ...j, progress: pct }));
              }, () => jobIdRef.current !== myJobId, { ocrLang: lang === 'hi' ? 'eng+hin' : 'eng', sourceWidths, alreadyPrepared: allPreparedCleanly }),
              onStage: stage => {
                if (jobIdRef.current === myJobId) setJob(j => ({ ...j, stage: stage === 'local' ? t.aadhaarOcrRunning : t.aadhaarScanning }));
              },
            });
            preparedPages.forEach((c) => { c.width = 0; c.height = 0; });
          }
          if (jobIdRef.current !== myJobId) return;
          if (docRes) {
            docRes = { ...docRes, entryId: entry.id, entryName: entry.name };
            localFileCacheRef.current.set(entry.id, docRes);
            perEntryDocs.push(docRes);
          }
        }
        setPerEntryDocs(perEntryDocs.filter(Boolean));
        extracted = mergeDocumentExtractions(perEntryDocs, {
          roleAssignments,
          textHints: parseWhatsAppTextPacket(whatsAppText),
        });
      } else {
        const canvases = preCroppedCanvases ? [...preCroppedCanvases] : [];
        if (!preCroppedCanvases) {
          for (const entry of tray) {
            if (jobIdRef.current !== myJobId) return;
            if (singleCropOverride && entry.id === singleCropOverride.fileId) {
              canvases.push(singleCropOverride.canvas);
              continue;
            }
            const decoded = await decodeEntryCanvases(entry);
            if (decoded.needsPassword) {
              if (jobIdRef.current !== myJobId) return;
              setJob({ active: false, stage: '', progress: 0, error: decoded.incorrect ? t.aadhaarWrongPass : '' });
              setPwdPrompt({ fileId: entry.id, fileName: entry.name, incorrect: decoded.incorrect, retryAction: 'aadhaar' });
              return;
            }
            canvases.push(...decoded.canvases);
          }
        }
        if (jobIdRef.current !== myJobId) {
          canvases.forEach((c) => { c.width = 0; c.height = 0; });
          return;
        }
        extracted = await readDocument(canvases, {
          aiEnabled: readingMode, signal: controller.signal,
          readQr: async (pages) => {
            const qr = await extractAadhaarFromCanvases(pages);
            return qr ? { ...qr, docType: 'aadhaar', format: t.qrReadLabel } : null;
          },
          readLocal: (pages) => extractAadhaarViaOcr(pages, (pct) => {
            if (jobIdRef.current === myJobId) setJob(j => ({ ...j, progress: pct }));
          }, () => jobIdRef.current !== myJobId, { ocrLang: lang === 'hi' ? 'eng+hin' : 'eng' }),
          readVision: (pages) => readVisionDocument(pages, {
            endpoint: import.meta.env.VITE_DOCUMENT_READER_URL || (isExtension ? 'http://127.0.0.1:8787/api/read-document' : '/api/read-document'),
            signal: controller.signal, cache: readerCacheRef.current,
            cacheKey: (preCroppedCanvases || singleCropOverride) ? null : tray.map(entry => entry.id).join('|'),
          }),
          onStage: stage => {
            if (jobIdRef.current === myJobId) setJob(j => ({ ...j, stage: stage === 'vision' ? t.aiReadingStage : stage === 'local' ? t.aadhaarOcrRunning : t.aadhaarScanning }));
          },
        });
        canvases.forEach((c) => {
          c.width = 0;
          c.height = 0;
        });
      }

      if (jobIdRef.current !== myJobId) return;

      const hasData =
        extracted &&
        (extracted.docType === 'unknown' ||
          extracted.name ||
          extracted.dob ||
          extracted.fullAddress ||
          extracted.aadhaarNumber ||
          extracted.pincode ||
          extracted.panNumber ||
          extracted.passportNumber ||
          extracted.fatherName);

      const relation = extracted?.careOfRaw?.toUpperCase() || '';
      const detectedRole = relation.startsWith('W/O') ? 'husband' : /^(S|D)\/O/.test(relation) ? 'father' : '';

      setAadhaarState({
        data: hasData
          ? extracted
          : {
              docType: 'unknown',
              format: 'Document Not Clearly Recognized',
              sourceType: 'manual',
              name: '',
              fatherName: '',
              panNumber: '',
              passportNumber: '',
              passportExpiry: '',
              dob: '',
              gender: '',
              careOf: '',
              pincode: '',
              district: '',
              state: '',
              fullAddress: '',
              rawOcrText: extracted?.rawOcrText || '',
              ocrLines: extracted?.ocrLines || [],
              cropPreviewUrl: extracted?.cropPreviewUrl || '',
              fieldStatus: {},
            },
        coRole: detectedRole,
        fillStatus: '',
        canUndo: false,
      });

      setJob({
        active: false,
        stage: '',
        progress: 0,
        error: hasData || extracted?.docType === 'unknown' ? '' : t.aadhaarNotFound,
      });
    } catch (err) {
      if (err?.name === 'AbortError' || err?.message === 'ABORTED' || jobIdRef.current !== myJobId) return;
      setJob({ active: false, stage: '', progress: 0, error: err.message || 'Failed to read document.' });
    }
  };

  const handleUnlockPdf = () => {
    if (!pwdPrompt) return;
    const pwd = pwdInput.trim();
    const updatedTray = customerFiles.map((item) =>
      item.id === pwdPrompt.fileId ? { ...item, password: pwd } : item
    );
    setCustomerFiles(updatedTray);
    const retry = pwdPrompt.retryAction;
    setPwdPrompt(null);
    setPwdInput('');

    if (retry === 'aadhaar') runAadhaarPipeline(updatedTray);
    else if (retry === 'pdf') setPdfTriggerKey((k) => k + 1);
    else if (retry === 'pvc') setPvcTriggerKey((k) => k + 1);
  };

  const handleOpenAadhaarCrop = async (targetFileId = null) => {
    const target =
      (targetFileId && customerFiles.find((f) => f.id === targetFileId)) ||
      customerFiles.find((f) => !croppedFileIds.includes(f.id)) ||
      customerFiles[0];
    if (!target) return;
    if (target.isPdf) {
      const opened = await openPdfDocument(target.file, target.password || '');
      if (opened.needsPassword) {
        setPwdPrompt({ fileId: target.id, fileName: target.name, incorrect: opened.incorrect, retryAction: 'aadhaar' });
        return;
      }
      const c = await renderSinglePdfPage(opened.pdf, 1, 2.5);
      await opened.pdf.destroy?.();
      const det = await detectDocumentCornersAsync(c, 'id-card');
      setAadhaarCropState({ fileId: target.id, isPdf: true, canvas: c, initialCorners: det?.corners || null });
    } else {
      const c = await loadImageFileToCanvas(target.file, 2200);
      const det = await detectDocumentCornersAsync(c, 'id-card');
      setAadhaarCropState({ fileId: target.id, isPdf: false, canvas: c, initialCorners: det?.corners || null });
    }
  };

  const handleSwitchDocType = (nextType) => {
    const cur = aadhaarState.data;
    if (!cur) return;
    if (cur.sourceType === 'vision') {
      setAadhaarState(prev => ({ ...prev, data: { ...cur, docType: nextType }, fillStatus: '' }));
      return;
    }
    const reparsed = parseAadhaarOcrText(cur.rawOcrText || '', {
      ocrLines: cur.ocrLines || [],
      forceDocType: nextType,
      cropPreviewUrl: cur.cropPreviewUrl || '',
    });
    setAadhaarState((prev) => ({
      ...prev,
      data: reparsed,
      coRole: reparsed?.careOfRaw?.toUpperCase().startsWith('W/O') ? 'husband' : /^(S|D)\/O/i.test(reparsed?.careOfRaw || '') ? 'father' : '',
      fillStatus: '',
    }));
  };

  const handleTriggerFill = async (replaceExisting, reviewedData) => {
    const d = reviewedData || aadhaarState.data;
    if (!d || d.identityConflict) return;
    if (!isExtension) {
      setExtNotice(true);
      return;
    }
    const fillJobId = jobIdRef.current;
    const fs = d.fieldStatus || {};
    let skippedCheckCount = 0;
    const pickSafe = (key, val) => {
      if (!val) return '';
      if (fs[key] === 'check') {
        skippedCheckCount++;
        return '';
      }
      return val;
    };
    const safeFather = pickSafe('fatherName', d.fatherName) || (aadhaarState.coRole === 'father' ? pickSafe('careOf', d.careOf) : '');
    const payload = {
      ...d,
      name: pickSafe('name', d.name),
      givenName: pickSafe('givenName', d.givenName),
      middleName: pickSafe('middleName', d.middleName),
      surname: pickSafe('surname', d.surname),
      dob: pickSafe('dob', d.dob),
      gender: pickSafe('gender', d.gender),
      mobile: pickSafe('mobile', d.mobile),
      email: pickSafe('email', d.email),
      category: pickSafe('category', d.category),
      qualification: pickSafe('qualification', d.qualification),
      income: pickSafe('income', d.income),
      pincode: pickSafe('pincode', d.pincode),
      panNumber: pickSafe('panNumber', d.panNumber),
      passportNumber: pickSafe('passportNumber', d.passportNumber),
      passportExpiry: pickSafe('passportExpiry', d.passportExpiry),
      fullAddress: pickSafe('fullAddress', d.fullAddress),
      district: pickSafe('district', d.district),
      state: pickSafe('state', d.state),
      fatherName: safeFather,
      husbandName: aadhaarState.coRole === 'husband' ? pickSafe('careOf', d.careOf) : '',
      motherName: pickSafe('motherName', d.motherName),
      preparedFiles: preparedAttachments,
      learnedMap: learnedSiteMap,
    };
    const { fillActiveChromeTab } = await loadTabAutofill();
    const resp = await fillActiveChromeTab(payload, replaceExisting);
    if (jobIdRef.current !== fillJobId) return;
    let msg = '';
    if (resp.ok) {
      const parts = [];
      if (resp.filledCount > 0) parts.push(`${resp.filledCount} ${t.fillStatusDone}`);
      if (resp.attachedCount > 0) parts.push(`${resp.attachedCount} ${t.fillStatusAttached}`);
      if (resp.preservedCount > 0) parts.push(`${resp.preservedCount} ${t.fillStatusPreserved}`);
      if (resp.failedCount > 0) parts.push(`${resp.failedCount} ${t.fillStatusFailed}`);
      if (resp.unsupportedCount > 0) parts.push(`${resp.unsupportedCount} ${t.fillStatusUnsupported}`);
      if (skippedCheckCount > 0) parts.push(`${skippedCheckCount} ${t.unverifiedSkipped}`);
      msg = parts.join(' • ');
    } else if (skippedCheckCount > 0) {
      msg = `${skippedCheckCount} ${t.unverifiedSkipped}`;
    } else if (resp.reason === 'invalid_tab') {
      msg = t.fillInvalidTab;
    } else if (resp.reason === 'reload_tab') {
      msg = t.fillReloadTab;
    } else {
      msg = t.fillNoMatch;
    }
    setAadhaarState((prev) => ({ ...prev, fillStatus: msg, canUndo: Boolean(resp.canUndo) }));
  };

  const handleUndoFill = async () => {
    const { undoActiveChromeTab } = await loadTabAutofill();
    const resp = await undoActiveChromeTab();
    if (resp.ok) {
      setAadhaarState((prev) => ({
        ...prev,
        fillStatus: `${t.fillStatusUndone} (${resp.undoneCount})`,
        canUndo: false,
      }));
    }
  };

  const shareOnWhatsApp = () => {
    const url = window.location.href.split('#')[0];
    const text = `Free Cyber Cafe & Exam Form Tools (Aadhaar Reader, Photo/Sign Resizer, PVC Print, PDF Shrinker): ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#F4F7FB] to-[#EBF0F7] pb-6">
      <HeaderBar
        aiEnabled={aiEnabled}
        lang={lang}
        setLang={setLang}
        t={t}
        onClearAll={handleClearAll}
        canPark={Boolean(customerFiles.length || aadhaarState.data || whatsAppText.trim())}
        parkedList={parkedCustomers}
        onParkCurrent={handleParkCurrent}
        onResumeParked={handleResumeParked}
      />

      <main className="flex-1 max-w-4xl w-full mx-auto px-3 sm:px-5 py-3 space-y-3">
        {/* Persistent Upload Bar, File Tray, & 4 Action Switchers */}
        {activeTool === 'aadhaar' && (
          <div className="rounded-2xl border border-slate-200 bg-white px-3 py-2">
            <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
              <input type="checkbox" checked={aiEnabled} onChange={e => { cancelJob(); setAiEnabled(e.target.checked); if (customerFiles.length) runAadhaarPipeline(customerFiles, null, e.target.checked); }} />
              {t.aiReadingLabel}
            </label>
            <p className="text-xs text-slate-600 mt-1">{aiEnabled ? t.aiReadingDisclosure : t.localReadingDisclosure}</p>
          </div>
        )}
        <WorkspaceTop
          t={t}
          activeTool={activeTool}
          onSelectAction={handleSelectAction}
          customerFiles={customerFiles}
          onUploadFiles={handleIncomingFiles}
          onRemoveFile={handleRemoveFile}
          onCropFile={(fid) => handleOpenAadhaarCrop(fid)}
          onOpenCamera={openCamera}
          isBusy={job.active}
        />

        {/* Persistent Live Background Job Indicator */}
        {job.active && (
          <div className="bg-white border border-[#93C5FD] shadow-sm rounded-2xl p-3 flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-[#2563EB] animate-spin shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between text-xs font-extrabold text-[#0F172A]">
                <span className="truncate">{job.stage}</span>
                {job.progress > 0 && <span className="text-[#2563EB] ml-2">{job.progress}%</span>}
              </div>
              <div className="mt-1.5 h-1.5 w-full bg-[#E2E8F0] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#2563EB] rounded-full transition-all duration-200"
                  style={{ width: `${Math.max(12, job.progress)}%` }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={cancelJob}
              className="px-2.5 py-1 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[11px] font-bold text-[#475569] cursor-pointer shrink-0"
            >
              {t.cancelJob}
            </button>
          </div>
        )}

        {/* Shared Password Prompt (Works for Aadhaar, Shrink PDF, & ID Print!) */}
        {pwdPrompt && (
          <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-2xl p-3.5 space-y-2 shadow-sm">
            <div className="flex items-start gap-2 text-xs text-[#92400E] font-bold">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>{pwdPrompt.fileName}:</strong> {t.aadhaarPassPrompt}
              </span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={pwdInput}
                onChange={(e) => setPwdInput(e.target.value)}
                placeholder="Password (e.g. RAVI1995)"
                className="flex-1 px-3 py-2 text-sm font-bold bg-white border border-[#D97706] rounded-xl focus:outline-none uppercase"
              />
              <button
                type="button"
                onClick={handleUnlockPdf}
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

        {/* Active Working Area (Same Single Page, Shared Customer Tray!) */}
        {activeTool === 'aadhaar' && (
          <AadhaarTool
            t={t}
            lang={lang}
            formFields={formFields}
            activePageMeta={activePageMeta}
            isExtension={isExtension}
            aadhaarState={aadhaarState}
            setAadhaarState={setAadhaarState}
            customerFiles={customerFiles}
            perEntryDocs={perEntryDocs}
            roleAssignments={roleAssignments}
            onAssignEntryRole={handleAssignEntryRole}
            whatsAppText={whatsAppText}
            onWhatsAppTextChange={handleWhatsAppTextChange}
            preparedAttachments={preparedAttachments}
            onTeachField={handleTeachField}
            onRunAadhaar={() => runAadhaarPipeline(customerFiles, null, aiEnabled, true)}
            onAdjustCrop={handleOpenAadhaarCrop}
            onSwitchDocType={handleSwitchDocType}
            onFill={handleTriggerFill}
            onUndo={handleUndoFill}
            isBusy={job.active}
          />
        )}
        {activeTool === 'photo' && (
          <PhotoSignTool
            t={t}
            customerFiles={customerFiles}
            triggerKey={photoTriggerKey}
            selectedPresetId={examPreset}
            setSelectedPresetId={setExamPreset}
            customSpec={customSpec}
            setCustomSpec={setCustomSpec}
            onPreparedFiles={(kind, fileObj) =>
              setPreparedAttachments((prev) => ({ ...prev, [kind]: fileObj }))
            }
          />
        )}
        {activeTool === 'pvc' && (
          <PvcPrintTool
            t={t}
            customerFiles={customerFiles}
            triggerKey={pvcTriggerKey}
            getPreparedFile={(fileId) => croppedFilesRef.current.get(fileId) || null}
            onPreparedFile={(fileId, preparedFile) => {
              croppedFilesRef.current.set(fileId, preparedFile);
              localFileCacheRef.current.delete(fileId);
              setCroppedFileIds((prev) => (prev.includes(fileId) ? prev : [...prev, fileId]));
            }}
            onNeedPassword={(fileId, fileName, incorrect) =>
              setPwdPrompt({ fileId, fileName, incorrect, retryAction: 'pvc' })
            }
          />
        )}
        {activeTool === 'pdf' && (
          <PdfShrinkTool
            t={t}
            customerFiles={customerFiles}
            triggerKey={pdfTriggerKey}
            targetKB={pdfTargetKB}
            setTargetKB={setPdfTargetKB}
            onNeedPassword={(fileId, fileName, incorrect) =>
              setPwdPrompt({ fileId, fileName, incorrect, retryAction: 'pdf' })
            }
          />
        )}

        {/* Bottom Extension / Pro / WhatsApp Bar */}
        <div className="space-y-2.5 pt-1">
          {!isExtension && (
            <div className="bg-white/90 border border-black/[0.06] rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 text-xs font-semibold text-[#1E293B] min-w-0 flex-1">
                <ChromeLogoIcon className="w-6 h-6 shrink-0" />
                <span className="leading-snug">{t.installExtBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setExtNotice((v) => !v)}
                className="px-3 py-1.5 rounded-full bg-[#0F172A] text-white text-[11px] font-bold cursor-pointer shrink-0"
              >
                {t.installExtBtn}
              </button>
            </div>
          )}

          {extNotice && !isExtension && (
            <div className="bg-white rounded-2xl border border-black/[0.08] shadow-md p-3.5 text-xs text-[#334155] space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-2">
                <ChromeLogoIcon className="w-4 h-4" />
                <span>{t.extGuideTitle}</span>
              </div>
              <p>1. {t.extStep1}</p>
              <p>2. {t.extStep2}</p>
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
                <span>{t.shareWhatsApp}</span>
              </button>
            )}
          </div>
        </div>
      </main>

      {/* Live Camera Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#0F172A]">{t.cameraTitle}</span>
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
              onClick={snapCamera}
              className="w-full py-3.5 px-4 rounded-2xl bg-[#2563EB] text-white text-sm font-extrabold cursor-pointer"
            >
              {t.cameraCaptureBtn}
            </button>
          </div>
        </div>
      )}

      <ProModal open={proOpen} onClose={() => setProOpen(false)} lang={lang} />
      <CardCropModal
        open={Boolean(aadhaarCropState)}
        title={t.adjustCropBtn}
        sourceCanvas={aadhaarCropState?.canvas || null}
        initialCorners={aadhaarCropState?.initialCorners || null}
        fixedAspect={1.585}
        targetWidth={1600}
        showEAadhaarShortcuts={Boolean(aadhaarCropState?.isPdf)}
        files={customerFiles}
        activeFileId={aadhaarCropState?.fileId || null}
        croppedFileIds={croppedFileIds}
        onSelectFile={(fid) => handleOpenAadhaarCrop(fid)}
        t={t}
        onCancel={() => setAadhaarCropState(null)}
        onApply={async (flatCanvas) => {
          const targetId = aadhaarCropState?.fileId;
          setAadhaarCropState(null);
          if (targetId) {
            setCroppedFileIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
            readerCacheRef.current.clear();
            const blob = await new Promise((resolve) => flatCanvas.toBlob(resolve, 'image/jpeg', 0.94));
            if (blob) {
              croppedFilesRef.current.set(targetId, new File([blob], `cropped-${targetId}.jpg`, { type: 'image/jpeg' }));
            }
          }
          runAadhaarPipeline(customerFiles, targetId ? { fileId: targetId, canvas: flatCanvas } : [flatCanvas]);
        }}
      />
    </div>
  );
}
