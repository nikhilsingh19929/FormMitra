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
  Lock,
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
    acceptHintEn: 'Note, bill photo, or PDF',
    acceptHintHi: 'नोट, बिल फोटो या PDF',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
    accentRing: 'ring-[#7C3AED]/30 border-[#7C3AED]/40 bg-[#F5F3FF]/70',
    pillActive: 'bg-[#F5F3FF] text-[#5B21B6] ring-1 ring-[#7C3AED]/45',
  },
  aadhaar: {
    acceptHintEn: 'Aadhaar, PAN, Passport, Certificate',
    acceptHintHi: 'आधार, पैन, पासपोर्ट या प्रमाणपत्र',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
    accentRing: 'ring-[#0284C7]/30 border-[#0284C7]/40 bg-[#F0F9FF]/70',
    pillActive: 'bg-[#F0F9FF] text-[#075985] ring-1 ring-[#0284C7]/45',
  },
  scanner: {
    acceptHintEn: 'Multi-page photo or WhatsApp batch',
    acceptHintHi: 'मल्टी-पेज फोटो या WhatsApp बैच',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
    accentRing: 'ring-[#059669]/30 border-[#059669]/40 bg-[#ECFDF5]/70',
    pillActive: 'bg-[#ECFDF5] text-[#065F46] ring-1 ring-[#059669]/45',
  },
  photo: {
    acceptHintEn: 'Passport photo or signature image',
    acceptHintHi: 'पासपोर्ट फोटो या हस्ताक्षर इमेज',
    primarySource: 'image',
    showPdf: false,
    showCamera: true,
    accentRing: 'ring-[#EA580C]/30 border-[#EA580C]/40 bg-[#FFF7ED]/70',
    pillActive: 'bg-[#FFF7ED] text-[#9A3412] ring-1 ring-[#EA580C]/45',
  },
  pvc: {
    acceptHintEn: 'Card front / back image or PDF',
    acceptHintHi: 'कार्ड फ्रंट / बैक इमेज या PDF',
    primarySource: 'image',
    showPdf: true,
    showCamera: true,
    accentRing: 'ring-[#0D9488]/30 border-[#0D9488]/40 bg-[#F0FDFA]/70',
    pillActive: 'bg-[#F0FDFA] text-[#115E59] ring-1 ring-[#0D9488]/45',
  },
  pdf: {
    acceptHintEn: 'PDF document or page images',
    acceptHintHi: 'PDF दस्तावेज़ या पेज इमेज',
    primarySource: 'pdf',
    showPdf: true,
    showCamera: false,
    accentRing: 'ring-[#E11D48]/30 border-[#E11D48]/40 bg-[#FFF1F2]/70',
    pillActive: 'bg-[#FFF1F2] text-[#9F1239] ring-1 ring-[#E11D48]/45',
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
  const gridIds = showMore || moreHasActive ? orderedIds : primary;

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

  const handleDragOver = (event) => {
    event.preventDefault();
    if (!isBusy && !isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);
    if (isBusy) return;
    if (event.dataTransfer.files?.length) onUploadFiles(event.dataTransfer.files);
  };

  const modeChoices = [
    ['', ui('All', 'सभी')],
    ['cafe', t.modeCafe || 'Cyber cafe'],
    ['business', t.modeBusiness || 'Shop / Business'],
    ['both', t.modeBoth || 'Both'],
  ];

  return (
    <div
      className="space-y-2.5"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={pickFrom} />
      <input ref={pdfInputRef} type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={pickFrom} />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pickFrom} />

      {/* Adaptive Workspace Dock: Morphs between full tool grid (start/expanded) and compact contextual rail (active workspace) */}
      <section
        className={`rounded-3xl bg-white border transition-all shadow-[0_6px_22px_-14px_rgba(15,23,42,0.18)] ${
          isDragging
            ? 'border-[#2F5BFF] ring-2 ring-[#2F5BFF]/30 bg-[#F8FAFF]'
            : 'border-black/[0.06]'
        }`}
      >
        {isCompactMode ? (
          <div className="p-2.5 sm:p-3 space-y-2">
            {/* Row 1: Single-row adaptive tool rail + Grid toggle */}
            <div className="flex items-center gap-1.5">
              <div className="flex-1 flex items-center gap-1.5 overflow-x-auto fm-no-scrollbar py-0.5 pr-1">
                {orderedIds.map((id) => {
                  const action = byId[id];
                  const IconComp = action.IconComp;
                  const isActive = activeTool === action.id;
                  const spec = TOOL_SPECS[action.id] || TOOL_SPECS.note_excel;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => handleSelectTool(action.id)}
                      aria-pressed={isActive}
                      className={`shrink-0 inline-flex items-center gap-1.5 min-h-[38px] px-2.5 py-1 rounded-2xl text-xs font-extrabold transition-all cursor-pointer active:scale-[0.97] ${
                        isActive
                          ? `${spec.pillActive} shadow-2xs`
                          : 'bg-[#F8FAFC] hover:bg-[#F1F5F9] text-[#334155] border border-black/[0.05]'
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
                title={ui('Expand tool grid & mode', 'सभी टूल और मोड खोलें')}
                className="shrink-0 inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-extrabold text-slate-700 cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{ui('Tools', 'टूल')}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>

            {/* Row 2: Tool-tailored contextual intake bar */}
            <div
              className={`rounded-2xl border px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                isDragging ? 'border-[#2F5BFF] bg-[#EFF6FF]' : currentSpec.accentRing
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <CurrentIcon className="w-8 h-8 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs sm:text-[13px] font-extrabold text-[#0B1220] truncate">
                      {currentTool.title}
                    </span>
                    <span className="hidden sm:inline-block px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-white/90 text-slate-600 border border-black/[0.06]">
                      {currentTool.badge}
                    </span>
                  </div>
                  <p className="text-[11px] font-medium text-slate-600 truncate">
                    {isDragging
                      ? ui('Drop files to load', 'फाइल यहाँ छोड़ें')
                      : ui(currentSpec.acceptHintEn, currentSpec.acceptHintHi)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                {currentSpec.showCamera && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleCameraClick}
                    className="min-h-[36px] px-2.5 rounded-xl bg-[#2F5BFF] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.97] transition-all shadow-2xs"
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
                    className="min-h-[36px] px-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-60 text-[#0B1220] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.97] transition-all"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.quickGalleryBtn || 'Files'}</span>
                  </button>
                )}
                {currentSpec.showPdf && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={openPdfPicker}
                    className={`min-h-[36px] px-2.5 rounded-xl disabled:opacity-60 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.97] transition-all ${
                      currentSpec.primarySource === 'pdf'
                        ? 'bg-[#2F5BFF] hover:bg-[#1E40AF] text-white shadow-2xs'
                        : 'bg-white hover:bg-slate-50 border border-slate-200 text-[#0B1220]'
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
                    className="min-h-[36px] px-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-60 text-[#0B1220] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.97] transition-all"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.quickGalleryBtn || 'Images'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-3 sm:p-4 space-y-3">
            {/* Compact Functional Intake Bar (No marketing hero banner) */}
            <div
              className={`rounded-2xl border border-dashed px-3 py-3 transition-colors ${
                isDragging
                  ? 'border-[#2F5BFF] bg-[#EFF6FF]'
                  : 'border-slate-300/90 bg-[#F8FAFC]'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-[#0B1220]">
                      {t.quickUploadBtn || 'Add documents'}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-600">
                      <Lock className="w-2.5 h-2.5 text-emerald-600" />
                      <span>{ui('On-device', 'डिवाइस पर सुरक्षित')}</span>
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {isExtension
                      ? ui('Drop files or select a source below.', 'फाइल डालें या नीचे से चुनें।')
                      : (t.quickPasteHint || 'Add files, drop them here, or paste with Ctrl+V.')}
                  </p>
                </div>

                <div className="grid grid-cols-3 sm:flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleCameraClick}
                    className="min-h-[42px] px-3 rounded-xl bg-[#2F5BFF] hover:bg-[#1E40AF] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all shadow-2xs"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>{t.quickCameraBtn}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={openFilePicker}
                    className="min-h-[42px] px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-60 text-[#0B1220] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all"
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>{t.quickGalleryBtn || 'Gallery'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={openPdfPicker}
                    className="min-h-[42px] px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-60 text-[#0B1220] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition-all"
                  >
                    <FileText className="w-4 h-4 shrink-0" />
                    <span>{t.quickPdfBtn || 'PDF'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Mode Switcher Bar + Collapse Toggle when workspace has active focus/files */}
            {(onChangeMode || focusedView || customerFiles.length > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                {onChangeMode ? (
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200/80">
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
                          className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-extrabold transition cursor-pointer ${
                            selected
                              ? 'bg-white text-[#0B1220] shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div />
                )}

                {(focusedView || customerFiles.length > 0) && (
                  <button
                    type="button"
                    onClick={() => setHubExpanded(false)}
                    className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-extrabold text-slate-700 cursor-pointer"
                  >
                    <span>{ui('Compact bar', 'छोटा बार')}</span>
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Existing Candy-Icon Tool Grid (Visual Design Preserved) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {gridIds.map((id, index) => {
                const action = byId[id];
                const lonelyLast = gridIds.length % 2 === 1 && index === gridIds.length - 1;
                const IconComp = action.IconComp;
                const isActive = activeTool === action.id;
                return (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => handleSelectTool(action.id)}
                    className={`${lonelyLast ? 'col-span-2 sm:col-span-1' : ''} min-w-0 min-h-[104px] rounded-3xl border border-black/[0.06] px-3 py-3 text-left transition-all cursor-pointer flex flex-col items-start justify-start gap-1.5 active:scale-[0.97] ${
                      isActive
                        ? 'ring-2 ring-[#2F5BFF] bg-[#F0F5FF] shadow-md'
                        : 'bg-white hover:bg-[#F8FAFF] shadow-[0_4px_14px_-8px_rgba(15,23,42,0.18)]'
                    }`}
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
                className="w-full min-h-[40px] rounded-2xl bg-slate-50 hover:bg-slate-100 border border-black/[0.06] text-xs font-extrabold text-[#2F5BFF] cursor-pointer"
              >
                {showMore
                  ? (t.modeFewerTools || 'Show fewer')
                  : `${t.modeMoreTools || 'More tools'} (${more.length})`}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Compact Customer File Filmstrip (Only when files exist) */}
      {customerFiles.length > 0 && (
        <section className="rounded-3xl bg-white border border-black/[0.06] shadow-[0_6px_20px_-12px_rgba(15,23,42,0.14)] px-3 py-2.5 sm:px-4 sm:py-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-[#0B1220]">
              {t.trayLabel} {customerFiles.length}
            </h3>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleCameraClick}
              className="min-h-[34px] px-2 text-xs font-bold text-[#2F5BFF] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{t.quickNextPageBtn || 'Add next page'}</span>
            </button>
          </div>

          <div className="mt-1.5 flex gap-2.5 overflow-x-auto pt-2 pb-1 -mx-1 px-1">
            {customerFiles.map((item) => {
              const isSelected = !selectedFileIds?.length || selectedFileIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  onClick={() => onToggleSelectFile?.(item.id)}
                  title={onToggleSelectFile ? ui('Click to select / deselect', 'चुनने या हटाने के लिए क्लिक करें') : item.name}
                  className={`relative shrink-0 w-[68px] sm:w-[76px] transition-opacity ${
                    onToggleSelectFile ? 'cursor-pointer' : ''
                  } ${isSelected ? '' : 'opacity-50'}`}
                >
                  <div
                    className={`relative h-[68px] sm:h-[76px] rounded-2xl overflow-hidden bg-[#F1F5F9] ${
                      isSelected ? 'ring-2 ring-[#2F5BFF]' : 'ring-1 ring-[#CBD5E1]'
                    }`}
                  >
                    {item.previewUrl ? (
                      <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-[#FEE2E2] text-[#E11D48] flex items-center justify-center">
                        <FileText className="w-6 h-6" />
                      </div>
                    )}
                    {isSelected && (
                      <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-[#2F5BFF] text-white flex items-center justify-center">
                        <Check className="w-2.5 h-2.5" strokeWidth={3} />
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
                    className="absolute -top-2 -right-2 z-10 w-7 h-7 rounded-full bg-white text-[#0B1220] border border-black/10 shadow-md flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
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
                      className="absolute top-[42px] sm:top-[48px] right-0 z-10 w-7 h-7 rounded-full bg-[#0284C7] text-white shadow-md flex items-center justify-center cursor-pointer"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <span className="block mt-1 text-[11px] font-semibold text-[#475569] truncate text-center">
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
              className="shrink-0 w-[68px] sm:w-[76px] h-[68px] sm:h-[76px] rounded-2xl border-2 border-dashed border-[#B9C2D6] text-[#64748B] hover:border-[#2F5BFF] hover:text-[#2F5BFF] flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <Plus className="w-5 h-5" />
              <span className="text-[11px] font-bold">{t.addMoreFiles}</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
