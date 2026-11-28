import React from 'react';
import { ScanLine, Camera, Printer, FileDown, ChevronRight } from 'lucide-react';

export default function HomeHub({ t, onSelectTool }) {
  const cards = [
    {
      id: 'aadhaar',
      title: t.cardAadhaarTitle,
      desc: t.cardAadhaarDesc,
      badge: t.cardAadhaarBadge,
      icon: ScanLine,
      cardBorder: 'border-[#93C5FD] hover:border-[#2563EB]',
      cardBg: 'bg-white',
      iconWrap: 'bg-[#DBEAFE] text-[#1D4ED8]',
      badgeStyle: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
      arrowColor: 'text-[#1D4ED8]',
    },
    {
      id: 'photo',
      title: t.cardPhotoTitle,
      desc: t.cardPhotoDesc,
      badge: t.cardPhotoBadge,
      icon: Camera,
      cardBorder: 'border-[#FDBA74] hover:border-[#EA580C]',
      cardBg: 'bg-white',
      iconWrap: 'bg-[#FFEDD5] text-[#EA580C]',
      badgeStyle: 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]',
      arrowColor: 'text-[#EA580C]',
    },
    {
      id: 'pvc',
      title: t.cardPvcTitle,
      desc: t.cardPvcDesc,
      badge: t.cardPvcBadge,
      icon: Printer,
      cardBorder: 'border-[#6EE7B7] hover:border-[#059669]',
      cardBg: 'bg-white',
      iconWrap: 'bg-[#D1FAE5] text-[#059669]',
      badgeStyle: 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]',
      arrowColor: 'text-[#059669]',
    },
    {
      id: 'pdf',
      title: t.cardPdfTitle,
      desc: t.cardPdfDesc,
      badge: t.cardPdfBadge,
      icon: FileDown,
      cardBorder: 'border-[#FCA5A5] hover:border-[#DC2626]',
      cardBg: 'bg-white',
      iconWrap: 'bg-[#FEE2E2] text-[#DC2626]',
      badgeStyle: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
      arrowColor: 'text-[#DC2626]',
    },
  ];

  return (
    <div className="space-y-3">
      {/* Friendly Greeting */}
      <div className="px-0.5">
        <h2 className="text-lg sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
          {t.homeGreeting}
        </h2>
        <p className="text-xs sm:text-sm font-medium text-[#475569] mt-0.5">{t.homeSub}</p>
      </div>

      {/* 4 Big Chunky Tactile Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectTool(card.id)}
              className={`group text-left rounded-2xl border-2 border-b-4 ${card.cardBorder} ${card.cardBg} p-3 sm:p-4 active:translate-y-[2px] active:border-b-2 transition-all cursor-pointer flex items-center gap-3`}
            >
              <div
                className={`w-11 h-11 sm:w-13 sm:h-13 rounded-xl ${card.iconWrap} flex items-center justify-center shrink-0`}
              >
                <Icon className="w-6 h-6 stroke-[2.2]" />
              </div>

              <div className="min-w-0 flex-1">
                <span
                  className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${card.badgeStyle}`}
                >
                  {card.badge}
                </span>
                <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] mt-0.5 leading-tight">
                  {card.title}
                </h3>
                <p className="text-[11px] sm:text-xs font-medium text-[#475569] mt-0.5 leading-snug truncate">
                  {card.desc}
                </p>
              </div>

              <ChevronRight
                className={`w-5 h-5 shrink-0 ${card.arrowColor} group-hover:translate-x-0.5 transition-transform`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
