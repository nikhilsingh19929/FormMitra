import React, { useRef, useState } from 'react';
import {
  Upload,
  Camera,
  Plus,
  FileText,
  X,
  Scissors,
  Check,
  ArrowUpRight,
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

export default function WorkspaceTop({
  t,
  activeTool,
  onSelectAction,
  customerFiles,
  selectedFileIds = null,
  onToggleSelectFile = null,
  onUploadFiles,
  onRemoveFile,
  onCropFile = null,
  onOpenCamera,
  isBusy,
  mode = '',
  onChangeMode = null,
}) {
  const [showMore, setShowMore] = useState(false);
  const fileInputRef = useRef(null);
  const pdfInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  const openFilePicker = () => {
    if (!fileInputRef.current) return;
    fileInputRef.current.value = '';
    fileInputRef.current.click();
  };

  const handleCameraClick = () => {
    if (!cameraInputRef.current) return;
    cameraInputRef.current.value = '';
    cameraInputRef.current.click();
  };

  const actions = [
    {
      id: 'note_excel',
      title: t.cardNoteExcelTitle || 'Note → Excel',
      badge: t.cardNoteExcelBadge || 'XLS / DOC',
      IconComp: NoteExcelCandyIcon,
      tone: 'violet',
    },
    {
      id: 'aadhaar',
      title: t.cardAadhaarTitle,
      badge: t.cardAadhaarBadge,
      IconComp: AadhaarCandyIcon,
      tone: 'blue',
    },
    {
      id: 'scanner',
      title: t.cardScannerTitle || 'WA Scan',
      badge: t.cardScannerBadge || 'Multi-PDF',
      IconComp: ScannerCandyIcon,
      tone: 'emerald',
    },
    {
      id: 'photo',
      title: t.cardPhotoTitle,
      badge: t.cardPhotoBadge,
      IconComp: PhotoCandyIcon,
      tone: 'orange',
    },
    {
      id: 'pvc',
      title: t.cardPvcTitle,
      badge: t.cardPvcBadge,
      IconComp: PvcCandyIcon,
      tone: 'teal',
    },
    {
      id: 'pdf',
      title: t.cardPdfTitle,
      badge: t.cardPdfBadge,
      IconComp: PdfCandyIcon,
      tone: 'rose',
    },
  ];

  const pickFrom = (event) => {
    const picked = Array.from(event.target.files || []);
    event.target.value = '';
    if (picked.length) onUploadFiles(picked);
  };

  return (
    <div className="space-y-3">
      <section
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (isBusy) return;
          if (event.dataTransfer.files?.length) onUploadFiles(event.dataTransfer.files);
        }}
        className="relative overflow-hidden rounded-3xl p-4 sm:p-5 text-white bg-gradient-to-br from-[#2F5BFF] to-[#7A3BFF] shadow-[0_14px_32px_-14px_rgba(47,91,255,0.55)]"
      >
        <div aria-hidden="true" className="pointer-events-none absolute -right-8 -top-10 w-36 h-36 rounded-full bg-white/15" />
        <div aria-hidden="true" className="pointer-events-none absolute -left-10 -bottom-12 w-32 h-32 rounded-full bg-white/10" />

        <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={pickFrom} />
        <input ref={pdfInputRef} type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={pickFrom} />
        <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pickFrom} />

        <div className="relative">
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight leading-tight">
            {t.heroHeadline || 'Documents and forms, done in seconds'}
          </h2>
          <p className="mt-1.5 text-sm text-white/95 leading-snug">
            {t.heroSub || 'Fill forms from IDs, resize photos, shrink PDFs, turn notes into Excel.'}
          </p>
          <p className="mt-1 text-xs text-white/80">{t.privacyNote}</p>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-wide text-white/80">
            {t.quickUploadBtn || 'Add documents'}
          </p>

          <div className="mt-1.5 grid grid-cols-3 gap-2">
            <button type="button" disabled={isBusy} onClick={handleCameraClick}
              className="min-h-[56px] px-1.5 py-1.5 rounded-2xl bg-white text-[#2F5BFF] disabled:opacity-60 font-extrabold text-[13px] leading-tight inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-transform shadow-sm">
              <Camera className="w-4 h-4 shrink-0" /><span className="text-center break-words">{t.quickCameraBtn}</span>
            </button>
            <button type="button" disabled={isBusy} onClick={openFilePicker}
              className="min-h-[56px] px-1.5 py-1.5 rounded-2xl bg-white/20 hover:bg-white/30 border border-white/30 disabled:opacity-60 text-white font-extrabold text-[13px] leading-tight inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-all">
              <Upload className="w-4 h-4 shrink-0" /><span className="text-center break-words">{t.quickGalleryBtn || 'Gallery'}</span>
            </button>
            <button type="button" disabled={isBusy} onClick={() => {
              if (pdfInputRef.current) {
                pdfInputRef.current.value = '';
                pdfInputRef.current.click();
              }
            }}
              className="min-h-[56px] px-1.5 py-1.5 rounded-2xl bg-white/20 hover:bg-white/30 border border-white/30 disabled:opacity-60 text-white font-extrabold text-[13px] leading-tight inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-all">
              <FileText className="w-4 h-4 shrink-0" /><span className="text-center break-words">{t.quickPdfBtn || 'PDF / Files'}</span>
            </button>
          </div>
          <p className="mt-3 text-xs text-white/85">{t.quickPasteHint}</p>
        </div>
      </section>

      {customerFiles.length > 0 && (
        <section className="rounded-3xl bg-white border border-black/[0.06] shadow-[0_8px_24px_-12px_rgba(15,23,42,0.12)] p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[#0B1220]">
              {t.trayLabel} {customerFiles.length}
            </h3>
            <button type="button" disabled={isBusy} onClick={handleCameraClick}
              className="min-h-[40px] px-2 text-xs font-bold text-[#2F5BFF] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-60">
              <Camera className="w-3.5 h-3.5" /> {t.quickNextPageBtn || 'Add next page'}
            </button>
          </div>

          <div className="mt-2 flex gap-3 overflow-x-auto pt-2 pb-2 -mx-1 px-1">
            {customerFiles.map((item) => {
              const isSelected = !selectedFileIds?.length || selectedFileIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  onClick={() => onToggleSelectFile?.(item.id)}
                  title={onToggleSelectFile ? 'Click to toggle selection' : item.name}
                  className={`relative shrink-0 w-[84px] transition-opacity ${onToggleSelectFile ? 'cursor-pointer' : ''} ${isSelected ? '' : 'opacity-55'}`}
                >
                  <div className={`relative h-[84px] rounded-2xl overflow-hidden bg-[#F1F5F9] ${isSelected ? 'ring-2 ring-[#2F5BFF]' : 'ring-1 ring-[#CBD5E1]'}`}>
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
                      className="absolute top-[52px] right-0 z-10 w-8 h-8 rounded-full bg-[#0284C7] text-white shadow-md flex items-center justify-center cursor-pointer"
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
              className="shrink-0 w-[84px] h-[84px] rounded-2xl border-2 border-dashed border-[#B9C2D6] text-[#64748B] hover:border-[#2F5BFF] hover:text-[#2F5BFF] flex flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <Plus className="w-6 h-6" />
              <span className="text-xs font-bold">{t.addMoreFiles}</span>
            </button>
          </div>
        </section>
      )}

      {!mode && onChangeMode && (
        <section className="rounded-3xl bg-white border border-black/[0.06] shadow-[0_4px_14px_-8px_rgba(15,23,42,0.18)] p-3">
          <h3 className="text-sm font-extrabold text-[#0B1220]">{t.modeTitle || 'What do you do?'}</h3>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {[
              ['cafe', t.modeCafe || 'Cyber cafe'],
              ['business', t.modeBusiness || 'Shop or business'],
              ['both', t.modeBoth || 'Both'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeMode(id)}
                className="min-h-[48px] px-1.5 rounded-2xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0B1220] text-xs font-extrabold leading-tight cursor-pointer active:scale-[0.98] transition-transform break-words"
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      )}

      {(() => {
        const byId = Object.fromEntries(actions.map((action) => [action.id, action]));
        const { primary, more } = orderForMode(mode);
        const moreHasActive = more.includes(activeTool);
        const visibleIds = showMore || moreHasActive ? [...primary, ...more] : primary;

        return (
          <>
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
                    onClick={() => onSelectAction(action.id)}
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
            {mode && onChangeMode && (
              <button
                type="button"
                onClick={() => {
                  setShowMore(false);
                  onChangeMode('');
                }}
                className="text-[11px] font-bold text-[#64748B] hover:underline cursor-pointer min-h-[32px]"
              >
                {({ cafe: t.modeCafe, business: t.modeBusiness, both: t.modeBoth }[mode] || '')} · {t.modeChange || 'Change'}
              </button>
            )}
          </>
        );
      })()}
    </div>
  );
}