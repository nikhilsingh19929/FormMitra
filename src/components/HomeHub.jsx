import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { haptic } from '../utils/haptics';
import {
  Upload,
  Camera,
  Plus,
  FileText,
  X,
  Scissors,
  Check,
  LayoutGrid,
  ChevronRight,
} from 'lucide-react';
import { orderForMode } from '../app/toolRegistry';
import {
  AadhaarCandyIcon,
  PhotoCandyIcon,
  PvcCandyIcon,
  PdfCandyIcon,
  ScannerCandyIcon,
  NoteExcelCandyIcon,
} from './AppIcons';

const TOOL_SPECS = {
  note_excel: {
    scopeEn: 'Convert handwritten notes, bills, or PDFs into Excel or Word',
    scopeHi: 'हस्तलिखित नोट, बिल या PDF को Excel / Word में बदलें',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
  },
  aadhaar: {
    scopeEn: 'Extract Aadhaar, PAN, Passport, or Certificate details for autofill',
    scopeHi: 'आधार, पैन, पासपोर्ट या प्रमाणपत्र विवरण निकालकर फ़ॉर्म भरें',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
  },
  scanner: {
    scopeEn: 'Multi-page document scan, perspective cleanup, and searchable PDF',
    scopeHi: 'मल्टी-पेज दस्तावेज़ स्कैन, क्रॉप और सर्चेबल PDF',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
  },
  photo: {
    scopeEn: 'Resize photo and signature to exact pixel and KB specifications',
    scopeHi: 'परीक्षा और पोर्टल के लिए सटीक पिक्सेल व KB फ़ोटो और हस्ताक्षर',
    primarySource: 'image',
    showPdf: false,
    showCamera: true,
  },
  pvc: {
    scopeEn: 'Align front and back ID sides on a printable A4 sheet',
    scopeHi: 'PVC कार्ड का अगला व पिछला भाग प्रिंट योग्य A4 शीट पर व्यवस्थित करें',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
  },
  pdf: {
    scopeEn: 'Compress PDFs to target KB size across all pages on device',
    scopeHi: 'डिवाइस पर ही PDF का आकार लक्ष्य KB सीमा तक कम करें',
    primarySource: 'pdf',
    showPdf: true,
    showCamera: false,
  },
};

