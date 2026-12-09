import React, { useState, useEffect, useRef } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Download,
  Plus,
  Trash2,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  RotateCcw,
  Eye,
} from 'lucide-react';
import ProcessingNotice from './ProcessingNotice';
import { loadImageFileToCanvas } from '../utils/pdfRenderer';
import { extractStructuredDocumentFromFiles, validateTableTotals } from '../utils/noteToTable';
import { exportTableToXlsx, exportTableToDocx, exportTableToPdf } from '../utils/tableExport';
import {
  buildOcrCacheKey,
  computeContentSha256,
  getCachedOcrResult,
  saveCachedOcrResult,
} from '../utils/whatsappBatchStore';
import { labelsFor, totalLine, computeTotals, fieldFor, hasUntranslated, localizeNote, noteFileName, sectionTotalMismatches } from '../utils/noteMeta';
import { NoteExcelCandyIcon } from './AppIcons';
import { isFlagOn } from '../config/flags';
import { validateExtractionV2, VALIDATION_STATUS } from '../validation/validate';
import { recommendOutputFormat } from '../pipeline/recommendOutput';

const blocksToText = (blocks = []) =>
  blocks
    .map((b) => (b.type === 'table' ? (b.rows || []).map((r) => r.filter(Boolean).join('  ')).join('\n') : b.text || ''))
    .filter((t) => t !== '')
    .join('\n');

const REVIEW_COLUMNS = [
  ['sr', '#', 'w-9'],
  ['section', 'Section', 'w-[110px]'],
  ['item', 'Item', 'w-[190px]'],
  ['measure', 'Size', 'w-[84px]'],
  ['unit', 'Unit', 'w-12'],
  ['qty', 'Qty', 'w-11'],
  ['rateMin', 'Rate', 'w-16'],
  ['rateMax', 'To', 'w-16'],
  ['amount', 'Amount', 'w-16'],
];

