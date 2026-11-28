import React, { useState } from 'react';
import { Copy, Check, Zap, RotateCcw, RefreshCw } from 'lucide-react';
import { AadhaarCandyIcon } from './AppIcons';

export default function AadhaarTool({
  t,
  isExtension,
  aadhaarState,
  setAadhaarState,
  customerFiles,
  onRunAadhaar,
  onFill,
  onUndo,
  isBusy,
}) {
  const [copiedKey, setCopiedKey] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);

  const { data, coRole, fillStatus, canUndo } = aadhaarState;

  const updateField = (key, value) => {
    setAadhaarState((prev) => ({
      ...prev,
      data: { ...(prev.data || {}), [key]: value },
    }));
  };

  const handleCopy = (key, val) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1500);
  };

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      <div className="bg-gradient-to-r from-[#E0F2FE]/80 to-[#EFF6FF] border-b border-[#BAE6FD]/60 px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <AadhaarCandyIcon className="w-10 h-10 shrink-0 drop-shadow-xs" />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight truncate">
              {t.aadhaarTitle}
            </h2>
            <p className="text-[11px] font-medium text-[#0369A1] mt-0.5 leading-snug">{t.aadhaarSub}</p>
          </div>
        </div>

        {customerFiles.length > 0 && (
          <button
            type="button"
            disabled={isBusy}
            onClick={onRunAadhaar}
            className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#7DD3FC] text-[#0284C7] text-xs font-bold cursor-pointer hover:bg-[#F0F9FF]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Re-Scan</span>
          </button>
        )}
      </div>

      <div className="p-3.5 sm:p-4 space-y-3">
        {!data && (
          <div className="py-5 text-center text-xs font-semibold text-[#64748B]">
            Upload or drop an Aadhaar QR, PDF, Photo, or Xerox above to extract & fill fields.
          </div>
        )}

        {data && (
          <>
            {/* Top Fill + Undo Bar */}
            <div className="space-y-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onFill(replaceExisting)}
                  className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] hover:from-[#059669] hover:to-[#047857] text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all shadow-[0_6px_16px_-4px_rgba(16,185,129,0.4)]"
                >
                  <Zap className="w-4 h-4 fill-white" />
                  <span>{t.fillActiveTab}</span>
                </button>

                {canUndo && (
                  <button
                    type="button"
                    onClick={onUndo}
                    className="px-3.5 py-3 rounded-2xl bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t.undoFill}</span>
                  </button>
                )}
              </div>

              {isExtension && (
                <label className="flex items-center gap-2 text-[11px] font-semibold text-[#475569] cursor-pointer select-none px-1">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(e) => setReplaceExisting(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#0284C7] rounded"
                  />
                  <span>{t.replaceToggle}</span>
                </label>
              )}

              {fillStatus && (
                <div className="text-xs text-center font-extrabold text-[#059669] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl py-1.5 px-3">
                  {fillStatus}
                </div>
              )}
              {!isExtension && (
                <p className="text-[11px] text-center text-[#64748B] font-medium">{t.fillNoExt}</p>
              )}
            </div>

            {/* Extracted Status Badge */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#059669]">
                {t.step3Review}
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#ECFDF5] text-[#047857]">
                {data.format}
              </span>
            </div>

            {/* ✓ / ✕ Explicit Reviewed Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <StatusEditableField
                label="Full Name"
                value={data.name}
                onChange={(v) => updateField('name', v)}
                onCopy={() => handleCopy('name', data.name)}
                copied={copiedKey === 'name'}
                t={t}
              />
              <StatusEditableField
                label="Date of Birth"
                value={data.dob}
                onChange={(v) => updateField('dob', v)}
                onCopy={() => handleCopy('dob', data.dob)}
                copied={copiedKey === 'dob'}
                t={t}
              />
              <StatusEditableField
                label="Gender"
                value={data.gender}
                onChange={(v) => updateField('gender', v)}
                onCopy={() => handleCopy('gender', data.gender)}
                copied={copiedKey === 'gender'}
                t={t}
              />
              <StatusEditableField
                label="Pincode"
                value={data.pincode}
                onChange={(v) => updateField('pincode', v)}
                onCopy={() => handleCopy('pincode', data.pincode)}
                copied={copiedKey === 'pincode'}
                t={t}
              />
            </div>

            {/* Explicit C/O Guardrail */}
            <div
              className={`p-3 rounded-2xl border space-y-2 ${
                data.careOf
                  ? 'bg-[#F0F9FF] border-[#BAE6FD]'
                  : 'bg-[#FFF1F2] border-[#FECDD3]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#0F172A]">
                  {data.careOf ? '✓' : '✕'} {t.aadhaarCoPrompt}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={data.careOf || ''}
                  onChange={(e) => updateField('careOf', e.target.value)}
                  placeholder={t.missingPrompt}
                  className="flex-1 px-3 py-1.5 text-sm font-bold bg-white border border-[#94A3B8] rounded-xl text-[#0F172A]"
                />
                {data.careOf && (
                  <button
                    type="button"
                    onClick={() => handleCopy('careOf', data.careOf)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-[#CBD5E1] text-xs font-bold cursor-pointer"
                  >
                    {copiedKey === 'careOf' ? t.copied : t.copy}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAadhaarState((p) => ({ ...p, coRole: 'father' }))}
                  className={`py-1.5 px-3 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                    coRole === 'father'
                      ? 'bg-[#0284C7] text-white'
                      : 'bg-white text-[#1E293B] border border-[#CBD5E1]'
                  }`}
                >
                  {t.useAsFather}
                </button>
                <button
                  type="button"
                  onClick={() => setAadhaarState((p) => ({ ...p, coRole: 'husband' }))}
                  className={`py-1.5 px-3 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                    coRole === 'husband'
                      ? 'bg-[#0284C7] text-white'
                      : 'bg-white text-[#1E293B] border border-[#CBD5E1]'
                  }`}
                >
                  {t.useAsHusband}
                </button>
              </div>
            </div>

            <StatusEditableField
              label="Full Address"
              value={data.fullAddress}
              onChange={(v) => updateField('fullAddress', v)}
              onCopy={() => handleCopy('address', data.fullAddress)}
              copied={copiedKey === 'address'}
              t={t}
            />

            <div className="grid grid-cols-2 gap-2">
              <StatusEditableField
                label="District"
                value={data.district}
                onChange={(v) => updateField('district', v)}
                onCopy={() => handleCopy('dist', data.district)}
                copied={copiedKey === 'dist'}
                t={t}
              />
              <StatusEditableField
                label="State"
                value={data.state}
                onChange={(v) => updateField('state', v)}
                onCopy={() => handleCopy('state', data.state)}
                copied={copiedKey === 'state'}
                t={t}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function StatusEditableField({ label, value, onChange, onCopy, copied, t }) {
  const hasVal = Boolean((value || '').trim());
  return (
    <div
      className={`flex items-center justify-between gap-2 py-2 px-3 rounded-2xl border ${
        hasVal ? 'bg-[#F8FAFC] border-[#E2E8F0]' : 'bg-[#FFF1F2]/70 border-[#FECDD3]'
      }`}
    >
      <div className="min-w-0 flex-1">
        <label className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide">
          <span className={hasVal ? 'text-[#059669]' : 'text-[#DC2626]'}>{hasVal ? '✓' : '✕'}</span>
          <span className="text-[#475569]">{label}</span>
        </label>
        <input
          type="text"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t.missingPrompt}
          className="w-full bg-transparent text-xs sm:text-sm font-bold text-[#0F172A] placeholder:text-[#DC2626]/70 placeholder:font-medium focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#38BDF8] rounded px-1 -ml-1 mt-0.5"
        />
      </div>
      {hasVal && (
        <button
          type="button"
          onClick={onCopy}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD5E1] hover:border-[#0284C7] text-xs font-bold text-[#1E293B] cursor-pointer active:scale-95 transition-all"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#10B981]" />
              <span className="text-[#059669]">{t.copied}</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-[#64748B]" />
              <span>{t.copy}</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
