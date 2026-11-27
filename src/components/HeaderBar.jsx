import React from 'react';
import { Trash2, ShieldCheck, Puzzle } from 'lucide-react';

export default function HeaderBar({ lang, setLang, t, onClearAll, isExtension }) {
  return (
    <header className="bg-white border-b border-[#E2E8F0] sticky top-0 z-30">
      <div className="max-w-4xl mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#1D4ED8] text-white font-bold text-base flex items-center justify-center tracking-tight shrink-0">
            FM
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold text-[#0F172A] leading-none">
                {t.brandName}
              </h1>
              {isExtension && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded">
                  <Puzzle className="w-3 h-3" /> Side-Panel
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#64748B] mt-0.5">{t.brandTag}</p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-2">
          {/* EN / Hindi Toggle */}
          <div className="inline-flex rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-0.5">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                lang === 'en'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('hi')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                lang === 'hi'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              हिंदी
            </button>
          </div>

          {/* Big Clear Session Button */}
          <button
            type="button"
            onClick={onClearAll}
            title={t.clearNote}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA] text-xs font-semibold transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t.clearSession}</span>
          </button>
        </div>
      </div>

      {/* Privacy micro-bar */}
      <div className="bg-[#F1F5F9] border-t border-[#E2E8F0] px-3 py-1 text-center">
        <p className="text-[11px] text-[#475569] inline-flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#047857] shrink-0" />
          <span>{t.privacyNote}</span>
        </p>
      </div>
    </header>
  );
}