export default function NoteExcelTool({
  t,
  lang = 'en',
  customerFiles = [],
  triggerKey = 0,
  mode = 'excel',
  active = true,
  aiEnabled = true,
  onToggleAi = null,
  setMode = null,
  savedEditsByDocKey = {},
  onUpdateEdits = null,
  onClearDocEdits = null,
  precomputedByEntryId = {},
  onSaveAsQuotation = null,
  onSaveAsPurchaseBill = null,
}) {
  const [quoteSavedFlash, setQuoteSavedFlash] = useState(false);
  const [purchaseSavedFlash, setPurchaseSavedFlash] = useState(false);
  const [localMode, setLocalMode] = useState(mode || 'excel');
  const activeMode = setMode ? mode : localMode;
  const updateMode = (next) => {
    if (setMode) setMode(next);
    else setLocalMode(next);
  };

  const [docKey, setDocKey] = useState('');
  const [header, setHeader] = useState({ title: '', date: '' });
  const [rows, setRows] = useState([]);
  const [docBlocks, setDocBlocks] = useState([]);
  const [footer, setFooter] = useState({ phone: '', grandTotal: '' });
  const [pageReports, setPageReports] = useState([]);
  const [sectionTotals, setSectionTotals] = useState([]);
  const [pagePreviews, setPagePreviews] = useState({});
  const [focusedEvidence, setFocusedEvidence] = useState(null); // { pageNum, bbox }
  const [includeFormulas, setIncludeFormulas] = useState(false);
  // Default conversion and downloads to English unless the user explicitly switches to Hindi.
  const [downloadLang, setDownloadLang] = useState('en');
  const ui = (en, hi) => (lang === 'hi' ? hi : en);

  const [wordText, setWordText] = useState('');
  const [busyMsg, setBusyMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  // Notes are Hindi + English, so this is fixed (a dropdown only caused needless re-reads). AI picks the model.
  const ocrLang = 'eng+hin';
  // AI assist is ON by default; user can switch to Local-only mode from the header toggle.
  const useAi = aiEnabled !== false;

  const jobIdRef = useRef(0);
  const abortRef = useRef(null);
  const lastSigRef = useRef('');
  const rawResultRef = useRef(null);

  const supportedEntries = (customerFiles || []).filter((f) => f && f.file);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      jobIdRef.current += 1;
    };
  }, []);

  const applyExtractedAndEdits = (raw, currentDocKey, overrideEdits = null) => {
    rawResultRef.current = raw;
    // A letter (NOC, application...) is text, not a quotation: show it in the Word view.
    if (raw.kind === 'letter' && activeMode !== 'word') updateMode('word');
    const savedEdit = overrideEdits || savedEditsByDocKey[currentDocKey] || null;

    setHeader(savedEdit?.header || raw.header || { title: '', date: '' });
    setRows(savedEdit?.rows || raw.rows || []);
    setDocBlocks(savedEdit?.docBlocks || raw.docBlocks || []);
    setWordText(blocksToText(savedEdit?.docBlocks || raw.docBlocks || []));
    setFooter(
      savedEdit?.footer || {
        phone: raw.footer?.phone || '',
        grandTotal: raw.footer?.grandTotal ?? '',
      }
    );
    setPageReports(raw.pageReports || []);
    setSectionTotals(raw.sectionTotals || []);
    setPagePreviews(raw.pagePreviews || (raw.croppedPreviewUrl ? { 1: raw.croppedPreviewUrl } : {}));
    setFocusedEvidence(null);
  };

  const persistUserEdits = (nextState, currentKey = docKey) => {
    if (!currentKey || !onUpdateEdits) return;
    onUpdateEdits(currentKey, {
      header: nextState.header ?? header,
      rows: nextState.rows ?? rows,
      docBlocks: nextState.docBlocks ?? docBlocks,
      footer: nextState.footer ?? footer,
    });
  };

  const computeBatchKey = async (entries) => {
    const hashes = [];
    for (const e of entries) {
      const h = e.contentHash || (await computeContentSha256(e.file));
      hashes.push(h);
    }
    const combinedHash = await computeContentSha256(hashes.join('|'));
    return {
      combinedHash,
      cacheKey: buildOcrCacheKey({
        contentHash: combinedHash,
        pageIndex: entries.length,
        lang: ocrLang,
        mode: useAi ? 'ai' : 'local',
        kind: 'doc-structured-v13', // v13: English (*En) translations requested by default when downloadLang=en
      }),
    };
  };

  const runExtraction = async (entries, forceFresh = false) => {
    if (!entries?.length) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const myJobId = ++jobIdRef.current;

    setErrorMsg('');
    const { combinedHash, cacheKey } = await computeBatchKey(entries);
    if (jobIdRef.current !== myJobId || controller.signal.aborted) return;
    setDocKey(combinedHash);

    if (!forceFresh) {
      const cached = await getCachedOcrResult(cacheKey);
      if (jobIdRef.current !== myJobId || controller.signal.aborted) return;
      if (cached) {
        applyExtractedAndEdits(cached, combinedHash);
        return;
      }
    }

    setBusyMsg('Reading your note…');
    try {
      const res = await extractStructuredDocumentFromFiles(entries, {
        ocrLang,
        useAi,
        translateToEnglish: true,
        precomputedByEntryId: forceFresh ? {} : precomputedByEntryId,
        signal: controller.signal,
        loadImageFn: loadImageFileToCanvas,
        onProgress: (msg) => {
          if (jobIdRef.current === myJobId) setBusyMsg(msg);
        },
      });
      if (jobIdRef.current !== myJobId || controller.signal.aborted) return;

      applyExtractedAndEdits(res, combinedHash);
      // A page the AI could not read must be retried next time, so it is never cached.
      if (!(res.pageReports || []).some((p) => p.aiNote || p.status === 'error')) await saveCachedOcrResult(cacheKey, res);
    } catch (err) {
      if (err?.name === 'AbortError' || jobIdRef.current !== myJobId) return;
      setErrorMsg(err?.message || 'Could not extract document contents');
    } finally {
      if (jobIdRef.current === myJobId) setBusyMsg('');
    }
  };

  const cancelActiveRun = () => {
    abortRef.current?.abort();
    jobIdRef.current += 1;
    setBusyMsg('');
  };

  useEffect(() => {
    // Kept mounted while another tool is open: do nothing (and spend no AI quota) until this tool is shown.
    if (!active) return;
    if (!supportedEntries.length) {
      cancelActiveRun();
      setDocKey('');
      setRows([]);
      setDocBlocks([]);
      setPageReports([]);
      setSectionTotals([]);
      setPagePreviews({});
      setFocusedEvidence(null);
      rawResultRef.current = null;
      return;
    }
    const sig = `${supportedEntries.map((e) => e.contentHash || e.id).join(',')}:${triggerKey}:${ocrLang}:${useAi}`;
    if (lastSigRef.current === sig) return;
    lastSigRef.current = sig;
    runExtraction(supportedEntries, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerFiles, triggerKey, ocrLang, useAi, active]);

  const updateRowField = (idx, field, value) => {
    const nextRows = rows.map((r, i) => {
      if (i !== idx) return r;
      const next = { ...r, [field]: value };
      const rateMin = next.rateMin === '' || next.rateMin == null ? null : Number(next.rateMin);
      const rateMax = next.rateMax === '' || next.rateMax == null ? null : Number(next.rateMax);
      const qty = next.qty === '' || next.qty == null ? null : Number(next.qty);
      const amount = next.amount === '' || next.amount == null ? null : Number(next.amount);
      const reasons = [];
      if (!String(next.item || '').trim()) reasons.push('Missing item name');
      if (rateMin == null || !Number.isFinite(rateMin)) reasons.push('Missing rate');
      if (rateMin != null && rateMax != null && rateMax < rateMin) reasons.push('Rate max < rate min');
      if (qty != null && rateMin != null && amount != null && Math.abs(qty * rateMin - amount) > Math.max(2, Math.abs(amount) * 0.005)) {
        reasons.push(`Written ${amount}, but ${qty} x ${rateMin} = ${Math.round(qty * rateMin)}`);
      }
      return { ...next, flag: reasons.length > 0, flagReason: reasons.join('; ') };
    });
    setRows(nextRows);
    persistUserEdits({ rows: nextRows });
  };

  const addEmptyRow = () => {
    const nextRows = [
      ...rows,
      {
        id: `row-${Date.now()}`,
        sr: rows.length + 1,
        section: rows[rows.length - 1]?.section || '',
        sectionEn: rows[rows.length - 1]?.sectionEn,
        item: '',
        unit: '',
        qty: null,
        rateMin: null,
        rateMax: null,
        amount: null,
        cropUrl: '',
        flag: true,
        flagReason: 'New row',
      },
    ];
    setRows(nextRows);
    persistUserEdits({ rows: nextRows });
  };

  const parsedFooter = {
    phone: footer.phone || '',
    grandTotal: footer.grandTotal === '' || footer.grandTotal == null ? null : Number(footer.grandTotal),
  };
  const { grandTotalMismatch, computedSum } = validateTableTotals(rows, parsedFooter);

  const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleExport = async (kind) => {
    if (activeMode === 'excel' && !rows.length) return;
    if (activeMode === 'word' && !docBlocks.length && !rows.length) return;
    setErrorMsg('');
    const note = localizeNote({ header, rows, docBlocks }, downloadLang);
    const payload = {
      ...note,
      footer: parsedFooter,
      mode: activeMode,
      includeFormulas,
      lang: downloadLang,
    };
    try {
      if (kind === 'xlsx') {
        setBusyMsg('Building Excel (.xlsx)…');
        const { blob } = await exportTableToXlsx(payload);
        downloadBlob(blob, noteFileName(note.header, 'xlsx', 'Table', Date.now(), downloadLang));
      } else if (kind === 'docx') {
        setBusyMsg('Building editable Word (.docx)…');
        const { blob } = await exportTableToDocx(payload);
        downloadBlob(blob, noteFileName(note.header, 'docx', activeMode === 'word' ? 'Document' : 'Table', Date.now(), downloadLang));
      } else if (kind === 'pdf') {
        setBusyMsg('Embedding Devanagari font & building PDF…');
        const { blob } = await exportTableToPdf(payload);
        downloadBlob(blob, noteFileName(note.header, 'pdf', activeMode === 'word' ? 'Document' : 'Table', Date.now(), downloadLang));
      }
    } catch (err) {
      setErrorMsg(err?.message || `Failed to export ${kind.toUpperCase()}`);
    } finally {
      setBusyMsg('');
    }
  };

  const totals = computeTotals(rows, parsedFooter);
  const localized = localizeNote({ header, rows, docBlocks }, downloadLang);
  // Until the Word text is edited by hand, it follows the chosen language.
  const untouchedAiText = docBlocks.length > 0 && docBlocks.every((b) => String(b.id || '').endsWith('-ai-table'));
  const needsEnglish = downloadLang === 'en' && hasUntranslated(activeMode === 'word' ? localized : { ...localized, docBlocks: [] });

  const activePreviewPageNum = focusedEvidence?.pageNum || Number(Object.keys(pagePreviews)[0] || 1);
  const activePreviewUrl = pagePreviews[activePreviewPageNum] || '';
  const hasSavedUserEdits = Boolean(docKey && savedEditsByDocKey[docKey]);

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      <div className="bg-gradient-to-r from-[#EDE9FE]/80 to-[#F5F3FF] border-b border-[#DDD6FE] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <NoteExcelCandyIcon className="w-10 h-10 shrink-0 drop-shadow-xs" />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight">
              {t.noteExcelTitle || 'Word & Excel Converter'}
            </h2>
            <p className="text-[11px] font-medium text-[#6D28D9] mt-0.5 leading-snug">
              {t.noteExcelSub}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Separated Word vs Excel mode switcher (Word default & first) */}
          <div className="inline-flex rounded-xl bg-white border border-[#C4B5FD] p-0.5">
            <button
              type="button"
              onClick={() => updateMode('word')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                activeMode === 'word' ? 'bg-[#2563EB] text-white' : 'text-[#334155]'
              }`}
            >
              {t.modeWordBtn || 'Editable Word'}
            </button>
            <button
              type="button"
              onClick={() => updateMode('excel')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                activeMode === 'excel' ? 'bg-[#059669] text-white' : 'text-[#334155]'
              }`}
            >
              {t.modeExcelBtn || 'Excel Table'}
            </button>
          </div>

          {supportedEntries.length > 0 && (
            <button
              type="button"
              disabled={Boolean(busyMsg)}
              onClick={() => runExtraction(supportedEntries, true)}
              className="px-2.5 py-1.5 rounded-xl bg-white border border-[#C4B5FD] text-[#6D28D9] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.rescan || 'Re-Scan'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="p-3 sm:p-4 space-y-3">
        {/* AI Assist Default Toggle (On by default; zero API key stored in browser) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 text-[11px]">
          <label className="inline-flex items-center gap-2 font-bold text-[#1E293B] cursor-pointer">
            <input
              type="checkbox"
              checked={useAi}
              onChange={(e) => onToggleAi?.(e.target.checked)}
              className="rounded accent-[#2F5BFF]"
            />
            <span>{ui('AI Reading Assist (Local OCR fallback)', 'AI रीडिंग सहायता (लोकल OCR विकल्प सहित)')}</span>
          </label>
          <span className="font-semibold text-[#64748B]">
            {useAi ? ui('Active', 'सक्रिय') : ui('Local only', 'केवल लोकल')}
          </span>
        </div>

        {/* Honest Word Scope Notice */}
        {activeMode === 'word' && (
          <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] px-3 py-2 text-[11px] font-semibold text-[#1E3A8A]">
            {t.wordScopeNote}
          </div>
        )}

        {/* Page Status Pills (Explicit unsupported / locked / blank / digital PDF reuse feedback!) */}
        {pageReports.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {pageReports.map((pr, idx) => {
              const bad = ['blank', 'locked', 'unsupported', 'error'].includes(pr.status);
              return (
                <button
                  key={`${pr.fileName}-${pr.pageNum}-${idx}`}
                  type="button"
                  onClick={() => setFocusedEvidence({ pageNum: pr.pageNum, bbox: null })}
                  aria-label={`Page ${pr.pageNum}: ${pr.status}`}
                  title={pr.status === 'error' ? pr.message : `${ui('Page', 'पेज')} ${pr.pageNum}`}
                  className={`px-2 py-1 rounded-xl text-[10px] font-bold border inline-flex items-center gap-1 cursor-pointer ${
                    bad
                      ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                      : pr.status === 'digital-pdf'
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                        : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
                  }`}
                >
                  <span>
                    {ui('Page', 'पेज')} {pr.pageNum}:{' '}
                    {pr.status === 'error'
                      ? ui('Needs retry', 'पुनः प्रयास')
                      : pr.status === 'blank'
                        ? ui('Blank', 'खाली')
                        : pr.status === 'locked'
                          ? ui('Locked', 'लॉक')
                          : ui('Ready', 'तैयार')}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {pageReports.some((pr) => pr.status === 'error') && !busyMsg && (
          <div role="alert" className="bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl px-3 py-2 text-xs text-[#BE123C] space-y-2">
            {pageReports.filter((pr) => pr.status === 'error').map((pr, idx) => (
              <p key={`${pr.pageNum}-${idx}`} className="break-words">
                <strong>{ui('Page', 'पेज')} {pr.pageNum}:</strong>{' '}{pr.message || ui('Could not read this page.', 'यह पेज पढ़ा नहीं जा सका।')}
              </p>
            ))}
            <button type="button" onClick={() => runExtraction(supportedEntries, true)}
              className="px-2.5 py-1 rounded-lg bg-white border border-[#FECDD3] font-bold cursor-pointer">
              {ui('Retry reading', 'दोबारा पढ़ें')}
            </button>
          </div>
        )}

        {pageReports.some((pr) => pr.aiNote) && !busyMsg && (
          <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-2xl px-3 py-2 text-xs font-bold text-[#92400E] flex items-center justify-between gap-2">
            <span className="min-w-0">
              {ui('Automatic reading was unavailable for some pages, so offline reading is shown. Please verify each row carefully.', 'कुछ पेज स्वचालित रूप से नहीं पढ़े जा सके, इसलिए ऑफ़लाइन पाठ दिख रहा है। हर पंक्ति ध्यान से जाँचें।')}
            </span>
            <button
              type="button"
              onClick={() => runExtraction(supportedEntries, true)}
              className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-[#D97706] text-[#78350F] text-[10px] font-extrabold cursor-pointer"
            >
              {ui('Retry', 'दोबारा पढ़ें')}
            </button>
          </div>
        )}

        {busyMsg && (
          <ProcessingNotice
            title={t.processingWaitTitle || 'Please wait — good things take time'}
            subtitle={t.processingWaitSub || 'Preparing your document'}
            cancelLabel={t.cancelJob || 'Stop'}
            onCancel={cancelActiveRun}
          />
        )}

        {errorMsg && (
          <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl px-3 py-2 text-xs font-semibold text-[#BE123C]">
            {errorMsg}
          </div>
        )}

        {!supportedEntries.length ? (
          <div className="py-8 text-center text-xs font-medium text-[#64748B] space-y-1.5">
            <FileSpreadsheet className="w-7 h-7 text-slate-400 mx-auto" />
            <p>{t.noteEmptyHint}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            {/* Left / Top Main Editor Column */}
            <div className="lg:col-span-8 space-y-3">
              {/* Header Title & Date + Separate User Edits Reset */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-[#475569]">
                  {activeMode === 'word' ? ui('Editable Text', 'टेक्स्ट बदलें') : `${ui('Table Rows', 'पंक्तियाँ')} (${rows.length})`}
                </span>
                {hasSavedUserEdits && rawResultRef.current && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearDocEdits?.(docKey);
                      applyExtractedAndEdits(rawResultRef.current, docKey, {});
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> {t.resetEditsBtn || 'Reset to Raw OCR'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  ['invocation', ui('Top line (श्री … नमः)', 'ऊपर की पंक्ति (श्री … नमः)'), ui('Blessing line, if any', 'यदि लिखी हो')],
                  ['title', ui('Title', 'शीर्षक'), ui('No heading found - type one', 'शीर्षक नहीं मिला - लिखें')],
                  ['subtitle', ui('Sub-heading', 'उप-शीर्षक'), ui('Second heading line, if any', 'दूसरी पंक्ति, यदि हो')],
                  ['date', ui('Date', 'दिनांक'), 'DD/MM/YYYY'],
                ].map(([key, label, hint]) => (
                  <div key={key}>
                    <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">{label}</label>
                    <input
                      type="text"
                      value={header[fieldFor(header, key, downloadLang)] || ''}
                      placeholder={hint}
                      onChange={(e) => {
                        const nextH = { ...header, [fieldFor(header, key, downloadLang)]: e.target.value };
                        setHeader(nextH);
                        persistUserEdits({ header: nextH });
                      }}
                      className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                    />
                  </div>
                ))}
              </div>

              {activeMode === 'excel' ? (
                <>
                  {grandTotalMismatch && (
                    <div className="p-2.5 rounded-2xl bg-[#FFFBEB] border border-[#FCD34D] text-xs font-bold text-[#92400E] flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Grand total ({parsedFooter.grandTotal}) does not match row sum ({computedSum}). Check flagged rows below.
                      </span>
                    </div>
                  )}

                  {sectionTotalMismatches(rows, sectionTotals).map((m) => (
                    <div key={m.section} className="p-2.5 rounded-2xl bg-[#FFFBEB] border border-[#FCD34D] text-xs font-bold text-[#92400E] flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {ui(`"${m.section}": written total ${m.written}, rows add up to ${m.computed}. A row may be missing, in the wrong section, or misread.`, `"${m.section}": लिखा योग ${m.written}, पंक्तियों का योग ${m.computed}। कोई पंक्ति छूटी, गलत खंड में या गलत पढ़ी गई हो सकती है।`)}
                      </span>
                    </div>
                  ))}

                  {rows.some((r) => r.flag && r.flagReason) && (
                    <div className="rounded-2xl bg-[#FFFBEB] border border-[#FCD34D] px-3 py-2 text-[11px] font-bold text-[#92400E] space-y-0.5">
                      <div className="inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {ui('Please check these rows (highlighted below):', 'इन पंक्तियों को जाँचें (नीचे पीले रंग में):')}
                      </div>
                      {rows
                        .map((r, i) => ({ r, i }))
                        .filter(({ r }) => r.flag && r.flagReason)
                        .slice(0, 6)
                        .map(({ r, i }) => (
                          <div key={r.id || i} className="font-semibold">
                            {ui('Row', 'पंक्ति')} {r.sr ?? i + 1}{r.section ? ` (${r.section})` : ''}: {r.flagReason}
                          </div>
                        ))}
                    </div>
                  )}

                  {/* Review table: click a row to highlight it on the Original View when its position is known */}
                  <div className="max-h-[54vh] overflow-auto rounded-xl border border-[#CBD5E1] bg-white">
                    <table className="w-full min-w-[520px] table-fixed border-collapse text-xs">
                      <thead className="sticky top-0 bg-[#E2E8F0] text-[10px] uppercase text-[#334155]">
                        <tr>
                          {REVIEW_COLUMNS.map(([key, label, width]) => (
                            <th key={key} className={`${width} border border-[#CBD5E1] px-1 py-1 text-left font-extrabold`}>{key === 'sr' ? '#' : labelsFor(downloadLang)[key === 'rateMin' ? 'rate' : key === 'rateMax' ? 'rateTo' : key] || label}</th>
                          ))}
                          <th className="w-8 border border-[#CBD5E1]" aria-label="Remove" />
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, idx) => (
                          <tr
                            key={r.id || idx}
                            onClick={() => r.bbox && setFocusedEvidence({ pageNum: r.pageNum || 1, bbox: r.bbox })}
                            title={r.flag ? r.flagReason || 'Check this row' : ''}
                            className={r.flag ? 'bg-[#FFFBEB]' : ''}
                          >
                            {REVIEW_COLUMNS.map(([key, label]) => (
                              <td key={key} className="border border-[#E2E8F0] p-0 align-top">
                                <input
                                  type="text"
                                  aria-label={`${label}, row ${idx + 1}`}
                                  value={r[fieldFor(r, key, downloadLang)] ?? ''}
                                  title={String(r[key] ?? '')}
                                  onChange={(e) => updateRowField(idx, fieldFor(r, key, downloadLang), e.target.value)}
                                  className="w-full bg-transparent px-1 py-1.5 font-bold text-[#0F172A] focus:bg-[#F5F3FF]"
                                />
                              </td>
                            ))}
                            <td className="border border-[#E2E8F0] text-center">
                              <button
                                type="button"
                                aria-label={`Remove row ${idx + 1}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const nextRows = rows.filter((_, i) => i !== idx);
                                  setRows(nextRows);
                                  persistUserEdits({ rows: nextRows });
                                }}
                                className="text-[#BE123C] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {totals && (
                    <div className="rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] px-3 py-2 text-xs font-extrabold text-[#065F46]">
                      {totalLine(rows, parsedFooter, downloadLang)}
                      {totals.kind === 'rates' && ui(' (rates added up, not a bill amount)', ' (केवल दरें जोड़ी गई हैं, बिल राशि नहीं)')}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={addEmptyRow}
                      className="px-3 py-1.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> {ui('Add Row', 'पंक्ति जोड़ें')}
                    </button>

                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#334155] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeFormulas}
                        onChange={(e) => setIncludeFormulas(e.target.checked)}
                        className="rounded accent-[#059669]"
                      />
                      <span>{ui('Include Excel Formulas (=Qty*Rate)', 'Excel फ़ॉर्मूले जोड़ें (=मात्रा*दर)')}</span>
                    </label>
                  </div>
                </>
              ) : (
                /* Editable Word mode: one continuous text area (one line = one paragraph) */
                <textarea
                  value={untouchedAiText ? blocksToText(localized.docBlocks) : wordText}
                  onChange={(e) => {
                    const text = e.target.value;
                    setWordText(text);
                    const nextBlocks = text
                      .split('\n')
                      .filter((line) => line.trim() !== '')
                      .map((line, i) => ({ id: `txt-${i}`, type: 'paragraph', text: line, pageNum: 1 }));
                    setDocBlocks(nextBlocks);
                    persistUserEdits({ docBlocks: nextBlocks });
                  }}
                  rows={18}
                  spellCheck={false}
                  placeholder="Extracted text appears here. Edit freely."
                  className="w-full min-h-[50vh] px-3 py-2.5 text-sm leading-relaxed bg-white border border-[#CBD5E1] rounded-2xl text-[#0F172A] font-medium"
                />
              )}

              {/* Footer Phone & Grand Total */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">{ui('Footer Phone', 'फ़ोन')}</label>
                  <input
                    type="text"
                    value={footer.phone || ''}
                    onChange={(e) => {
                      const nextF = { ...footer, phone: e.target.value };
                      setFooter(nextF);
                      persistUserEdits({ footer: nextF });
                    }}
                    placeholder="10-digit phone"
                    className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">{ui('Grand Total', 'कुल योग')}</label>
                  <input
                    type="text"
                    value={footer.grandTotal ?? ''}
                    onChange={(e) => {
                      const nextF = { ...footer, grandTotal: e.target.value };
                      setFooter(nextF);
                      persistUserEdits({ footer: nextF });
                    }}
                    placeholder="Total"
                    className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                  />
                </div>
              </div>

              {/* Export Bar */}
              <div className="rounded-2xl border-2 border-[#C4B5FD] bg-[#F5F3FF] p-2.5 space-y-2">
                <div className="text-sm font-extrabold text-[#4C1D95]">
                  {ui('Download language', 'डाउनलोड की भाषा')}
                  <span className="block text-[11px] font-bold text-[#6D28D9]">
                    {ui('Applies to the screen and to Excel / Word / PDF', 'स्क्रीन और Excel / Word / PDF दोनों पर लागू')}
                  </span>
                </div>
                <div role="group" aria-label={ui('Download language', 'डाउनलोड की भाषा')} className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'en', label: 'English' },
                    { id: 'hi', label: 'हिंदी' },
                  ].map((opt) => {
                    const on = downloadLang === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setDownloadLang(opt.id)}
                        className={`py-3 rounded-xl text-base font-extrabold cursor-pointer active:scale-95 transition-all border-2 ${
                          on
                            ? 'bg-[#6D28D9] border-[#6D28D9] text-white shadow-sm'
                            : 'bg-white border-[#CBD5E1] text-[#334155] hover:border-[#6D28D9]'
                        }`}
                      >
                        {on ? '✓ ' : ''}{opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {needsEnglish && (
                <p className="rounded-xl bg-[#FFFBEB] border border-[#FCD34D] px-3 py-2 text-[11px] font-bold text-[#92400E]">
                  {ui('Some text has no English version yet and will download in Hindi. Press Re-Scan, or type the English yourself.', 'कुछ शब्दों का अंग्रेज़ी रूप नहीं है, वे हिंदी में ही डाउनलोड होंगे। Re-Scan दबाएँ या अंग्रेज़ी खुद लिखें।')}
                </p>
              )}
              {(isFlagOn('FM_VALIDATOR_V2') || isFlagOn('FM_OUTPUT_RECO')) && (() => {
                const v2Check = isFlagOn('FM_VALIDATOR_V2')
                  ? validateExtractionV2({ header, rows, docBlocks, footer, sectionTotals, pageReports, kind: activeMode === 'word' ? 'letter' : 'estimate' })
                  : null;
                const reco = isFlagOn('FM_OUTPUT_RECO')
                  ? recommendOutputFormat({ docKind: activeMode === 'word' ? 'letter' : 'estimate', rows, docBlocks })
                  : null;
                const pillClass = v2Check?.status === VALIDATION_STATUS.VERIFIED
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                  : v2Check?.status === VALIDATION_STATUS.WARNING
                    ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                    : 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]';
                const statusLabel = v2Check?.status === VALIDATION_STATUS.VERIFIED
                  ? t.validatorVerified
                  : v2Check?.status === VALIDATION_STATUS.WARNING
                    ? t.validatorWarning
                    : v2Check?.status === VALIDATION_STATUS.INCOMPLETE
                      ? t.validatorIncomplete
                      : t.validatorUncertain;
                return (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold">
                    {v2Check && (
                      <span className={`px-2.5 py-1 rounded-xl border ${pillClass}`}>
                        {statusLabel} ({v2Check.status})
                      </span>
                    )}
                    {reco && (
                      <span className="px-2.5 py-1 rounded-xl border border-[#CBD5E1] bg-white text-[#334155]">
                        {t.recoOutputPrefix} {reco.recommended.toUpperCase()}
                      </span>
                    )}
                  </div>
                );
              })()}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  disabled={!rows.length || Boolean(busyMsg)}
                  onClick={() => handleExport('xlsx')}
                  className="py-2.5 px-2 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  disabled={(!rows.length && !docBlocks.length) || Boolean(busyMsg)}
                  onClick={() => handleExport('docx')}
                  className="py-2.5 px-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>Word</span>
                </button>
                <button
                  type="button"
                  disabled={(!rows.length && !docBlocks.length) || Boolean(busyMsg)}
                  onClick={() => handleExport('pdf')}
                  className="py-2.5 px-2 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>PDF</span>
                </button>
              </div>
              {(onSaveAsQuotation || onSaveAsPurchaseBill) && activeMode === 'excel' && rows.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {onSaveAsQuotation && (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveAsQuotation({
                          title: header.title || header.titleEn || '',
                          phone: footer.phone || '',
                          rows,
                          sourceDocKey: docKey,
                        });
                        setQuoteSavedFlash(true);
                        setTimeout(() => setQuoteSavedFlash(false), 2000);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-[#17212B] hover:bg-[#0F172A] text-white text-xs font-extrabold cursor-pointer transition"
                    >
                      {quoteSavedFlash
                        ? ui('Saved to Quotations', 'कोटेशन में सहेजा गया')
                        : ui('Save as Business Quotation', 'व्यवसाय कोटेशन में सहेजें')}
                    </button>
                  )}
                  {onSaveAsPurchaseBill && (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveAsPurchaseBill({
                          supplierName: header.title || header.titleEn || '',
                          phone: footer.phone || '',
                          items: rows,
                          sourceDocKey: docKey,
                        });
                        setPurchaseSavedFlash(true);
                        setTimeout(() => setPurchaseSavedFlash(false), 2000);
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-[#123F32] hover:bg-[#0D2E25] text-white text-xs font-extrabold cursor-pointer transition"
                    >
                      {purchaseSavedFlash
                        ? ui('Stock & Purchase Saved', 'स्टॉक व खरीद सहेजा गया')
                        : ui('Save as Purchase Bill (Stock In)', 'खरीद बिल व स्टॉक जोड़ें')}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right Column: Original Source Preview + Evidence Box Highlight */}
            <div className="lg:col-span-4 bg-[#F8FAFC] border border-[#CBD5E1] rounded-2xl p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-extrabold text-[#334155]">
                <span className="inline-flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5 text-[#6D28D9]" />
                  Original View (P{activePreviewPageNum})
                </span>
                {Object.keys(pagePreviews).length > 1 && (
                  <div className="flex gap-1">
                    {Object.keys(pagePreviews).map((pKey) => (
                      <button
                        key={pKey}
                        type="button"
                        onClick={() => setFocusedEvidence({ pageNum: Number(pKey), bbox: null })}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          Number(pKey) === activePreviewPageNum
                            ? 'bg-[#6D28D9] text-white'
                            : 'bg-white border border-[#CBD5E1]'
                        }`}
                      >
                        P{pKey}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {activePreviewUrl ? (
                <div className="relative rounded-xl overflow-hidden bg-white border border-[#E2E8F0]">
                  <img src={activePreviewUrl} alt={`Original page ${activePreviewPageNum}`} className="w-full h-auto block" />
                  {focusedEvidence?.bbox && focusedEvidence.pageNum === activePreviewPageNum && (
                    <div
                      style={{
                        left: `${focusedEvidence.bbox.x0 * 100}%`,
                        top: `${focusedEvidence.bbox.y0 * 100}%`,
                        width: `${Math.max(4, (focusedEvidence.bbox.x1 - focusedEvidence.bbox.x0) * 100)}%`,
                        height: `${Math.max(2.5, (focusedEvidence.bbox.y1 - focusedEvidence.bbox.y0) * 100)}%`,
                      }}
                      className="absolute border-2 border-[#7C3AED] bg-[#7C3AED]/20 rounded pointer-events-none transition-all"
                    />
                  )}
                </div>
              ) : (
                <div className="h-40 flex items-center justify-center text-[11px] text-[#64748B]">
                  Original preview appears here
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
