import React from 'react';
import { Zap, Download, IndianRupee, CalendarClock } from 'lucide-react';
import { ChromeLogoIcon, WhatsAppIcon } from './AppIcons';
import { summarizeLedger } from '../utils/operatorLedger';

export default function OperatorUtilityFooter({
  t,
  isExtension,
  isAndroidApp,
  isMobileViewport,
  webBridgeReady,
  extNotice,
  setExtNotice,
  setProOpen,
  shareOnWhatsApp,
  setLedgerOpen,
  setRadarOpen,
  ledgerEntries,
  customDeadlines,
}) {
  return (
    <div className="space-y-2.5 pt-1">
      {!isExtension && !isAndroidApp && isMobileViewport && (
        <div className="bg-white/90 border border-black/[0.06] rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-[#1E293B] min-w-0 flex-1">
            <WhatsAppIcon className="w-5 h-5 shrink-0" />
            <span className="leading-snug">{t.mobileAppHint || t.mobileShareHint}</span>
          </div>
          <a
            href="/formmitra-mobile.apk"
            download="formmitra-mobile.apk"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0F172A] hover:bg-[#1E293B] text-white text-[11px] font-bold shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.downloadApkBtn}</span>
          </a>
        </div>
      )}

      {!isExtension && !isAndroidApp && !isMobileViewport && (
        <div className="bg-white/90 border border-black/[0.06] rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-[#1E293B] min-w-0 flex-1">
            <ChromeLogoIcon className="w-6 h-6 shrink-0" />
            <span className="leading-snug">{t.desktopWaHint || t.installExtBanner}</span>
            {webBridgeReady && (
              <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#047857] text-[10px] font-extrabold shrink-0">
                {t.extActiveBadge}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/formmitra-extension.zip"
              download="formmitra-extension.zip"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0F172A] hover:bg-[#1E293B] text-white text-[11px] font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.downloadExtBtn}</span>
            </a>
            <button
              type="button"
              onClick={() => setExtNotice((v) => !v)}
              className="px-3 py-1.5 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] text-[11px] font-bold cursor-pointer"
            >
              {t.installExtBtn}
            </button>
          </div>
        </div>
      )}

      {extNotice && !isExtension && !isAndroidApp && !isMobileViewport && (
        <div className="bg-white rounded-2xl border border-black/[0.08] shadow-md p-3.5 text-xs text-[#334155] space-y-1">
          <div className="font-bold text-[#0F172A] flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <ChromeLogoIcon className="w-4 h-4" />
              <span>{t.extGuideTitle}</span>
            </span>
            <a
              href="/formmitra-mobile.apk"
              download="formmitra-mobile.apk"
              className="text-[11px] text-[#0284C7] hover:underline font-bold"
            >
              {t.downloadApkBtn}
            </a>
          </div>
          <p>1. {t.extStep0}</p>
          <p>2. {t.extStep1}</p>
          <p>3. {t.extStep2}</p>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <button
          type="button"
          onClick={() => setProOpen(true)}
          className="flex-1 text-left inline-flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-[#FFFBEB] to-[#FEF3C7] border border-[#F59E0B]/40 shadow-xs hover:-translate-y-0.5 active:scale-[0.98] transition-all cursor-pointer"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#FBBF24] to-[#D97706] text-white flex items-center justify-center shrink-0">
            <Zap className="w-4 h-4 fill-white" />
          </div>
          <div>
            <div className="text-xs font-extrabold text-[#78350F] leading-tight">{t.proBtn}</div>
            <div className="text-[11px] font-semibold text-[#B45309] mt-0.5">{t.proSub}</div>
          </div>
        </button>

        {!isExtension && (
          <button
            type="button"
            onClick={shareOnWhatsApp}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-white border border-black/[0.06] shadow-xs hover:-translate-y-0.5 active:scale-[0.98] text-[#0F172A] text-xs font-extrabold cursor-pointer transition-all"
          >
            <WhatsAppIcon className="w-5 h-5 shrink-0" />
            <span>{t.shareWhatsApp}</span>
          </button>
        )}
      </div>

      {/* Operator Quick Utilities: Earnings Ledger & Deadline Radar */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setLedgerOpen(true)}
          className="inline-flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-white/90 border border-black/[0.06] shadow-2xs hover:bg-white text-xs font-bold text-[#0F172A] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <IndianRupee className="w-3.5 h-3.5 text-[#059669]" />
            <span>{t.ledgerBtn}</span>
          </span>
          <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] text-[#047857] text-[10px] font-extrabold">
            ₹{summarizeLedger(ledgerEntries).todayTotal}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setRadarOpen(true)}
          className="inline-flex items-center justify-between gap-2 px-3.5 py-2 rounded-2xl bg-white/90 border border-black/[0.06] shadow-2xs hover:bg-white text-xs font-bold text-[#0F172A] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5 text-[#0284C7]" />
            <span>{t.radarBtn}</span>
          </span>
          <span className="px-2 py-0.5 rounded-full bg-[#E0F2FE] text-[#0369A1] text-[10px] font-extrabold">
            {customDeadlines.length > 0 ? `${customDeadlines.length} saved` : 'Portals'}
          </span>
        </button>
      </div>
    </div>
  );
}
