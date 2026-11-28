import React, { useState, useEffect, useCallback } from 'react';
import { Share2, Puzzle, Zap, ArrowLeft, Home } from 'lucide-react';
import { STRINGS } from './i18n/strings';
import HeaderBar from './components/HeaderBar';
import HomeHub from './components/HomeHub';
import AadhaarTool from './components/AadhaarTool';
import PhotoSignTool from './components/PhotoSignTool';
import PvcPrintTool from './components/PvcPrintTool';
import PdfShrinkTool from './components/PdfShrinkTool';
import ProModal from './components/ProModal';

export default function App() {
  const [lang, setLang] = useState('en');
  const [activeTool, setActiveTool] = useState(null); // null = Home Hub
  const [resetKey, setResetKey] = useState(0);
  const [sessionData, setSessionData] = useState({ aadhaar: null, coRole: 'father' });
  const [proOpen, setProOpen] = useState(false);
  const [extNotice, setExtNotice] = useState(false);

  const isExtension =
    typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);

  const t = STRINGS[lang] || STRINGS.en;

  // Support Android/iOS hardware & browser Back button seamlessly
  useEffect(() => {
    if (isExtension) return;
    const handlePopState = (e) => {
      const nextTool = e.state?.tool || null;
      setActiveTool(nextTool);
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
    <div className={`min-h-screen flex flex-col bg-[#F4F6FA] ${!isExtension && activeTool ? 'pb-16 sm:pb-5' : 'pb-4'}`}>
      <HeaderBar
        lang={lang}
        setLang={setLang}
        t={t}
        onClearAll={handleClearAll}
        isExtension={isExtension}
        activeTool={activeTool}
        onBack={goBackHome}
      />

      <main className="flex-1 max-w-3xl w-full mx-auto px-3 sm:px-5 py-2.5 sm:py-4 space-y-3">
        {/* Extension Callout (Home screen only on Public Web) */}
        {!isExtension && !activeTool && (
          <div className="bg-[#EFF6FF] border-2 border-[#BFDBFE] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 text-xs font-semibold text-[#1E3A8A] min-w-0 flex-1">
              <Puzzle className="w-5 h-5 text-[#1D4ED8] shrink-0" />
              <span>{t.installExtBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setExtNotice((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold cursor-pointer shrink-0"
            >
              {t.installExtBtn}
            </button>
          </div>
        )}

        {extNotice && !isExtension && (
          <div className="bg-white border-2 border-[#CBD5E1] rounded-2xl p-4 text-xs text-[#334155] space-y-1.5">
            <div className="font-bold text-sm text-[#0F172A]">
              Load Chrome Side-Panel Extension (Desktop / Laptop):
            </div>
            <p>1. Open <code className="bg-[#F1F5F9] px-1.5 py-0.5 rounded font-mono">chrome://extensions</code> in Chrome.</p>
            <p>2. Turn on <strong>Developer mode</strong> (top-right).</p>
            <p>3. Click <strong>Load unpacked</strong> and select the <code className="bg-[#F1F5F9] px-1.5 py-0.5 rounded font-mono">dist-extension</code> folder.</p>
          </div>
        )}

        {/* Active View: Home Hub OR Focused Tool */}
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

        {/* Pro Upgrade Card & WhatsApp Share (Shown on Home Hub so tool screens stay distraction-free) */}
        {!activeTool && (
          <div className="bg-white border-2 border-[#E2E8F0] rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setProOpen(true)}
              className="flex-1 min-w-[210px] text-left inline-flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#FFFBEB] hover:bg-[#FEF3C7] border-2 border-b-4 border-[#F59E0B] active:translate-y-0.5 active:border-b-2 transition-all cursor-pointer"
            >
              <div className="w-9 h-9 rounded-lg bg-[#FEF3C7] text-[#D97706] flex items-center justify-center shrink-0">
                <Zap className="w-5 h-5 fill-[#F59E0B]" />
              </div>
              <div>
                <div className="text-xs sm:text-sm font-extrabold text-[#92400E] leading-tight">
                  {t.proBtn}
                </div>
                <div className="text-[11px] font-semibold text-[#B45309] mt-0.5">{t.proSub}</div>
              </div>
            </button>

            {!isExtension && (
              <button
                type="button"
                onClick={shareOnWhatsApp}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#ECFDF5] hover:bg-[#D1FAE5] border-2 border-b-4 border-[#6EE7B7] active:translate-y-0.5 active:border-b-2 text-[#047857] text-xs font-bold cursor-pointer transition-all"
              >
                <Share2 className="w-4 h-4" />
                <span>Share on WhatsApp</span>
              </button>
            )}
          </div>
        )}
      </main>

      {/* Sticky Thumb-Friendly Mobile Bottom Bar (Mobile Website Only — hidden in Desktop Side-Panel) */}
      {activeTool && !isExtension && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E2E8F0] px-3 py-2 flex items-center gap-2">
          <button
            type="button"
            onClick={goBackHome}
            className="flex-1 py-2.5 px-4 rounded-xl bg-[#0F172A] text-white text-sm font-bold inline-flex items-center justify-center gap-2 active:scale-[0.99] cursor-pointer"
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
            className="py-2.5 px-4 rounded-xl bg-[#F1F5F9] text-[#0F172A] border border-[#CBD5E1] text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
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