export default function WorkspaceTop({
  t,
  lang = 'en',
  isExtension = false,
  activeTool,
  onSelectAction,
  customerFiles,
  selectedFileIds = null,
  onToggleSelectFile = null,
  onUploadFiles,
  onRemoveFile,
  onCropFile = null,
  onOpenCamera = null,
  isBusy,
  mode = '',
  onChangeMode = null,
  sheetExtras = null,
}) {
  const [focusedView, setFocusedView] = useState(() => customerFiles.length > 0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const prevFileCountRef = useRef(customerFiles.length);

  const fileInputRef = useRef(null);
  const pdfInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  useEffect(() => {
    const prevCount = prevFileCountRef.current;
    prevFileCountRef.current = customerFiles.length;
    if (customerFiles.length > 0) {
      setFocusedView(true);
    } else if (prevCount > 0 && customerFiles.length === 0) {
      setFocusedView(false);
    }
  }, [customerFiles.length]);

  const isHi = lang === 'hi' || t.quickCameraBtn === 'कैमरा';
  const ui = (en, hi) => (isHi ? hi : en);

  const openFilePicker = () => {
    if (!fileInputRef.current) return;
    fileInputRef.current.value = '';
    fileInputRef.current.click();
  };

  const openPdfPicker = () => {
    if (!pdfInputRef.current) return;
    pdfInputRef.current.value = '';
    pdfInputRef.current.click();
  };

  const handleCameraClick = () => {
    if (!cameraInputRef.current) return;
    cameraInputRef.current.value = '';
    cameraInputRef.current.click();
  };

  // Keep note_excel before aadhaar and `id: '<tool>'` lines intact for toolRegistry drift guards.
  const actions = [
    {
      id: 'note_excel',
      title: t.cardNoteExcelTitle || 'Note → Excel',
      badge: t.cardNoteExcelBadge || 'XLS / DOC',
      IconComp: NoteExcelCandyIcon,
    },
    {
      id: 'aadhaar',
      title: t.cardAadhaarTitle,
      badge: t.cardAadhaarBadge,
      IconComp: AadhaarCandyIcon,
    },
    {
      id: 'scanner',
      title: t.cardScannerTitle || 'WA Scan',
      badge: t.cardScannerBadge || 'Multi-PDF',
      IconComp: ScannerCandyIcon,
    },
    {
      id: 'photo',
      title: t.cardPhotoTitle,
      badge: t.cardPhotoBadge,
      IconComp: PhotoCandyIcon,
    },
    {
      id: 'pvc',
      title: t.cardPvcTitle,
      badge: t.cardPvcBadge,
      IconComp: PvcCandyIcon,
    },
    {
      id: 'pdf',
      title: t.cardPdfTitle,
      badge: t.cardPdfBadge,
      IconComp: PdfCandyIcon,
    },
  ];

  const byId = Object.fromEntries(actions.map((action) => [action.id, action]));
  const currentTool = byId[activeTool] || actions[0];
  const currentSpec = TOOL_SPECS[currentTool.id] || TOOL_SPECS.note_excel;
  const CurrentIcon = currentTool.IconComp;

  const { primary, more } = orderForMode(mode);
  const orderedIds = [...primary, ...more];
  const isCompactMode = customerFiles.length > 0;

  const pickFrom = (event) => {
    const picked = Array.from(event.target.files || []);
    event.target.value = '';
    if (picked.length) onUploadFiles(picked);
  };

  const handleSelectTool = (toolId) => {
    haptic(8);
    setFocusedView(true);
    setSheetOpen(false);
    onSelectAction(toolId);
  };

  const modeChoices = [
    ['', ui('All', 'सभी')],
    ['cafe', t.modeCafe || 'Cyber cafe'],
    ['business', t.modeBusiness || 'Shop or business'],
    ['both', t.modeBoth || 'Both'],
  ];

  return (
    <div
      className="space-y-3"
      onDragOver={(event) => {
        event.preventDefault();
        if (!isBusy && !isDragging) setIsDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        if (isBusy) return;
        if (event.dataTransfer.files?.length) onUploadFiles(event.dataTransfer.files);
      }}
    >
      <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={pickFrom} />
      <input ref={pdfInputRef} type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={pickFrom} />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pickFrom} />

      {/* Signature Gradient Intake Card — dynamically adapts to selected tool and compact vs full state */}
      <section
        className={`relative overflow-hidden rounded-3xl text-white bg-gradient-to-br from-[#007AFF] to-[#4F8CFF] shadow-[0_14px_32px_-14px_rgba(0,122,255,0.5)] transition-all ${
          isCompactMode ? 'p-3 sm:p-3.5' : 'p-4 sm:p-5'
        } ${isDragging ? 'ring-2 ring-white/80' : ''}`}
      >
        <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 w-36 h-36 rounded-full bg-white/15" />
        <div aria-hidden="true" className="pointer-events-none absolute -left-10 -bottom-12 w-32 h-32 rounded-full bg-white/10" />

        {isCompactMode ? (
          <div className="relative flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <CurrentIcon className="w-9 h-9 shrink-0 drop-shadow-sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm sm:text-base font-extrabold tracking-tight leading-none truncate">
                    {currentTool.title}
                  </h2>
                  <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-bold text-white/95 shrink-0">
                    {currentTool.badge}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-white/85 truncate">
                  {isDragging
                    ? ui('Drop files to load', 'फाइल यहाँ छोड़ें')
                    : ui(currentSpec.scopeEn, currentSpec.scopeHi)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              {currentSpec.showCamera && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleCameraClick}
                  className="min-h-[38px] px-3 rounded-xl bg-white text-[#007AFF] disabled:opacity-60 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform shadow-sm"
                >
                  <Camera className="w-3.5 h-3.5 shrink-0" />
                  <span>{customerFiles.length > 0 && activeTool === 'scanner' ? (t.quickNextPageBtn || 'Next') : t.quickCameraBtn}</span>
                </button>
              )}
              {currentSpec.primarySource !== 'pdf' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={openFilePicker}
                  className="min-h-[38px] px-3 rounded-xl bg-white/20 hover:bg-white/30 border border-white/30 disabled:opacity-60 text-white font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.quickGalleryBtn || 'Gallery'}</span>
                </button>
              )}
              {currentSpec.showPdf && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={openPdfPicker}
                  className={`min-h-[38px] px-3 rounded-xl disabled:opacity-60 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all ${
                    currentSpec.primarySource === 'pdf'
                      ? 'bg-white text-[#007AFF] shadow-sm'
                      : 'bg-white/20 hover:bg-white/30 border border-white/30 text-white'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>{currentSpec.primarySource === 'pdf' ? (t.quickPdfBtn || 'PDF') : 'PDF'}</span>
                </button>
              )}
              {currentSpec.primarySource === 'pdf' && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={openFilePicker}
                  className="min-h-[38px] px-3 rounded-xl bg-white/20 hover:bg-white/30 border border-white/30 disabled:opacity-60 text-white font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.quickGalleryBtn || 'Images'}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="relative">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CurrentIcon className="w-10 h-10 shrink-0 drop-shadow-sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight truncate">
                      {currentTool.title}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-bold text-white/95 shrink-0">
                      {currentTool.badge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs sm:text-sm text-white/90 leading-snug">
                    {ui(currentSpec.scopeEn, currentSpec.scopeHi)}
                  </p>
                </div>
              </div>

            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleCameraClick}
                className="min-h-[54px] px-1.5 py-1.5 rounded-2xl bg-white text-[#007AFF] disabled:opacity-60 font-extrabold text-[13px] leading-tight inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-transform shadow-sm"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span className="text-center break-words">{t.quickCameraBtn}</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={openFilePicker}
                className="min-h-[54px] px-1.5 py-1.5 rounded-2xl bg-white/20 hover:bg-white/30 border border-white/30 disabled:opacity-60 text-white font-extrabold text-[13px] leading-tight inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-all"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span className="text-center break-words">{t.quickGalleryBtn || 'Gallery'}</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={openPdfPicker}
                className="min-h-[54px] px-1.5 py-1.5 rounded-2xl bg-white/20 hover:bg-white/30 border border-white/30 disabled:opacity-60 text-white font-extrabold text-[13px] leading-tight inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-all"
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span className="text-center break-words">{t.quickPdfBtn || 'PDF / Files'}</span>
              </button>
            </div>
            <p className="mt-2.5 text-xs text-white/85">
              {isExtension
                ? ui('Drop files here to process on this device.', 'फाइल यहाँ डालें या ऊपर से चुनें।')
                : t.quickPasteHint}
            </p>
          </div>
        )}
      </section>

      {/* Customer File Filmstrip */}
      {customerFiles.length > 0 && (
        <section className="rounded-3xl bg-white border border-black/[0.06] shadow-[0_8px_24px_-12px_rgba(15,23,42,0.12)] p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#0B1220]">
              {t.trayLabel} {customerFiles.length}
            </h3>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleCameraClick}
              className="min-h-[36px] px-2 text-xs font-bold text-[#007AFF] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <Camera className="w-3.5 h-3.5" /> {t.quickNextPageBtn || 'Add next page'}
            </button>
          </div>

          <div className="mt-1.5 flex gap-3 overflow-x-auto pt-2 pb-1 -mx-1 px-1">
            {customerFiles.map((item) => {
              const isSelected = !selectedFileIds?.length || selectedFileIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  onClick={() => onToggleSelectFile?.(item.id)}
                  title={onToggleSelectFile ? ui('Click to select / deselect', 'चुनने या हटाने के लिए क्लिक करें') : item.name}
                  className={`relative shrink-0 w-[76px] sm:w-[84px] transition-opacity ${onToggleSelectFile ? 'cursor-pointer' : ''} ${isSelected ? '' : 'opacity-55'}`}
                >
                  <div className={`relative h-[76px] sm:h-[84px] rounded-2xl overflow-hidden bg-[#F1F5F9] ${isSelected ? 'ring-2 ring-[#007AFF]' : 'ring-1 ring-[#CBD5E1]'}`}>
                    {item.previewUrl ? (
                      <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-[#FEE2E2] text-[#E11D48] flex items-center justify-center">
                        <FileText className="w-7 h-7" />
                      </div>
                    )}
                    {isSelected && (
                      <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-[#007AFF] text-white flex items-center justify-center">
                        <Check className="w-3 h-3" strokeWidth={3} />
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemoveFile(item.id);
                    }}
                    aria-label={`Remove ${item.name}`}
                    className="absolute -top-2 -right-2 z-10 w-8 h-8 rounded-full bg-white text-[#0B1220] border border-black/10 shadow-md flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  {onCropFile && activeTool === 'aadhaar' && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onCropFile(item.id);
                      }}
                      aria-label={`Crop ${item.name}`}
                      title={t.adjustCropBtn || 'Crop'}
                      className="absolute top-[46px] sm:top-[52px] right-0 z-10 w-8 h-8 rounded-full bg-[#0284C7] text-white shadow-md flex items-center justify-center cursor-pointer"
                    >
                      <Scissors className="w-4 h-4" />
                    </button>
                  )}
                  <span className="block mt-1.5 text-xs font-semibold text-[#475569] truncate text-center">
                    {item.name}
                  </span>
                </div>
              );
            })}

            <button
              type="button"
              disabled={isBusy}
              onClick={openFilePicker}
              aria-label={t.addMoreFiles}
              title={t.addMoreFiles}
              className="shrink-0 w-[76px] sm:w-[84px] h-[76px] sm:h-[84px] rounded-2xl border-2 border-dashed border-[#B9C2D6] text-[#64748B] hover:border-[#007AFF] hover:text-[#007AFF] flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <Plus className="w-6 h-6" />
              <span className="text-xs font-bold">{t.addMoreFiles}</span>
            </button>
          </div>
        </section>
      )}

      {/* Apple-style bottom dock + sheet: every tool stays one tap away, zero vertical space used */}
      <ToolDock
        ids={orderedIds}
        byId={byId}
        activeTool={activeTool}
        onSelect={handleSelectTool}
        onMore={() => { haptic(8); setSheetOpen(true); }}
        moreLabel={ui('More', 'और')}
      />
      <ToolSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        ids={orderedIds}
        byId={byId}
        specs={TOOL_SPECS}
        activeTool={activeTool}
        onSelect={handleSelectTool}
        ui={ui}
        mode={mode}
        modeChoices={onChangeMode ? modeChoices : null}
        onChangeMode={onChangeMode}
        title={ui('All tools', 'सभी टूल')}
        extras={typeof sheetExtras === 'function' ? sheetExtras(() => setSheetOpen(false)) : sheetExtras}
      />
    </div>
  );
}


