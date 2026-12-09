import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { haptic } from '../utils/haptics';

function getRoot() {
  let el = document.getElementById('fm-status-stack');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fm-status-stack';
    el.className = 'pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-3';
    el.style.top = 'calc(env(safe-area-inset-top) + 58px)';
    document.body.appendChild(el);
  }
  return el;
}

/** Floating status capsule; tap to expand into the full progress card. */
export default function ProcessingNotice({
  title = 'Please wait — good things take time',
  subtitle = 'Preparing your document',
  progress = 0,
  cancelLabel = '',
  onCancel = null,
}) {
  const [root, setRoot] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { setRoot(getRoot()); }, []);
  const pct = Number.isFinite(Number(progress)) ? Math.max(0, Math.min(100, Math.round(Number(progress)))) : 0;
  if (!root) return null;

  const spinner = (
    <svg className="h-4 w-4 shrink-0 animate-spin text-[#2563EB]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-20" cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2.5" />
      <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );

  return createPortal(
    <div role="status" aria-live="polite" className="pointer-events-auto w-full max-w-md">
      {!open ? (
        <button
          type="button"
          onClick={() => { haptic(8); setOpen(true); }}
          className="mx-auto flex max-w-full items-center gap-2 rounded-full border border-slate-200/90 bg-white px-3.5 py-2 shadow-[0_8px_28px_-8px_rgba(15,23,42,0.3)] transition active:scale-95"
        >
          {spinner}
          <span className="min-w-0 max-w-[62vw] truncate text-[12px] font-bold text-slate-900">{title}</span>
          {pct > 0 && <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-500">{pct}%</span>}
        </button>
      ) : (
        <div
          onClick={() => { haptic(8); setOpen(false); }}
          className="flex cursor-pointer items-center gap-3.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-[0_12px_36px_-10px_rgba(15,23,42,0.35)]"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50">{spinner}</div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-bold leading-snug tracking-[-0.01em] text-slate-900">{title}</span>
              {pct > 0 && <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-500">{pct}%</span>}
            </div>
            {subtitle && <p className="mt-0.5 text-[11px] font-medium leading-snug text-slate-500">{subtitle}</p>}
            <div className="relative mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              {pct > 0 ? (
                <div className="h-full rounded-full bg-[#2563EB] transition-all duration-300 ease-out" style={{ width: `${Math.max(8, pct)}%` }} />
              ) : (
                <div className="fm-progress-indeterminate h-full w-2/5 rounded-full bg-[#2563EB]" />
              )}
            </div>
          </div>
          {onCancel && cancelLabel && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onCancel(); }}
              className="shrink-0 cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-50"
            >
              {cancelLabel}
            </button>
          )}
        </div>
      )}
    </div>,
    root
  );
}
