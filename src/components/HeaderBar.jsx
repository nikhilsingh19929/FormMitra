import React, { useEffect, useState } from 'react';
import { Trash2, ShieldCheck, PauseCircle, PlayCircle } from 'lucide-react';
import { FormMitraLogo } from './AppIcons';
import { getClearNextAction } from '../utils/workspaceGuards';

export default function HeaderBar({
  lang,
  setLang,
  t,
  onClearAll,
  isBusy = false,
  hasWork = false,
  aiEnabled,
  canPark = false,
  parkedList = [],
  onParkCurrent,
  onResumeParked,
}) {
  const [confirmArmed, setConfirmArmed] = useState(false);
  useEffect(() => {
    if (!confirmArmed) return undefined;
    const timer = setTimeout(() => setConfirmArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmArmed]);
  const handleClearClick = () => {
    const action = getClearNextAction({ hasWork, isBusy, armed: confirmArmed });
    if (action === 'confirm') {
      setConfirmArmed(true);
      return;
    }
    setConfirmArmed(false);
    onClearAll?.();
  };

  return (
    <header className="bg-white/90 backdrop-blur-xl border-b border-black/[0.06] sticky top-0 z-30">
      <div className="max-w-4xl mx-auto px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <div className="flex items-center gap-2 shrink-0 max-w-full">
          <FormMitraLogo className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 drop-shadow-xs" />
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold text-[#0F172A] tracking-tight leading-none whitespace-nowrap">
              {t.brandName}
            </h1>
            <p className="text-[10px] sm:text-[11px] font-medium text-[#64748B] mt-0.5 truncate">
              {t.brandTag}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5 ml-auto max-w-full">
          <div className="inline-flex rounded-full bg-[#E2E8F0]/80 p-0.5">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2 py-1 text-[11px] font-bold rounded-full transition-all cursor-pointer ${
                lang === 'en' ? 'bg-white text-[#0F172A] shadow-2xs' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('hi')}
              className={`px-2 py-1 text-[11px] font-bold rounded-full transition-all cursor-pointer ${
                lang === 'hi' ? 'bg-white text-[#0F172A] shadow-2xs' : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              हिंदी
            </button>
          </div>

          {canPark && (
            <button
              type="button"
              onClick={onParkCurrent}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] text-[11px] font-bold cursor-pointer"
            >
              <PauseCircle className="w-3.5 h-3.5" />
              <span>{t.parkCustomer}</span>
            </button>
          )}
          {parkedList.length > 0 && (
            <button
              type="button"
              onClick={() => onResumeParked?.(parkedList[0].id)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0369A1] text-[11px] font-bold cursor-pointer"
            >
              <PlayCircle className="w-3.5 h-3.5" />
              <span>{t.resumeCustomer} ({parkedList.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleClearClick}
            title={isBusy ? 'Stop the current task and erase this customer session' : confirmArmed ? 'Tap again within 3 seconds to erase this customer session' : t.clearNote}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFE4E6] hover:bg-[#FECDD3] active:scale-95 text-[#BE123C] text-xs font-bold transition-all cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="sm:hidden">{isBusy ? 'Stop & erase' : confirmArmed ? 'Tap again to erase' : t.clearMobile}</span>
            <span className="hidden sm:inline">{isBusy ? 'Stop & erase' : confirmArmed ? 'Tap again to erase' : t.clearSession}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
