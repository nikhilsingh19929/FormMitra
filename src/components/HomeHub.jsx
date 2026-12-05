import React, { useRef } from 'react';
import { Upload, Camera, Plus, FileText, X, Scissors } from 'lucide-react';
import {
  AadhaarCandyIcon,
  PhotoCandyIcon,
  PvcCandyIcon,
  PdfCandyIcon,
  ScannerCandyIcon,
  NoteExcelCandyIcon,
} from './AppIcons';

export default function WorkspaceTop({
  t,
  activeTool,
  onSelectAction,
  customerFiles,
  selectedFileIds = null,
  onToggleSelectFile = null,
  suggestedIntent = null,
  onConfirmIntent = null,
  onUploadFiles,
  onRemoveFile,
  onCropFile = null,
  onOpenCamera,
  isBusy,
}) {
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  const handleCameraClick = () => {
    const isTouchDevice =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)')?.matches ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));
    const hasGetUserMedia = Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

    // On phones/tablets or in-app browsers, trigger native OS Camera sheet directly (never getUserMedia errors)
    if (isTouchDevice || !hasGetUserMedia) {
      cameraInputRef.current?.click();
      return;
    }
    // On desktop PCs, try webcam with automatic fallback to native file picker if blocked
    onOpenCamera(() => cameraInputRef.current?.click());
  };

  const actions = [
    {
      id: 'aadhaar',
      title: t.cardAadhaarTitle,
      badge: t.cardAadhaarBadge,
      IconComp: AadhaarCandyIcon,
      activeBorder: 'ring-2 ring-[#0284C7] bg-[#F0F9FF]',
      badgeStyle: 'bg-[#E0F2FE] text-[#0369A1]',
    },
    {
      id: 'photo',
      title: t.cardPhotoTitle,
      badge: t.cardPhotoBadge,
      IconComp: PhotoCandyIcon,
      activeBorder: 'ring-2 ring-[#EA580C] bg-[#FFF7ED]',
      badgeStyle: 'bg-[#FFEDD5] text-[#C2410C]',
    },
    {
      id: 'pvc',
      title: t.cardPvcTitle,
      badge: t.cardPvcBadge,
      IconComp: PvcCandyIcon,
      activeBorder: 'ring-2 ring-[#059669] bg-[#ECFDF5]',
      badgeStyle: 'bg-[#D1FAE5] text-[#047857]',
    },
    {
      id: 'pdf',
      title: t.cardPdfTitle,
      badge: t.cardPdfBadge,
      IconComp: PdfCandyIcon,
      activeBorder: 'ring-2 ring-[#E11D48] bg-[#FFF1F2]',
      badgeStyle: 'bg-[#FFE4E6] text-[#BE123C]',
    },
    {
      id: 'scanner',
      title: t.cardScannerTitle || 'WA Scan',
      badge: t.cardScannerBadge || 'Multi-PDF',
      IconComp: ScannerCandyIcon,
      activeBorder: 'ring-2 ring-[#10B981] bg-[#ECFDF5]',
      badgeStyle: 'bg-[#D1FAE5] text-[#047857]',
    },
    {
      id: 'note_excel',
      title: t.cardNoteExcelTitle || 'Note → Excel',
      badge: t.cardNoteExcelBadge || 'XLS/DOC',
      IconComp: NoteExcelCandyIcon,
      activeBorder: 'ring-2 ring-[#7C3AED] bg-[#F5F3FF]',
      badgeStyle: 'bg-[#EDE9FE] text-[#6D28D9]',
    },
  ];

  return (
    <div className="space-y-2.5">
      {/* Permanent Upload + Camera Bar */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (isBusy) return;
          if (e.dataTransfer.files?.length) onUploadFiles(e.dataTransfer.files);
        }}
        className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_8px_24px_-8px_rgba(15,23,42,0.08)] p-3 space-y-2"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => fileInputRef.current?.click()}
            className="col-span-2 py-3 px-3 rounded-2xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:from-[#1D4ED8] hover:to-[#1E40AF] disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all shadow-[0_6px_16px_-4px_rgba(37,99,235,0.4)]"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span className="truncate">{t.quickUploadBtn}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={handleCameraClick}
            className="col-span-1 py-3 px-2.5 rounded-2xl bg-gradient-to-r from-[#F59E0B] to-[#D97706] hover:from-[#D97706] hover:to-[#B45309] disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all shadow-[0_6px_16px_-4px_rgba(245,158,11,0.35)]"
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span className="truncate">{t.quickCameraBtn}</span>
          </button>
        </div>

        <p className="text-[10px] sm:text-[11px] text-center font-medium text-[#64748B]">
          {t.quickPasteHint}
        </p>

        {/* Persistent Customer File Tray */}
        {customerFiles.length > 0 && (
          <div className="pt-2 border-t border-black/[0.06]">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#475569]">
                {t.trayLabel} ({customerFiles.length})
              </span>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="text-[11px] font-bold text-[#2563EB] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> {t.addMoreFiles}
              </button>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {customerFiles.map((item) => {
                const isSelected = !selectedFileIds?.length || selectedFileIds.includes(item.id);
                return (
                <div
                  key={item.id}
                  onClick={() => onToggleSelectFile?.(item.id)}
                  title={onToggleSelectFile ? 'Click to toggle selection' : item.name}
                  className={`relative shrink-0 w-18 rounded-xl p-1 flex flex-col items-center transition-all ${
                    onToggleSelectFile ? 'cursor-pointer' : ''
                  } ${
                    isSelected
                      ? 'bg-[#EFF6FF] border-2 border-[#2563EB]'
                      : 'bg-[#F8FAFC] border border-[#CBD5E1] opacity-60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveFile(item.id);
                    }}
                    aria-label={`Remove ${item.name}`}
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#0F172A] text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                  {onCropFile && activeTool === 'aadhaar' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCropFile(item.id);
                      }}
                      aria-label={`Crop ${item.name}`}
                      title={t.adjustCropBtn || 'Crop'}
                      className="absolute -top-1.5 -left-1.5 w-4 h-4 rounded-full bg-[#0284C7] text-white flex items-center justify-center cursor-pointer shadow-xs"
                    >
                      <Scissors className="w-2.5 h-2.5" />
                    </button>
                  )}
                  {item.previewUrl ? (
                    <img src={item.previewUrl} alt={item.name} className="w-14 h-10 object-cover rounded-lg" />
                  ) : (
                    <div className="w-14 h-10 rounded-lg bg-[#FEE2E2] text-[#E11D48] flex items-center justify-center">
                      <FileText className="w-5 h-5" />
                    </div>
                  )}
                  <span className="text-[9px] font-bold text-[#334155] truncate w-full text-center mt-1">
                    {item.name}
                  </span>
                </div>
                );
              })}
            </div>
            {suggestedIntent && onConfirmIntent && (
              <div className="mt-2 pt-2 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold text-[#334155]">
                  {t.intentPrompt || 'What would you like to produce?'}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    { id: 'aadhaar', mode: null, label: t.intentReadId || 'Read ID' },
                    { id: 'scanner', mode: null, label: t.intentScannedPdf || 'Scanned PDF' },
                    // One chip only: the Note tool has its own Excel / Word switch.
                    { id: 'note_excel', mode: suggestedIntent.mode || 'excel', label: 'Excel / Word' },
                  ].map((opt) => {
                    const isSuggested =
                      suggestedIntent.toolId === opt.id &&
                      (!opt.mode || !suggestedIntent.mode || suggestedIntent.mode === opt.mode);
                    return (
                      <button
                        key={`${opt.id}-${opt.mode || 'default'}`}
                        type="button"
                        onClick={() => onConfirmIntent(opt.id, opt.mode)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-extrabold border cursor-pointer transition-all ${
                          isSuggested
                            ? 'bg-[#0F172A] text-white border-[#0F172A] shadow-2xs'
                            : 'bg-[#F8FAFC] hover:bg-[#E2E8F0] text-[#334155] border-[#CBD5E1]'
                        }`}
                      >
                        {opt.label}
                        {isSuggested ? ` ★` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Action Switcher (Always visible so operator never leaves workspace!) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {actions.map((act) => {
          const IconComp = act.IconComp;
          const isActive = activeTool === act.id;
          return (
            <button
              key={act.id}
              type="button"
              onClick={() => onSelectAction(act.id)}
              className={`text-left rounded-2xl border border-black/[0.06] p-2.5 transition-all cursor-pointer flex items-center gap-2 active:scale-95 ${
                isActive
                  ? act.activeBorder + ' shadow-sm'
                  : 'bg-white/90 hover:bg-white shadow-2xs'
              }`}
            >
              <IconComp className="w-9 h-9 shrink-0 drop-shadow-2xs" />
              <div className="min-w-0">
                <span className={`inline-block px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${act.badgeStyle}`}>
                  {act.badge}
                </span>
                <div className="text-xs font-extrabold text-[#0F172A] mt-0.5 truncate leading-tight">
                  {act.title}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
