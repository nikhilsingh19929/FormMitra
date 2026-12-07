import React, { useState, useRef, useEffect } from 'react';
import { FileDown, Download, AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { shrinkFilesToPdf } from '../utils/pdfShrinker';
import { PdfCandyIcon } from './AppIcons';

const SIZE_OPTIONS = [100, 200, 500];

export default function PdfShrinkTool({
  t,
  customerFiles,
  triggerKey,
  active = true,
  targetKB,
  setTargetKB,
  onNeedPassword,
  onBusyChange = () => {},
}) {
  const [localFiles, setLocalFiles] = useState([]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    onBusyChange(Boolean(busy));
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState('');
  const abortRef = useRef(0);
  const inputRef = useRef(null);

  const activeItems = localFiles.length > 0 ? localFiles : customerFiles;

  const runShrink = async (items, kb) => {
    if (!items?.length) return;
    const myRun = ++abortRef.current;
    setBusy(true);
    setError('');
    setProgress({ done: 0, total: 0 });

    try {
      const res = await shrinkFilesToPdf(items, kb, {
        onProgress: (done, total) => {
          if (abortRef.current === myRun) setProgress({ done, total });
        },
        shouldAbort: () => abortRef.current !== myRun,
      });

      if (abortRef.current !== myRun) return;

      if (res.needsPassword) {
        const matched = customerFiles.find((c) => c.file === res.lockedFile);
        onNeedPassword?.(matched?.id || 'local', res.lockedFile.name, res.incorrect);
        return;
      }

      setResult((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return res;
      });
    } catch (err) {
      if (err?.message !== 'ABORTED' && abortRef.current === myRun) {
        setError(err.message || t.pdfFailError);
      }
    } finally {
      if (abortRef.current === myRun) setBusy(false);
    }
  };

  // Stays mounted while another tool is open (so results are not lost); work waits until it is shown again.
  const activeRef = useRef(active);
  activeRef.current = active;
  const pendingWakeRef = useRef(false);
  const [wake, setWake] = useState(0);
  useEffect(() => {
    if (active && pendingWakeRef.current) {
      pendingWakeRef.current = false;
      setWake((w) => w + 1);
    }
  }, [active]);

  useEffect(() => {
    if (!activeRef.current) {
      pendingWakeRef.current = true;
      return undefined;
    }
    if (!customerFiles?.length) {
      setLocalFiles([]);
      setResult(null);
      return;
    }
    runShrink(customerFiles, targetKB);
    return () => {
      abortRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerKey, customerFiles.length, wake]);

  const handleLocalUpload = (filesList) => {
    const arr = Array.from(filesList || []).map((f, idx) => ({
      id: `local-${Date.now()}-${idx}`,
      file: f,
      name: f.name,
      password: '',
    }));
    if (!arr.length) return;
    setLocalFiles(arr);
    runShrink(arr, targetKB);
  };

  const handleSizePick = (kb) => {
    setTargetKB(kb);
    if (activeItems?.length) {
      runShrink(activeItems, kb);
    }
  };

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      <div className="bg-gradient-to-r from-[#FFE4E6]/80 to-[#FFF1F2] border-b border-[#FECDD3]/60 px-4 py-3 flex items-center gap-3">
        <PdfCandyIcon className="w-10 h-10 shrink-0 drop-shadow-xs" />
        <div className="min-w-0">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
            {t.pdfTitle}
          </h2>
          <p className="text-[11px] font-medium text-[#BE123C] mt-0.5 leading-snug">{t.pdfSub}</p>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-3.5">
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#E11D48] mb-1.5">
            {t.targetSize}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {SIZE_OPTIONS.map((kb) => (
              <button
                key={kb}
                type="button"
                onClick={() => handleSizePick(kb)}
                className={`py-2.5 px-2 rounded-2xl text-xs sm:text-sm font-extrabold cursor-pointer active:scale-95 transition-all ${
                  targetKB === kb
                    ? 'bg-[#E11D48] text-white shadow-[0_4px_12px_rgba(225,29,72,0.3)]'
                    : 'bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]'
                }`}
              >
                &lt; {kb} KB
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full border-2 border-dashed border-[#FDA4AF] hover:border-[#E11D48] bg-[#F8FAFC] hover:bg-[#FFF1F2] rounded-2xl p-4 text-center cursor-pointer transition-all"
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*,.pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              handleLocalUpload(e.target.files);
              e.target.value = '';
            }}
          />
          {busy ? (
            <div className="flex flex-col items-center gap-1.5 py-1">
              <Loader2 className="w-6 h-6 text-[#E11D48] animate-spin" />
              <p className="text-xs sm:text-sm font-bold text-[#0F172A]">
                {progress.total > 0
                  ? `${t.streamingProgress} ${progress.done} ${t.streamingOf} ${progress.total}...`
                  : t.processing}
              </p>
            </div>
          ) : (
            <>
              <div className="w-10 h-10 rounded-2xl bg-[#FFE4E6] text-[#E11D48] flex items-center justify-center mx-auto mb-1.5">
                <FileDown className="w-5 h-5" />
              </div>
              <p className="text-xs sm:text-sm font-bold text-[#0F172A]">{t.uploadPdfOrImg}</p>
            </>
          )}
        </button>

        {error && (
          <div className="p-3 bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl text-xs font-bold text-[#BE123C]">
            {error}
          </div>
        )}

        {result && (
          <div className="p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F172A]">
                {t.previewLabel}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-extrabold ${
                  result.hitTarget ? 'text-[#059669]' : 'text-[#D97706]'
                }`}
              >
                {result.hitTarget ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
                {result.includedPages} {t.streamingOf} {result.totalPages} {t.pagesIncludedSuffix} • {result.sizeKB} KB
              </span>
            </div>

            {!result.hitTarget && (
              <p className="text-xs text-[#92400E] font-semibold bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-2">
                {t.pdfOversizeWarn} ({result.sizeKB} KB)
              </p>
            )}

            <div className="border border-[#CBD5E1] rounded-xl overflow-hidden bg-white max-h-60 overflow-y-auto">
              <img src={result.previewUrl} alt="Page 1 Readability Preview" className="w-full h-auto" />
            </div>

            <a
              href={result.url}
              download={`document-${targetKB}kb.pdf`}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm"
            >
              <Download className="w-4 h-4" />
              <span>
                {t.downloadShrunk} ({result.sizeKB} KB)
              </span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
