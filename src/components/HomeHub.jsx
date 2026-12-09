import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Camera,
  Plus,
  FileText,
  X,
  Scissors,
  Check,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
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
    scopeEn: 'Handwritten note, bill photo, or PDF to structured Excel / Word',
    scopeHi: 'हस्तलिखित नोट, बिल फोटो या PDF से Excel / Word',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
  },
  aadhaar: {
    scopeEn: 'Aadhaar, PAN, Passport, or Certificate extraction and portal autofill',
    scopeHi: 'आधार, पैन, पासपोर्ट या प्रमाणपत्र पढ़कर पोर्टल भरें',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
  },
  scanner: {
    scopeEn: 'Multi-page WhatsApp scan, perspective cleanup, and searchable PDF',
    scopeHi: 'मल्टी-पेज WhatsApp स्कैन और सर्चेबल PDF',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
  },
  photo: {
    scopeEn: 'Exam and portal passport photo or signature exact pixel & KB sizing',
    scopeHi: 'परीक्षा और पोर्टल के लिए सटीक पिक्सेल व KB फोटो/साइन',
    primarySource: 'image',
    showPdf: false,
    showCamera: true,
  },
  pvc: {
    scopeEn: 'CR80 PVC card front/back alignment and printable A4 card sheet',
    scopeHi: 'PVC कार्ड फ्रंट/बैक और A4 प्रिंट शीट',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
  },
  pdf: {
    scopeEn: 'Exact target-KB PDF compression across all pages on device',
    scopeHi: 'डिवाइस पर ही PDF साइज कम करें',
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
}) {
  const [showMore, setShowMore] = useState(false);
  const [focusedView, setFocusedView] = useState(() => customerFiles.length > 0);
  const [hubExpanded, setHubExpanded] = useState(false);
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
      setHubExpanded(false);
    } else if (prevCount > 0 && customerFiles.length === 0) {
      setFocusedView(false);
      setHubExpanded(false);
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
  const moreHasActive = more.includes(activeTool);
  const orderedIds = [...primary, ...more];
  const visibleIds = showMore || moreHasActive ? orderedIds : primary;
  const isCompactMode = (focusedView || customerFiles.length > 0) && !hubExpanded;

  const pickFrom = (event) => {
    const picked = Array.from(event.target.files || []);
    event.target.value = '';
    if (picked.length) onUploadFiles(picked);
  };

  const handleSelectTool = (toolId) => {
    setFocusedView(true);
    setHubExpanded(false);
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
        className={`relative overflow-hidden rounded-3xl text-white bg-gradient-to-br from-[#2F5BFF] to-[#7A3BFF] shadow-[0_14px_32px_-14px_rgba(47,91,255,0.55)] transition-all ${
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
                  className="min-h-[38px] px-3 rounded-xl bg-white text-[#2F5BFF] disabled:opacity-60 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98] transition-transform shadow-sm"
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
                      ? 'bg-white text-[#2F5BFF] shadow-sm'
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

              {(focusedView || customerFiles.length > 0) && (
                <button
                  type="button"
                  onClick={() => setHubExpanded(false)}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-extrabold text-white cursor-pointer"
                >
                  <span>{ui('Compact', 'छोटा करें')}</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleCameraClick}
                className="min-h-[54px] px-1.5 py-1.5 rounded-2xl bg-white text-[#2F5BFF] disabled:opacity-60 font-extrabold text-[13px] leading-tight inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-transform shadow-sm"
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
              className="min-h-[36px] px-2 text-xs font-bold text-[#2F5BFF] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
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
                  <div className={`relative h-[76px] sm:h-[84px] rounded-2xl overflow-hidden bg-[#F1F5F9] ${isSelected ? 'ring-2 ring-[#2F5BFF]' : 'ring-1 ring-[#CBD5E1]'}`}>
                    {item.previewUrl ? (
                      <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-[#FEE2E2] text-[#E11D48] flex items-center justify-center">
                        <FileText className="w-7 h-7" />
                      </div>
                    )}
                    {isSelected && (
                      <span className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-[#2F5BFF] text-white flex items-center justify-center">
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
              className="shrink-0 w-[76px] sm:w-[84px] h-[76px] sm:h-[84px] rounded-2xl border-2 border-dashed border-[#B9C2D6] text-[#64748B] hover:border-[#2F5BFF] hover:text-[#2F5BFF] flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <Plus className="w-6 h-6" />
              <span className="text-xs font-bold">{t.addMoreFiles}</span>
            </button>
          </div>
        </section>
      )}

      {/* Morphing Tool Selector: Compact pill rail when workspace is focused, or full Candy-Icon cards on hub */}
      {isCompactMode ? (
        <div className="flex items-center gap-1.5">
          <div className="flex-1 flex items-center gap-1.5 overflow-x-auto fm-no-scrollbar py-0.5 pr-1">
            {orderedIds.map((id) => {
              const action = byId[id];
              const IconComp = action.IconComp;
              const isActive = activeTool === action.id;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => handleSelectTool(action.id)}
                  aria-pressed={isActive}
                  className={`shrink-0 inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1 rounded-2xl border text-xs font-extrabold transition-all cursor-pointer active:scale-[0.97] ${
                    isActive
                      ? 'ring-2 ring-[#2F5BFF] border-transparent bg-[#F0F5FF] text-[#0B1220] shadow-sm'
                      : 'border-black/[0.06] bg-white hover:bg-slate-50 text-[#334155] shadow-[0_2px_8px_-6px_rgba(15,23,42,0.18)]'
                  }`}
                >
                  <IconComp className="w-6 h-6 shrink-0" />
                  <span className="whitespace-nowrap">{action.title}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setHubExpanded(true)}
            title={ui('All tools & mode', 'सभी टूल व मोड')}
            className="shrink-0 inline-flex items-center gap-1 min-h-[40px] px-2.5 rounded-2xl border border-black/[0.06] bg-white hover:bg-slate-50 text-[11px] font-extrabold text-[#2F5BFF] shadow-[0_2px_8px_-6px_rgba(15,23,42,0.18)] cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <>
          {onChangeMode && (
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl bg-white border border-black/[0.06] p-1 shadow-[0_2px_10px_-6px_rgba(15,23,42,0.14)]">
                {modeChoices.map(([modeKey, label]) => {
                  const selected = (mode || '') === modeKey;
                  return (
                    <button
                      key={modeKey || 'all'}
                      type="button"
                      onClick={() => {
                        setShowMore(false);
                        onChangeMode(modeKey);
                      }}
                      aria-pressed={selected}
                      className={`min-h-[32px] px-2.5 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                        selected
                          ? 'bg-[#2F5BFF] text-white shadow-2xs'
                          : 'text-[#475569] hover:text-[#0B1220]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {visibleIds.map((id, index) => {
              const action = byId[id];
              const lonelyLast = visibleIds.length % 2 === 1 && index === visibleIds.length - 1;
              const IconComp = action.IconComp;
              const isActive = activeTool === action.id;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => handleSelectTool(action.id)}
                  className={`${lonelyLast ? 'col-span-2 sm:col-span-1' : ''} min-w-0 min-h-[112px] rounded-3xl border border-black/[0.06] px-3 py-3 text-left transition-all cursor-pointer flex flex-col items-start justify-start gap-1.5 active:scale-[0.97] ${isActive ? 'ring-2 ring-[#2F5BFF] bg-[#F0F5FF] shadow-md' : 'bg-white hover:bg-white shadow-[0_4px_14px_-8px_rgba(15,23,42,0.18)]'}`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <IconComp className="w-10 h-10 shrink-0 drop-shadow-2xs" />
                    <span className="inline-block max-w-[60%] truncate px-1.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EEF2FF] text-[#4338CA]">
                      {action.badge}
                    </span>
                  </div>
                  <div className="mt-auto text-[12px] font-extrabold text-[#0B1220] leading-tight break-words">
                    {action.title}
                  </div>
                </button>
              );
            })}
          </div>
          {more.length > 0 && !moreHasActive && (
            <button
              type="button"
              onClick={() => setShowMore((value) => !value)}
              className="w-full min-h-[44px] rounded-2xl bg-white border border-black/[0.06] text-xs font-extrabold text-[#2F5BFF] cursor-pointer"
            >
              {showMore ? (t.modeFewerTools || 'Show fewer') : `${t.modeMoreTools || 'More tools'} (${more.length})`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
