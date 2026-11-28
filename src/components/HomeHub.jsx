import React, { useRef } from 'react';
import { Upload, Camera } from 'lucide-react';
import {
  AadhaarCandyIcon,
  PhotoCandyIcon,
  PvcCandyIcon,
  PdfCandyIcon,
} from './AppIcons';

export default function HomeHub({ t, onSelectTool, onQuickUpload, onOpenCamera, isBusy }) {
  const quickFileRef = useRef(null);

  const cards = [
    {
      id: 'aadhaar',
      title: t.cardAadhaarTitle,
      badge: t.cardAadhaarBadge,
      IconComp: AadhaarCandyIcon,
      badgeStyle: 'bg-[#E0F2FE] text-[#0369A1]',
      ring: 'hover:ring-2 hover:ring-[#38BDF8]/60',
    },
    {
      id: 'photo',
      title: t.cardPhotoTitle,
      badge: t.cardPhotoBadge,
      IconComp: PhotoCandyIcon,
      badgeStyle: 'bg-[#FFEDD5] text-[#C2410C]',
      ring: 'hover:ring-2 hover:ring-[#FB923C]/60',
    },
    {
      id: 'pvc',
      title: t.cardPvcTitle,
      badge: t.cardPvcBadge,
      IconComp: PvcCandyIcon,
      badgeStyle: 'bg-[#D1FAE5] text-[#047857]',
      ring: 'hover:ring-2 hover:ring-[#34D399]/60',
    },
    {
      id: 'pdf',
      title: t.cardPdfTitle,
      badge: t.cardPdfBadge,
      IconComp: PdfCandyIcon,
      badgeStyle: 'bg-[#FFE4E6] text-[#BE123C]',
      ring: 'hover:ring-2 hover:ring-[#FB7185]/60',
    },
  ];

  return (
    <div className="space-y-3">
      {/* Smart 1-Page Auto-Detect Drop Card (Just 2 Big Buttons: Upload + Camera!) */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (isBusy) return;
          const files = e.dataTransfer.files;
          if (files?.length) onQuickUpload(files);
        }}
        className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] p-3.5 sm:p-4 space-y-2.5"
      >
        <div className="text-center">
          <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] tracking-tight">
            {t.homeGreeting}
          </h2>
          <p className="text-[11px] font-medium text-[#64748B] mt-0.5">{t.quickHint}</p>
        </div>

        <input
          ref={quickFileRef}
          type="file"
          accept="image/*,.pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onQuickUpload(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="grid grid-cols-3 gap-2.5">
          {/* Big Primary Upload Button */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => quickFileRef.current?.click()}
            className="col-span-2 py-3.5 px-3 rounded-2xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97] transition-all shadow-[0_8px_20px_-4px_rgba(37,99,235,0.45)]"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span className="truncate">{t.quickUploadBtn}</span>
          </button>

          {/* Big Camera Button */}
          <button
            type="button"
            disabled={isBusy}
            onClick={onOpenCamera}
            className="col-span-1 py-3.5 px-2.5 rounded-2xl bg-gradient-to-r from-[#F59E0B] to-[#D97706] hover:from-[#D97706] hover:to-[#B45309] disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.97] transition-all shadow-[0_8px_20px_-4px_rgba(245,158,11,0.4)]"
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span className="truncate">{t.quickCameraBtn}</span>
          </button>
        </div>
      </div>

      {/* Comfortable 2x2 Candy Grid (All 4 Tools Visible Together With Minimal Scroll!) */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {cards.map((card) => {
          const IconComp = card.IconComp;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectTool(card.id)}
              className={`group text-left rounded-2xl bg-white/95 backdrop-blur-md border border-black/[0.06] shadow-[0_8px_22px_-8px_rgba(15,23,42,0.09)] p-3 sm:p-3.5 ${card.ring} hover:-translate-y-0.5 active:scale-[0.97] transition-all duration-150 cursor-pointer flex items-center gap-2.5 sm:gap-3`}
            >
              <IconComp className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 drop-shadow-xs group-hover:scale-105 transition-transform duration-150" />
              <div className="min-w-0">
                <span
                  className={`inline-block px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold ${card.badgeStyle}`}
                >
                  {card.badge}
                </span>
                <h3 className="text-xs sm:text-sm font-extrabold text-[#0F172A] mt-0.5 leading-tight truncate">
                  {card.title}
                </h3>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
