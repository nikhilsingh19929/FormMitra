import React, { useState, useEffect, useCallback } from 'react';
import { Zap, ArrowLeft, Home } from 'lucide-react';
import { STRINGS } from './i18n/strings';
import HeaderBar from './components/HeaderBar';
import HomeHub from './components/HomeHub';
import AadhaarTool from './components/AadhaarTool';
import PhotoSignTool from './components/PhotoSignTool';
import PvcPrintTool from './components/PvcPrintTool';
import PdfShrinkTool from './components/PdfShrinkTool';
import ProModal from './components/ProModal';
import { ChromeLogoIcon, WhatsAppIcon } from './components/AppIcons';

export default function App() {
  const [lang, setLang] = useState('en');
  const [activeTool, setActiveTool] = useState(null);
  const [resetKey, setResetKey] = useState(0);
  const [sessionData, setSessionData] = useState({ aadhaar: null, coRole: 'father' });
  const [proOpen, setProOpen] = useState(false);
  const [extNotice, setExtNotice] = useState(false);

  const isExtension =
    typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);

  const t = STRINGS[lang] || STRINGS.en;

  useEffect(() => {
    if (isExtension) return;
    const handlePopState = (e) => {
      setActiveTool(e.state?.tool || null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isExtension]);

  const openTool = useCallback(
    (toolId) => {
      setActiveTool(toolId);
      if (!isExtension && window.history?.pushState) {
        window.history.pushState({ tool: toolId }, '', `#${toolId}`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [isExtension]
  );

  const goBackHome = useCallback(() => {
    setActiveTool(null);
    if (!isExtension && window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [isExtension]);

  const handleClearAll = () => {
    setSessionData({ aadhaar: null, coRole: 'father' });
    setResetKey((k) => k + 1);
  };

  const shareOnWhatsApp = () => {
    const url = window.location.href.split('#')[0];
    const text = `Free Exam Form & Cyber Cafe Tools (Aadhaar Reader, SSC Photo/Sign Resizer, PVC Print Sheet, PDF Shrinker) — 100% Free & Safe: ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className={`min-h-screen flex flex-col bg-gradient-to-b from-[#F4F7FB] to-[#EBF0F7] ${
        !isExtension && activeTool ? 'pb-18 sm:pb-6' : 'pb-5'
      }`}
    >
      <HeaderBar
        lang={lang}
        setLang={setLang}
        t={t}
        onClearAll={handleClearAll}
        isExtension={isExtension}
        activeTool={activeTool}
        onBack={goBackHome}
      />

      <main className="flex-1 max-w-3xl w-full mx-auto px-3.5 sm:px-5 py-3 sm:py-4 space-y-3.5">
        {/* Official Chrome Logo Extension Banner (Website Home Only) */}
        {!isExtension && !activeTool && (
          <div className="bg-white/90 backdrop-blur-md border border-black/[0.06] shadow-[0_6px_20px_-8px_rgba(15,23,42,0.08)] rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 text-xs font-semibold text-[#1E293B] min-w-0 flex-1">
              <ChromeLogoIcon className="w-7 h-7 shrink-0 drop-shadow-xs" />
              <span>{t.installExtBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setExtNotice((v) => !v)}
              className="px-3.5 py-2 rounded-full bg-[#0F172A] hover:bg-[#1E293B] active:scale-95 text-white text-xs font-bold cursor-pointer shrink-0 transition-all shadow-xs"
            >
              {t.installExtBtn}
            </button>
          </div>
        )}

        {extNotice && !isExtension && (
          <div className="bg-white rounded-2xl border border-black/[0.08] shadow-md p-4 text-xs text-[#334155] space-y-1.5">
            <div className="font-bold text-sm text-[#0F172A] flex items-center gap-2">
              <ChromeLogoIcon className="w-5 h-5" />
              <span>Add to Google Chrome (Desktop / Laptop):</span>
            </div>
            <p>1. Open <code className="bg-[#F1F5F9] px-1.5 py-0.5 rounded font-mono">chrome://extensions</code></p>
            <p>2. Turn on <strong>Developer mode</strong> (top-right switch).</p>
            <p>3. Click <strong>Load unpacked</strong> and select the <code className="bg-[#F1F5F9] px-1.5 py-0.5 rounded font-mono">dist-extension</code> folder.</p>
          </div>
        )}

        {/* Active View */}
        <div key={resetKey}>
          {!activeTool && <HomeHub t={t} onSelectTool={openTool} />}
          {activeTool === 'aadhaar' && (
            <AadhaarTool
              t={t}
              isExtension={isExtension}
              sessionData={sessionData}
              setSessionData={setSessionData}
              onInstallExt={() => setExtNotice(true)}
            />
          )}
          {activeTool === 'photo' && <PhotoSignTool t={t} />}
          {activeTool === 'pvc' && <PvcPrintTool t={t} />}
          {activeTool === 'pdf' && <PdfShrinkTool t={t} />}
        </div>

        {/* Home Hub Footer Actions: Candy Pro Pill + Official WhatsApp Share */}
        {!activeTool && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setProOpen(true)}
              className="flex-1 text-left inline-flex items-center gap-3 px-4 py-3 rounded-2xl bg-gradient-to-r from-[#FFFBEB] to-[#FEF3C7] border border-[#F59E0B]/40 shadow-[0_6px_20px_-6px_rgba(245,158,11,0.25)] hover:-translate-y-0.5 active:scale-[0.98] transition-all cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FBBF24] to-[#D97706] text-white flex items-center justify-center shrink-0 shadow-xs">
                <Zap className="w-5 h-5 fill-white" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-extrabold text-[#78350F] leading-tight">
                  {t.proBtn}
                </div>
                <div className="text-[11px] font-semibold text-[#B45309] mt-0.5">{t.proSub}</div>
              </div>
            </button>

            {!isExtension && (
              <button
                type="button"
                onClick={shareOnWhatsApp}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-white border border-black/[0.06] shadow-[0_6px_18px_-6px_rgba(15,23,42,0.08)] hover:-translate-y-0.5 active:scale-[0.98] text-[#0F172A] text-xs font-extrabold cursor-pointer transition-all"
              >
                <WhatsAppIcon className="w-5 h-5 shrink-0" />
                <span>Share on WhatsApp</span>
              </button>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Docked Pill (Mobile Web Only) */}
      {activeTool && !isExtension && (
        <div className="sm:hidden fixed bottom-3 inset-x-3 z-40 bg-white/90 backdrop-blur-xl border border-black/[0.08] shadow-[0_12px_32px_rgba(15,23,42,0.16)] rounded-2xl p-2 flex items-center gap-2">
          <button
            type="button"
            onClick={goBackHome}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#0F172A] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.backHome}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              handleClearAll();
              goBackHome();
            }}
            className="py-2.5 px-4 rounded-xl bg-[#F1F5F9] text-[#0F172A] text-sm font-bold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Home</span>
          </button>
        </div>
      )}

      <ProModal open={proOpen} onClose={() => setProOpen(false)} />
    </div>
  );
}
