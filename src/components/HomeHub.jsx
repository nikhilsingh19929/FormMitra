import React, { useRef, useState } from 'react';
import { Upload, Camera, Plus, FileText, X, Scissors, Check } from 'lucide-react';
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
    const input = fileInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  const handleCameraClick = () => {
    // Use the browser's native file-capture flow so phones can launch the system Camera app.
    // Clear the input first so taking the same file again still triggers onChange.
    if (!cameraInputRef.current) return;
    cameraInputRef.current.value = '';
    cameraInputRef.current.click();
  };

  const actions = [
    {
      id: 'note_excel',
      outcome: t.cardNoteExcelOutcome || 'Handwritten note to Excel',
      example: t.cardNoteExcelExample || 'Estimates, bills, lists',
      title: t.cardNoteExcelTitle || 'Note → Excel',
      badge: t.cardNoteExcelBadge || 'XLS/DOC',
      IconComp: NoteExcelCandyIcon,
      activeBorder: 'ring-2 ring-[#7C3AED] bg-[#F5F3FF]',
      badgeStyle: 'bg-[#EDE9FE] text-[#6D28D9]',
    },
    {
      id: 'aadhaar',
      outcome: t.cardAadhaarOutcome || 'Fill a form from an ID',
      example: t.cardAadhaarExample || 'Aadhaar, PAN, Voter ID',
      title: t.cardAadhaarTitle,
      badge: t.cardAadhaarBadge,
      IconComp: AadhaarCandyIcon,
      activeBorder: 'ring-2 ring-[#0284C7] bg-[#F0F9FF]',
      badgeStyle: 'bg-[#E0F2FE] text-[#0369A1]',
    },

    {
      id: 'scanner',
      outcome: t.cardScannerOutcome || 'Scan from WhatsApp',
      example: t.cardScannerExample || 'Many pages into one PDF',
      title: t.cardScannerTitle || 'WA Scan',
      badge: t.cardScannerBadge || 'Multi-PDF',
      IconComp: ScannerCandyIcon,
      activeBorder: 'ring-2 ring-[#10B981] bg-[#ECFDF5]',
      badgeStyle: 'bg-[#D1FAE5] text-[#047857]',
    },
    {
      id: 'photo',
      outcome: t.cardPhotoOutcome || 'Resize photo and signature',
      example: t.cardPhotoExample || 'Exact KB for exam forms',
      title: t.cardPhotoTitle,
      badge: t.cardPhotoBadge,
      IconComp: PhotoCandyIcon,
      activeBorder: 'ring-2 ring-[#EA580C] bg-[#FFF7ED]',
      badgeStyle: 'bg-[#FFEDD5] text-[#C2410C]',
    },
    {
      id: 'pvc',
      outcome: t.cardPvcOutcome || 'Print ID cards on A4',
      example: t.cardPvcExample || 'Ready-to-cut sheet',
      title: t.cardPvcTitle,
      badge: t.cardPvcBadge,
      IconComp: PvcCandyIcon,
      activeBorder: 'ring-2 ring-[#059669] bg-[#ECFDF5]',
      badgeStyle: 'bg-[#D1FAE5] text-[#047857]',
    },
    {
      id: 'pdf',
      outcome: t.cardPdfOutcome || 'Make a PDF smaller',
      example: t.cardPdfExample || 'Get under an upload limit',
      title: t.cardPdfTitle,
      badge: t.cardPdfBadge,
      IconComp: PdfCandyIcon,
      activeBorder: 'ring-2 ring-[#E11D48] bg-[#FFF1F2]',
      badgeStyle: 'bg-[#FFE4E6] text-[#BE123C]',
    },
  ];

  const pickFrom = (e) => {
    // Copy before clearing: clearing `value` empties the live FileList on some browsers.
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length) onUploadFiles(picked);
  };

  return (
    <div className="space-y-3">
      {/* Upload hero: gallery, PDF and camera, plus drag & drop */}
      <section
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (isBusy) return;
          if (e.dataTransfer.files?.length) onUploadFiles(e.dataTransfer.files);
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
                if (pdfInputRef.current) { pdfInputRef.current.value = ''; pdfInputRef.current.click(); }
              }}
              className="min-h-[56px] px-1.5 py-1.5 rounded-2xl bg-white/20 hover:bg-white/30 border border-white/30 disabled:opacity-60 text-white font-extrabold text-[13px] leading-tight inline-flex flex-col items-center justify-center gap-0.5 cursor-pointer active:scale-[0.98] transition-all">
              <FileText className="w-4 h-4 shrink-0" /><span className="text-center break-words">{t.quickPdfBtn || 'PDF / Files'}</span>
            </button>
          </div>
          <p className="mt-3 text-xs text-white/85">{t.quickPasteHint}</p>
        </div>
      </section>

      {/* Customer files */}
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
                  className={`relative shrink-0 w-[84px] transition-opacity ${
                    onToggleSelectFile ? 'cursor-pointer' : ''
                  } ${isSelected ? '' : 'opacity-55'}`}
                >
                  <div
                    className={`relative h-[84px] rounded-2xl overflow-hidden bg-[#F1F5F9] ${
                      isSelected ? 'ring-2 ring-[#2F5BFF]' : 'ring-1 ring-[#CBD5E1]'
                    }`}
                  >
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
                    onClick={(e) => {
                      e.stopPropagation();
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
                      onClick={(e) => {
                        e.stopPropagation();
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

      {/* First launch: one tap to pick how the app is used. Never blocks the screen; "Both" keeps everything. */}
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

      {/* Tools: every tool stays reachable. The mode only decides order and what sits under "More tools". */}
      {(() => {
        const byId = Object.fromEntries(actions.map((a) => [a.id, a]));
        const { primary, more } = orderForMode(mode);
        const moreHasActive = more.includes(activeTool);
        const visibleIds = showMore || moreHasActive ? [...primary, ...more] : primary;
        return (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {visibleIds.map((id, idx) => {
                const act = byId[id];
                // Odd number of cards: let the last one span the row on phones instead of sitting alone.
                const lonelyLast = visibleIds.length % 2 === 1 && idx === visibleIds.length - 1;
                const IconComp = act.IconComp;
                const isActive = activeTool === act.id;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onSelectAction(act.id)}
                    className={`${lonelyLast ? 'col-span-2 sm:col-span-1' : ''} min-w-0 min-h-[112px] rounded-3xl border border-black/[0.06] px-3 py-3 text-left transition-all cursor-pointer flex flex-col items-start justify-start gap-1.5 active:scale-[0.97] ${
                      isActive
                        ? act.activeBorder + ' shadow-md'
                        : 'bg-white hover:bg-white shadow-[0_4px_14px_-8px_rgba(15,23,42,0.18)]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <IconComp className="w-10 h-10 shrink-0 drop-shadow-2xs" />
                      <span className={`inline-block max-w-[60%] truncate px-1.5 py-0.5 rounded-full text-[11px] font-bold ${act.badgeStyle}`}>
                        {act.badge}
                      </span>
                    </div>
                    <div className="text-[14px] font-extrabold text-[#0B1220] leading-tight break-words">
                      {act.outcome}
                    </div>
                    <div className="text-[12px] text-[#475569] leading-snug break-words">
                      {act.example}
                    </div>
                    <div className="mt-auto text-[11px] font-bold text-[#64748B] break-words">
                      {act.title}
                    </div>
                  </button>
                );
              })}
            </div>
            {more.length > 0 && !moreHasActive && (
              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="w-full min-h-[44px] rounded-2xl bg-white border border-black/[0.06] text-xs font-extrabold text-[#2F5BFF] cursor-pointer"
              >
                {showMore ? (t.modeFewerTools || 'Show fewer') : `${t.modeMoreTools || 'More tools'} (${more.length})`}
              </button>
            )}
            {mode && onChangeMode && (
              <button
                type="button"
                onClick={() => { setShowMore(false); onChangeMode(''); }}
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