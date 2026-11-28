import React from 'react';
import { Trash2, ShieldCheck, ArrowLeft } from 'lucide-react';
import { FormMitraLogo, ChromeLogoIcon } from './AppIcons';

export default function HeaderBar({ lang, setLang, t, onClearAll, isExtension, activeTool, onBack }) {
  return (
    <header className="bg-white/85 backdrop-blur-xl border-b border-black/[0.06] sticky top-0 z-30">
      <div className="max-w-3xl mx-auto px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2">
        {/* Left: Back Pill (inside tool) OR Glossy Brand (Home) */}
        {activeTool ? (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] active:scale-95 text-[#0F172A] text-xs sm:text-sm font-bold cursor-pointer transition-all shadow-xs"
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
            <span>{t.backHome}</span>
          </button>
        ) : (
          <div className="flex items-center gap-2.5 min-w-0">
            <FormMitraLogo className="w-9 h-9 shrink-0 drop-shadow-sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-base sm:text-lg font-extrabold text-[#0F172A] tracking-tight leading-none truncate">
                  {t.brandName}
                </h1>
                {isExtension && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-[#EFF6FF] text-[#1D4ED8] rounded-full border border-[#BFDBFE]">
                    <ChromeLogoIcon className="w-3 h-3" /> Panel
                  </span>
                )}
              </div>
              <p className="text-[11px] font-medium text-[#64748B] mt-0.5 truncate">{t.brandTag}</p>
            </div>
          </div>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* iOS-Style Segmented Control for EN / हिंदी */}
          <div className="inline-flex rounded-full bg-[#E2E8F0]/80 p-0.5">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 py-1 text-[11px] font-bold rounded-full transition-all cursor-pointer ${
                lang === 'en'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('hi')}
              className={`px-2.5 py-1 text-[11px] font-bold rounded-full transition-all cursor-pointer ${
                lang === 'hi'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              हिंदी
            </button>
          </div>

          {/* Candy Clear Button */}
          <button
            type="button"
            onClick={onClearAll}
            title={t.clearNote}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#FFE4E6] hover:bg-[#FECDD3] active:scale-95 text-[#BE123C] text-[11px] sm:text-xs font-bold transition-all cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="sm:hidden">Clear</span>
            <span className="hidden sm:inline">{t.clearSession}</span>
          </button>
        </div>
      </div>

      {/* Subtle Privacy Strip (Home only) */}
      {!activeTool && (
        <div className="bg-[#F8FAFC]/90 border-t border-black/[0.04] px-3 py-1 text-center">
          <p className="text-[11px] font-medium text-[#475569] inline-flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
            <span>{t.privacyNote}</span>
          </p>
        </div>
      )}
    </header>
  );
}
