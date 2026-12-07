import React from 'react';

export default function ProcessingNotice({
  title = 'Please wait — good things take time',
  subtitle = 'Preparing your document',
  progress = 0,
  cancelLabel = '',
  onCancel = null,
  hint = '',
}) {
  const pct = Number.isFinite(Number(progress)) ? Math.max(0, Math.min(100, Math.round(Number(progress)))) : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-white border border-slate-200/90 shadow-[0_6px_24px_-8px_rgba(15,23,42,0.08)] rounded-2xl px-4 py-3 flex items-center gap-3.5"
    >
      <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-center shrink-0">
        <svg
          className="w-4 h-4 text-[#2563EB] animate-spin"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle
            className="opacity-20"
            cx="12"
            cy="12"
            r="9.5"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <path
            d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-bold tracking-[-0.01em] text-slate-900 leading-snug">
            {title}
          </span>
          {pct > 0 && (
            <span className="text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">
              {pct}%
            </span>
          )}
        </div>
        {subtitle && (
          <p className="text-[11px] font-medium text-slate-500 mt-0.5 leading-snug">
            {subtitle}
          </p>
        )}
        {hint && <p className="text-[10px] font-semibold text-amber-700 mt-1 leading-snug">{hint}</p>}
        <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden relative">
          {pct > 0 ? (
            <div
              className="h-full bg-[#2563EB] rounded-full transition-all duration-300 ease-out"
              style={{ width: `${Math.max(8, pct)}%` }}
            />
          ) : (
            <div className="h-full w-2/5 bg-[#2563EB] rounded-full fm-progress-indeterminate" />
          )}
        </div>
      </div>

      {onCancel && cancelLabel && (
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 transition-colors cursor-pointer shrink-0"
        >
          {cancelLabel}
        </button>
      )}
    </div>
  );
}
