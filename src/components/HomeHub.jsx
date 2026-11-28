import React from 'react';
import { ChevronRight } from 'lucide-react';
import {
  AadhaarCandyIcon,
  PhotoCandyIcon,
  PvcCandyIcon,
  PdfCandyIcon,
} from './AppIcons';

export default function HomeHub({ t, onSelectTool }) {
  const cards = [
    {
      id: 'aadhaar',
      title: t.cardAadhaarTitle,
      desc: t.cardAadhaarDesc,
      badge: t.cardAadhaarBadge,
      IconComp: AadhaarCandyIcon,
      ring: 'hover:ring-2 hover:ring-[#38BDF8]/60',
      badgeStyle: 'bg-[#E0F2FE] text-[#0369A1]',
      chevronColor: 'text-[#0284C7]',
    },
    {
      id: 'photo',
      title: t.cardPhotoTitle,
      desc: t.cardPhotoDesc,
      badge: t.cardPhotoBadge,
      IconComp: PhotoCandyIcon,
      ring: 'hover:ring-2 hover:ring-[#FB923C]/60',
      badgeStyle: 'bg-[#FFEDD5] text-[#C2410C]',
      chevronColor: 'text-[#EA580C]',
    },
    {
      id: 'pvc',
      title: t.cardPvcTitle,
      desc: t.cardPvcDesc,
      badge: t.cardPvcBadge,
      IconComp: PvcCandyIcon,
      ring: 'hover:ring-2 hover:ring-[#34D399]/60',
      badgeStyle: 'bg-[#D1FAE5] text-[#047857]',
      chevronColor: 'text-[#059669]',
    },
    {
      id: 'pdf',
      title: t.cardPdfTitle,
      desc: t.cardPdfDesc,
      badge: t.cardPdfBadge,
      IconComp: PdfCandyIcon,
      ring: 'hover:ring-2 hover:ring-[#FB7185]/60',
      badgeStyle: 'bg-[#FFE4E6] text-[#BE123C]',
      chevronColor: 'text-[#E11D48]',
    },
  ];

  return (
    <div className="space-y-3.5">
      {/* Greeting */}
      <div className="px-1">
        <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
          {t.homeGreeting}
        </h2>
        <p className="text-xs sm:text-sm font-medium text-[#64748B] mt-0.5">{t.homeSub}</p>
      </div>

      {/* Apple-Style Glossy Squircle Launcher Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {cards.map((card) => {
          const IconComp = card.IconComp;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectTool(card.id)}
              className={`group text-left rounded-3xl bg-white/95 backdrop-blur-md border border-black/[0.06] shadow-[0_10px_28px_-10px_rgba(15,23,42,0.10),0_2px_6px_rgba(15,23,42,0.04)] p-3.5 sm:p-4 ${card.ring} hover:-translate-y-0.5 active:scale-[0.97] transition-all duration-150 cursor-pointer flex items-center gap-3.5`}
            >
              <IconComp className="w-13 h-13 sm:w-14 sm:h-14 shrink-0 drop-shadow-sm group-hover:scale-105 transition-transform duration-150" />

              <div className="min-w-0 flex-1">
                <span
                  className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${card.badgeStyle}`}
                >
                  {card.badge}
                </span>
                <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A] mt-1 leading-tight tracking-tight">
                  {card.title}
                </h3>
                <p className="text-xs font-medium text-[#64748B] mt-0.5 leading-snug truncate">
                  {card.desc}
                </p>
              </div>

              <ChevronRight
                className={`w-5 h-5 shrink-0 ${card.chevronColor} opacity-80 group-hover:translate-x-0.5 transition-transform`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
