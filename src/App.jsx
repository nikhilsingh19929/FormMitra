import React, { useState, useEffect, useRef } from 'react';
import { Zap, Lock, AlertCircle, Loader2, X, Download, IndianRupee, CalendarClock } from 'lucide-react';
import { STRINGS } from './i18n/strings';
import HeaderBar from './components/HeaderBar';
import WorkspaceTop from './components/HomeHub';
import EmptyHint from './components/EmptyHint';
import { isKnownMode } from './app/toolRegistry';
import { isBusinessDeskVisible } from './app/modeRegistry';
import { getApiEndpoint } from './config/domains';
import { loadBizState, saveBizState, createQuotationFromNote, recordPurchaseBill, mergeBizStates } from './core/bizmitraStore';
import BizMitraDesk from './components/BizMitraDesk';
import BusinessDocumentWorkspace from './components/BusinessDocumentWorkspace';
import { businessCopy } from './core/businessCopy';
import OperatorUtilityFooter from './components/OperatorUtilityFooter';
import BusinessTypePicker from './components/BusinessTypePicker';
import AuthModal from './components/AuthModal';
import { fetchMe, syncBizStateToCloud } from './utils/accountSync';
import AadhaarTool from './components/AadhaarTool';
import PhotoSignTool from './components/PhotoSignTool';
import PvcPrintTool from './components/PvcPrintTool';
import PdfShrinkTool from './components/PdfShrinkTool';
import ScannerTool from './components/ScannerTool';
import NoteExcelTool from './components/NoteExcelTool';
import ProModal from './components/ProModal';
import OperatorLedgerModal from './components/OperatorLedgerModal';
import DeadlineRadarModal from './components/DeadlineRadarModal';
import CardCropModal from './components/CardCropModal';
import ProcessingNotice from './components/ProcessingNotice';
import { loadLedgerEntries, saveLedgerEntries, summarizeLedger } from './utils/operatorLedger';
import { loadCustomDeadlines, saveCustomDeadlines } from './utils/deadlineRadar';
import { isVoiceSupported, startHindiVoiceRecognition } from './utils/voiceCommands';
import {
  getActiveBatchMeta,
  getBatchById,
  getLatestBatch,
  saveBatch,
  subscribeBatchSync,
  fileToBatchPageEntry,
  saveWorkspaceSnapshot,
  loadWorkspaceSnapshot,
  clearWorkspaceSnapshot,
  saveParkedCustomersToDb,
  loadParkedCustomersFromDb,
  computeContentSha256,
  expireCustomerData,
  wipeActiveCustomerData,
  getCustomerGeneration,
  getCachedOcrResult,
  saveCachedOcrResult,
} from './utils/whatsappBatchStore';
import { prepareDocumentAsync, detectDocumentCornersAsync, prepareCamScannerPage } from './utils/docPrep';
import { ChromeLogoIcon, WhatsAppIcon } from './components/AppIcons';
import { openPdfDocument, renderSinglePdfPage, loadImageFileToCanvas, extractDigitalPdfText } from './utils/pdfRenderer';
import { extractAadhaarFromCanvases } from './utils/aadhaarQr';
import { extractAadhaarViaOcr, parseAadhaarOcrText, mergeDocumentExtractions, runSinglePageOcrPass } from './utils/aadhaarOcr';
const loadTabAutofill = () => import('./utils/tabAutofill');
import { resolveUnknownFormLabels, saveCachedSiteFieldMap } from './utils/nanoFieldMapper';
import { readDocument, readVisionDocument, readUnifiedVisionDocument, routeWithConfidenceGate, isAiServiceError } from './utils/documentReader';
import { resolveStartupRoute } from './utils/startupRoute';
import { classifyDocument } from './utils/classifyDocument';
import { isFlagOn } from './config/flags';
import { classifyPageV2 } from './pipeline/classifyV2';
import { buildUnifiedCacheKey } from './pipeline/cache';
import { detectDualCardRegions } from './utils/docPrep';
import {
  parseWhatsAppTextPacket,
  detectPortalWorkflow,
  computeFormSchemaHash,
} from './core/customerPacket';
import {
  captureOriginalMetadata,
  assessInputQuality,
  classifyDocumentAndDefects,
  dewarpCurvedPageCanvas,
  runRestorationAndQualityLoopCanvas,
  extractGenericQrFromCanvases,
  analyzeDocumentLayoutAndTables,
  buildEvidenceBackedExtraction,
  crossCheckValuesAndTotals,
  detectConfidenceAndExceptions,
} from './utils/docPipeline';

function canvasToCompactUrl(canvas, maxDim = 960, mime = 'image/jpeg', quality = 0.86) {
  if (!canvas?.width || !canvas?.height) return '';
  const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
  if (scale === 1) return canvas.toDataURL(mime, quality);
  const tmp = document.createElement('canvas');
  tmp.width = Math.max(1, Math.round(canvas.width * scale));
  tmp.height = Math.max(1, Math.round(canvas.height * scale));
  tmp.getContext('2d').drawImage(canvas, 0, 0, tmp.width, tmp.height);
  const url = tmp.toDataURL(mime, quality);
  tmp.width = 0;
  tmp.height = 0;
  return url;
}

function buildFinalPipelineReport({
  extracted,
  originalMeta = null,
  inputQuality = null,
  classification = null,
  restoration = null,
  visualQuality = null,
  versions = null,
  qrData = null,
  genericQr = null,
  digitalPdfText = '',
  perEntryDocs = [],
}) {
  if (!extracted) return null;
  const isIdCard = ['aadhaar', 'pan', 'passport'].includes(extracted.docType);
  const layout = analyzeDocumentLayoutAndTables(extracted.ocrLines || [], extracted.rawOcrText || digitalPdfText || '', {
    skipTables: isIdCard,
  });
  const withEvidence = buildEvidenceBackedExtraction({
    extracted,
    qrData,
    digitalPdfText,
    layout,
    genericQr,
  });
  const crossChecks = crossCheckValuesAndTotals({
    extracted: withEvidence,
    qrData,
    tables: withEvidence.tables,
    keyValues: withEvidence.keyValues,
    perEntryDocs,
  });
  const confidence = detectConfidenceAndExceptions({
    inputQuality,
    visualQuality,
    extracted: withEvidence,
    crossChecks,
    layout,
  });
  return {
    extracted: withEvidence,
    originalMeta,
    inputQuality,
    classification,
    restoration,
    visualQuality,
    versions,
    layout,
    crossChecks,
    confidence,
  };
}

