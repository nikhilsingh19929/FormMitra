import React from 'react';
import { Trash2, ShieldCheck, Puzzle, ArrowLeft } from 'lucide-react';

export default function HeaderBar({ lang, setLang, t, onClearAll, isExtension, activeTool, onBack }) {
  return (
    <header className="bg-white border-b-2 border-[#E2E8F0] sticky top-0 z-30">
      <div className="max-w-3xl mx-auto px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2">
        {/* Left: Back Button (in tool) OR Brand Logo (on Home) */}
        {activeTool ? (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] active:translate-y-0.5 border-2 border-b-4 border-[#CBD5E1] text-[#0F172A] text-sm font-bold cursor-pointer transition-all"
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
            <span>{t.backHome}</span>
          </button>
        ) : (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#1D4ED8] border-b-4 border-[#1E3A8A] text-white font-extrabold text-base flex items-center justify-center tracking-tight shrink-0">
              FM
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-base sm:text-lg font-extrabold text-[#0F172A] leading-none truncate">
                  {t.brandName}
                </h1>
                {isExtension && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-md">
                    <Puzzle className="w-3 h-3" /> Side-Panel
                  </span>
                )}
              </div>
              <p className="text-[11px] font-medium text-[#64748B] mt-0.5 truncate">{t.brandTag}</p>
            </div>
          </div>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Big Tactile EN / हिंदी Toggle */}
          <div className="inline-flex rounded-xl border-2 border-[#CBD5E1] bg-[#F8FAFC] p-0.5">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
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
              className={`px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                lang === 'hi'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              हिंदी
            </button>
          </div>

          {/* Clear Customer Button */}
          <button
            type="button"
            onClick={onClearAll}
            title={t.clearNote}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FEF2F2] hover:bg-[#FEE2E2] active:translate-y-0.5 text-[#B91C1C] border-2 border-b-4 border-[#FCA5A5] text-xs font-bold transition-all cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span className="sm:hidden">Clear</span>
            <span className="hidden sm:inline">{t.clearSession}</span>
          </button>
        </div>
      </div>

      {/* Reassuring Privacy Micro-Strip */}
      <div className="bg-[#F8FAFC] border-t border-[#E2E8F0] px-3 py-1 text-center">
        <p className="text-[11px] font-medium text-[#475569] inline-flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#059669] shrink-0" />
          <span>{t.privacyNote}</span>
        </p>
      </div>
    </header>
  );
}
