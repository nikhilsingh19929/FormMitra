import React from 'react';
import { Zap, Download, IndianRupee, CalendarClock, ChevronRight, User } from 'lucide-react';
import { ChromeLogoIcon, WhatsAppIcon } from './AppIcons';
import { summarizeLedger } from '../utils/operatorLedger';

/** iOS "Settings"-style grouped row: icon tile, label, optional trailing badge, chevron. 52px+ tap target. */
function Row({ icon, label, badge, badgeClass = 'bg-slate-100 text-slate-600', onClick, first }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-[54px] w-full items-center gap-3 px-3.5 py-2 text-left transition-colors active:bg-slate-100 ${first ? '' : 'border-t border-slate-100'}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-slate-50">{icon}</span>
      <span className="min-w-0 flex-1 text-[15px] font-semibold leading-tight tracking-tight text-slate-900">{label}</span>
      {badge ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}>{badge}</span> : null}
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
    </button>
  );
}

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
  onAction = null,
  lang = 'en',
  authUser = null,
  onOpenAuth = null,
}) {
  const run = (fn) => (...args) => {
    onAction?.();
    fn?.(...args);
  };
  return (
    <div className="space-y-3 pt-1">
      {/* Pro: calm graphite card with a soft accent glow (Apple One / Music style) instead of a loud amber banner */}
      <button
        type="button"
        onClick={run(() => setProOpen(true))}
        className="group relative flex w-full items-center gap-3.5 overflow-hidden rounded-[24px] bg-[#1C1C1E] px-4 py-3.5 text-left shadow-[0_14px_30px_-16px_rgba(0,0,0,0.6)] transition-transform active:scale-[0.98]"
      >
        <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full bg-[#007AFF]/30 blur-2xl" />
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#0A84FF] to-[#5E5CE6] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
          <Zap className="h-5 w-5 fill-white text-white" />
        </span>
        <span className="relative min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-snug tracking-tight text-white">{t.proBtn}</span>
          <span className="mt-0.5 block text-[12px] leading-snug text-white/60">{t.proSub}</span>
        </span>
        <ChevronRight className="relative h-5 w-5 shrink-0 text-white/40 transition-transform group-hover:translate-x-0.5" />
      </button>

      {/* Quick utilities as one inset grouped list */}
      <div className="overflow-hidden rounded-[20px] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
        <Row
          first
          onClick={run(() => setLedgerOpen(true))}
          icon={<IndianRupee className="h-[18px] w-[18px] text-[#059669]" />}
          label={t.ledgerBtn}
          badge={`₹${summarizeLedger(ledgerEntries).todayTotal}`}
          badgeClass="bg-[#ECFDF5] text-[#047857]"
        />
        <Row
          onClick={run(() => setRadarOpen(true))}
          icon={<CalendarClock className="h-[18px] w-[18px] text-[#007AFF]" />}
          label={t.radarBtn}
          badge={customDeadlines.length > 0 ? `${customDeadlines.length} saved` : 'Portals'}
          badgeClass="bg-[#E0F2FE] text-[#0369A1]"
        />
        {!isExtension && (
          <Row
            onClick={run(shareOnWhatsApp)}
            icon={<WhatsAppIcon className="h-5 w-5" />}
            label={t.shareWhatsApp}
          />
        )}
        {onOpenAuth && (
          <Row
            onClick={run(onOpenAuth)}
            icon={<User className="h-[18px] w-[18px] text-[#007AFF]" />}
            label={
              authUser
                ? (authUser.name || authUser.phone || authUser.email)
                : (lang === 'hi' ? 'साइन इन / खाता' : 'Sign In / Sign Up')
            }
            badge={authUser ? (lang === 'hi' ? 'सिंक' : 'Synced') : (lang === 'hi' ? 'वैकल्पिक' : 'Optional')}
            badgeClass={authUser ? 'bg-[#ECFDF5] text-[#047857]' : 'bg-slate-100 text-slate-600'}
          />
        )}
      </div>

      {/* Android app: stacked so the text gets full width instead of a squeezed column */}
      {!isExtension && !isAndroidApp && isMobileViewport && (
        <div className="rounded-[20px] bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
          <div className="flex items-start gap-3">
            <WhatsAppIcon className="mt-0.5 h-6 w-6 shrink-0" />
            <p className="text-[13px] font-medium leading-snug text-slate-700">{t.mobileAppHint || t.mobileShareHint}</p>
          </div>
          <a
            href="/formmitra-mobile.apk"
            download="formmitra-mobile.apk"
            className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#007AFF] text-[14px] font-semibold text-white transition-transform active:scale-[0.98]"
          >
            <Download className="h-4 w-4" />
            <span>{t.downloadApkBtn}</span>
          </a>
        </div>
      )}

      {!isExtension && !isAndroidApp && !isMobileViewport && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 text-[13px] font-medium text-slate-700">
            <ChromeLogoIcon className="h-6 w-6 shrink-0" />
            <span className="leading-snug">{t.desktopWaHint || t.installExtBanner}</span>
            {webBridgeReady && (
              <span className="shrink-0 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-bold text-[#047857]">
                {t.extActiveBadge}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <a
              href="/formmitra-extension.zip"
              download="formmitra-extension.zip"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#007AFF] px-4 text-[13px] font-semibold text-white transition-transform active:scale-[0.98]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t.downloadExtBtn}</span>
            </a>
            <button
              type="button"
              onClick={() => setExtNotice((v) => !v)}
              className="min-h-[40px] cursor-pointer rounded-full bg-slate-100 px-4 text-[13px] font-semibold text-slate-900 transition-colors hover:bg-slate-200"
            >
              {t.installExtBtn}
            </button>
          </div>
        </div>
      )}

      {extNotice && !isExtension && !isAndroidApp && !isMobileViewport && (
        <div className="space-y-1 rounded-[20px] bg-white p-3.5 text-[13px] text-slate-700 shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
          <div className="flex items-center justify-between gap-2 font-semibold text-slate-900">
            <span className="flex items-center gap-2">
              <ChromeLogoIcon className="h-4 w-4" />
              <span>{t.extGuideTitle}</span>
            </span>
            <a href="/formmitra-mobile.apk" download="formmitra-mobile.apk" className="text-[12px] font-semibold text-[#007AFF] hover:underline">
              {t.downloadApkBtn}
            </a>
          </div>
          <p>1. {t.extStep0}</p>
          <p>2. {t.extStep1}</p>
          <p>3. {t.extStep2}</p>
        </div>
      )}
    </div>
  );
}
