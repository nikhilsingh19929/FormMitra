import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PauseCircle, PlayCircle, Mic, RotateCcw, User, ChevronDown, Check, Monitor, Store, Briefcase } from 'lucide-react';
import { FormMitraLogo } from './AppIcons';
import { haptic } from '../utils/haptics';
import { getModeConfig } from '../app/modeRegistry.js';
import { businessCopy } from '../core/businessCopy.js';

const BIZ_ICONS = { cafe: Monitor, business: Store };

export default function HeaderBar({
  lang, setLang, t, onClearAll, aiEnabled,
  canPark = false, parkedList = [], onParkCurrent, onResumeParked,
  voiceSupported = false, voiceListening = false, onVoiceToggle = null,
  authUser = null, onOpenAuth = null,
  bizType = '', onBizType = null,
  onOpenBusinessOperations = null,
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
  const bizLabel = businessCopy('Business Operations', lang);
  const hasMenuItems = Boolean(
    onBizType || canPark || parkedList.length || (voiceSupported && onVoiceToggle) || onOpenAuth
  );

  const row = 'flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-[14px] font-semibold text-black transition hover:bg-[#F2F2F7] active:bg-[#F2F2F7]';

  return (
    <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/70 pt-[env(safe-area-inset-top)] backdrop-blur-2xl backdrop-saturate-150">
      <div className="mx-auto flex max-w-5xl items-center gap-1.5 px-3 py-1.5 sm:px-5 sm:py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {hasMenuItems ? (
            <button
              ref={btnRef}
              type="button"
              onClick={toggle}
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label={t.brandName}
              className="relative flex shrink-0 items-center gap-0.5 rounded-xl transition active:scale-95"
            >
              <FormMitraLogo className="h-8 w-8 shrink-0 sm:h-9 sm:w-9" />
              <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
              {attention && <span className="absolute left-6 top-0 h-2 w-2 rounded-full bg-rose-500" />}
            </button>
          ) : <FormMitraLogo className="h-8 w-8 shrink-0 sm:h-9 sm:w-9" />}
          <div className="min-w-0">
            <h1 className="whitespace-nowrap text-[15px] font-bold leading-none tracking-[-0.02em] text-slate-950">{t.brandName}</h1>
            <p className="mt-1 truncate text-[10px] font-medium leading-none text-[#6C6C70]">{t.brandTag}</p>
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <div role="group" aria-label="Language" className="inline-flex rounded-full bg-[#E5E5EA] p-0.5">
            <button type="button" onClick={() => { haptic(8); setLang('en'); }} aria-pressed={lang === 'en'}
              className={`min-h-[32px] rounded-full px-2.5 text-[12px] font-bold transition ${lang === 'en' ? 'bg-white text-black shadow-sm' : 'text-[#3C3C43]'}`}>EN</button>
            <button type="button" onClick={() => { haptic(8); setLang('hi'); }} aria-pressed={lang === 'hi'}
              className={`min-h-[32px] rounded-full px-2.5 text-[12px] font-bold transition ${lang === 'hi' ? 'bg-white text-black shadow-sm' : 'text-[#3C3C43]'}`}>हिंदी</button>
          </div>
          <button
            type="button"
            onClick={run(onClearAll)}
            aria-label={t.clearSession}
            className="flex h-[36px] items-center gap-1 rounded-full bg-[#FF3B30]/10 px-2.5 text-[#D70015] transition active:scale-95"
          >
            <RotateCcw className="h-4 w-4" />
            <span className="hidden text-[12px] font-bold min-[400px]:inline">{lang === 'hi' ? 'अगला' : 'Next'}</span>
          </button>
        </div>
      </div>

      {open && createPortal(
        <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)}>
          <div
            role="menu"
            onClick={(e) => e.stopPropagation()}
            className="absolute left-3 w-[250px] space-y-0.5 rounded-2xl border border-black/[0.06] bg-white p-1.5 shadow-[0_16px_48px_-12px_rgba(15,23,42,0.4)]"
            style={{ top: pos.top }}
          >
            {onBizType && (
              <>
                <div className="px-3 pb-0.5 pt-1.5 text-[11px] font-bold text-[#6C6C70]">{bizLabel}</div>
                {['cafe', 'business'].map((id) => {
                  const Icon = BIZ_ICONS[id] || Briefcase;
                  const on = bizType === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={on}
                      onClick={run(() => onBizType(id))}
                      className={`${row} ${on ? 'bg-[#007AFF]/[0.08]' : ''}`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${on ? 'text-[#007AFF]' : 'text-slate-500'}`} />
                      <span className="min-w-0 flex-1 truncate">{getModeConfig(id)[lang === 'hi' ? 'labelHi' : 'labelEn']}</span>
                      {on && <Check className="h-4 w-4 shrink-0 text-[#007AFF]" strokeWidth={3} />}
                    </button>
                  );
                })}
                {onOpenBusinessOperations && (
                  <button type="button" role="menuitem" onClick={run(onOpenBusinessOperations)} className={row}>
                    <Briefcase className="h-4 w-4 shrink-0 text-slate-500" /><span>{bizLabel}</span>
                  </button>
                )}
                <div className="mx-2 my-1 h-px bg-black/[0.06]" />
              </>
            )}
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
            {onOpenAuth && (
              <button type="button" role="menuitem" onClick={run(onOpenAuth)} className={row}>
                <User className="h-4 w-4 shrink-0 text-[#007AFF]" />
                <span className="truncate">
                  {authUser
                    ? (authUser.name || authUser.phone || authUser.email)
                    : (lang === 'hi' ? 'साइन इन / खाता' : 'Sign In / Sign Up')}
                </span>
              </button>
            )}
          </div>
        </div>,
        document.body
      )}
    </header>
  );
}