function parseRouteParamsFromUrl() {
  if (typeof window === 'undefined') {
    return { tool: '', workspace: '', batch: '', layout: '', shared: false };
  }
  const sp = new URLSearchParams(window.location.search);
  const view = sp.get('view') || '';
  const layout = sp.get('layout') || (view === 'scanner' ? 'fulltab' : '');
  const tool = sp.get('tool') || (view === 'scanner' ? 'scanner' : '');
  return {
    tool,
    workspace: sp.get('workspace') || '',
    batch: sp.get('batch') || '',
    layout,
    shared: sp.get('shared') === '1',
  };
}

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
  const initialRoute = useRef(resolveStartupRoute(
    parseRouteParamsFromUrl(),
    globalThis.performance?.getEntriesByType?.('navigation')?.[0]?.type || 'navigate'
  )).current;
  // Remembered operator preferences (kept across Next Customer!)
  // A phone set to Hindi starts in Hindi, but only until a language has been saved.
  const [lang, setLang] = useState(() =>
    readPref('fm_lang', (globalThis.navigator?.language || '').toLowerCase().startsWith('hi') ? 'hi' : 'en')
  );
  // Home-screen mode: 'both' (default) | 'cafe' | 'business'.
  const [mode, setMode] = useState(() => {
    const saved = readPref('fm_mode', 'both');
    return isKnownMode(saved) ? saved : 'both';
  });
  const [workspaceId, setWorkspaceId] = useState(
    () => initialRoute.workspace || `ws-${Date.now().toString(36)}`
  );
  const [activeTool, setActiveTool] = useState(
    () => initialRoute.tool || 'note_excel'
  );
  // Auto-route: uploads are detected first (ID -> Read & Fill, anything else -> Note -> Excel).
  // Any manual tool tap, or a tool forced by the URL, turns it off until the next customer.
  const autoRouteRef = useRef(!initialRoute.tool || initialRoute.tool === 'note_excel' || initialRoute.reloaded);
  const autoRouteIntakeRef = useRef(false);
  const [routeNotice, setRouteNotice] = useState(null);
  const [detectedKindInfo, setDetectedKindInfo] = useState(null);
  const [mixedBatchInfo, setMixedBatchInfo] = useState(null);
  const [precomputedNoteByEntry, setPrecomputedNoteByEntry] = useState({});
  const [isFullTabScanner, setIsFullTabScanner] = useState(
    () => initialRoute.layout === 'fulltab'
  );
  const [activeBatchId, setActiveBatchId] = useState(() => initialRoute.batch || '');
  const [selectedFileIds, setSelectedFileIds] = useState([]);
  const [noteEditsByDocKey, setNoteEditsByDocKey] = useState({});
  const [converterMode, setConverterMode] = useState('excel');
  const [businessDashboardRequest, setBusinessDashboardRequest] = useState(0);
  const [recoverySnapshot, setRecoverySnapshot] = useState(null);
  const [readerStatus, setReaderStatus] = useState('unknown'); // 'unknown' | 'available' | 'unavailable'
  const swPendingReloadRef = useRef(false);
  const swReloadedRef = useRef(false);
  const latestWsPayloadRef = useRef(null);
  const isHydratedRef = useRef(false);
  const [examPreset, setExamPreset] = useState(() => readPref('fm_exam', 'ssc'));
  const [customSpec, setCustomSpec] = useState(() =>
    readPref('fm_custom_spec', { width: 350, height: 450, minKB: 20, maxKB: 50 })
  );
  const [pdfTargetKB, setPdfTargetKB] = useState(() => readPref('fm_pdf_kb', 200));
  const [noteTriggerKey, setNoteTriggerKey] = useState(0);
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [cameraZoom, setCameraZoom] = useState(1);
  const [zoomRange, setZoomRange] = useState(null);
  const imageCaptureRef = useRef(null);

  // AI reading is enabled by default for smooth daily adoption; users can toggle to Local-only mode anytime.
  const [aiEnabled, setAiEnabled] = useState(() => readPref('fm_ai_enabled', true));
  const [bizState, setBizState] = useState(() => {
    const saved = loadBizState();
    if (!saved.businessProfile.businessType && readPref('fm_mode', '') === 'cafe') saved.businessProfile.businessType = 'cafe';
    return saved;
  });
  const toolMode = bizState.businessProfile.businessType === 'cafe' ? 'cafe' : 'business';
  const bizStateRef = useRef(bizState);
  bizStateRef.current = bizState;
  useEffect(() => {
    if (!businessDashboardRequest || activeTool !== 'note_excel') return;
    document.getElementById('business-dashboard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [businessDashboardRequest, activeTool]);
  const [authUser, setAuthUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [bizLastSyncedAt, setBizLastSyncedAt] = useState(null);
  const [bizSyncStatus, setBizSyncStatus] = useState('');
  const bizSyncApplyingRef = useRef(false);
  const bizSyncTimerRef = useRef(null);
  const [formFields, setFormFields] = useState(null);
  const [activePageMeta, setActivePageMeta] = useState(null);
  const [learnedSiteMap, setLearnedSiteMap] = useState({});
  const [perEntryDocs, setPerEntryDocs] = useState([]);
  const [roleAssignments, setRoleAssignments] = useState({});
  const [whatsAppText, setWhatsAppText] = useState('');
  const [preparedAttachments, setPreparedAttachments] = useState({});
  const [parkedCustomers, setParkedCustomers] = useState([]);
  const [isClearingCustomer, setIsClearingCustomer] = useState(false);
  const [customerStorageError, setCustomerStorageError] = useState('');
  const [startupReady, setStartupReady] = useState(false);
  const clearingCustomerRef = useRef(false);
  const [siteAccessNotice, setSiteAccessNotice] = useState('');
  const visionAbortRef = useRef(null);
  const readerCacheRef = useRef(new Map());
  const unifiedCacheRef = useRef(new Map());
  const shadowTelemetryRef = useRef([]);
  const classificationCacheRef = useRef(new Map());
  const precomputedNoteByEntryRef = useRef({});
  const localFileCacheRef = useRef(new Map());
  const croppedFilesRef = useRef(new Map());
  const rectifiedFilesRef = useRef(new Map());

  // Per-customer state (wiped cleanly on Next Customer)
  const [customerFiles, setCustomerFiles] = useState([]); // { id, file, name, isPdf, previewUrl, password }
  // Always-current mirrors of state. Uploads are async (hashing), so reading state captured at the start of
  // an upload lost files when two uploads overlapped. Intakes are also queued one at a time.
  const customerFilesRef = useRef([]);
  const selectedFileIdsRef = useRef([]);
  const activeBatchIdRef = useRef('');
  const intakeQueueRef = useRef(Promise.resolve());
  customerFilesRef.current = customerFiles;
  selectedFileIdsRef.current = selectedFileIds;
  activeBatchIdRef.current = activeBatchId;
  // The Note -> Excel tool stays mounted once opened, so switching tools does not cancel a running read.
  const noteToolOpenedRef = useRef((initialRoute.tool || 'note_excel') === 'note_excel');
  const openedToolsRef = useRef(new Set());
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
  const jobRef = useRef(job);
  jobRef.current = job;
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const runAadhaarPipelineRef = useRef(null);

  const [proOpen, setProOpen] = useState(false);
  const [proNotice, setProNotice] = useState('');
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [radarOpen, setRadarOpen] = useState(false);
  const [ledgerEntries, setLedgerEntries] = useState(() => loadLedgerEntries());
  const [customDeadlines, setCustomDeadlines] = useState(() => loadCustomDeadlines());
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState('');
  const voiceRecRef = useRef(null);
  const [extNotice, setExtNotice] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraShots, setCameraShots] = useState([]); // thumbnails of photos taken in this camera session
  const pendingShotsRef = useRef(0);
  const toolSigRef = useRef({}); // tool id -> signature of the files it last ran on (so switching tools never shows stale results)
  const cameraTargetRef = useRef('aadhaar');
  const [aadhaarCropState, setAadhaarCropState] = useState(null); // { fileId, isPdf, canvas }
  const [croppedFileIds, setCroppedFileIds] = useState([]);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const isExtension =
    typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
  const isAndroidApp =
    typeof window !== 'undefined' && Boolean(window.FormMitraAndroid);
  const [webBridgeReady, setWebBridgeReady] = useState(false);
  const pendingBridgeCallsRef = useRef(new Map());
  const incomingFilesRef = useRef(null);
  const t = STRINGS[lang] || STRINGS.en;

  useEffect(() => {
    document.documentElement.classList.toggle('fm-webapp', !isExtension);
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
  }, [isExtension, lang]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onProRequired = (ev) => {
      const msg = ev?.detail?.message || '';
      setProNotice(msg);
      setProOpen(true);
    };
    const onProActivated = () => {
      setProOpen(false);
      setProNotice('');
      setReaderStatus('unknown');
      readerCacheRef.current.clear();
      unifiedCacheRef.current.clear();
      const nextPre = { ...precomputedNoteByEntryRef.current };
      let changed = false;
      for (const [entryId, info] of Object.entries(nextPre)) {
        if (info?.aiError || info?.aiNote) {
          delete nextPre[entryId];
          changed = true;
        }
      }
      if (changed) {
        precomputedNoteByEntryRef.current = nextPre;
        setPrecomputedNoteByEntry(nextPre);
      }
      const selected = selectedFileIdsRef.current;
      const tray = selected.length
        ? customerFilesRef.current.filter((f) => selected.includes(f.id))
        : customerFilesRef.current;
      if (!tray.length) return;
      const retryPipeline = Boolean(
        jobRef.current?.error || jobRef.current?.active || activeToolRef.current === 'aadhaar'
      );
      if (retryPipeline) {
        setAiEnabled(true);
        setJob({ active: false, stage: '', progress: 0, error: '' });
        runAadhaarPipelineRef.current?.(tray, null, true, true);
      }
    };
    window.addEventListener('formmitra:pro-required', onProRequired);
    window.addEventListener('formmitra:pro-activated', onProActivated);
    return () => {
      window.removeEventListener('formmitra:pro-required', onProRequired);
      window.removeEventListener('formmitra:pro-activated', onProActivated);
    };
  }, []);

  // Website <-> Extension bridge detection & RPC response listener (Desktop web)
  useEffect(() => {
    if (isExtension || isAndroidApp || typeof window === 'undefined') return undefined;
    const onMessage = (event) => {
      if (event.source !== window || event.data?.channel !== 'FORMMITRA_EXT_BRIDGE') return;
      if (event.data?.event === 'BRIDGE_READY') {
        setWebBridgeReady(true);
        return;
      }
      const { id, response } = event.data || {};
      if (id && pendingBridgeCallsRef.current.has(id)) {
        const resolver = pendingBridgeCallsRef.current.get(id);
        pendingBridgeCallsRef.current.delete(id);
        resolver(response);
      }
    };
    window.addEventListener('message', onMessage);
    const pingId = `ping-${Date.now()}`;
    const timer = setTimeout(() => {
      window.postMessage({ channel: 'FORMMITRA_WEB_BRIDGE', action: 'PING', id: pingId }, window.location.origin);
    }, 150);
    pendingBridgeCallsRef.current.set(pingId, (resp) => {
      if (resp?.ok) setWebBridgeReady(true);
    });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };
  }, [isExtension, isAndroidApp]);

  const callExtensionBridge = (action, payload) => new Promise((resolve) => {
    if (typeof window === 'undefined' || !webBridgeReady) {
      resolve({ ok: false, reason: 'bridge_unavailable' });
      return;
    }
    const id = `fm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const timeout = setTimeout(() => {
      pendingBridgeCallsRef.current.delete(id);
      resolve({ ok: false, reason: 'bridge_timeout' });
    }, 6000);
    pendingBridgeCallsRef.current.set(id, (resp) => {
      clearTimeout(timeout);
      resolve(resp || { ok: false, reason: 'bridge_no_response' });
    });
    window.postMessage({ channel: 'FORMMITRA_WEB_BRIDGE', action, payload, id }, window.location.origin);
  });

  // Android Native App hooks: sync live extracted profile to Floating FM Assistant + accept Share intents
  useEffect(() => {
    if (!isAndroidApp || !aadhaarState?.data) return;
    try {
      const d = aadhaarState.data;
      const syncPayload = {
        ...d,
        fatherName: d.fatherName || (aadhaarState.coRole === 'father' ? d.careOf : ''),
        husbandName: aadhaarState.coRole === 'husband' ? d.careOf : d.husbandName || '',
        learnedMap: learnedSiteMap,
      };
      window.FormMitraAndroid.setProfileJson(JSON.stringify(syncPayload));
    } catch {
      // Non-fatal bridge sync error
    }
  }, [isAndroidApp, aadhaarState.data, aadhaarState.coRole, learnedSiteMap]);

  useEffect(() => {
    if (!isAndroidApp || typeof window === 'undefined') return undefined;
    window.__fmReceiveSharedFiles = (items) => {
      try {
        const files = (Array.isArray(items) ? items : []).map((it) => {
          const bin = atob(it.base64 || '');
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new File([bytes], it.name || `shared-${Date.now()}.jpg`, { type: it.mime || 'image/jpeg' });
        });
        if (files.length && incomingFilesRef.current) {
          incomingFilesRef.current(files);
        }
      } catch {
        // Ignore malformed share payload
      }
    };
    return () => {
      try { delete window.__fmReceiveSharedFiles; } catch { window.__fmReceiveSharedFiles = undefined; }
    };
  }, [isAndroidApp]);

  // URL Navigation sync (tool, workspace, batch, layout) + Back/Forward history listener
  const popstateNavRef = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !isHydratedRef.current) return;
    if (popstateNavRef.current) {
      popstateNavRef.current = false;
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('tool', activeTool);
    if (workspaceId) url.searchParams.set('workspace', workspaceId);
    if (activeBatchId && activeTool === 'scanner') {
      url.searchParams.set('batch', activeBatchId);
    } else if (activeTool !== 'scanner') {
      url.searchParams.delete('batch');
    }
    if (isFullTabScanner && activeTool === 'scanner') {
      url.searchParams.set('layout', 'fulltab');
    } else {
      url.searchParams.delete('layout');
      url.searchParams.delete('view');
    }
    url.searchParams.delete('shared');
    if (url.toString() !== window.location.href) {
      window.history.pushState({ tool: activeTool, workspaceId, activeBatchId, isFullTabScanner }, '', url.toString());
    }
  }, [activeTool, workspaceId, activeBatchId, isFullTabScanner, startupReady]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = () => {
      const r = parseRouteParamsFromUrl();
      popstateNavRef.current = true;
      if (r.tool) setActiveTool(r.tool);
      if (r.workspace) setWorkspaceId(r.workspace);
      setIsFullTabScanner(r.layout === 'fulltab' && (r.tool === 'scanner' || !r.tool));
      setActiveBatchId(r.batch || '');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Service worker registration & silent automatic update + cache cleanup (web/PWA only)
  const jobActiveRef = useRef(false);
  useEffect(() => {
    if (isExtension || typeof navigator === 'undefined') return undefined;
    if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return undefined;

    const triggerSafeReload = async () => {
      if (swReloadedRef.current) return;
      if (jobActiveRef.current) {
        swPendingReloadRef.current = true;
        return;
      }
      swReloadedRef.current = true;
      try {
        if (latestWsPayloadRef.current && !clearingCustomerRef.current) {
          await saveWorkspaceSnapshot(latestWsPayloadRef.current);
        }
      } catch {
        // Non-fatal
      }
      window.location.reload();
    };

    const hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      if (hadController) triggerSafeReload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    let regRef = null;
    let updateTimer = null;
    const checkUpdate = () => {
      regRef?.update?.().catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkUpdate();
    };

    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        regRef = reg;
        const activateWaiting = (worker) => {
          if (worker) worker.postMessage({ type: 'SKIP_WAITING' });
        };
        if (reg.waiting) activateWaiting(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const nextSw = reg.installing;
          if (!nextSw) return;
          nextSw.addEventListener('statechange', () => {
            if (nextSw.state === 'installed' && navigator.serviceWorker.controller) {
              activateWaiting(nextSw);
            }
          });
        });
        checkUpdate();
        updateTimer = window.setInterval(checkUpdate, 10 * 60 * 1000);
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('focus', checkUpdate);
      })
      .catch(() => {});

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      if (updateTimer) window.clearInterval(updateTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', checkUpdate);
    };
  }, [isExtension]);

  useEffect(() => {
    if (!aiEnabled) setReaderStatus('unknown');
  }, [aiEnabled]);

  const batchToTrayEntries = (batch) =>
    (batch?.pages || [])
      .filter((p) => p?.bytes)
      .map((p, idx) => {
        const isPdf = Boolean(p.isPdf || p.mimeType === 'application/pdf');
        const f = new File([p.bytes], p.name || `whatsapp-${idx + 1}.jpg`, {
          type: p.mimeType || (isPdf ? 'application/pdf' : 'image/jpeg'),
        });
        return {
          id: p.id || `wa-${Date.now()}-${idx}`,
          file: f,
          name: f.name,
          isPdf,
          contentHash: p.contentHash || '',
          previewUrl: isPdf ? '' : URL.createObjectURL(f),
          password: '',
        };
      });

  // Restore-Before-Write startup flow: hydrate URL-requested batch, WhatsApp/share batch, or saved workspace safely
  useEffect(() => {
    let alive = true;
    const generation = getCustomerGeneration();

    const hydrateStartup = async () => {
      try {
        await expireCustomerData();
        const parked = await loadParkedCustomersFromDb();
        if (!alive || generation !== getCustomerGeneration()) return;
        if (alive && parked.length) setParkedCustomers(parked);

        const route = initialRoute;
        const meta = await getActiveBatchMeta();
        const recentWhatsapp =
          !route.reloaded && meta?.batchId && meta.source === 'whatsapp' && Date.now() - (meta.updatedAt || 0) < 5 * 60 * 1000;

        if (route.batch || route.shared || recentWhatsapp) {
          const targetBatch = route.batch ? await getBatchById(route.batch) : await getLatestBatch();
          if (!alive || generation !== getCustomerGeneration()) return;
          if (alive && targetBatch?.pages?.length) {
            const entries = batchToTrayEntries(targetBatch);
            setCustomerFiles(entries);
            setSelectedFileIds(entries.map((e) => e.id));
            setActiveBatchId(targetBatch.id);
            setActiveTool('scanner');
            setRecoverySnapshot(null);
            isHydratedRef.current = true;
            return;
          }
        }

        const savedWs = await loadWorkspaceSnapshot();
        if (!alive || generation !== getCustomerGeneration()) return;
        if (alive && savedWs) {
          const hasWork = Boolean(
            savedWs.files?.length ||
              savedWs.aadhaarState?.data ||
              Object.keys(savedWs.noteEditsByDocKey || {}).length
          );
          if (hasWork) {
            const sameWorkspaceReload = Boolean(route.workspace && route.workspace === savedWs.workspaceId);
            if (sameWorkspaceReload) {
              localFileCacheRef.current.clear();
              croppedFilesRef.current = new Map(savedWs.croppedEntries || []);
              rectifiedFilesRef.current = new Map(savedWs.rectifiedEntries || []);
              setWorkspaceId(savedWs.workspaceId);
              setCustomerFiles(savedWs.files || []);
              setSelectedFileIds(
                savedWs.selectedFileIds?.length ? savedWs.selectedFileIds : (savedWs.files || []).map((f) => f.id)
              );
              setActiveTool(route.tool || savedWs.activeTool || 'note_excel');
              setActiveBatchId(savedWs.activeBatchId || '');
              setCroppedFileIds(savedWs.croppedFileIds || []);
              if (savedWs.aadhaarState) setAadhaarState(savedWs.aadhaarState);
              setPerEntryDocs(savedWs.perEntryDocs || []);
              setRoleAssignments(savedWs.roleAssignments || {});
              setWhatsAppText(savedWs.whatsAppText || '');
              setNoteEditsByDocKey(savedWs.noteEditsByDocKey || {});
              // Reload starts in Excel while restoring the saved files/edits.
            } else {
              // Fresh launch: offer explicit "Recover previous work" instead of silently opening old customer
              setRecoverySnapshot(savedWs);
            }
          }
        }
      } catch {
        if (alive) setCustomerStorageError('Customer storage cleanup failed. Retry Clear & Next before continuing.');
      } finally {
        if (alive) { isHydratedRef.current = true; setStartupReady(true); }
      }
    };

    hydrateStartup();

    const unsub = subscribeBatchSync(async (ev) => {
      if (!alive || !ev) return;
      if (ev.type === 'CUSTOMER_WIPED') { handleClearAll(false); return; }
      if (ev.type === 'BATCH_UPDATED' && ev.sender === 'whatsapp') {
        const b = ev.batchId ? await getBatchById(ev.batchId) : await getLatestBatch();
        if (!alive || !b?.pages?.length) return;
        const entries = batchToTrayEntries(b);
        setCustomerFiles(entries);
        setSelectedFileIds(entries.map((e) => e.id));
        setActiveBatchId(b.id);
        setActiveTool('scanner');
        setRecoverySnapshot(null);
      }
    });

    return () => {
      alive = false;
      unsub();
    };
  }, []);

  // Persist workspace ONLY after startup restoration finishes (Restore-Before-Write guarantee)
  useEffect(() => {
    jobActiveRef.current = job.active;
    if (!job.active && swPendingReloadRef.current && !swReloadedRef.current) {
      swPendingReloadRef.current = false;
      swReloadedRef.current = true;
      window.location.reload();
      return undefined;
    }
    if (!isHydratedRef.current || job.active || recoverySnapshot) return undefined;
    const hasWork = Boolean(
      customerFiles.length ||
        aadhaarState?.data ||
        whatsAppText.trim() ||
        Object.keys(noteEditsByDocKey || {}).length
    );
    const snapshot = hasWork
      ? {
          workspaceId,
          customerLabel: aadhaarState?.data?.name || customerFiles[0]?.name || 'Customer',
          activeTool,
          layout: isFullTabScanner ? 'fulltab' : 'panel',
          activeBatchId,
          selectedFileIds,
          croppedFileIds,
          aadhaarState,
          perEntryDocs,
          roleAssignments,
          whatsAppText,
          noteEditsByDocKey,
          converterMode,
          files: customerFiles,
          croppedEntries: Array.from(croppedFilesRef.current.entries()),
          rectifiedEntries: Array.from(rectifiedFilesRef.current.entries()),
        }
      : null;
    latestWsPayloadRef.current = snapshot;
    const timer = setTimeout(() => {
      if (clearingCustomerRef.current) return;
      if (!snapshot) {
        clearWorkspaceSnapshot();
        return;
      }
      saveWorkspaceSnapshot(snapshot);
    }, 280);
    return () => clearTimeout(timer);
  }, [
    workspaceId,
    activeTool,
    isFullTabScanner,
    activeBatchId,
    customerFiles,
    selectedFileIds,
    croppedFileIds,
    aadhaarState,
    perEntryDocs,
    roleAssignments,
    whatsAppText,
    noteEditsByDocKey,
    converterMode,
    job.active,
    recoverySnapshot,
  ]);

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
  useEffect(() => writePref('fm_mode', mode), [mode]);
  useEffect(() => writePref('fm_ai_enabled', aiEnabled), [aiEnabled]);
  useEffect(() => {
    saveBizState(bizState);
    if (!authUser) return undefined;
    if (bizSyncApplyingRef.current) {
      bizSyncApplyingRef.current = false;
      return undefined;
    }
    clearTimeout(bizSyncTimerRef.current);
    bizSyncTimerRef.current = setTimeout(() => {
      syncBizStateToCloud(bizStateRef.current, { isExtension })
        .then((res) => {
          if (res?.updatedAt) setBizLastSyncedAt(res.updatedAt);
        })
        .catch(() => {});
    }, 1200);
    return () => clearTimeout(bizSyncTimerRef.current);
  }, [bizState, authUser, isExtension]);

  useEffect(() => {
    let cancelled = false;
    fetchMe({ isExtension })
      .then(({ user }) => {
        if (!cancelled && user) setAuthUser(user);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isExtension]);

  useEffect(() => {
    if (!authUser) return undefined;
    let cancelled = false;
    syncBizStateToCloud(bizStateRef.current, { isExtension })
      .then((res) => {
        if (cancelled || !res?.state) return;
        const merged = mergeBizStates(res.state, bizStateRef.current);
        bizSyncApplyingRef.current = true;
        setBizState(merged);
        setBizLastSyncedAt(res.updatedAt || Date.now());
        setBizSyncStatus('');
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [authUser?.id, isExtension]);
  useEffect(() => writePref('fm_converter_mode', converterMode), [converterMode]);
  useEffect(() => writePref('fm_exam', examPreset), [examPreset]);
  useEffect(() => writePref('fm_custom_spec', customSpec), [customSpec]);
  useEffect(() => writePref('fm_pdf_kb', pdfTargetKB), [pdfTargetKB]);
  useEffect(() => saveLedgerEntries(ledgerEntries), [ledgerEntries]);
  useEffect(() => saveCustomDeadlines(customDeadlines), [customDeadlines]);

  const voiceSupported = isVoiceSupported();
  const handleVoiceToggle = () => {
    if (voiceListening && voiceRecRef.current) {
      try { voiceRecRef.current.stop(); } catch {}
      setVoiceListening(false);
      return;
    }
    setVoiceFeedback('');
    setVoiceListening(true);
    voiceRecRef.current = startHindiVoiceRecognition({
      lang: 'hi-IN',
      onResult: (transcript, cmd) => {
        setVoiceFeedback(transcript ? `"${transcript}"` : '');
        if (cmd?.kind === 'tool') {
          handleSelectAction(cmd.tool);
        } else if (cmd?.kind === 'action') {
          if (cmd.action === 'open_ledger') setLedgerOpen(true);
          else if (cmd.action === 'open_radar') setRadarOpen(true);
          else if (cmd.action === 'fill_form') handleTriggerFill(false);
          else if (cmd.action === 'clear_all') handleClearAll(true);
        } else if (cmd?.kind === 'set_field' && cmd.field && cmd.value) {
          setAadhaarState((prev) => ({
            ...prev,
            data: { ...(prev.data || { docType: 'aadhaar' }), [cmd.field]: cmd.value },
          }));
          if (activeTool !== 'aadhaar') handleSelectAction('aadhaar');
        }
        setTimeout(() => setVoiceFeedback(''), 4000);
      },
      onError: () => {
        setVoiceListening(false);
      },
      onEnd: () => {
        setVoiceListening(false);
      },
    });
  };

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
    imageCaptureRef.current = null;
    setTorchOn(false);
    setHasTorch(false);
    setZoomRange(null);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
  };

  const openCamera = async (fallbackNativePicker) => {
    setJob((j) => ({ ...j, error: '' }));
    cameraTargetRef.current = autoRouteRef.current ? null : activeTool;
    setCameraShots([]);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1440 } },
      });
      streamRef.current = stream;
      const track = stream.getVideoTracks?.()[0];
      if (track) {
        if (typeof window !== 'undefined' && 'ImageCapture' in window) {
          try {
            imageCaptureRef.current = new window.ImageCapture(track);
          } catch {
            imageCaptureRef.current = null;
          }
        }
        const caps = track.getCapabilities?.() || {};
        setHasTorch(Boolean(caps.torch));
        if (caps.focusMode?.includes?.('continuous') && track.applyConstraints) {
          track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        }
        if (caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number') {
          setZoomRange({ min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.2 });
          setCameraZoom(caps.zoom.min);
        }
      }
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 60);
    } catch {
      if (typeof fallbackNativePicker === 'function') {
        fallbackNativePicker();
      } else {
        setJob((j) => ({ ...j, error: '' }));
      }
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track?.applyConstraints) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      // Torch unsupported on this device
    }
  };

  const changeCameraZoom = async (val) => {
    const z = Number(val);
    setCameraZoom(z);
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track?.applyConstraints) return;
    try {
      await track.applyConstraints({ advanced: [{ zoom: z }] });
    } catch {
      // Ignore zoom constraint failure
    }
  };

  // Takes a photo from the live preview and keeps the camera open, so several pages can be shot back to back.
  // Photos are added to the tray instantly (no OCR is started until "Done"), so there is nothing to wait for.
  const snapCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const thumb = (() => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = Math.round((64 * canvas.height) / canvas.width);
      c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.6);
    })();
    setCameraShots((prev) => [...prev, thumb]);
    pendingShotsRef.current += 1;
    canvas.toBlob(
      (blob) => {
        canvas.width = 0;
        canvas.height = 0;
        if (!blob) {
          pendingShotsRef.current -= 1;
          return;
        }
        const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
        intakeFiles([file], { targetTool: cameraTargetRef.current, source: 'camera', skipRun: true }).finally(() => {
          pendingShotsRef.current -= 1;
        });
      },
      'image/jpeg',
      0.9
    );
  };

  const closeCamera = async () => {
    const shots = cameraShots.length;
    stopCamera();
    setCameraOpen(false);
    setCameraShots([]);
    if (shots === 0) return;
    // One single run for everything shot in this session, once the last photo has been stored.
    for (let i = 0; i < 100 && pendingShotsRef.current > 0; i++) await new Promise((r) => setTimeout(r, 30));
    await intakeQueueRef.current;
    const tray = customerFilesRef.current;
    if (tray.length) runSelectedAction(cameraTargetRef.current || 'aadhaar', tray);
  };

  /**
   * Canonical single file-intake entry point across Upload, Drop, Camera, Paste, Scanner, and Mobile Share.
   * Preserves original files, computes SHA-256 content hashes, populates Scanner immediately when active/targeted,
   * and binds explicit `selectedFileIds` so cross-tool routing never processes the wrong files.
   */
  const intakeFiles = (fileList, opts = {}) => {
    const valid = Array.from(fileList || []).filter(Boolean);
    if (!valid.length) return Promise.resolve();
    const run = () => intakeFilesNow(valid, opts);
    const next = intakeQueueRef.current.then(run, run);
    intakeQueueRef.current = next.catch(() => {});
    return next;
  };

  const intakeFilesNow = async (valid, opts = {}) => {

    const isAutoRouting = Boolean(!opts.targetTool && autoRouteRef.current);
    const targetTool = opts.targetTool || (isAutoRouting ? 'aadhaar' : activeTool);
    if (isAutoRouting) autoRouteIntakeRef.current = true;
    const selectOnly = Boolean(opts.selectOnly);
    const source = opts.source || 'local';
    if (clearingCustomerRef.current || customerStorageError) return;
    const generation = getCustomerGeneration();
    if (opts.converterMode) setConverterMode(opts.converterMode);
    setRecoverySnapshot(null);

    // Intake is serialized, so this is the current tray for duplicate detection.
    const currentTray = customerFilesRef.current;
    const seenHashes = new Set(currentTray.map((entry) => entry.contentHash).filter(Boolean));
    const candidates = await Promise.all(valid.map(async (file, idx) => {
      const isPdf = file.type === 'application/pdf' || (file.name || '').toLowerCase().endsWith('.pdf');
      let contentHash = '';
      try { contentHash = await computeContentSha256(file); } catch { /* don't guess from filename/size */ }
      return { id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`, file, name: file.name, isPdf, contentHash, password: '', source };
    }));
    if (generation !== getCustomerGeneration()) return;
    const newEntries = [];
    for (const entry of candidates) {
      if (entry.contentHash && seenHashes.has(entry.contentHash)) continue;
      if (entry.contentHash) seenHashes.add(entry.contentHash);
      entry.previewUrl = entry.isPdf ? '' : URL.createObjectURL(entry.file);
      newEntries.push(entry);
    }
    if (!newEntries.length) return;
    const currentSelected = selectedFileIdsRef.current;
    const nextTray = [...currentTray, ...newEntries];
    const newIds = newEntries.map((e) => e.id);
    const nextSelectedIds = selectOnly
      ? newIds
      : Array.from(new Set([...(currentSelected.length ? currentSelected : currentTray.map((f) => f.id)), ...newIds]));

    customerFilesRef.current = nextTray;
    selectedFileIdsRef.current = nextSelectedIds;
    setCustomerFiles(nextTray);
    setSelectedFileIds(nextSelectedIds);
    const isSilentAutoRoute = Boolean(autoRouteIntakeRef.current && activeTool === 'note_excel' && !opts.targetTool);
    if (targetTool !== activeTool && !isSilentAutoRoute) setActiveTool(targetTool);
    if (targetTool !== 'scanner' && isFullTabScanner && !isSilentAutoRoute) setIsFullTabScanner(false);

    // Selecting WA Scan and uploading MUST populate Scanner batch immediately
    if (targetTool === 'scanner') {
      try {
        const pageEntries = [];
        for (let i = 0; i < newEntries.length; i++) {
          const entry = newEntries[i];
          const pg = await fileToBatchPageEntry(entry.file, i);
          pg.id = entry.id;
          pg.source = source;
          pageEntries.push(pg);
        }
        const existingBatchId = activeBatchIdRef.current;
        const existingBatch = existingBatchId ? await getBatchById(existingBatchId) : null;
        const nextBatch = existingBatch
          ? {
              ...existingBatch,
              activePageId: existingBatch.activePageId || pageEntries[0].id,
              pages: [...(existingBatch.pages || []), ...pageEntries],
            }
          : {
              id: `local-${Date.now()}`,
              createdAt: Date.now(),
              updatedAt: Date.now(),
              source,
              activePageId: pageEntries[0].id,
              pages: pageEntries,
            };
        await saveBatch(nextBatch, isFullTabScanner ? 'fulltab' : 'sidepanel', generation);
        if (generation !== getCustomerGeneration()) return;
        activeBatchIdRef.current = nextBatch.id;
        setActiveBatchId(nextBatch.id);
      } catch {
        // Non-fatal fallback
      }
      return;
    }

    if (opts.skipRun) return; // camera session: one run when the camera is closed
    const targetedEntries = selectOnly ? newEntries : nextTray.filter((e) => nextSelectedIds.includes(e.id));
    runSelectedAction(targetTool, targetedEntries.length ? targetedEntries : nextTray);
  };

  const handleIncomingFiles = (fileList) => intakeFiles(fileList, { ...(autoRouteRef.current ? {} : { targetTool: activeTool }), source: 'upload' });
  incomingFilesRef.current = handleIncomingFiles;

  const handleToggleSelectFile = (fileId) => {
    setSelectedFileIds((prev) => {
      const base = prev.length ? prev : customerFiles.map((f) => f.id);
      if (base.includes(fileId)) {
        const filtered = base.filter((id) => id !== fileId);
        return filtered.length ? filtered : base;
      }
      return [...base, fileId];
    });
  };

  const handleRemoveFile = (id) => {
    const liveTray = customerFilesRef.current;
    const target = liveTray.find((f) => f.id === id);
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    visionAbortRef.current?.abort();
    jobIdRef.current += 1;
    localFileCacheRef.current.delete(id);
    readerCacheRef.current.delete(id);
    unifiedCacheRef.current.delete(id);
    classificationCacheRef.current.delete(id);
    if (target?.contentHash) classificationCacheRef.current.delete(target.contentHash);
    delete precomputedNoteByEntryRef.current[id];
    setPrecomputedNoteByEntry({ ...precomputedNoteByEntryRef.current });
    croppedFilesRef.current.delete(id);
    rectifiedFilesRef.current.delete(id);
    setCroppedFileIds((prev) => prev.filter((cid) => cid !== id));
    const remaining = liveTray.filter((f) => f.id !== id);
    customerFilesRef.current = remaining;
    setCustomerFiles(remaining);
    setSelectedFileIds((prev) => prev.filter((sid) => sid !== id));
    if (remaining.length === 0) {
      setJob({ active: false, stage: '', progress: 0, error: '' });
      setPwdPrompt(null);
      setRouteNotice(null);
      setDetectedKindInfo(null);
      setMixedBatchInfo(null);
      setPerEntryDocs([]);
      setAadhaarState({ data: null, coRole: '', fillStatus: '', canUndo: false });
      setNoteEditsByDocKey({});
    } else {
      setPwdPrompt((prev) => (prev?.fileId === id ? null : prev));
      setMixedBatchInfo(null);
      if (activeTool === 'aadhaar') {
        runAadhaarPipeline(remaining);
      } else {
        setJob({ active: false, stage: '', progress: 0, error: '' });
      }
    }
  };

  const handleClearAll = async (deleteData = true) => {
    if (clearingCustomerRef.current) return;
    clearingCustomerRef.current = true;
    setIsClearingCustomer(true);
    setCustomerStorageError('');
    const wipe = deleteData === false ? Promise.resolve() : wipeActiveCustomerData();
    visionAbortRef.current?.abort();
    readerCacheRef.current.clear();
    unifiedCacheRef.current.clear();
    classificationCacheRef.current.clear();
    precomputedNoteByEntryRef.current = {};
    setPrecomputedNoteByEntry({});
    setDetectedKindInfo(null);
    setMixedBatchInfo(null);
    localFileCacheRef.current.clear();
    croppedFilesRef.current.clear();
    rectifiedFilesRef.current.clear();
    setCroppedFileIds([]);
    setFormFields(null);
    setPerEntryDocs([]);
    setRoleAssignments({});
    setWhatsAppText('');
    setPreparedAttachments({});
    setNoteEditsByDocKey({});
    setSelectedFileIds([]);
    setActiveBatchId('');
    selectedFileIdsRef.current = [];
    activeBatchIdRef.current = '';
    noteToolOpenedRef.current = true;
    openedToolsRef.current.clear();
    setIsFullTabScanner(false);
    setRecoverySnapshot(null);
    autoRouteRef.current = true;
    autoRouteIntakeRef.current = false;
    setRouteNotice(null);
    setActiveTool('note_excel');
    jobIdRef.current += 1; // Immediately cancel running work
    customerFilesRef.current.forEach((f) => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
    });
    customerFilesRef.current = [];
    setCustomerFiles([]);
    setJob({ active: false, stage: '', progress: 0, error: '' });
    setPwdPrompt(null);
    setPwdInput('');
    setAadhaarState({ data: null, coRole: '', fillStatus: '', canUndo: false });
    const freshWs = `ws-${Date.now().toString(36)}`;
    setWorkspaceId(freshWs);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('batch');
      url.searchParams.delete('layout');
      url.searchParams.delete('view');
      url.searchParams.set('workspace', freshWs);
      window.history.replaceState({}, '', url.toString());
    }
    try { await wipe; }
    catch (error) {
      console.error('Customer wipe failed', error);
      setCustomerStorageError('Customer data could not be fully erased. Retry Clear & Next before continuing.');
    } finally {
      clearingCustomerRef.current = false;
      setIsClearingCustomer(false);
    }
  };

  const handleRecoverPreviousWork = () => {
    const ws = recoverySnapshot;
    if (!ws) return;
    setRecoverySnapshot(null);
    localFileCacheRef.current.clear();
    croppedFilesRef.current = new Map(ws.croppedEntries || []);
    rectifiedFilesRef.current = new Map(ws.rectifiedEntries || []);
    setWorkspaceId(ws.workspaceId || `ws-${Date.now().toString(36)}`);
    setCustomerFiles(ws.files || []);
    setSelectedFileIds(ws.selectedFileIds?.length ? ws.selectedFileIds : (ws.files || []).map((f) => f.id));
    setActiveBatchId(ws.activeBatchId || '');
    setCroppedFileIds(ws.croppedFileIds || []);
    setAadhaarState(ws.aadhaarState || { data: null, coRole: '', fillStatus: '', canUndo: false });
    setPerEntryDocs(ws.perEntryDocs || []);
    setRoleAssignments(ws.roleAssignments || {});
    setWhatsAppText(ws.whatsAppText || '');
    setNoteEditsByDocKey(ws.noteEditsByDocKey || {});
    if (ws.converterMode) setConverterMode(ws.converterMode);
    setActiveTool(ws.activeTool || 'note_excel');
  };

  const handleParkCurrent = () => {
    if (!customerFiles.length && !aadhaarState.data && !whatsAppText.trim() && !Object.keys(noteEditsByDocKey).length) return;
    const snap = {
      id: `cust-${Date.now()}`,
      workspaceId,
      label: aadhaarState.data?.name || customerFiles[0]?.name || 'Customer',
      files: customerFiles,
      selectedFileIds,
      activeBatchId,
      aadhaarState,
      perEntryDocs,
      roleAssignments,
      whatsAppText,
      preparedAttachments,
      noteEditsByDocKey,
      converterMode,
      activeTool,
      croppedFileIds,
      croppedEntries: Array.from(croppedFilesRef.current.entries()),
      rectifiedEntries: Array.from(rectifiedFilesRef.current.entries()),
      parkedAt: Date.now(),
    };
    const nextParked = [snap, ...parkedCustomers];
    setParkedCustomers(nextParked);
    saveParkedCustomersToDb(nextParked);
    visionAbortRef.current?.abort();
    jobIdRef.current += 1;
    readerCacheRef.current.clear();
    localFileCacheRef.current.clear();
    croppedFilesRef.current.clear();
    rectifiedFilesRef.current.clear();
    setCroppedFileIds([]);
    setPerEntryDocs([]);
    setRoleAssignments({});
    setWhatsAppText('');
    setPreparedAttachments({});
    setNoteEditsByDocKey({});
    setSelectedFileIds([]);
    setActiveBatchId('');
    setCustomerFiles([]);
    setJob({ active: false, stage: '', progress: 0, error: '' });
    setAadhaarState({ data: null, coRole: '', fillStatus: '', canUndo: false });
    setWorkspaceId(`ws-${Date.now().toString(36)}`);
  };

  const handleResumeParked = (parkId) => {
    const target = parkedCustomers.find((p) => p.id === parkId);
    if (!target) return;
    visionAbortRef.current?.abort();
    jobIdRef.current += 1;
    const nextParked = parkedCustomers.filter((p) => p.id !== parkId);
    setParkedCustomers(nextParked);
    saveParkedCustomersToDb(nextParked);
    localFileCacheRef.current.clear();
    croppedFilesRef.current = new Map(target.croppedEntries || []);
    rectifiedFilesRef.current = new Map(target.rectifiedEntries || []);
    setWorkspaceId(target.workspaceId || target.id || `ws-${Date.now().toString(36)}`);
    setCustomerFiles(target.files || []);
    setSelectedFileIds(target.selectedFileIds?.length ? target.selectedFileIds : (target.files || []).map((f) => f.id));
    setActiveBatchId(target.activeBatchId || '');
    setAadhaarState(target.aadhaarState || { data: null, coRole: '', fillStatus: '', canUndo: false });
    setPerEntryDocs(target.perEntryDocs || []);
    setRoleAssignments(target.roleAssignments || {});
    setWhatsAppText(target.whatsAppText || '');
    setPreparedAttachments(target.preparedAttachments || {});
    setNoteEditsByDocKey(target.noteEditsByDocKey || {});
    if (target.converterMode) setConverterMode(target.converterMode);
    setCroppedFileIds(target.croppedFileIds || []);
    setActiveTool(target.activeTool || 'note_excel');
    setRecoverySnapshot(null);
  };

  const handleWhatsAppTextChange = (nextText) => {
    setWhatsAppText(nextText);
    const hints = parseWhatsAppTextPacket(nextText);
    if (perEntryDocs.length > 0) {
      const merged = mergeDocumentExtractions(perEntryDocs, { roleAssignments, textHints: hints });
      if (merged) {
        setAadhaarState((prev) => {
          const prevRep = prev.pipelineReport || {};
          const nextRep = buildFinalPipelineReport({
            extracted: merged,
            originalMeta: prevRep.originalMeta,
            inputQuality: prevRep.inputQuality,
            classification: prevRep.classification,
            restoration: prevRep.restoration,
            visualQuality: prevRep.visualQuality,
            versions: prevRep.versions,
            perEntryDocs,
          });
          return { ...prev, data: nextRep?.extracted || merged, pipelineReport: nextRep };
        });
      }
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
        setAadhaarState((prev) => {
          const prevRep = prev.pipelineReport || {};
          const nextRep = buildFinalPipelineReport({
            extracted: merged,
            originalMeta: prevRep.originalMeta,
            inputQuality: prevRep.inputQuality,
            classification: prevRep.classification,
            restoration: prevRep.restoration,
            visualQuality: prevRep.visualQuality,
            versions: prevRep.versions,
            perEntryDocs,
          });
          return { ...prev, data: nextRep?.extracted || merged, pipelineReport: nextRep, fillStatus: '' };
        });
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

  if (activeTool === 'note_excel') noteToolOpenedRef.current = true;
  if (['photo', 'pvc', 'pdf'].includes(activeTool)) openedToolsRef.current.add(activeTool);

  const activeCustomerFiles =
    selectedFileIds.length > 0 && customerFiles.some((f) => selectedFileIds.includes(f.id))
      ? customerFiles.filter((f) => selectedFileIds.includes(f.id))
      : customerFiles;

  const handleSelectAction = (toolId) => {
    autoRouteRef.current = false;
    autoRouteIntakeRef.current = false;
    setRouteNotice(null);
    // A running ID read must not keep the screen busy (or jump to another tool) after the operator picked something else.
    if (toolId !== 'aadhaar' && job.active) cancelJob();
    setActiveTool(toolId);
    if (toolId !== 'scanner' && isFullTabScanner) {
      setIsFullTabScanner(false);
    }
    const targetFiles = activeCustomerFiles;
    if (targetFiles.length > 0) {
      if (toolId === 'scanner' && !activeBatchId) {
        const generation = getCustomerGeneration();
        (async () => {
          try {
            const pageEntries = [];
            for (let i = 0; i < targetFiles.length; i++) {
              const entry = targetFiles[i];
              if (!entry?.file) continue;
              const pg = await fileToBatchPageEntry(entry.file, i);
              pg.id = entry.id;
              pg.source = entry.source || 'local';
              pageEntries.push(pg);
            }
            if (pageEntries.length) {
              const nextBatch = {
                id: `local-${Date.now()}`,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                source: 'local',
                activePageId: pageEntries[0].id,
                pages: pageEntries,
              };
              await saveBatch(nextBatch, isFullTabScanner ? 'fulltab' : 'sidepanel', generation);
              if (generation !== getCustomerGeneration()) return;
              setActiveBatchId(nextBatch.id);
            }
          } catch {
            // Non-fatal
          }
        })();
      }
      // Run a tool only when the files it last saw differ from the files selected now. This replaces the old
      // "first time only" checks, which showed old results for new photos after switching tools.
      const sig = targetFiles.map((f) => f.id).join(',');
      const stale = toolSigRef.current[toolId] !== sig;
      if (stale && toolId !== 'scanner') runSelectedAction(toolId, targetFiles);
    }
  };

  const runSelectedAction = (toolId, tray) => {
    toolSigRef.current[toolId] = tray.map((f) => f.id).join(',');
    if (toolId === 'aadhaar') {
      runAadhaarPipeline(tray);
    } else if (toolId === 'photo') {
      setPhotoTriggerKey((k) => k + 1);
    } else if (toolId === 'pvc') {
      setPvcTriggerKey((k) => k + 1);
    } else if (toolId === 'pdf') {
      setPdfTriggerKey((k) => k + 1);
    } else if (toolId === 'note_excel') {
      setNoteTriggerKey((k) => k + 1);
    }
  };

  const handleSendScannedToTool = (toolId, scannedFiles) => {
    intakeFiles(scannedFiles, {
      targetTool: toolId,
      selectOnly: true,
      source: 'scanner',
    });
  };

  const runAadhaarPipeline = async (tray, cropOverride = null, readingMode = aiEnabled, forceFresh = false) => {
    const preCroppedCanvases = Array.isArray(cropOverride) ? cropOverride : null;
    const singleCropOverride = cropOverride && !Array.isArray(cropOverride) && cropOverride.canvas ? cropOverride : null;
    if (!tray.length && !preCroppedCanvases?.length && !singleCropOverride) return;
    visionAbortRef.current?.abort();
    const controller = new AbortController();
    visionAbortRef.current = controller;
    const myJobId = ++jobIdRef.current;
    const shouldAutoRoute = autoRouteRef.current && autoRouteIntakeRef.current;
    autoRouteIntakeRef.current = false;
    setMixedBatchInfo(null);
    setPwdPrompt(null);
    setJob({ active: true, stage: t.aadhaarScanning, progress: 5, error: '' });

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
        const effectiveFile =
          (readingMode ? rectifiedFilesRef.current.get(entry.id) : null) ||
          croppedFilesRef.current.get(entry.id) ||
          entry.file;
        const usePdf = entry.isPdf && !croppedFilesRef.current.has(entry.id) && !rectifiedFilesRef.current.has(entry.id);
        const list = [];
        let digitalText = '';
        if (usePdf) {
          const opened = await openPdfDocument(effectiveFile, entry.password || '');
          if (opened.needsPassword) {
            return { needsPassword: true, incorrect: opened.incorrect, entry, canvases: [], digitalText: '' };
          }
          const pageCap = Math.min(opened.totalPages, 2);
          digitalText = await extractDigitalPdfText(opened.pdf, pageCap);
          const pdfScale = readingMode ? 2.2 : 2.8;
          for (let p = 1; p <= pageCap; p++) {
            list.push(await renderSinglePdfPage(opened.pdf, p, pdfScale));
          }
          await opened.pdf.destroy?.();
        } else {
          const rawImg = await loadImageFileToCanvas(effectiveFile, readingMode ? 1600 : 2400);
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

      const readEntryPages = (pages, { cacheKey = null, ocrOpts = {} } = {}) =>
        readDocument(pages, {
          aiEnabled: readingMode,
          signal: controller.signal,
          readQr: async (pg) => {
            const qr = await extractAadhaarFromCanvases(pg);
            if (qr) {
              latestQrData = qr;
              return { ...qr, docType: 'aadhaar', format: t.qrReadLabel };
            }
            const gqr = await extractGenericQrFromCanvases(pg);
            if (gqr) latestGenericQr = gqr;
            return null;
          },
          readVision: async (pg, { alreadyCamCleaned = false } = {}) => {
            const prepped = [];
            try {
              const slices = pg.slice(0, 4);
              const aiCanvases = alreadyCamCleaned
                ? slices
                : await Promise.all(
                    slices.map(async (c) => {
                      const p = await prepareCamScannerPage(c, 'id-card', { maxDim: 1400 });
                      prepped.push(p);
                      return p.canvas;
                    })
                  );
              if (aiCanvases[0] && !latestVersions?.colourUrl) {
                const camPreview = canvasToCompactUrl(aiCanvases[0], 960);
                latestVersions = {
                  originalUrl: latestVersions?.originalUrl || camPreview,
                  colourUrl: camPreview,
                  grayscaleUrl: latestVersions?.grayscaleUrl || '',
                  textUrl: latestVersions?.textUrl || '',
                };
              }
              const res = await readVisionDocument(aiCanvases, {
                endpoint: getApiEndpoint('/api/read-document', { overrideUrl: import.meta.env.VITE_DOCUMENT_READER_URL, isExtension }),
                token: '',
                maxDim: 1280,
                quality: 0.82,
                timeoutMs: 38_000,
                retryTransient: true,
                forceFresh,
                signal: controller.signal,
                cache: readerCacheRef.current,
                cacheKey,
              });
              setReaderStatus('available');
              return res;
            } catch (err) {
              if (err?.name !== 'AbortError') setReaderStatus('unavailable');
              throw err;
            } finally {
              prepped.forEach((p) => p.release());
            }
          },
          readLocal: (pg) =>
            extractAadhaarViaOcr(
              pg,
              (pct) => {
                if (jobIdRef.current === myJobId) setJob((j) => ({ ...j, progress: pct }));
              },
              () => jobIdRef.current !== myJobId,
              { ocrLang: lang === 'hi' ? 'eng+hin' : 'eng', ...ocrOpts }
            ),
          onStage: (stage) => {
            if (jobIdRef.current === myJobId) {
              setJob((j) => ({
                ...j,
                stage: stage === 'vision' ? t.aiReadingStage : stage === 'local' ? t.aadhaarOcrRunning : t.aadhaarScanning,
                progress: stage === 'vision' ? Math.max(j.progress || 0, 45) : stage === 'local' ? Math.max(j.progress || 0, 25) : Math.max(j.progress || 0, 10),
              }));
            }
          },
        });

      let extracted = null;
      let latestOriginalMeta = null;
      let latestInputQuality = null;
      let latestClassification = null;
      let latestRestoration = null;
      let latestVisualQuality = null;
      let latestVersions = null;
      let latestDigitalText = '';
      let latestQrData = null;
      let latestGenericQr = null;
      let latestPerEntryDocs = [];
      let isMixedAutoBatch = false;
      // Declared here (not inside the else-block below) because the auto-route step after that block reads it too.
      const entryClassifications = [];

      if (preCroppedCanvases) {
        const canvases = [...preCroppedCanvases];
        if (canvases[0] && tray[0]) {
          const fc = canvases[0];
          latestOriginalMeta = captureOriginalMetadata(tray[0], fc.width, fc.height);
          const fcRgba = fc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, fc.width, fc.height).data;
          latestInputQuality = assessInputQuality(fcRgba, fc.width, fc.height, { isPdf: tray[0].isPdf });
          latestClassification = classifyDocumentAndDefects(fcRgba, fc.width, fc.height, latestInputQuality, {
            isDigitalPdf: false,
            kind: 'id-card',
          });
          latestVersions = {
            originalUrl: canvasToCompactUrl(fc, 960),
            colourUrl: '',
            grayscaleUrl: '',
            textUrl: '',
          };
        }
        extracted = await readEntryPages(canvases, { cacheKey: null });
        canvases.forEach((c) => {
          c.width = 0;
          c.height = 0;
        });
        latestPerEntryDocs = extracted ? [extracted] : [];
        setPerEntryDocs(latestPerEntryDocs);
      } else {
        if (forceFresh) {
          readerCacheRef.current.clear();
          unifiedCacheRef.current.clear();
          tray.forEach((entry) => {
            localFileCacheRef.current.delete(entry.id);
            classificationCacheRef.current.delete(entry.id);
            if (entry.contentHash) classificationCacheRef.current.delete(entry.contentHash);
            delete precomputedNoteByEntryRef.current[entry.id];
            croppedFilesRef.current.delete(entry.id);
          });
          setCroppedFileIds([]);
        }
        const entryDocsList = [];
        // Industry fast-path: batch multi-file uploads (<= 4 files) into ONE API call instead of 1 call per file,
        // while keeping QR-decoded cards & digital PDFs at 0 API calls and running fast CamScanner prep first.
        const handledBatchIds = new Set();
        if (readingMode && !singleCropOverride && tray.length >= 2 && tray.length <= 4) {
          const decodedItems = [];
          for (const entry of tray) {
            if (jobIdRef.current !== myJobId) return;
            const rawCanvases = await decodeEntryCanvases(entry);
            if (jobIdRef.current !== myJobId) {
              rawCanvases.canvases.forEach((c) => { c.width = 0; c.height = 0; });
              return;
            }
            if (rawCanvases.needsPassword) {
              decodedItems.forEach((d) => d.raw.canvases.forEach((c) => { c.width = 0; c.height = 0; }));
              setJob({ active: false, stage: '', progress: 0, error: '' });
              setPwdPrompt({ fileId: entry.id, fileName: entry.name, incorrect: rawCanvases.incorrect, retryAction: 'aadhaar' });
              return;
            }
            if (rawCanvases.canvases[0] && !latestOriginalMeta) {
              const firstC = rawCanvases.canvases[0];
              latestOriginalMeta = captureOriginalMetadata(entry, firstC.width, firstC.height);
              const firstCtx = firstC.getContext('2d', { willReadFrequently: true });
              const firstRgba = firstCtx.getImageData(0, 0, firstC.width, firstC.height).data;
              latestInputQuality = assessInputQuality(firstRgba, firstC.width, firstC.height, { isPdf: entry.isPdf });
              latestClassification = classifyDocumentAndDefects(firstRgba, firstC.width, firstC.height, latestInputQuality, {
                isDigitalPdf: Boolean(rawCanvases.digitalText && rawCanvases.digitalText.length >= 60),
                kind: 'id-card',
              });
            }
            const qr = await extractAadhaarFromCanvases(rawCanvases.canvases);
            let isRuledOrHw = false;
            if (!qr && rawCanvases.canvases[0]) {
              const c0 = rawCanvases.canvases[0];
              const q0 = assessInputQuality(c0.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c0.width, c0.height).data, c0.width, c0.height, { isPdf: entry.isPdf });
              const isPortraitPage = c0.height > c0.width * 1.15;
              isRuledOrHw = Boolean(Number(q0?.handwritingScore || 0) >= 0.45 || (q0?.isRuled && isPortraitPage));
            }
            decodedItems.push({ entry, raw: rawCanvases, qr, isRuledOrHw });
          }

          const anyQrFound = decodedItems.some((d) => Boolean(d.qr));
          const batchTargets = decodedItems.filter((d) => !d.qr && !(d.raw.digitalText && d.raw.digitalText.trim().length >= 30));
          const allSameKind = batchTargets.length >= 2 && (anyQrFound || batchTargets.every((d) => d.isRuledOrHw === batchTargets[0].isRuledOrHw));

          if ((batchTargets.length >= 2 || (anyQrFound && batchTargets.length >= 1)) && (!shouldAutoRoute || allSameKind)) {
            for (const item of decodedItems) {
              if (item.qr) {
                latestQrData = item.qr;
                const qrDoc = { ...item.qr, docType: 'aadhaar', format: t.qrReadLabel, entryId: item.entry.id, entryName: item.entry.name };
                entryDocsList.push(qrDoc);
                entryClassifications.push({ id: item.entry.id, ...classifyDocument({ qr: item.qr }) });
                handledBatchIds.add(item.entry.id);
              }
            }
            const camPreps = [];
            const camCanvases = [];
            const camPreviews = [];
            for (const item of batchTargets) {
              const kind = shouldAutoRoute && !anyQrFound ? 'document-page' : 'id-card';
              const maxDim = shouldAutoRoute && !anyQrFound ? 1500 : 1400;
              // Keep 1 representative canvas per file when >4 total pages so all uploaded files fit in 1 request.
              const rawSlices = item.raw.canvases.length > 1 && batchTargets.length >= 3
                ? [item.raw.canvases[0]]
                : item.raw.canvases;
              const pagePreps = await Promise.all(rawSlices.map((c) => prepareCamScannerPage(c, kind, { maxDim })));
              pagePreps.forEach((p) => {
                camPreps.push(p);
                if (camCanvases.length < 4) camCanvases.push(p.canvas);
              });
              const purl = pagePreps[0]?.canvas ? canvasToCompactUrl(pagePreps[0].canvas, 960) : '';
              camPreviews.push(purl);
              if (!latestVersions && purl) {
                latestVersions = {
                  originalUrl: canvasToCompactUrl(item.raw.canvases[0], 960),
                  colourUrl: purl,
                  grayscaleUrl: '',
                  textUrl: '',
                };
              }
            }
            const batchHash = batchTargets.map((d) => d.entry.contentHash || d.entry.id).join('|');
            if (shouldAutoRoute && !anyQrFound) {
              const unifiedBatchKey = buildUnifiedCacheKey({ contentHash: batchHash, mode: 'auto', schemaVersion: 4 });
              const cachedBatch = !forceFresh ? await getCachedOcrResult(unifiedBatchKey).catch(() => null) : null;
              if (cachedBatch) unifiedCacheRef.current.set(unifiedBatchKey, cachedBatch);
              let unifiedBatch = cachedBatch || null;
              let unifiedBatchErr = '';
              if (!unifiedBatch) {
                try {
                  if (jobIdRef.current === myJobId) setJob((j) => ({ ...j, stage: t.aiReadingStage, progress: Math.max(j.progress || 0, 45) }));
                  unifiedBatch = await readUnifiedVisionDocument(camCanvases, {
                    endpoint: getApiEndpoint('/api/read-document', { overrideUrl: import.meta.env.VITE_DOCUMENT_READER_URL, isExtension }),
                    token: '',
                    maxDim: 1500,
                    quality: 0.84,
                    timeoutMs: 48_000,
                    retryTransient: true,
                    forceFresh,
                    translateToEnglish: true,
                    signal: controller.signal,
                    cache: unifiedCacheRef.current,
                    cacheKey: unifiedBatchKey,
                  });
                  if (unifiedBatch && unifiedBatch.family && unifiedBatch.family !== 'unknown') {
                    saveCachedOcrResult(unifiedBatchKey, unifiedBatch).catch(() => {});
                  }
                } catch (err) {
                  if (err?.name === 'AbortError') {
                    camPreps.forEach((p) => p.release());
                    decodedItems.forEach((d) => d.raw.canvases.forEach((c) => { c.width = 0; c.height = 0; }));
                    throw err;
                  }
                  unifiedBatchErr = err?.message || 'AI reader unavailable';
                }
              }
              if (unifiedBatch?.family === 'id' && unifiedBatch?.document) {
                setReaderStatus('available');
                setDetectedKindInfo({ kind: unifiedBatch.kind || 'aadhaar', family: 'id' });
                entryDocsList.push({ ...unifiedBatch.document, cropPreviewUrl: camPreviews[0] || '', entryId: batchTargets[0].entry.id, entryName: batchTargets.map((d) => d.entry.name).join(' + ') });
                batchTargets.forEach((d) => {
                  entryClassifications.push({ id: d.entry.id, kind: unifiedBatch.kind || 'aadhaar', family: 'id', confidence: 0.9, needsAi: false });
                  handledBatchIds.add(d.entry.id);
                });
              } else if (unifiedBatch?.family === 'note_excel' && unifiedBatch?.note) {
                setReaderStatus('available');
                setDetectedKindInfo({ kind: unifiedBatch.kind || 'note', family: 'note_excel' });
                batchTargets.forEach((d, idx) => {
                  precomputedNoteByEntryRef.current[d.entry.id] = {
                    precomputedAi: { ...unifiedBatch.note, provider: unifiedBatch.provider },
                    batchPageNum: idx + 1,
                    croppedPreviewUrl: camPreviews[idx] || '',
                  };
                  entryClassifications.push({ id: d.entry.id, kind: unifiedBatch.kind || 'note', family: 'note_excel', confidence: 0.9, needsAi: false });
                  handledBatchIds.add(d.entry.id);
                });
              } else if (unifiedBatchErr && batchTargets.every((d) => d.isRuledOrHw)) {
                setReaderStatus('unavailable');
                setDetectedKindInfo({ kind: 'note', family: 'note_excel' });
                batchTargets.forEach((d, idx) => {
                  precomputedNoteByEntryRef.current[d.entry.id] = { aiError: unifiedBatchErr, croppedPreviewUrl: camPreviews[idx] || '' };
                  entryClassifications.push({ id: d.entry.id, kind: 'note', family: 'note_excel', confidence: 0.6, needsAi: false });
                  handledBatchIds.add(d.entry.id);
                });
              }
            } else {
              const idBatchKey = `id::v3::${batchHash}`;
              const cachedIdBatch = !forceFresh ? await getCachedOcrResult(idBatchKey).catch(() => null) : null;
              if (cachedIdBatch) readerCacheRef.current.set(idBatchKey, cachedIdBatch);
              let idBatchDoc = cachedIdBatch || null;
              if (!idBatchDoc) {
                try {
                  if (jobIdRef.current === myJobId) setJob((j) => ({ ...j, stage: t.aiReadingStage, progress: Math.max(j.progress || 0, 45) }));
                  idBatchDoc = await readVisionDocument(camCanvases, {
                    endpoint: getApiEndpoint('/api/read-document', { overrideUrl: import.meta.env.VITE_DOCUMENT_READER_URL, isExtension }),
                    token: '',
                    maxDim: 1280,
                    quality: 0.82,
                    timeoutMs: 38_000,
                    retryTransient: true,
                    forceFresh,
                    signal: controller.signal,
                    cache: readerCacheRef.current,
                    cacheKey: idBatchKey,
                  });
                  setReaderStatus('available');
                  if (idBatchDoc) saveCachedOcrResult(idBatchKey, idBatchDoc).catch(() => {});
                } catch (err) {
                  if (err?.name === 'AbortError') {
                    camPreps.forEach((p) => p.release());
                    decodedItems.forEach((d) => d.raw.canvases.forEach((c) => { c.width = 0; c.height = 0; }));
                    throw err;
                  }
                  setReaderStatus('unavailable');
                }
              }
              if (idBatchDoc) {
                entryDocsList.push({ ...idBatchDoc, cropPreviewUrl: camPreviews[0] || '', entryId: batchTargets[0].entry.id, entryName: batchTargets.map((d) => d.entry.name).join(' + ') });
                batchTargets.forEach((d) => {
                  entryClassifications.push({ id: d.entry.id, kind: idBatchDoc.docType || 'aadhaar', family: 'id', confidence: 0.9, needsAi: false });
                  handledBatchIds.add(d.entry.id);
                });
              }
            }
            camPreps.forEach((p) => p.release());
          }
          decodedItems.forEach((d) => d.raw.canvases.forEach((c) => { c.width = 0; c.height = 0; }));
        }

        for (const entry of tray) {
          if (jobIdRef.current !== myJobId) return;
          if (handledBatchIds.has(entry.id)) continue;
          if (singleCropOverride && entry.id === singleCropOverride.fileId) {
            let docRes = await readEntryPages([singleCropOverride.canvas], { cacheKey: null });
            singleCropOverride.canvas.width = 0;
            singleCropOverride.canvas.height = 0;
            if (jobIdRef.current !== myJobId) return;
            if (docRes) {
              docRes = { ...docRes, entryId: entry.id, entryName: entry.name };
              if (!readingMode) localFileCacheRef.current.set(entry.id, docRes);
              entryDocsList.push(docRes);
            }
            continue;
          }
          if (!readingMode) {
            const cachedDoc = localFileCacheRef.current.get(entry.id);
            if (cachedDoc) {
              entryDocsList.push(cachedDoc);
              continue;
            }
          }
          const rawCanvases = await decodeEntryCanvases(entry);
          if (jobIdRef.current !== myJobId) {
            rawCanvases.canvases.forEach((c) => { c.width = 0; c.height = 0; });
            return;
          }
          if (rawCanvases.needsPassword) {
            setJob({ active: false, stage: '', progress: 0, error: '' });
            setPwdPrompt({ fileId: entry.id, fileName: entry.name, incorrect: rawCanvases.incorrect, retryAction: 'aadhaar' });
            return;
          }

          if (rawCanvases.canvases[0] && !latestOriginalMeta) {
            const firstC = rawCanvases.canvases[0];
            latestOriginalMeta = captureOriginalMetadata(entry, firstC.width, firstC.height);
            const firstCtx = firstC.getContext('2d', { willReadFrequently: true });
            const firstRgba = firstCtx.getImageData(0, 0, firstC.width, firstC.height).data;
            latestInputQuality = assessInputQuality(firstRgba, firstC.width, firstC.height, { isPdf: entry.isPdf });
            latestClassification = classifyDocumentAndDefects(firstRgba, firstC.width, firstC.height, latestInputQuality, {
              isDigitalPdf: Boolean(rawCanvases.digitalText && rawCanvases.digitalText.length >= 60),
              kind: 'id-card',
            });
          }

          let docRes = null;
          if (readingMode && shouldAutoRoute) {
            if (rawCanvases.digitalText) latestDigitalText = rawCanvases.digitalText;
            const origUrl = rawCanvases.canvases[0] ? canvasToCompactUrl(rawCanvases.canvases[0], 960) : '';
            if (!latestVersions && origUrl) {
              latestVersions = { originalUrl: origUrl, colourUrl: '', grayscaleUrl: '', textUrl: '' };
            }

            const classCacheKey = entry.contentHash || entry.id;
            const unifiedPersistKey = entry.contentHash
              ? buildUnifiedCacheKey({ contentHash: classCacheKey, mode: 'auto', schemaVersion: 4 })
              : null;
            const persistedUnified = unifiedPersistKey && !forceFresh
              ? await getCachedOcrResult(unifiedPersistKey).catch(() => null)
              : null;
            if (persistedUnified) {
              unifiedCacheRef.current.set(unifiedPersistKey, persistedUnified);
            }
            const idCacheKey = entry.contentHash ? `id::v3::${entry.contentHash}` : entry.id;
            const persistedId = !forceFresh && entry.contentHash
              ? await getCachedOcrResult(idCacheKey).catch(() => null)
              : null;
            if (persistedId) {
              readerCacheRef.current.set(idCacheKey, persistedId);
            }
            const readIdFastCached = async (pg, customCacheKey = idCacheKey) => {
              if (jobIdRef.current === myJobId) setJob((j) => ({ ...j, stage: t.aiReadingStage, progress: Math.max(j.progress || 0, 45) }));
              const out = await readVisionDocument(pg.slice(0, 4), {
                endpoint: getApiEndpoint('/api/read-document', { overrideUrl: import.meta.env.VITE_DOCUMENT_READER_URL, isExtension }),
                token: '',
                maxDim: 1280,
                quality: 0.82,
                timeoutMs: 38_000,
                retryTransient: true,
                forceFresh,
                signal: controller.signal,
                cache: readerCacheRef.current,
                cacheKey: customCacheKey,
              });
              if (customCacheKey && out) saveCachedOcrResult(customCacheKey, out).catch(() => {});
              return out;
            };
            const readUnifiedCached = async (pg, customPersistKey = unifiedPersistKey) => {
              if (jobIdRef.current === myJobId) setJob((j) => ({ ...j, stage: t.aiReadingStage, progress: Math.max(j.progress || 0, 45) }));
              const out = await readUnifiedVisionDocument(pg, {
                endpoint: getApiEndpoint('/api/read-document', { overrideUrl: import.meta.env.VITE_DOCUMENT_READER_URL, isExtension }),
                token: '',
                maxDim: 1500,
                quality: 0.84,
                timeoutMs: 48_000,
                retryTransient: true,
                forceFresh,
                translateToEnglish: true,
                signal: controller.signal,
                cache: unifiedCacheRef.current,
                cacheKey: customPersistKey || entry.id,
              });
              if (customPersistKey && out && out.family && out.family !== 'unknown') {
                saveCachedOcrResult(customPersistKey, out).catch(() => {});
              }
              return out;
            };
            const qr = await extractAadhaarFromCanvases(rawCanvases.canvases);
            if (jobIdRef.current !== myJobId) {
              rawCanvases.canvases.forEach((c) => { c.width = 0; c.height = 0; });
              return;
            }
            if (qr) {
              latestQrData = qr;
              const qrClass = classifyDocument({ qr });
              classificationCacheRef.current.set(classCacheKey, qrClass);
              setDetectedKindInfo({ kind: qrClass.kind, family: qrClass.family });
              entryClassifications.push({ id: entry.id, ...qrClass });
              docRes = { ...qr, docType: 'aadhaar', format: t.qrReadLabel };
            } else if (rawCanvases.digitalText && rawCanvases.digitalText.trim().length >= 30) {
              const gate = await routeWithConfidenceGate({
                classifyInput: {
                  text: rawCanvases.digitalText,
                  ...(isFlagOn('FM_CLASSIFIER_V2') || isFlagOn('FM_SHADOW')
                    ? {
                        imageStats: {
                          isRuled: Boolean(latestInputQuality?.isRuled),
                          handwritingScore: Number(latestInputQuality?.handwritingScore || 0),
                        },
                      }
                    : {}),
                },
                classificationCache: classificationCacheRef.current,
                cacheKey: classCacheKey,
                forceFresh,
                aiEnabled: readingMode,
                canvases: rawCanvases.canvases.slice(0, 4),
                signal: controller.signal,
                onClassified: (cls) => {
                  if (jobIdRef.current === myJobId) setDetectedKindInfo({ kind: cls.kind, family: cls.family });
                  if (isFlagOn('FM_SHADOW')) {
                    const shadowCls = classifyPageV2({
                      text: rawCanvases.digitalText,
                      isRuled: Boolean(latestInputQuality?.isRuled),
                      handwritingScore: Number(latestInputQuality?.handwritingScore || 0),
                    });
                    shadowTelemetryRef.current = shadowTelemetryRef.current.slice(-19).concat([{
                      legacyKind: cls.kind,
                      v2Kind: shadowCls.docType,
                      match: cls.family === shadowCls.family,
                      ts: Date.now(),
                    }]);
                  }
                },
                readUnified: readUnifiedCached,
                readIdVision: readIdFastCached,
              });
              entryClassifications.push({ id: entry.id, ...gate.classification });
              if (gate.unified?.family === 'id' && gate.unified?.document) {
                docRes = gate.unified.document;
              } else if (gate.unified?.family === 'note_excel' && gate.unified?.note) {
                precomputedNoteByEntryRef.current[entry.id] = {
                  precomputedAi: { ...gate.unified.note, provider: gate.unified.provider },
                  croppedPreviewUrl: origUrl,
                };
              } else if (gate.classification.family === 'id' || gate.classification.family === 'unknown') {
                const parsedDigital = parseAadhaarOcrText(rawCanvases.digitalText, {});
                docRes = { ...parsedDigital, format: 'Digital PDF Text', ...(gate.readerNotice ? { readerNotice: gate.readerNotice } : {}) };
              }
            } else {
              // Fast CamScanner prep (<250ms) + direct 1-call unified AI (eliminates slow pre-AI Tesseract loop).
              const camPreps = await Promise.all(
                rawCanvases.canvases.slice(0, 4).map((c) => prepareCamScannerPage(c, 'document-page', { maxDim: 1500 }))
              );
              const camCanvases = camPreps.map((p) => p.canvas);
              const camPreviewUrl = camCanvases[0] ? canvasToCompactUrl(camCanvases[0], 960) : origUrl;
              if (camPreviewUrl) {
                latestVersions = {
                  originalUrl: latestVersions?.originalUrl || origUrl,
                  colourUrl: camPreviewUrl,
                  grayscaleUrl: latestVersions?.grayscaleUrl || '',
                  textUrl: latestVersions?.textUrl || '',
                };
              }
              let unifiedOut = null;
              let unifiedError = '';
              try {
                unifiedOut = await readUnifiedCached(camCanvases, unifiedPersistKey || entry.id);
              } catch (err) {
                if (err?.name === 'AbortError') {
                  camPreps.forEach((p) => p.release());
                  throw err;
                }
                unifiedOut = null;
                unifiedError = err?.message || 'AI reader unavailable';
              }
              if (unifiedOut?.family === 'id' && unifiedOut?.document) {
                setReaderStatus('available');
                entryClassifications.push({ id: entry.id, kind: unifiedOut.kind || 'aadhaar', family: 'id', confidence: 0.9, needsAi: false });
                setDetectedKindInfo({ kind: unifiedOut.kind || 'aadhaar', family: 'id' });
                docRes = { ...unifiedOut.document, cropPreviewUrl: camPreviewUrl };
              } else if (unifiedOut?.family === 'note_excel' && unifiedOut?.note) {
                setReaderStatus('available');
                entryClassifications.push({ id: entry.id, kind: unifiedOut.kind || 'note', family: 'note_excel', confidence: 0.9, needsAi: false });
                setDetectedKindInfo({ kind: unifiedOut.kind || 'note', family: 'note_excel' });
                precomputedNoteByEntryRef.current[entry.id] = {
                  precomputedAi: { ...unifiedOut.note, provider: unifiedOut.provider },
                  croppedPreviewUrl: camPreviewUrl,
                };
              } else if (unifiedError && (latestInputQuality?.isRuled || Number(latestInputQuality?.handwritingScore || 0) >= 0.45)) {
                setReaderStatus('unavailable');
                precomputedNoteByEntryRef.current[entry.id] = {
                  aiError: unifiedError,
                  croppedPreviewUrl: camPreviewUrl,
                };
                entryClassifications.push({ id: entry.id, kind: 'note', family: 'note_excel', confidence: 0.6, needsAi: false });
                setDetectedKindInfo({ kind: 'note', family: 'note_excel' });
              } else {
                if (unifiedError) setReaderStatus('unavailable');
                if (jobIdRef.current === myJobId) setJob((j) => ({ ...j, stage: t.aadhaarOcrRunning }));
                const ocrFallback = await runSinglePageOcrPass(
                  camCanvases,
                  (pct) => { if (jobIdRef.current === myJobId) setJob((j) => ({ ...j, progress: pct })); },
                  () => jobIdRef.current !== myJobId,
                  { ocrLang: lang === 'hi' ? 'eng+hin' : 'eng' }
                );
                if (jobIdRef.current !== myJobId) {
                  camPreps.forEach((p) => p.release());
                  rawCanvases.canvases.forEach((c) => { c.width = 0; c.height = 0; });
                  return;
                }
                const cls = classifyDocument({
                  text: ocrFallback.text,
                  words: ocrFallback.words,
                  ocrConfidence: ocrFallback.avgConfidence,
                  imageStats: {
                    width: ocrFallback.pageWidth,
                    height: ocrFallback.pageHeight,
                    isRuled: Boolean(latestInputQuality?.isRuled),
                    handwritingScore: Number(latestInputQuality?.handwritingScore || 0),
                  },
                });
                entryClassifications.push({ id: entry.id, ...cls });
                setDetectedKindInfo({ kind: cls.kind, family: cls.family });
                precomputedNoteByEntryRef.current[entry.id] = {
                  precomputedOcr: ocrFallback,
                  aiNote: unifiedError,
                  croppedPreviewUrl: camPreviewUrl || ocrFallback.cropPreviewUrl || origUrl,
                };
                if (cls.family !== 'note_excel') {
                  docRes = await extractAadhaarViaOcr(camCanvases, null, () => jobIdRef.current !== myJobId, {
                    ocrLang: lang === 'hi' ? 'eng+hin' : 'eng',
                    precomputedOcr: ocrFallback,
                  });
                  if (unifiedError && docRes) docRes = { ...docRes, readerNotice: unifiedError };
                }
              }
              camPreps.forEach((p) => p.release());
            }
            rawCanvases.canvases.forEach((c) => {
              c.width = 0;
              c.height = 0;
            });
          } else if (readingMode) {
            if (rawCanvases.digitalText) latestDigitalText = rawCanvases.digitalText;
            const origUrl = rawCanvases.canvases[0] ? canvasToCompactUrl(rawCanvases.canvases[0], 960) : '';
            if (!latestVersions && origUrl) {
              latestVersions = {
                originalUrl: origUrl,
                colourUrl: '',
                grayscaleUrl: '',
                textUrl: '',
              };
            }
            const idPersistKey = entry.contentHash ? `id::v3::${entry.contentHash}` : entry.id;
            const persistedId = !forceFresh && entry.contentHash
              ? await getCachedOcrResult(idPersistKey).catch(() => null)
              : null;
            if (persistedId) {
              readerCacheRef.current.set(idPersistKey, persistedId);
            }
            docRes = await readEntryPages(rawCanvases.canvases, { cacheKey: idPersistKey });
            if (docRes && entry.contentHash && docRes.sourceType === 'vision') {
              saveCachedOcrResult(idPersistKey, docRes).catch(() => {});
            }
            rawCanvases.canvases.forEach((c) => {
              c.width = 0;
              c.height = 0;
            });
          } else {
            // B -> T: Digital PDF Text & QR Extraction (Shortest Reliable Path)
            if (rawCanvases.digitalText && rawCanvases.digitalText.length >= 60) {
              latestDigitalText = rawCanvases.digitalText;
              const vectorParsed = parseAadhaarOcrText(rawCanvases.digitalText, {});
              if (vectorParsed && vectorParsed.docType !== 'unknown' && (vectorParsed.name || vectorParsed.dob || vectorParsed.panNumber || vectorParsed.aadhaarNumber)) {
                const qrRes = await extractAadhaarFromCanvases(rawCanvases.canvases);
                const genericQr = qrRes ? null : await extractGenericQrFromCanvases(rawCanvases.canvases);
                latestQrData = qrRes;
                latestGenericQr = genericQr;
                docRes = qrRes
                  ? { ...vectorParsed, ...qrRes, docType: 'aadhaar', format: t.qrReadLabel }
                  : { ...vectorParsed, format: 'Digital PDF Text' };
                if (!latestVersions && rawCanvases.canvases[0]) {
                  const origUrl = canvasToCompactUrl(rawCanvases.canvases[0], 960);
                  latestVersions = { originalUrl: origUrl, colourUrl: origUrl, grayscaleUrl: '', textUrl: '' };
                }
                rawCanvases.canvases.forEach((c) => { c.width = 0; c.height = 0; });
              }
            }

            if (!docRes) {
              // E -> F -> G -> H(I,J,K,L,M) -> N -> O -> P -> Q/R retry loop
              const ocrPages = [];
              const sourceWidths = [];
              const cropPreviewUrls = [];
              let allPreparedCleanly = true;

              for (const rc of rawCanvases.canvases) {
                const origPreviewUrl = !latestVersions ? canvasToCompactUrl(rc, 960) : '';
                const prep = await prepareDocumentAsync(rc, 'id-card', { scanMode: 'original' });
                const rectCanvas = prep.rectifiedCanvas || prep.canvas;

                // G: Curved Page Dewarping (for uncropped full document pages only; rigid ID cards stay un-dewarped)
                const dewarpedRes = !prep.wasCropped && latestClassification?.docCategory === 'document-page'
                  ? dewarpCurvedPageCanvas(rectCanvas)
                  : { canvas: rectCanvas, wasDewarped: false, maxCurvePx: 0 };
                const geomCanvas = dewarpedRes.canvas || rectCanvas;

                // H -> N -> O -> P -> Q/R bounded restoration + quality gate
                const loopRes = runRestorationAndQualityLoopCanvas(
                  geomCanvas,
                  latestClassification?.defects || [],
                  { maxRetries: 2 }
                );
                const visCanvas = loopRes?.colourCanvas || geomCanvas;

                if (!latestVersions && loopRes) {
                  latestRestoration = {
                    appliedModules: loopRes.appliedModules,
                    dewarped: dewarpedRes.wasDewarped,
                    attemptCount: loopRes.attemptCount,
                    retried: loopRes.retried,
                    retryHistory: loopRes.retryHistory,
                  };
                  latestVisualQuality = loopRes.assessment;
                  latestVersions = {
                    originalUrl: origPreviewUrl,
                    colourUrl: canvasToCompactUrl(loopRes.colourCanvas, 960),
                    grayscaleUrl: canvasToCompactUrl(loopRes.grayscaleCanvas, 960),
                    textUrl: canvasToCompactUrl(loopRes.textCanvas, 960, 'image/png'),
                  };
                }
                if (loopRes?.grayscaleCanvas && loopRes.grayscaleCanvas !== visCanvas) {
                  loopRes.grayscaleCanvas.width = 0;
                  loopRes.grayscaleCanvas.height = 0;
                }
                if (loopRes?.textCanvas && loopRes.textCanvas !== visCanvas) {
                  loopRes.textCanvas.width = 0;
                  loopRes.textCanvas.height = 0;
                }
                if (dewarpedRes.wasDewarped && geomCanvas !== rectCanvas) {
                  geomCanvas.width = 0;
                  geomCanvas.height = 0;
                }

                ocrPages.push(rectCanvas);
                sourceWidths.push(prep.sourceWidth || rc.width);
                if (!prep.wasCropped) allPreparedCleanly = false;

                cropPreviewUrls.push(canvasToCompactUrl(visCanvas, 640, 'image/jpeg', 0.85));

                if (prep.wasCropped && rectCanvas !== rc) {
                  rc.width = 0;
                  rc.height = 0;
                  if (!croppedFilesRef.current.has(entry.id)) {
                    const blob = await new Promise((resolve) => visCanvas.toBlob(resolve, 'image/jpeg', 0.94));
                    if (blob) {
                      croppedFilesRef.current.set(entry.id, new File([blob], `prepared-${entry.id}.jpg`, { type: 'image/jpeg' }));
                    }
                  }
                  if (!rectifiedFilesRef.current.has(entry.id)) {
                    const rectBlob = await new Promise((resolve) => rectCanvas.toBlob(resolve, 'image/jpeg', 0.94));
                    if (rectBlob) {
                      rectifiedFilesRef.current.set(entry.id, new File([rectBlob], `rectified-${entry.id}.jpg`, { type: 'image/jpeg' }));
                    }
                  }
                }
              }

              // T (QR) + S (OCR / Handwriting)
              docRes = await readEntryPages(ocrPages, {
                ocrOpts: { sourceWidths, cropPreviewUrls, alreadyPrepared: allPreparedCleanly },
              });
              ocrPages.forEach((c) => { c.width = 0; c.height = 0; });
            }
          }
          if (jobIdRef.current !== myJobId) return;
          if (docRes) {
            docRes = { ...docRes, entryId: entry.id, entryName: entry.name };
            if (!readingMode) localFileCacheRef.current.set(entry.id, docRes);
            entryDocsList.push(docRes);
          }
        }
        setPrecomputedNoteByEntry({ ...precomputedNoteByEntryRef.current });
        latestPerEntryDocs = entryDocsList.filter(Boolean);
        setPerEntryDocs(latestPerEntryDocs);
        extracted = mergeDocumentExtractions(entryDocsList, {
          roleAssignments,
          textHints: parseWhatsAppTextPacket(whatsAppText),
        });

        const idEntries = entryClassifications.filter((c) => c.family === 'id');
        const noteEntries = entryClassifications.filter((c) => c.family === 'note_excel');
        if (shouldAutoRoute && autoRouteRef.current && entryClassifications.length > 0) {
          if (idEntries.length > 0 && noteEntries.length > 0) {
            isMixedAutoBatch = true;
            setMixedBatchInfo({
              idFileIds: idEntries.map((c) => c.id),
              noteFileIds: noteEntries.map((c) => c.id),
            });
          } else if (idEntries.length === 0 && noteEntries.length > 0) {
            setRouteNotice({ to: 'note_excel', kind: noteEntries[0].kind });
          }
        }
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

      const finalData = hasData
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
          };

      const pipelineReport = buildFinalPipelineReport({
        extracted: finalData,
        originalMeta: latestOriginalMeta,
        inputQuality: latestInputQuality,
        classification: latestClassification,
        restoration: latestRestoration,
        visualQuality: latestVisualQuality,
        versions: latestVersions,
        qrData: latestQrData,
        genericQr: latestGenericQr,
        digitalPdfText: latestDigitalText,
        perEntryDocs: latestPerEntryDocs,
      });

      const relation = finalData?.careOfRaw?.toUpperCase() || '';
      const detectedRole = relation.startsWith('W/O') ? 'husband' : /^(S|D)\/O/.test(relation) ? 'father' : '';

      setAadhaarState({
        data: pipelineReport?.extracted || finalData,
        pipelineReport,
        coRole: detectedRole,
        fillStatus: '',
        canUndo: false,
      });

      setJob({
        active: false,
        stage: '',
        progress: 0,
        error: '',
      });

      // Not an ID? Open Note -> Excel instead (unless the operator has picked a tool meanwhile or batch is mixed).
      const ID_TYPES = ['aadhaar', 'pan', 'passport', 'birth_certificate', 'passing_certificate'];
      // An ID needs an actual identifier. A handwritten page that merely defaults to "aadhaar" is not an ID.
      const hasIdentity = (d) =>
        Boolean(d) &&
        (d.aadhaarNumber ||
          d.panNumber ||
          d.passportNumber ||
          d.maskedAadhaar ||
          (ID_TYPES.includes(d.docType) &&
            (['birth_certificate', 'passing_certificate'].includes(d.docType) || (d.dob && d.name))) ||
          (d.fullAddress && d.pincode && d.name));
      const anyIdFound =
        hasIdentity(finalData) ||
        latestPerEntryDocs.some(hasIdentity) ||
        entryClassifications.some((c) => c.family === 'id');
      if (shouldAutoRoute && autoRouteRef.current) {
        if (anyIdFound || isMixedAutoBatch) {
          if (activeTool !== 'aadhaar') setActiveTool('aadhaar');
          if (!isMixedAutoBatch) {
            // Tell the operator why this tool opened, with a way back (mixed batches have their own banner).
            const idKind = entryClassifications.find((c) => c.family === 'id')?.kind || finalData?.docType || 'other_id';
            setRouteNotice({ to: 'aadhaar', kind: idKind });
          }
        } else if (!anyIdFound && !isMixedAutoBatch) {
          setActiveTool('note_excel');
          setNoteTriggerKey((k) => k + 1);
          setRouteNotice({ to: 'note_excel' });
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError' || err?.message === 'ABORTED' || jobIdRef.current !== myJobId) return;
      setJob({ active: false, stage: '', progress: 0, error: isAiServiceError(err) ? (err.message || 'AI reader unavailable') : '' });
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
  runAadhaarPipelineRef.current = runAadhaarPipeline;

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
    setAadhaarState((prev) => {
      const prevRep = prev.pipelineReport || {};
      const nextRep = buildFinalPipelineReport({
        extracted: reparsed,
        originalMeta: prevRep.originalMeta,
        inputQuality: prevRep.inputQuality,
        classification: prevRep.classification,
        restoration: prevRep.restoration,
        visualQuality: prevRep.visualQuality,
        versions: prevRep.versions,
        perEntryDocs,
      });
      return {
        ...prev,
        data: nextRep?.extracted || reparsed,
        pipelineReport: nextRep,
        coRole: reparsed?.careOfRaw?.toUpperCase().startsWith('W/O') ? 'husband' : /^(S|D)\/O/i.test(reparsed?.careOfRaw || '') ? 'father' : '',
        fillStatus: '',
      };
    });
  };

  const handleTriggerFill = async (replaceExisting, reviewedData) => {
    const d = reviewedData || aadhaarState.data;
    if (!d) return;
    if (d.identityConflict) {
      setAadhaarState((prev) => ({
        ...prev,
        fillStatus: `${t.conflictAlertTitle} — ${t.conflictAlertSub}`,
      }));
      return;
    }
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
      aadhaarNumber: pickSafe('aadhaarNumber', d.aadhaarNumber),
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
    if (isAndroidApp && window.FormMitraAndroid?.fillInPortal) {
      window.FormMitraAndroid.fillInPortal(JSON.stringify(payload), Boolean(replaceExisting), '');
      if (jobIdRef.current !== fillJobId) return;
      setAadhaarState((prev) => ({
        ...prev,
        fillStatus: 'Opened Portal Browser — tap floating FM button anytime to fill or copy.',
      }));
      return;
    }

    if (!isExtension && webBridgeReady) {
      const bResp = await callExtensionBridge('FILL_PORTAL_TAB', {
        profile: payload,
        replaceExisting: Boolean(replaceExisting),
      });
      if (jobIdRef.current !== fillJobId) return;
      let bMsg = '';
      if (bResp?.ok) {
        const parts = [];
        if (bResp.filledCount > 0) parts.push(`${bResp.filledCount} ${t.fillStatusDone}`);
        if (bResp.attachedCount > 0) parts.push(`${bResp.attachedCount} ${t.fillStatusAttached}`);
        if (bResp.preservedCount > 0) parts.push(`${bResp.preservedCount} ${t.fillStatusPreserved}`);
        if (skippedCheckCount > 0) parts.push(`${skippedCheckCount} ${t.unverifiedSkipped}`);
        bMsg = parts.join(' • ');
      } else if (bResp?.reason === 'no_portal_tab') {
        bMsg = 'Open the portal tab in this Chrome window first, then click Confirm & Fill.';
      } else if (bResp?.reason === 'permission_required') {
        bMsg = 'Click the FormMitra Chrome extension icon once on that portal tab to allow access, then fill again.';
      } else {
        bMsg = t.fillNoMatch;
      }
      setAadhaarState((prev) => ({ ...prev, fillStatus: bMsg, canUndo: Boolean(bResp?.canUndo) }));
      return;
    }

    const { fillActiveChromeTab, requestActiveTabAccess } = await loadTabAutofill();
    let resp = await fillActiveChromeTab(payload, replaceExisting);
    if (resp?.reason === 'permission_required') {
      const granted = await requestActiveTabAccess();
      if (granted) {
        resp = await fillActiveChromeTab(payload, replaceExisting);
      }
    }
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
    } else if (resp.reason === 'permission_required') {
      msg = 'Click the FormMitra toolbar icon on the target tab to allow access, then fill again.';
    } else {
      msg = t.fillNoMatch;
    }
    setAadhaarState((prev) => ({ ...prev, fillStatus: msg, canUndo: Boolean(resp.canUndo) }));
  };

  const handleUndoFill = async () => {
    if (!isExtension && webBridgeReady) {
      const bResp = await callExtensionBridge('UNDO_PORTAL_TAB', {});
      if (bResp?.ok) {
        setAadhaarState((prev) => ({
          ...prev,
          fillStatus: `${t.fillStatusUndone} (${bResp.undoneCount})`,
          canUndo: false,
        }));
      }
      return;
    }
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

  if (!startupReady || isClearingCustomer || customerStorageError) {
    return <div role="alert" className="min-h-screen flex items-center justify-center p-6 bg-[#F4F7FB]">
      <div className="bg-white rounded-2xl p-6 max-w-md space-y-4">
        <p>{!startupReady ? 'Preparing private workspace…' : isClearingCustomer ? 'Erasing customer data…' : customerStorageError}</p>
        {startupReady && !isClearingCustomer && <button type="button" onClick={() => handleClearAll()} className="px-4 py-2 bg-blue-700 text-white rounded-xl">Retry Clear &amp; Next</button>}
      </div>
    </div>;
  }

  if (isFullTabScanner) {
    return (
      <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#F4F7FB] to-[#EBF0F7] pb-6">
        <HeaderBar
          aiEnabled={aiEnabled}
          onToggleAi={() => setAiEnabled((v) => !v)}
          lang={lang}
          setLang={setLang}
          t={t}
          onClearAll={handleClearAll}
          canPark={false}
          parkedList={[]}
        />
        <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4">
          <ScannerTool
            t={t}
            fullTab={true}
            isExtension={isExtension}
            requestedBatchId={activeBatchId}
            onBatchChange={setActiveBatchId}
            onIntakeFiles={(files) => intakeFiles(files, { targetTool: 'scanner', source: 'scanner' })}
            onSendToTool={handleSendScannedToTool}
            onExitFullTab={() => setIsFullTabScanner(false)}
          />
        </main>
      </div>
    );
  }

  const isMobileViewport =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)')?.matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#F4F7FB] to-[#EBF0F7] pb-6">
      <HeaderBar
        aiEnabled={aiEnabled}
        onToggleAi={() => setAiEnabled((v) => !v)}
        lang={lang}
        setLang={setLang}
        t={t}
        onClearAll={handleClearAll}
        canPark={Boolean(customerFiles.length || aadhaarState.data || whatsAppText.trim() || Object.keys(noteEditsByDocKey).length)}
        parkedList={parkedCustomers}
        onParkCurrent={handleParkCurrent}
        onResumeParked={handleResumeParked}
        voiceSupported={voiceSupported}
        voiceListening={voiceListening}
        onVoiceToggle={handleVoiceToggle}
        authUser={authUser}
        onOpenAuth={() => setAuthOpen(true)}
        bizType={bizState.businessProfile.businessType}
        onBizType={(businessType) => setBizState((previous) => ({
          ...previous,
          businessProfile: { ...previous.businessProfile, businessType },
        }))}
        onOpenBusinessDashboard={() => {
          autoRouteRef.current = false;
          setActiveTool('note_excel');
          setBusinessDashboardRequest((request) => request + 1);
        }}
      />

      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-5 py-3 space-y-3">
        {voiceFeedback && (
          <div className="bg-[#0F172A] text-white rounded-2xl px-3.5 py-2 text-xs font-bold flex items-center justify-between gap-2">
            <span>{voiceFeedback}</span>
            <button type="button" onClick={() => setVoiceFeedback('')} className="text-white/70 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {/* Crash / Interrupted Session Recovery Prompt */}
        {recoverySnapshot && (
          <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-2xs">
            <div className="font-bold text-[#92400E]">
              {t.recoverWorkTitle}:{' '}
              <span className="text-[#0F172A]">
                {recoverySnapshot.customerLabel || 'Customer'} ({recoverySnapshot.files?.length || 0} files)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRecoverPreviousWork}
                className="px-3 py-1 rounded-full bg-[#D97706] hover:bg-[#B45309] text-white font-extrabold cursor-pointer"
              >
                {t.recoverWorkBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoverySnapshot(null);
                  clearWorkspaceSnapshot();
                }}
                className="px-3 py-1 rounded-full bg-white border border-[#CBD5E1] text-[#334155] font-bold cursor-pointer"
              >
                {t.startFreshBtn}
              </button>
            </div>
          </div>
        )}

        {/* Adaptive Tool Launcher, Contextual Intake & File Tray */}
        <WorkspaceTop
          t={t}
          lang={lang}
          isExtension={isExtension}
          activeTool={activeTool}
          onSelectAction={handleSelectAction}
          customerFiles={customerFiles}
          selectedFileIds={selectedFileIds}
          onToggleSelectFile={handleToggleSelectFile}
          onUploadFiles={handleIncomingFiles}
          onRemoveFile={handleRemoveFile}
          onCropFile={(fid) => handleOpenAadhaarCrop(fid)}
          onOpenCamera={openCamera}
          isBusy={job.active}
          mode={toolMode}
          sheetExtras={(closeSheet) => (<>
            {toolMode === 'business' && <BusinessTypePicker lang={lang} profile={bizState.businessProfile}
              onChange={(next) => setBizState((previous) => ({ ...previous, businessProfile: next(previous.businessProfile) }))} />}
            <OperatorUtilityFooter
            t={t}
            isExtension={isExtension}
            isAndroidApp={isAndroidApp}
            isMobileViewport={isMobileViewport}
            webBridgeReady={webBridgeReady}
            extNotice={extNotice}
            setExtNotice={setExtNotice}
            setProOpen={setProOpen}
            shareOnWhatsApp={shareOnWhatsApp}
            setLedgerOpen={setLedgerOpen}
            setRadarOpen={setRadarOpen}
            ledgerEntries={ledgerEntries}
            customDeadlines={customDeadlines}
            lang={lang}
            authUser={authUser}
            onOpenAuth={() => setAuthOpen(true)}
              onAction={closeSheet}
            />
          </>)}
        />

        {detectedKindInfo && customerFiles.length > 0 && !routeNotice && (
          <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-2xl px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#1E40AF]">
              {t.detectedPrefix || 'Detected:'}{' '}
              {({
                aadhaar: t.kindAadhaar,
                pan: t.kindPan,
                passport: t.kindPassport,
                other_id: t.kindOtherId,
                letter: t.kindLetter,
                note: t.kindNote,
                quotation: t.kindQuotation,
                bill: t.kindBill,
                table_other: t.kindTableOther,
                unknown: t.kindUnknown,
              }[detectedKindInfo.kind] || detectedKindInfo.kind)}
            </span>
          </div>
        )}

        {mixedBatchInfo && (
          <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-2xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#92400E]">
              {t.mixedBatchNotice || 'Mixed batch: both ID and Note/Bill files detected'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  autoRouteRef.current = false;
                  selectedFileIdsRef.current = mixedBatchInfo.idFileIds;
                  setSelectedFileIds(mixedBatchInfo.idFileIds);
                  setMixedBatchInfo(null);
                  setActiveTool('aadhaar');
                }}
                className="px-2.5 py-1 rounded-lg bg-white border border-[#D97706] text-[11px] font-extrabold text-[#92400E] cursor-pointer active:scale-95"
              >
                {t.mixedBatchReadIds || 'Open IDs'} ({mixedBatchInfo.idFileIds.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  autoRouteRef.current = false;
                  selectedFileIdsRef.current = mixedBatchInfo.noteFileIds;
                  setSelectedFileIds(mixedBatchInfo.noteFileIds);
                  setMixedBatchInfo(null);
                  setActiveTool('note_excel');
                  setNoteTriggerKey((k) => k + 1);
                }}
                className="px-2.5 py-1 rounded-lg bg-[#7C3AED] text-white text-[11px] font-extrabold cursor-pointer active:scale-95"
              >
                {t.mixedBatchOpenNotes || 'Open Note → Excel'} ({mixedBatchInfo.noteFileIds.length})
              </button>
            </div>
          </div>
        )}

        {routeNotice && activeTool === routeNotice.to && (() => {
          const toId = routeNotice.to === 'aadhaar';
          const kindLabel = ({
            aadhaar: t.kindAadhaar,
            pan: t.kindPan,
            passport: t.kindPassport,
            other_id: t.kindOtherId,
          }[routeNotice.kind]) || t.kindOtherId;
          return (
            <div className={`rounded-2xl px-3 py-2 flex items-center justify-between gap-2 border ${toId ? 'bg-[#F0F9FF] border-[#BAE6FD]' : 'bg-[#F5F3FF] border-[#C4B5FD]'}`}>
              <span className={`text-xs font-extrabold ${toId ? 'text-[#075985]' : 'text-[#5B21B6]'}`}>
                {toId
                  ? (t.routeIdNotice || 'We opened Read & Fill because this looks like: {kind}').replace('{kind}', kindLabel)
                  : t.routeNotIdNotice}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (toId) {
                    handleSelectAction('note_excel');
                  } else {
                    autoRouteRef.current = false;
                    setRouteNotice(null);
                    setActiveTool('aadhaar');
                  }
                }}
                className={`shrink-0 px-2.5 py-1 min-h-[32px] rounded-lg bg-white border text-[11px] font-extrabold cursor-pointer active:scale-95 ${toId ? 'border-[#0284C7] text-[#0369A1]' : 'border-[#7C3AED] text-[#6D28D9]'}`}
              >
                {toId ? (t.routeChangeToNote || 'Change: use Note → Excel') : t.routeBackToId}
              </button>
            </div>
          );
        })()}

        {/* Persistent Live Background Job Indicator */}
        {job.active && (
          <ProcessingNotice
            title={t.processingWaitTitle || 'Please wait — good things take time'}
            subtitle={t.processingWaitSub || 'Preparing your document'}
            progress={job.progress}
            cancelLabel={t.cancelJob}
            onCancel={cancelJob}
          />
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

        {/* Global Error (only shown when AI is unavailable or demo expires) */}
        {job.error && isAiServiceError(job.error) && (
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

        {customerFiles.length === 0 && !job.active && activeTool !== 'scanner' && (
          <EmptyHint t={t} toolId={activeTool} />
        )}

        {/* Active Working Area (Same Single Page, Shared Customer Tray!) */}
        {activeTool === 'aadhaar' && (
          <AadhaarTool
            t={t}
            lang={lang}
            formFields={formFields}
            activePageMeta={activePageMeta}
            isExtension={isExtension}
            canDirectFill={isExtension || isAndroidApp || webBridgeReady}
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
            onOpenNote={() => handleSelectAction('note_excel')}
            onFill={handleTriggerFill}
            onUndo={handleUndoFill}
            isBusy={job.active}
          />
        )}
        {(activeTool === 'photo' || openedToolsRef.current.has('photo')) && (
          <div hidden={activeTool !== 'photo'}>
          <PhotoSignTool
            t={t}
            active={activeTool === 'photo'}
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
          </div>
        )}
        {(activeTool === 'pvc' || openedToolsRef.current.has('pvc')) && (
          <div hidden={activeTool !== 'pvc'}>
          <PvcPrintTool
            t={t}
            active={activeTool === 'pvc'}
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
          </div>
        )}
        {(activeTool === 'pdf' || openedToolsRef.current.has('pdf')) && (
          <div hidden={activeTool !== 'pdf'}>
          <PdfShrinkTool
            t={t}
            active={activeTool === 'pdf'}
            customerFiles={customerFiles}
            triggerKey={pdfTriggerKey}
            targetKB={pdfTargetKB}
            setTargetKB={setPdfTargetKB}
            onNeedPassword={(fileId, fileName, incorrect) =>
              setPwdPrompt({ fileId, fileName, incorrect, retryAction: 'pdf' })
            }
          />
          </div>
        )}
        {activeTool === 'scanner' && (
          <ScannerTool
            t={t}
            fullTab={false}
            isExtension={isExtension}
            requestedBatchId={activeBatchId}
            onBatchChange={setActiveBatchId}
            onIntakeFiles={(files) => intakeFiles(files, { targetTool: 'scanner', source: 'scanner' })}
            onSendToTool={handleSendScannedToTool}
            onEnterFullTab={(bId) => {
              if (bId) setActiveBatchId(bId);
              setIsFullTabScanner(true);
            }}
          />
        )}
        {(activeTool === 'note_excel' || noteToolOpenedRef.current) && (
          <div hidden={activeTool !== 'note_excel'}>
          <NoteExcelTool
            t={t}
            lang={lang}
            customerFiles={activeCustomerFiles}
            triggerKey={noteTriggerKey}
            active={activeTool === 'note_excel' && !cameraOpen && !(autoRouteRef.current && job.active)}
            aiEnabled={aiEnabled}
            onToggleAi={(next) => setAiEnabled(Boolean(next))}
            mode={converterMode}
            setMode={setConverterMode}
            renderBusinessWorkspace={scan => <BusinessDocumentWorkspace state={bizState} setState={setBizState} scan={scan} lang={lang} t={t} />}
            precomputedByEntryId={precomputedNoteByEntry}
            savedEditsByDocKey={noteEditsByDocKey}
            onSaveAsQuotation={(payload) => {
              setBizState((prev) => createQuotationFromNote(prev, payload).state);
              if (!isBusinessDeskVisible(mode)) setMode('business');
            }}
            onSaveAsPurchaseBill={(payload) => {
              setBizState((prev) => recordPurchaseBill(prev, payload).state);
              if (!isBusinessDeskVisible(mode)) setMode('business');
            }}
            onUpdateEdits={(docKey, editState) =>
              setNoteEditsByDocKey((prev) => ({ ...prev, [docKey]: editState }))
            }
            onClearDocEdits={(docKey) =>
              setNoteEditsByDocKey((prev) => {
                const next = { ...prev };
                delete next[docKey];
                return next;
              })
            }
          />
          </div>
        )}

        {activeTool === 'note_excel' && <section id="business-dashboard" aria-label={businessCopy('Business Dashboard', lang)} className="scroll-mt-20 rounded-2xl border border-[#E4E8EC] bg-white p-3">
          <BizMitraDesk state={bizState} setState={setBizState} lang={lang} />
        </section>}

      </main>

      {/* Live Camera Modal (Desktop / Fallback) */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-3 sm:p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-[#0F172A]">{t.cameraTitle}</span>
              <button
                type="button"
                onClick={closeCamera}
                className="p-1.5 rounded-full bg-[#F1F5F9] text-[#0F172A] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <video ref={videoRef} autoPlay playsInline className="w-full rounded-2xl bg-black max-h-[65vh] object-contain" />
            <div className="flex items-center justify-between gap-3 px-1">
              <button
                type="button"
                disabled={!hasTorch}
                onClick={toggleTorch}
                title={hasTorch ? 'Toggle flash / torch' : 'Flash unsupported by this browser webcam'}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  torchOn ? 'bg-[#F59E0B] text-white' : 'bg-[#F1F5F9] text-[#0F172A]'
                }`}
              >
                {torchOn ? 'Flash On' : 'Flash'}
              </button>
              {zoomRange && (
                <label className="flex items-center gap-2 text-xs font-bold text-[#334155] flex-1">
                  <span>Zoom</span>
                  <input
                    type="range"
                    min={zoomRange.min}
                    max={zoomRange.max}
                    step={zoomRange.step}
                    value={cameraZoom}
                    onChange={(e) => changeCameraZoom(e.target.value)}
                    className="flex-1 accent-[#2563EB]"
                  />
                </label>
              )}
            </div>
            {cameraShots.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto px-1">
                {cameraShots.map((src, i) => (
                  <img key={i} src={src} alt={`Photo ${i + 1}`} className="h-10 w-auto rounded-md border border-[#CBD5E1] shrink-0" />
                ))}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={snapCamera}
                className="col-span-2 py-3.5 px-4 rounded-2xl bg-[#2563EB] text-white text-sm font-extrabold cursor-pointer active:scale-[0.98]"
              >
                {t.cameraCaptureBtn}{cameraShots.length > 0 ? ` (${cameraShots.length})` : ''}
              </button>
              <button
                type="button"
                onClick={closeCamera}
                className="py-3.5 px-2 rounded-2xl bg-[#059669] text-white text-sm font-extrabold cursor-pointer active:scale-[0.98]"
              >
                {t.cameraDoneBtn || 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ProModal
        open={proOpen}
        onClose={() => {
          setProOpen(false);
          setProNotice('');
        }}
        notice={proNotice}
        lang={lang}
      />
      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        lang={lang}
        user={authUser}
        onUserChange={(nextUser) => {
          setAuthUser(nextUser);
          if (!nextUser) {
            setBizLastSyncedAt(null);
            setBizSyncStatus('');
          }
        }}
        onSyncNow={async () => {
          if (!authUser) return;
          setBizSyncStatus(lang === 'hi' ? 'सिंक हो रहा है…' : 'Syncing…');
          try {
            const res = await syncBizStateToCloud(bizStateRef.current, { isExtension });
            if (res?.state) {
              bizSyncApplyingRef.current = true;
              setBizState(res.state);
              setBizLastSyncedAt(res.updatedAt || Date.now());
              setBizSyncStatus(lang === 'hi' ? 'सिंक पूर्ण' : 'Synced');
            }
          } catch {
            setBizSyncStatus(lang === 'hi' ? 'सिंक उपलब्ध नहीं' : 'Sync unavailable');
          }
        }}
        syncStatus={bizSyncStatus}
        lastSyncedAt={bizLastSyncedAt}
        isExtension={isExtension}
      />
      <OperatorLedgerModal
        open={ledgerOpen}
        onClose={() => setLedgerOpen(false)}
        entries={ledgerEntries}
        setEntries={setLedgerEntries}
        lang={lang}
      />
      <DeadlineRadarModal
        open={radarOpen}
        onClose={() => setRadarOpen(false)}
        customDeadlines={customDeadlines}
        setCustomDeadlines={setCustomDeadlines}
        lang={lang}
      />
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
        onApply={async (flatCanvas, meta) => {
          const targetId = aadhaarCropState?.fileId;
          setAadhaarCropState(null);
          const ocrCanvas = meta?.rectifiedCanvas || flatCanvas;
          if (targetId) {
            setCroppedFileIds((prev) => (prev.includes(targetId) ? prev : [...prev, targetId]));
            readerCacheRef.current.delete(targetId);
            localFileCacheRef.current.delete(targetId);
            const blob = await new Promise((resolve) => flatCanvas.toBlob(resolve, 'image/jpeg', 0.94));
            if (blob) {
              croppedFilesRef.current.set(targetId, new File([blob], `cropped-${targetId}.jpg`, { type: 'image/jpeg' }));
            }
            if (meta?.rectifiedCanvas && meta.rectifiedCanvas !== flatCanvas) {
              const rectBlob = await new Promise((resolve) => meta.rectifiedCanvas.toBlob(resolve, 'image/jpeg', 0.94));
              if (rectBlob) {
                rectifiedFilesRef.current.set(targetId, new File([rectBlob], `rectified-${targetId}.jpg`, { type: 'image/jpeg' }));
              }
            } else {
              rectifiedFilesRef.current.delete(targetId);
            }
          }
          if (meta?.rectifiedCanvas && meta.rectifiedCanvas !== flatCanvas) {
            flatCanvas.width = 0;
            flatCanvas.height = 0;
          }
          runAadhaarPipeline(customerFiles, targetId ? { fileId: targetId, canvas: ocrCanvas } : [ocrCanvas]);
        }}
      />
    </div>
  );
}