import React from 'react';
import { Trash2, PauseCircle, PlayCircle, Mic } from 'lucide-react';
import { FormMitraLogo } from './AppIcons';

export default function HeaderBar({
  lang, setLang, t, onClearAll, aiEnabled,
  canPark = false, parkedList = [], onParkCurrent, onResumeParked,
  voiceSupported = false, voiceListening = false, onVoiceToggle = null,
}) {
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
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
            <button type="button" onClick={() => setLang('en')} aria-pressed={lang === 'en'}
              className={`min-h-[34px] rounded-[9px] px-2.5 text-[11px] font-extrabold transition ${lang === 'en' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>EN</button>
            <button type="button" onClick={() => setLang('hi')} aria-pressed={lang === 'hi'}
              className={`min-h-[34px] rounded-[9px] px-2.5 text-[11px] font-extrabold transition ${lang === 'hi' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>हिंदी</button>
          </div>
          {canPark && <button type="button" onClick={onParkCurrent} title={t.parkCustomer}
            className="flex h-[36px] w-[36px] items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-800 transition hover:bg-amber-100"><PauseCircle className="h-4 w-4" /></button>}
          {parkedList.length > 0 && <button type="button" onClick={() => onResumeParked?.(parkedList[0].id)} title={`${t.resumeCustomer} (${parkedList.length})`}
            className="flex h-[36px] items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 text-[11px] font-bold text-sky-800 transition hover:bg-sky-100"><PlayCircle className="h-4 w-4" /><span>{parkedList.length}</span></button>}
          {voiceSupported && onVoiceToggle && <button type="button" onClick={onVoiceToggle} title={voiceListening ? t.voiceListening : t.voiceBtn} aria-pressed={voiceListening}
            className={`flex h-[36px] w-[36px] items-center justify-center rounded-xl transition ${voiceListening ? 'bg-rose-600 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}><Mic className="h-4 w-4" /></button>}
          <button type="button" onClick={onClearAll} title={t.clearNote}
            className="flex h-[36px] min-w-[36px] items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-extrabold text-rose-700 transition hover:bg-rose-100">
            <Trash2 className="h-3.5 w-3.5" /><span className="hidden sm:inline">{t.clearSession}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
