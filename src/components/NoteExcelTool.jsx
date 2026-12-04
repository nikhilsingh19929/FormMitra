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
} from 'lucide-react';
import { loadImageFileToCanvas } from '../utils/pdfRenderer';
import { extractNoteOrBillTable, validateTableTotals } from '../utils/noteToTable';
import { exportTableToXlsx, exportTableToDocx, exportTableToPdf } from '../utils/tableExport';
import { getCachedOcrResult, saveCachedOcrResult } from '../utils/whatsappBatchStore';
import { NoteExcelCandyIcon } from './AppIcons';

export default function NoteExcelTool({ t, customerFiles = [], triggerKey = 0 }) {
  const [selectedFileId, setSelectedFileId] = useState(null);
  const [header, setHeader] = useState({ title: 'Quotation / Bill', date: '' });
  const [rows, setRows] = useState([]);
  const [footer, setFooter] = useState({ phone: '', grandTotal: '' });
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState('');
  const [busyMsg, setBusyMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [ocrLang, setOcrLang] = useState('eng+hin');
  const [useAi, setUseAi] = useState(false);
  const [userApiKey, setUserApiKey] = useState(() => {
    try {
      return localStorage.getItem('fm_user_gemini_key') || '';
    } catch {
      return '';
    }
  });
  const lastRunRef = useRef('');

  const imageFiles = (customerFiles || []).filter((f) => f && !f.isPdf && f.file);
  const activeEntry = imageFiles.find((f) => f.id === selectedFileId) || imageFiles[0] || null;

  useEffect(() => {
    try {
      if (userApiKey) localStorage.setItem('fm_user_gemini_key', userApiKey);
      else localStorage.removeItem('fm_user_gemini_key');
    } catch {
      // Ignore storage failures
    }
  }, [userApiKey]);

  const runExtraction = async (entry, forceFresh = false) => {
    if (!entry?.file) return;
    setErrorMsg('');
    const cacheKey = `note:${entry.name}:${entry.file.size}:${ocrLang}:${useAi ? 'ai' : 'local'}`;

    if (!forceFresh) {
      const cached = await getCachedOcrResult(cacheKey);
      if (cached) {
        setHeader(cached.header || { title: 'Quotation / Bill', date: '' });
        setRows(cached.rows || []);
        setFooter({
          phone: cached.footer?.phone || '',
          grandTotal: cached.footer?.grandTotal ?? '',
        });
        setCroppedPreviewUrl(cached.croppedPreviewUrl || '');
        return;
      }
    }

    setBusyMsg('Scanning note / bill rows locally…');
    try {
      const canvas = await loadImageFileToCanvas(entry.file, 2200);
      const res = await extractNoteOrBillTable(canvas, {
        ocrLang,
        useAi,
        userApiKey,
        onProgress: (msg) => setBusyMsg(msg),
      });
      canvas.width = 0;
      canvas.height = 0;

      const nextHeader = res.header || { title: 'Quotation / Bill', date: '' };
      const nextRows = res.rows || [];
      const nextFooter = {
        phone: res.footer?.phone || '',
        grandTotal: res.footer?.grandTotal ?? '',
      };
      setHeader(nextHeader);
      setRows(nextRows);
      setFooter(nextFooter);
      setCroppedPreviewUrl(res.croppedPreviewUrl || '');

      await saveCachedOcrResult(cacheKey, {
        header: nextHeader,
        rows: nextRows,
        footer: nextFooter,
        croppedPreviewUrl: res.croppedPreviewUrl || '',
      });
    } catch (err) {
      setErrorMsg(err?.message || 'Could not extract table from image');
    } finally {
      setBusyMsg('');
    }
  };

  useEffect(() => {
    if (!activeEntry) {
      setRows([]);
      setCroppedPreviewUrl('');
      return;
    }
    const sig = `${activeEntry.id}:${triggerKey}`;
    if (lastRunRef.current === sig) return;
    lastRunRef.current = sig;
    runExtraction(activeEntry, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEntry?.id, triggerKey]);

  const updateRowField = (idx, field, value) => {
    setRows((prev) =>
      prev.map((r, i) => {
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
      })
    );
  };

  const addEmptyRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `row-${Date.now()}`,
        sr: prev.length + 1,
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
    ]);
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
    if (!rows.length) return;
    setErrorMsg('');
    const payload = { header, rows, footer: parsedFooter };
    try {
      if (kind === 'xlsx') {
        const { blob } = exportTableToXlsx(payload);
        downloadBlob(blob, `FormMitra-Table-${Date.now()}.xlsx`);
      } else if (kind === 'docx') {
        setBusyMsg('Building Word (.docx)…');
        const { blob } = await exportTableToDocx(payload);
        downloadBlob(blob, `FormMitra-Table-${Date.now()}.docx`);
      } else if (kind === 'pdf') {
        setBusyMsg('Embedding Devanagari font & building PDF…');
        const { blob } = await exportTableToPdf(payload);
        downloadBlob(blob, `FormMitra-Table-${Date.now()}.pdf`);
      }
    } catch (err) {
      setErrorMsg(err?.message || `Failed to export ${kind.toUpperCase()}`);
    } finally {
      setBusyMsg('');
    }
  };

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      <div className="bg-gradient-to-r from-[#EDE9FE]/80 to-[#F5F3FF] border-b border-[#DDD6FE] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <NoteExcelCandyIcon className="w-10 h-10 shrink-0 drop-shadow-xs" />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight">
              {t.noteExcelTitle || 'Note / Bill → Excel, Word & PDF'}
            </h2>
            <p className="text-[11px] font-medium text-[#6D28D9] mt-0.5 leading-snug">
              {t.noteExcelSub || 'Splits rows with inline crop preview so you fix Hindi items fast and export cleanly.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={ocrLang}
            onChange={(e) => setOcrLang(e.target.value)}
            className="px-2 py-1 rounded-lg border border-[#CBD5E1] bg-white text-[11px] font-bold text-[#334155]"
          >
            <option value="eng+hin">Hindi + Eng</option>
            <option value="eng">English Only</option>
          </select>
          {activeEntry && (
            <button
              type="button"
              disabled={Boolean(busyMsg)}
              onClick={() => runExtraction(activeEntry, true)}
              className="px-2.5 py-1.5 rounded-xl bg-white border border-[#C4B5FD] text-[#6D28D9] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.rescan || 'Re-Scan'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="p-3 sm:p-4 space-y-3">
        {/* Optional Opt-In AI Mode (User's own API key) */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 font-bold text-[#0F172A] cursor-pointer">
              <input
                type="checkbox"
                checked={useAi}
                onChange={(e) => setUseAi(e.target.checked)}
                className="rounded accent-[#7C3AED]"
              />
              <span>{t.noteAiLabel || 'Use AI for messy Hindi handwriting (optional, your API key)'}</span>
            </label>
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#059669]">
              {useAi ? (
                <span className="text-[#D97706] inline-flex items-center gap-1">
                  <ShieldAlert className="w-3.5 h-3.5" /> Sends image to Gemini with your key
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> 100% Local & Free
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
                placeholder="Paste your Gemini API key (stays in your browser)"
                className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-xl text-[#0F172A]"
              />
            </div>
          )}
        </div>

        {/* File Picker Bar if multiple images in tray */}
        {imageFiles.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {imageFiles.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFileId(f.id)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border shrink-0 cursor-pointer ${
                  f.id === activeEntry?.id
                    ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                    : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1]'
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>
        )}

        {busyMsg && (
          <div className="bg-[#F5F3FF] border border-[#DDD6FE] rounded-2xl px-3 py-2 flex items-center gap-2 text-xs font-bold text-[#6D28D9]">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{busyMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl px-3 py-2 text-xs font-semibold text-[#BE123C]">
            {errorMsg}
          </div>
        )}

        {!activeEntry ? (
          <div className="py-8 text-center text-xs font-medium text-[#64748B] space-y-1">
            <Sparkles className="w-7 h-7 text-[#7C3AED] mx-auto" />
            <p>{t.noteEmptyHint || 'Upload or share a handwritten note, quotation, or printed bill above to convert it to Excel, Word, or PDF.'}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Header Title & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">Title</label>
                <input
                  type="text"
                  value={header.title || ''}
                  onChange={(e) => setHeader((h) => ({ ...h, title: e.target.value }))}
                  className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">Date</label>
                <input
                  type="text"
                  value={header.date || ''}
                  onChange={(e) => setHeader((h) => ({ ...h, date: e.target.value }))}
                  placeholder="DD/MM/YYYY"
                  className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                />
              </div>
            </div>

            {grandTotalMismatch && (
              <div className="p-2.5 rounded-2xl bg-[#FFFBEB] border border-[#FCD34D] text-xs font-bold text-[#92400E] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Grand total ({parsedFooter.grandTotal}) does not match row sum ({computedSum}). Check flagged rows below.
                </span>
              </div>
            )}

            {/* Review Grid: Each row shows its cropped image strip directly above editable inputs */}
            <div className="space-y-2.5 max-h-[56vh] overflow-y-auto pr-1">
              {rows.map((r, idx) => (
                <div
                  key={r.id || idx}
                  className={`p-2.5 rounded-2xl border space-y-2 ${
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
                      Row #{idx + 1}
                      {r.flag && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E]">
                          {r.flagReason || 'Check'}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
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

            <button
              type="button"
              onClick={addEmptyRow}
              className="px-3 py-1.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Row
            </button>

            {/* Footer Phone & Grand Total */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">Footer Phone</label>
                <input
                  type="text"
                  value={footer.phone || ''}
                  onChange={(e) => setFooter((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="10-digit phone"
                  className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[10px] font-extrabold uppercase text-[#475569] mb-1">Grand Total</label>
                <input
                  type="text"
                  value={footer.grandTotal ?? ''}
                  onChange={(e) => setFooter((f) => ({ ...f, grandTotal: e.target.value }))}
                  placeholder="Total"
                  className="w-full px-3 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                />
              </div>
            </div>

            {croppedPreviewUrl && (
              <details className="text-xs">
                <summary className="cursor-pointer font-bold text-[#475569]">View Full Cleaned Note</summary>
                <img src={croppedPreviewUrl} alt="Cleaned note" className="mt-2 max-h-60 rounded-xl border border-[#CBD5E1] mx-auto" />
              </details>
            )}

            {/* One-Click Export Bar: Excel, Word, Unicode Hindi PDF */}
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
                disabled={!rows.length || Boolean(busyMsg)}
                onClick={() => handleExport('docx')}
                className="py-2.5 px-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>Word</span>
              </button>
              <button
                type="button"
                disabled={!rows.length || Boolean(busyMsg)}
                onClick={() => handleExport('pdf')}
                className="py-2.5 px-2 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Hindi PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
