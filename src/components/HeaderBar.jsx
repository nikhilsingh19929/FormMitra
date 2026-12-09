import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trash2, PauseCircle, PlayCircle, Mic, MoreHorizontal } from 'lucide-react';
import { FormMitraLogo } from './AppIcons';
import { haptic } from '../utils/haptics';

export default function HeaderBar({
  lang, setLang, t, onClearAll, aiEnabled,
  canPark = false, parkedList = [], onParkCurrent, onResumeParked,
  voiceSupported = false, voiceListening = false, onVoiceToggle = null,
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 56 });
  const btnRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const toggle = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: Math.round(r.bottom + 8) });
    haptic(8);
    setOpen((v) => !v);
  };
  const run = (fn) => () => { setOpen(false); haptic(8); fn?.(); };
  const attention = parkedList.length > 0 || voiceListening;

  const row = 'flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-semibold text-slate-800 transition hover:bg-slate-100 active:bg-slate-100';

  return (
    <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/70 pt-[env(safe-area-inset-top)] backdrop-blur-2xl backdrop-saturate-150">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-1.5 sm:px-5 sm:py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <FormMitraLogo className="h-8 w-8 shrink-0 sm:h-9 sm:w-9" />
          <div className="min-w-0">
            <h1 className="whitespace-nowrap text-[15px] font-bold leading-none tracking-[-0.02em] text-slate-950">{t.brandName}</h1>
            <p className="mt-1 hidden truncate text-[10px] sm:block font-medium leading-none text-slate-500">{t.brandTag}</p>
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center">
          <button
            ref={btnRef}
            type="button"
            onClick={toggle}
            aria-haspopup="menu"
            aria-expanded={open}
            className="relative flex h-[40px] w-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition active:scale-95"
          >
            <MoreHorizontal className="h-5 w-5" />
            {attention && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500" />}
          </button>
        </div>
      </div>

      {open && createPortal(
        <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)}>
          <div
            role="menu"
            onClick={(e) => e.stopPropagation()}
            className="absolute right-3 w-[236px] space-y-0.5 rounded-2xl border border-black/[0.06] bg-white p-1.5 shadow-[0_16px_48px_-12px_rgba(15,23,42,0.4)]"
            style={{ top: pos.top }}
          >
            <div className="flex items-center justify-between gap-2 px-1.5 py-1">
              <div className="inline-flex w-full rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                <button type="button" onClick={() => { haptic(8); setLang('en'); }} aria-pressed={lang === 'en'}
                  className={`min-h-[34px] flex-1 rounded-[9px] px-2.5 text-[11px] font-extrabold transition ${lang === 'en' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>EN</button>
                <button type="button" onClick={() => { haptic(8); setLang('hi'); }} aria-pressed={lang === 'hi'}
                  className={`min-h-[34px] flex-1 rounded-[9px] px-2.5 text-[11px] font-extrabold transition ${lang === 'hi' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>हिंदी</button>
              </div>
            </div>
            {canPark && (
              <button type="button" role="menuitem" onClick={run(onParkCurrent)} className={row}>
                <PauseCircle className="h-4 w-4 shrink-0 text-amber-600" /><span>{t.parkCustomer}</span>
              </button>
            )}
            {parkedList.length > 0 && (
              <button type="button" role="menuitem" onClick={run(() => onResumeParked?.(parkedList[0].id))} className={row}>
                <PlayCircle className="h-4 w-4 shrink-0 text-sky-600" /><span>{t.resumeCustomer} ({parkedList.length})</span>
              </button>
            )}
            {voiceSupported && onVoiceToggle && (
              <button type="button" role="menuitem" onClick={run(onVoiceToggle)} aria-pressed={voiceListening} className={row}>
                <Mic className={`h-4 w-4 shrink-0 ${voiceListening ? 'text-rose-600' : 'text-slate-500'}`} /><span>{voiceListening ? t.voiceListening : t.voiceBtn}</span>
              </button>
            )}
            <button type="button" role="menuitem" onClick={run(onClearAll)} className={`${row} text-rose-700`}>
              <Trash2 className="h-4 w-4 shrink-0" /><span>{t.clearSession || t.clearNote}</span>
            </button>
          </div>
        </div>,
        document.body
      )}
    </header>
  );
}
