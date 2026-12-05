import React, { useState, useEffect, useRef } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Download,
  Plus,
  Trash2,
  AlertTriangle,
  Sparkles,
  Loader2,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  RotateCcw,
  Eye,
  XCircle,
} from 'lucide-react';
import { loadImageFileToCanvas } from '../utils/pdfRenderer';
import { extractStructuredDocumentFromFiles, validateTableTotals } from '../utils/noteToTable';
import { exportTableToXlsx, exportTableToDocx, exportTableToPdf } from '../utils/tableExport';
import {
  buildOcrCacheKey,
  computeContentSha256,
  getCachedOcrResult,
  saveCachedOcrResult,
} from '../utils/whatsappBatchStore';
import { NoteExcelCandyIcon } from './AppIcons';

export default function NoteExcelTool({
  t,
  customerFiles = [],
  triggerKey = 0,
  mode = 'excel',
  setMode = null,
  savedEditsByDocKey = {},
  onUpdateEdits = null,
  onClearDocEdits = null,
}) {
  const [localMode, setLocalMode] = useState(mode || 'excel');
  const activeMode = setMode ? mode : localMode;
  const updateMode = (next) => {
    if (setMode) setMode(next);
    else setLocalMode(next);
  };

  const [docKey, setDocKey] = useState('');
  const [header, setHeader] = useState({ title: 'Quotation / Bill', date: '' });
  const [rows, setRows] = useState([]);
  const [docBlocks, setDocBlocks] = useState([]);
  const [footer, setFooter] = useState({ phone: '', grandTotal: '' });
  const [pageReports, setPageReports] = useState([]);
  const [pagePreviews, setPagePreviews] = useState({});
  const [focusedEvidence, setFocusedEvidence] = useState(null); // { pageNum, bbox }
  const [includeFormulas, setIncludeFormulas] = useState(false);

  const [busyMsg, setBusyMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [ocrLang, setOcrLang] = useState('eng+hin');
  const [useAi, setUseAi] = useState(false);
  const [userApiKey, setUserApiKey] = useState(() => {
    try {
      localStorage.removeItem('fm_user_gemini_key');
      return sessionStorage.getItem('fm_user_gemini_key') || '';
    } catch {
      return '';
    }
  });

  const jobIdRef = useRef(0);
  const abortRef = useRef(null);
  const lastSigRef = useRef('');
  const rawResultRef = useRef(null);

  const supportedEntries = (customerFiles || []).filter((f) => f && f.file);

  useEffect(() => {
    try {
      localStorage.removeItem('fm_user_gemini_key');
      if (userApiKey) sessionStorage.setItem('fm_user_gemini_key', userApiKey);
      else sessionStorage.removeItem('fm_user_gemini_key');
    } catch {
      // Ignore storage failures
    }
  }, [userApiKey]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      jobIdRef.current += 1;
    };
  }, []);

  const applyExtractedAndEdits = (raw, currentDocKey, overrideEdits = null) => {
    rawResultRef.current = raw;
    const savedEdit = overrideEdits || savedEditsByDocKey[currentDocKey] || null;

    setHeader(savedEdit?.header || raw.header || { title: activeMode === 'word' ? 'Extracted Document' : 'Quotation / Bill', date: '' });
    setRows(savedEdit?.rows || raw.rows || []);
    setDocBlocks(savedEdit?.docBlocks || raw.docBlocks || []);
    setFooter(
      savedEdit?.footer || {
        phone: raw.footer?.phone || '',
        grandTotal: raw.footer?.grandTotal ?? '',
      }
    );
    setPageReports(raw.pageReports || []);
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
        kind: 'doc-structured-v2',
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

    setBusyMsg('Processing all pages locally…');
    try {
      const res = await extractStructuredDocumentFromFiles(entries, {
        ocrLang,
        useAi,
        userApiKey,
        signal: controller.signal,
        loadImageFn: loadImageFileToCanvas,
        onProgress: (msg) => {
          if (jobIdRef.current === myJobId) setBusyMsg(msg);
        },
      });
      if (jobIdRef.current !== myJobId || controller.signal.aborted) return;

      applyExtractedAndEdits(res, combinedHash);
      await saveCachedOcrResult(cacheKey, res);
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
    if (!supportedEntries.length) {
      cancelActiveRun();
      setDocKey('');
      setRows([]);
      setDocBlocks([]);
      setPageReports([]);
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
  }, [customerFiles, triggerKey, ocrLang, useAi]);

  const updateRowField = (idx, field, value) => {
    const nextRows = rows.map((r, i) => {
      if (i !== idx) return r;
      const next = { ...r, [field]: value };
      const rateMin = next.rateMin === '' || next.rateMin == null ? null : Number(next.rateMin);
      const rateMax = next.rateMax === '' || next.rateMax == null ? rateMin : Number(next.rateMax);
      const qty = next.qty === '' || next.qty == null ? null : Number(next.qty);
      const amount = next.amount === '' || next.amount == null ? null : Number(next.amount);
      const reasons = [];
      if (!String(next.item || '').trim()) reasons.push('Missing item name');
      if (rateMin == null || !Number.isFinite(rateMin)) reasons.push('Missing rate');
      if (rateMin != null && rateMax != null && rateMax < rateMin) reasons.push('Rate max < rate min');
      if (qty != null && rateMin != null && amount != null && Math.abs(qty * rateMin - amount) > 1.5) {
        reasons.push('Qty x Rate != Amount');
      }
      return { ...next, flag: reasons.length > 0, flagReason: reasons.join('; ') };
    });
    setRows(nextRows);
    persistUserEdits({ rows: nextRows });
  };

  const updateWordBlockText = (idx, nextText) => {
    const nextBlocks = docBlocks.map((b, i) => (i === idx ? { ...b, text: nextText } : b));
    setDocBlocks(nextBlocks);
    persistUserEdits({ docBlocks: nextBlocks });
  };

  const updateWordBlockType = (idx, nextType) => {
    const nextBlocks = docBlocks.map((b, i) => (i === idx ? { ...b, type: nextType, level: nextType === 'heading' ? 2 : undefined } : b));
    setDocBlocks(nextBlocks);
    persistUserEdits({ docBlocks: nextBlocks });
  };

  const addEmptyRow = () => {
    const nextRows = [
      ...rows,
      {
        id: `row-${Date.now()}`,
        sr: rows.length + 1,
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
    const payload = {
      header,
      rows,
      docBlocks,
      footer: parsedFooter,
      mode: activeMode,
      includeFormulas,
    };
    try {
      if (kind === 'xlsx') {
        const { blob } = exportTableToXlsx(payload);
        downloadBlob(blob, `FormMitra-Table-${Date.now()}.xlsx`);
      } else if (kind === 'docx') {
        setBusyMsg('Building editable Word (.docx)…');
        const { blob } = await exportTableToDocx(payload);
        downloadBlob(blob, `FormMitra-${activeMode === 'word' ? 'Document' : 'Table'}-${Date.now()}.docx`);
      } else if (kind === 'pdf') {
        setBusyMsg('Embedding Devanagari font & building PDF…');
        const { blob } = await exportTableToPdf(payload);
        downloadBlob(blob, `FormMitra-${activeMode === 'word' ? 'Document' : 'Table'}-${Date.now()}.pdf`);
      }
    } catch (err) {
      setErrorMsg(err?.message || `Failed to export ${kind.toUpperCase()}`);
    } finally {
      setBusyMsg('');
    }
  };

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
          {/* Separated Word vs Excel mode switcher */}
          <div className="inline-flex rounded-xl bg-white border border-[#C4B5FD] p-0.5">
            <button
              type="button"
              onClick={() => updateMode('excel')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                activeMode === 'excel' ? 'bg-[#059669] text-white' : 'text-[#334155]'
              }`}
            >
              {t.modeExcelBtn || 'Excel Table'}
            </button>
            <button
              type="button"
              onClick={() => updateMode('word')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer ${
                activeMode === 'word' ? 'bg-[#2563EB] text-white' : 'text-[#334155]'
              }`}
            >
              {t.modeWordBtn || 'Editable Word'}
            </button>
          </div>

          <select
            value={ocrLang}
            onChange={(e) => setOcrLang(e.target.value)}
            className="px-2 py-1 rounded-lg border border-[#CBD5E1] bg-white text-[11px] font-bold text-[#334155]"
          >
            <option value="eng+hin">Hindi + Eng</option>
            <option value="eng">English Only</option>
          </select>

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
        {/* Honest Word Scope Notice + Optional Opt-In AI */}
        {activeMode === 'word' && (
          <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] px-3 py-2 text-[11px] font-semibold text-[#1E3A8A]">
            {t.wordScopeNote}
          </div>
        )}

        <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 font-bold text-[#0F172A] cursor-pointer">
              <input
                type="checkbox"
                checked={useAi}
                onChange={(e) => setUseAi(e.target.checked)}
                className="rounded accent-[#7C3AED]"
              />
              <span>{t.noteAiLabel}</span>
            </label>
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#059669]">
              {useAi ? (
                <span className="text-[#D97706] inline-flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5" /> Sends page to Gemini with your key
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> 100% Local & Digital PDF Text Reused
                </span>
              )}
            </span>
          </div>
          {useAi && (
            <div className="flex items-center gap-2">
              <KeyRound className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
              <input
                type="password"
                value={userApiKey}
                onChange={(e) => setUserApiKey(e.target.value)}
                placeholder="Gemini API key (this session only)"
                className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-xl text-[#0F172A]"
              />
            </div>
          )}
        </div>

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
                  title={pr.message}
                  className={`px-2 py-1 rounded-xl text-[10px] font-bold border inline-flex items-center gap-1 cursor-pointer ${
                    bad
                      ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                      : pr.status === 'digital-pdf'
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
                        : 'bg-[#F8FAFC] border-[#CBD5E1] text-[#334155]'
                  }`}
                >
                  <span>P{pr.pageNum}: {pr.status}</span>
                </button>
              );
            })}
          </div>
        )}

        {busyMsg && (
          <div className="bg-[#F5F3FF] border border-[#DDD6FE] rounded-2xl px-3 py-2 flex items-center justify-between gap-2 text-xs font-bold text-[#6D28D9]">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span className="truncate">{busyMsg}</span>
            </div>
            <button
              type="button"
              onClick={cancelActiveRun}
              className="px-2 py-0.5 rounded-lg bg-white border border-[#C4B5FD] text-[#4C1D95] text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
            >
              <XCircle className="w-3 h-3" /> {t.cancelJob || 'Stop'}
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl px-3 py-2 text-xs font-semibold text-[#BE123C]">
            {errorMsg}
          </div>
        )}

        {!supportedEntries.length ? (
          <div className="py-8 text-center text-xs font-medium text-[#64748B] space-y-1">
            <Sparkles className="w-7 h-7 text-[#7C3AED] mx-auto" />
            <p>{t.noteEmptyHint}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            {/* Left / Top Main Editor Column */}
            <div className="lg:col-span-8 space-y-3">
              {/* Header Title & Date + Separate User Edits Reset */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-[#475569]">
                  {activeMode === 'word' ? `Document Blocks (${docBlocks.length})` : `Table Rows (${rows.length})`}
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">Title</label>
                  <input
                    type="text"
                    value={header.title || ''}
                    onChange={(e) => {
                      const nextH = { ...header, title: e.target.value };
                      setHeader(nextH);
                      persistUserEdits({ header: nextH });
                    }}
                    className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">Date</label>
                  <input
                    type="text"
                    value={header.date || ''}
                    onChange={(e) => {
                      const nextH = { ...header, date: e.target.value };
                      setHeader(nextH);
                      persistUserEdits({ header: nextH });
                    }}
                    placeholder="DD/MM/YYYY"
                    className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                  />
                </div>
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

                  {/* Review Grid: Click any row to highlight evidence box on Original View */}
                  <div className="space-y-2.5 max-h-[54vh] overflow-y-auto pr-1">
                    {rows.map((r, idx) => (
                      <div
                        key={r.id || idx}
                        onClick={() => r.bbox && setFocusedEvidence({ pageNum: r.pageNum || 1, bbox: r.bbox })}
                        className={`p-2.5 rounded-2xl border space-y-2 cursor-pointer transition-all ${
                          r.flag ? 'bg-[#FFFBEB] border-[#FCD34D]' : 'bg-[#F8FAFC] border-[#CBD5E1]'
                        }`}
                      >
                        {r.cropUrl && (
                          <img
                            src={r.cropUrl}
                            alt={`Row ${idx + 1} crop`}
                            className="w-full max-h-14 object-contain rounded-lg bg-white border border-[#E2E8F0]"
                          />
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-[10px] font-extrabold text-[#475569]">
                            Row #{idx + 1} (P{r.pageNum || 1})
                            {r.flag && (
                              <span className="ml-2 px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E]">
                                {r.flagReason || 'Check'}
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextRows = rows.filter((_, i) => i !== idx);
                              setRows(nextRows);
                              persistUserEdits({ rows: nextRows });
                            }}
                            className="text-[#BE123C] hover:underline text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Remove
                          </button>
                        </div>
                        <div className="grid grid-cols-12 gap-1.5">
                          <input
                            type="text"
                            value={r.sr ?? ''}
                            onChange={(e) => updateRowField(idx, 'sr', e.target.value)}
                            placeholder="#"
                            className="col-span-2 px-2 py-1 text-xs font-bold bg-white border border-[#CBD5E1] rounded-lg"
                          />
                          <input
                            type="text"
                            value={r.item || ''}
                            onChange={(e) => updateRowField(idx, 'item', e.target.value)}
                            placeholder="Item description (Hindi/English)"
                            className="col-span-10 px-2.5 py-1 text-xs font-bold bg-white border border-[#CBD5E1] rounded-lg"
                          />
                          <input
                            type="text"
                            value={r.unit || ''}
                            onChange={(e) => updateRowField(idx, 'unit', e.target.value)}
                            placeholder="Unit"
                            className="col-span-3 px-2 py-1 text-xs font-bold bg-white border border-[#CBD5E1] rounded-lg"
                          />
                          <input
                            type="text"
                            value={r.qty ?? ''}
                            onChange={(e) => updateRowField(idx, 'qty', e.target.value)}
                            placeholder="Qty"
                            className="col-span-2 px-2 py-1 text-xs font-bold bg-white border border-[#CBD5E1] rounded-lg"
                          />
                          <input
                            type="text"
                            value={r.rateMin ?? ''}
                            onChange={(e) => updateRowField(idx, 'rateMin', e.target.value)}
                            placeholder="Rate"
                            className="col-span-2 px-2 py-1 text-xs font-bold bg-white border border-[#CBD5E1] rounded-lg"
                          />
                          <input
                            type="text"
                            value={r.rateMax ?? ''}
                            onChange={(e) => updateRowField(idx, 'rateMax', e.target.value)}
                            placeholder="Max"
                            className="col-span-2 px-2 py-1 text-xs font-bold bg-white border border-[#CBD5E1] rounded-lg"
                          />
                          <input
                            type="text"
                            value={r.amount ?? ''}
                            onChange={(e) => updateRowField(idx, 'amount', e.target.value)}
                            placeholder="Amt"
                            className="col-span-3 px-2 py-1 text-xs font-bold bg-white border border-[#CBD5E1] rounded-lg"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={addEmptyRow}
                      className="px-3 py-1.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Row
                    </button>

                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#334155] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeFormulas}
                        onChange={(e) => setIncludeFormulas(e.target.checked)}
                        className="rounded accent-[#059669]"
                      />
                      <span>Include Excel Formulas (=Qty*Rate)</span>
                    </label>
                  </div>
                </>
              ) : (
                /* Editable Word Document Blocks Mode */
                <div className="space-y-2 max-h-[54vh] overflow-y-auto pr-1">
                  {docBlocks.map((blk, idx) => (
                    <div
                      key={blk.id || idx}
                      onClick={() => blk.bbox && setFocusedEvidence({ pageNum: blk.pageNum || 1, bbox: blk.bbox })}
                      className="p-2.5 rounded-2xl bg-[#F8FAFC] border border-[#CBD5E1] space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-extrabold text-[#475569]">P{blk.pageNum || 1}</span>
                          {blk.type !== 'table' && (
                            <select
                              value={blk.type}
                              onChange={(e) => updateWordBlockType(idx, e.target.value)}
                              className="px-1.5 py-0.5 rounded-md border border-[#CBD5E1] bg-white text-[10px] font-bold text-[#334155]"
                            >
                              <option value="heading">Heading</option>
                              <option value="paragraph">Paragraph</option>
                              <option value="list_item">List Item</option>
                            </select>
                          )}
                          {blk.type === 'table' && (
                            <span className="px-1.5 py-0.5 rounded bg-[#DBEAFE] text-[#1D4ED8] text-[10px] font-bold">
                              Detected Table ({blk.rows?.length || 0} rows)
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const nextBlocks = docBlocks.filter((_, i) => i !== idx);
                            setDocBlocks(nextBlocks);
                            persistUserEdits({ docBlocks: nextBlocks });
                          }}
                          className="text-[#BE123C] text-[10px] font-bold cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                      {blk.type === 'table' ? (
                        <div className="overflow-x-auto text-[11px] bg-white rounded-xl border border-[#E2E8F0] p-1.5">
                          <table className="w-full text-left border-collapse">
                            <tbody>
                              {(blk.rows || []).map((rowCells, rIdx) => (
                                <tr key={rIdx} className="border-b border-[#F1F5F9]">
                                  {rowCells.map((cell, cIdx) => (
                                    <td key={cIdx} className="px-1.5 py-0.5 font-medium text-[#0F172A]">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <textarea
                          value={blk.text || ''}
                          rows={blk.type === 'heading' ? 1 : 2}
                          onChange={(e) => updateWordBlockText(idx, e.target.value)}
                          className={`w-full px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-xl text-[#0F172A] ${
                            blk.type === 'heading' ? 'font-extrabold' : 'font-medium'
                          }`}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Footer Phone & Grand Total */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">Footer Phone</label>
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
                  <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">Grand Total</label>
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
                  <span>Hindi PDF</span>
                </button>
              </div>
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
