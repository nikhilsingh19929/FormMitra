import React, { useState } from 'react';
import { ScanLine, Camera, Printer, FileDown, Share2, Puzzle, Zap } from 'lucide-react';
import { STRINGS } from './i18n/strings';
import HeaderBar from './components/HeaderBar';
import AadhaarTool from './components/AadhaarTool';
import PhotoSignTool from './components/PhotoSignTool';
import PvcPrintTool from './components/PvcPrintTool';
import PdfShrinkTool from './components/PdfShrinkTool';
import ProModal from './components/ProModal';

export default function App() {
  const [lang, setLang] = useState('en');
  const [activeTab, setActiveTab] = useState('aadhaar');
  const [resetKey, setResetKey] = useState(0);
  const [sessionData, setSessionData] = useState({ aadhaar: null, coRole: 'father' });
  const [proOpen, setProOpen] = useState(false);
  const [extNotice, setExtNotice] = useState(false);

  const isExtension =
    typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);

  const t = STRINGS[lang] || STRINGS.en;

  const handleClearAll = () => {
    setSessionData({ aadhaar: null, coRole: 'father' });
    setResetKey((k) => k + 1);
  };

  const tabs = [
    { id: 'aadhaar', label: t.tabAadhaar, icon: ScanLine },
    { id: 'photo', label: t.tabPhotoSign, icon: Camera },
    { id: 'pvc', label: t.tabPvc, icon: Printer },
    { id: 'pdf', label: t.tabPdf, icon: FileDown },
  ];

  const shareOnWhatsApp = () => {
    const url = window.location.href;
    const text = `Free Cyber Cafe & Exam Form Tools (Aadhaar QR Reader, SSC Photo/Sign Resizer, PVC Print Sheet, PDF Shrinker) — Works locally with zero login: ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <HeaderBar
        lang={lang}
        setLang={setLang}
        t={t}
        onClearAll={handleClearAll}
        isExtension={isExtension}
      />

      <main className="flex-1 max-w-4xl w-full mx-auto px-3 sm:px-5 py-4 space-y-4">
        {/* Extension Callout (Visible on Public Website Only) */}
        {!isExtension && (
          <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[#1E3A8A] font-medium">
              <Puzzle className="w-4 h-4 text-[#1D4ED8] shrink-0" />
              <span>{t.installExtBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setExtNotice((v) => !v)}
              className="px-3 py-1 rounded-md bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold cursor-pointer"
            >
              {t.installExtBtn}
            </button>
          </div>
        )}

        {extNotice && !isExtension && (
          <div className="bg-white border border-[#CBD5E1] rounded-xl p-3.5 text-xs text-[#334155] space-y-1.5">
            <div className="font-bold text-[#0F172A]">How to load the Chrome Side-Panel Extension locally:</div>
            <p>1. Open <code className="bg-[#F1F5F9] px-1 rounded">chrome://extensions</code> in Google Chrome.</p>
            <p>2. Turn on <strong>Developer mode</strong> (top-right switch).</p>
            <p>3. Click <strong>Load unpacked</strong> and select the <code className="bg-[#F1F5F9] px-1 rounded">dist-extension</code> folder.</p>
          </div>
        )}

        {/* 4 Big Simple Tabs */}
        <nav className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Tool Selector">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-2 py-3 px-3 rounded-xl border text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-xs'
                    : 'bg-white text-[#1E293B] border-[#CBD5E1] hover:border-[#1D4ED8]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Tool Panel (key={resetKey} cleanly resets all tool states on New Customer) */}
        <div key={resetKey}>
          {activeTab === 'aadhaar' && (
            <AadhaarTool
              t={t}
              isExtension={isExtension}
              sessionData={sessionData}
              setSessionData={setSessionData}
              onInstallExt={() => setExtNotice(true)}
            />
          )}
          {activeTab === 'photo' && <PhotoSignTool t={t} />}
          {activeTab === 'pvc' && <PvcPrintTool t={t} />}
          {activeTab === 'pdf' && <PdfShrinkTool t={t} />}
        </div>

        {/* Pro Upgrade Bar & Share */}
        <div className="bg-white border border-[#CBD5E1] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setProOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#FEF3C7] hover:bg-[#FDE68A] border border-[#F59E0B] text-[#92400E] text-xs font-bold cursor-pointer transition-colors"
          >
            <Zap className="w-4 h-4 text-[#D97706]" />
            <span>{t.proBtn}</span>
          </button>

          {!isExtension && (
            <button
              type="button"
              onClick={shareOnWhatsApp}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] text-xs font-semibold cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[#047857]" />
              <span>Share Free Tool on WhatsApp</span>
            </button>
          )}
        </div>
      </main>

      <ProModal open={proOpen} onClose={() => setProOpen(false)} />
    </div>
  );
}
