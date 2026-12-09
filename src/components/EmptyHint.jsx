import React from 'react';
import { ArrowDown } from 'lucide-react';

const HINT_KEYS = {
  aadhaar: ['hintAadhaarAdd', 'hintAadhaarGet'],
  photo: ['hintPhotoAdd', 'hintPhotoGet'],
  pvc: ['hintPvcAdd', 'hintPvcGet'],
  pdf: ['hintPdfAdd', 'hintPdfGet'],
  note_excel: ['hintNoteExcelAdd', 'hintNoteExcelGet'],
};

/**
 * Shown above a tool before any file is added: what to add, and what you get.
 * One shared component; the copy per tool lives in strings.js (hint<Tool>Add / hint<Tool>Get).
 */
export default function EmptyHint({ t, toolId }) {
  const keys = HINT_KEYS[toolId];
  if (!keys) return null;
  const add = t[keys[0]];
  const get = t[keys[1]];
  if (!add || !get) return null;
  return (
    <div className="rounded-2xl bg-white border border-black/[0.06] px-3 py-3 shadow-[0_4px_14px_-8px_rgba(15,23,42,0.18)]">
      <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#64748B]">{t.hintAddLabel || 'Add'}</div>
      <div className="mt-0.5 text-sm font-bold text-[#0B1220] leading-snug break-words">{add}</div>
      <div className="my-1.5 flex items-center gap-1.5 text-[#2F5BFF]">
        <ArrowDown className="w-4 h-4 shrink-0" aria-hidden="true" />
      </div>
      <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#64748B]">{t.hintGetLabel || 'You get'}</div>
      <div className="mt-0.5 text-sm font-bold text-[#047857] leading-snug break-words">{get}</div>
    </div>
  );
}