const SPRING = 'cubic-bezier(0.32, 0.72, 0, 1)';

/** Frosted floating tab bar. Shows 4 tools (active tool always included) + More. */
function ToolDock({ ids, byId, activeTool, onSelect, onMore, moreLabel }) {
  useEffect(() => {
    const prev = document.body.style.paddingBottom;
    document.body.style.paddingBottom = 'calc(104px + env(safe-area-inset-bottom))';
    return () => { document.body.style.paddingBottom = prev; };
  }, []);

  const slots = ids.slice(0, 4);
  if (!slots.includes(activeTool) && ids.includes(activeTool)) slots[3] = activeTool;

  return createPortal(
    <nav
      aria-label="Tools"
      className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pointer-events-none"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 8px)' }}
    >
      <div className="pointer-events-auto flex w-full max-w-md items-stretch gap-0.5 rounded-[28px] border border-white/70 bg-white/95 p-2 shadow-[0_12px_40px_-12px_rgba(15,23,42,0.35)] backdrop-blur-2xl backdrop-saturate-150">
        {slots.map((id) => {
          const action = byId[id];
          const Icon = action.IconComp;
          const active = activeTool === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[22px] px-0.5 py-2 transition-all active:scale-95 ${active ? 'bg-[#007AFF]/10' : ''}`}
              style={{ transitionTimingFunction: SPRING, transitionDuration: '350ms' }}
            >
              <Icon className={`h-9 w-9 shrink-0 transition-transform ${active ? 'scale-105' : ''}`} />
              <span className={`line-clamp-2 flex min-h-[26px] w-full items-center justify-center break-words text-center text-[11px] leading-[1.15] tracking-tight ${active ? 'font-bold text-[#007AFF]' : 'font-medium text-slate-600'}`}>
                {action.title}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onMore}
          aria-haspopup="dialog"
          className="flex w-[60px] shrink-0 flex-col items-center justify-center gap-1 rounded-[22px] px-0.5 py-2 text-slate-600 transition-transform active:scale-95"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/[0.06]">
            <LayoutGrid className="h-[18px] w-[18px]" />
          </span>
          <span className="flex min-h-[26px] items-center text-[11px] font-medium leading-tight">{moreLabel}</span>
        </button>
      </div>
    </nav>,
    document.body
  );
}

/** Draggable bottom sheet: drag the handle down (or tap the backdrop / Esc) to dismiss. */
function ToolSheet({ open, onClose, ids, byId, specs, activeTool, onSelect, ui, mode, modeChoices, onChangeMode, title, extras = null }) {
  const [drag, setDrag] = useState(0);
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const startY = useRef(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const raf = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(raf);
    }
    setShown(false);
    const timer = setTimeout(() => { setMounted(false); setDrag(0); }, 320);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  const onDown = (event) => { startY.current = event.clientY; event.currentTarget.setPointerCapture?.(event.pointerId); };
  const onMove = (event) => { if (startY.current != null) setDrag(Math.max(0, event.clientY - startY.current)); };
  const onUp = () => {
    if (startY.current == null) return;
    startY.current = null;
    if (drag > 110) { haptic(10); onClose(); } else setDrag(0);
  };

  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/30 backdrop-blur-[2px] transition-opacity duration-300"
        style={{ opacity: shown ? Math.max(0, 1 - drag / 400) : 0 }}
      />
      <div
        className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[85vh] w-full max-w-md flex-col rounded-t-[28px] border border-white/60 bg-[#F5F5F7]/95 shadow-[0_-20px_60px_-20px_rgba(15,23,42,0.45)] backdrop-blur-2xl"
        style={{
          transform: shown ? `translateY(${drag}px)` : 'translateY(100%)',
          transition: startY.current != null ? 'none' : `transform 420ms ${SPRING}`,
          paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)',
        }}
      >
        <div
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className="flex shrink-0 cursor-grab touch-none flex-col items-center pt-2.5 pb-1"
        >
          <span className="h-1.5 w-10 rounded-full bg-slate-300" />
          <h2 className="mt-2 text-[17px] font-bold tracking-tight text-slate-900">{title}</h2>
        </div>

        <div className="overflow-y-auto overscroll-contain px-3 pb-2">
          {modeChoices && (
            <div className="mb-3 flex rounded-xl bg-slate-200/70 p-0.5">
              {modeChoices.map(([key, label]) => {
                const on = (mode || '') === key;
                return (
                  <button
                    key={key || 'all'}
                    type="button"
                    onClick={() => onChangeMode(key)}
                    aria-pressed={on}
                    className={`min-h-[32px] flex-1 truncate rounded-[10px] px-1 text-[11px] font-semibold transition-all ${on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          <ul className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
            {ids.map((id, index) => {
              const action = byId[id];
              const spec = specs[id];
              const Icon = action.IconComp;
              const active = activeTool === id;
              return (
                <li key={id} className={index ? 'border-t border-slate-100' : ''}>
                  <button
                    type="button"
                    onClick={() => onSelect(id)}
                    className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors active:bg-slate-100 ${active ? 'bg-[#007AFF]/[0.06]' : ''}`}
                  >
                    <Icon className="h-11 w-11 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[15px] font-semibold text-slate-900">{action.title}</span>
                        <span className="shrink-0 rounded-full bg-[#EEF2FF] px-1.5 py-px text-[10px] font-semibold text-[#4338CA]">{action.badge}</span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-slate-500">{ui(spec.scopeEn, spec.scopeHi)}</span>
                    </span>
                    {active ? <Check className="h-5 w-5 shrink-0 text-[#007AFF]" strokeWidth={3} /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />}
                  </button>
                </li>
              );
            })}
          </ul>

          {extras ? <div className="mt-3 pb-1">{extras}</div> : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
