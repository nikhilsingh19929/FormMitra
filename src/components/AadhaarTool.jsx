import React, { useState } from 'react';
import { Copy, Check, Zap, RotateCcw, RefreshCw, Scissors, ExternalLink, Target, MessageSquare } from 'lucide-react';
import { confirmDisplayedFields } from '../utils/documentReader';
import { splitPersonNameParts } from '../utils/aadhaarOcr';
import { HOUSEHOLD_ROLES, PORTAL_WORKFLOWS, buildMissingDocsWhatsAppReply } from '../core/customerPacket';
import { AadhaarCandyIcon } from './AppIcons';

export default function AadhaarTool({
  t,
  lang = 'en',
  formFields,
  activePageMeta = null,
  isExtension,
  aadhaarState,
  setAadhaarState,
  customerFiles,
  perEntryDocs = [],
  roleAssignments = {},
  onAssignEntryRole,
  whatsAppText = '',
  onWhatsAppTextChange,
  preparedAttachments = {},
  onTeachField,
  onRunAadhaar,
  onAdjustCrop,
  onSwitchDocType,
  onFill,
  onUndo,
  isBusy,
}) {
  const [copiedKey, setCopiedKey] = useState('');
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedReply, setCopiedReply] = useState(false);
  const [teachPendingLabel, setTeachPendingLabel] = useState('');
  const [teachBusy, setTeachBusy] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [forceShowCrop, setForceShowCrop] = useState(false);
  const [showAllPortals, setShowAllPortals] = useState(false);

  const { data, coRole, fillStatus, canUndo } = aadhaarState;
  const docType = data?.docType || 'aadhaar';

  const headerTitle =
    docType === 'unknown'
      ? t.unknownDocTitle
      : docType === 'pan'
        ? t.panTitle
        : docType === 'passport'
          ? t.passportTitle
          : t.aadhaarTitle;
  const headerSub =
    docType === 'unknown'
      ? t.unknownDocSub
      : docType === 'pan'
        ? t.panSub
        : docType === 'passport'
          ? t.passportSub
          : t.aadhaarSub;

  const updateField = (key, value) => {
    setAadhaarState((prev) => {
      const curData = prev.data || {};
      const nextStatus = { ...(curData.fieldStatus || {}) };
      nextStatus[key] = value.trim() ? 'verified' : 'missing';
      return {
        ...prev,
        data: { ...curData, [key]: value, fieldStatus: nextStatus },
      };
    });
  };

  const getFieldStatus = (key, val) => {
    const hasVal = Boolean((val || '').trim());
    if (!hasVal) return 'missing';
    return data?.fieldStatus?.[key] || 'verified';
  };

  const renderField = (key, label, value, upper = false) => {
    const required = formFields?.some(field => field.key === key && field.required);
    if (!(value || '').trim() && !required && (formFields !== null && formFields !== undefined || ['careOf', 'fatherName', 'motherName', 'pincode', 'fullAddress', 'district', 'state'].includes(key))) return null;
    return <StatusEditableField key={key} label={label} value={value} status={getFieldStatus(key, value)}
      onChange={v => updateField(key, upper ? v.toUpperCase() : v)} onCopy={() => handleCopy(key, value)} copied={copiedKey === key} t={t} />;
  };

  const hasUncertain = Boolean(
    data && Object.values(data.fieldStatus || {}).some((s) => s === 'check')
  );

  const handleCopy = (key, val) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1500);
  };

  const handleCopyAll = () => {
    if (!data || data.identityConflict) return;
    const rows =
      docType === 'pan'
        ? [
            data.name && `${t.fieldHolderName}: ${data.name}`,
            data.fatherName && `${t.fieldFatherName}: ${data.fatherName}`,
            data.dob && `${t.fieldDob}: ${data.dob}`,
            data.panNumber && `${t.fieldPanNumber}: ${data.panNumber}`,
          ]
        : docType === 'passport'
          ? [
              data.passportNumber && `${t.fieldPassportNumber}: ${data.passportNumber}`,
              data.name && `${t.fieldFullName}: ${data.name}`,
              data.dob && `${t.fieldDob}: ${data.dob}`,
              data.gender && `${t.fieldGender}: ${data.gender}`,
              data.passportExpiry && `${t.fieldPassportExpiry}: ${data.passportExpiry}`,
              data.fatherName && `${t.fieldFatherName}: ${data.fatherName}`,
              data.fullAddress && `${t.fieldFullAddress}: ${data.fullAddress}`,
            ]
          : [
              data.name && `${t.fieldFullName}: ${data.name}`,
              data.dob && `${t.fieldDob}: ${data.dob}`,
              data.gender && `${t.fieldGender}: ${data.gender}`,
              data.careOf && `${coRole === 'husband' ? t.useAsHusband : coRole === 'father' ? t.useAsFather : 'C/O'}: ${data.careOf}`,
              data.fullAddress && `${t.fieldFullAddress}: ${data.fullAddress}`,
              data.district && `${t.fieldDistrict}: ${data.district}`,
              data.state && `${t.fieldState}: ${data.state}`,
              data.pincode && `${t.fieldPincode}: ${data.pincode}`,
            ];
    const summary = rows.filter(Boolean).join('\n');
    if (!summary) return;
    navigator.clipboard.writeText(summary);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1800);
  };

  return (
    <div className="bg-white/95 backdrop-blur-md rounded-3xl border border-black/[0.06] shadow-[0_12px_32px_-10px_rgba(15,23,42,0.10)] overflow-hidden">
      <div className="bg-gradient-to-r from-[#E0F2FE]/80 to-[#EFF6FF] border-b border-[#BAE6FD]/60 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <AadhaarCandyIcon className="w-10 h-10 shrink-0 drop-shadow-xs" />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-tight">
              {headerTitle}
            </h2>
            <p className="text-[11px] font-medium text-[#0369A1] mt-0.5 leading-snug">{headerSub}</p>
          </div>
        </div>

        {customerFiles.length > 0 && (
          <details className="shrink-0 text-xs"><summary className="cursor-pointer font-bold text-sky-700">{t.adjustDocument}</summary><div className="flex items-center gap-1.5 mt-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={onAdjustCrop}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white border border-[#7DD3FC] text-[#0369A1] text-xs font-bold cursor-pointer hover:bg-[#F0F9FF]"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>{t.cropBtn}</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={onRunAadhaar}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white border border-[#7DD3FC] text-[#0284C7] text-xs font-bold cursor-pointer hover:bg-[#F0F9FF]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.rescan}</span>
            </button>
          </div></details>
        )}
      </div>

      <div className="p-3.5 sm:p-4 space-y-3">
        {!data && (
          <div className="py-5 text-center text-xs font-semibold text-[#64748B]">
            {t.aadhaarEmptyHint}
          </div>
        )}

        {data && (
          <>
            {data.readerNotice && <p role="status" className="rounded-xl bg-amber-50 p-2 text-xs text-amber-900">{t.aiFallbackLabel} {data.readerNotice}</p>}
            {data.readerIssues?.length > 0 && <p role="status" className="text-xs text-amber-900">{data.readerIssues.join(' ')}</p>}
            {data.identityConflict && (
              <div role="alert" className="rounded-2xl bg-[#FFF1F2] border-2 border-[#FDA4AF] p-3 text-xs text-[#9F1239] space-y-1">
                <div className="font-extrabold">{t.conflictAlertTitle}</div>
                {data.conflictReasons?.length > 0 && (
                  <div className="font-bold">{data.conflictReasons.join(' · ')}</div>
                )}
                <div className="text-[11px] font-medium">{t.conflictAlertSub}</div>
              </div>
            )}

            {/* Household Role Assignment when multiple people/entries appear in customer packet */}
            {perEntryDocs.length >= 2 && (
              <div className="p-2.5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5 text-xs">
                <div className="font-extrabold text-[#334155] text-[11px]">{t.householdRoleLabel}</div>
                <div className="space-y-1">
                  {perEntryDocs.map((entry) => {
                    const roleVal = roleAssignments[entry.entryId] || 'applicant';
                    return (
                      <div key={entry.entryId} className="flex items-center justify-between gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-[#E2E8F0]">
                        <span className="truncate font-semibold text-[#0F172A] text-[11px]">
                          {entry.entryName}{entry.name ? ` · ${entry.name}` : ''}
                        </span>
                        <select
                          value={roleVal}
                          onChange={(e) => onAssignEntryRole?.(entry.entryId, e.target.value)}
                          className="text-[11px] font-bold bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg px-2 py-0.5 text-[#0F172A] cursor-pointer"
                        >
                          {HOUSEHOLD_ROLES.map((r) => (
                            <option key={r.id} value={r.id}>{lang === 'hi' ? r.hi : r.en}</option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {/* Document Type Selector Banner (Prominent when Unknown, compact pill bar otherwise) */}
            {docType === 'unknown' ? (
              <div className="p-3.5 bg-[#FFFBEB] border-2 border-[#F59E0B] rounded-2xl space-y-2.5">
                <p className="text-xs sm:text-sm font-extrabold text-[#92400E]">
                  {t.unknownDocPrompt}
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'pan', label: t.typePanBtn },
                    { id: 'aadhaar', label: t.typeAadhaarBtn },
                    { id: 'passport', label: t.typePassportBtn },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSwitchDocType?.(opt.id)}
                      className="py-2.5 px-2 rounded-xl bg-white hover:bg-[#FEF3C7] border border-[#D97706] text-xs font-extrabold text-[#78350F] cursor-pointer active:scale-95 transition-all"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <details><summary className="text-xs font-semibold text-slate-600 cursor-pointer">{t.documentOptions} · {data.format}</summary>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[#64748B]">{t.switchTypeLabel}</span>
                  {[
                    { id: 'pan', label: t.typePanBtn },
                    { id: 'aadhaar', label: t.typeAadhaarBtn },
                    { id: 'passport', label: t.typePassportBtn },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onSwitchDocType?.(opt.id)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer border transition-all ${
                        docType === opt.id
                          ? 'bg-[#0284C7] text-white border-[#0284C7]'
                          : 'bg-[#F8FAFC] text-[#475569] border-[#CBD5E1] hover:border-[#0284C7]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#ECFDF5] text-[#047857]">
                    {data.format}
                  </span>
                  {data.cropPreviewUrl && (
                    <button
                      type="button"
                      onClick={() => setForceShowCrop((v) => !v)}
                      className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] cursor-pointer"
                    >
                      {forceShowCrop ? t.hideCropBtn : t.showCropBtn}
                    </button>
                  )}
                </div>
              </div>
              </details>
            )}

            {/* Low Resolution / Compressed Image Warning */}
            {data.lowQualityWarning && (!data.name || !data.dob) && (
              <div className="p-2.5 bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl space-y-0.5 text-xs">
                <div className="font-extrabold text-[#BE123C]">
                  {t.lowQualityTitle}
                  {data.srcCardWidth > 0 ? ` (${data.srcCardWidth}px)` : ''}
                </div>
                <p className="text-[11px] font-medium text-[#9F1239] leading-snug">
                  {t.lowQualitySub}
                </p>
              </div>
            )}

            {/* Cropped Card Preview when uncertain/unknown/lowQuality OR manually toggled */}
            {data.cropPreviewUrl && (docType === 'unknown' || forceShowCrop) && (
              <div className="p-2.5 bg-[#F8FAFC] border border-[#CBD5E1] rounded-2xl space-y-1.5">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#475569]">
                  {t.cropPreviewLabel}
                </div>
                <img
                  src={data.cropPreviewUrl}
                  alt={t.cropPreviewLabel}
                  className="w-full max-h-48 object-contain rounded-xl bg-white border border-[#E2E8F0]"
                />
              </div>
            )}

            {/* PAN CARD SPECIFIC FIELDS (Zero Aadhaar-only clutter!) */}
            {docType === 'pan' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {renderField('name', t.fieldHolderName, data.name)}
                {renderField('fatherName', t.fieldFatherName, data.fatherName)}
                {renderField('motherName', t.fieldMotherName, data.motherName)}
                {renderField('dob', t.fieldDob, data.dob)}
                {renderField('panNumber', t.fieldPanNumber, data.panNumber, true)}
              </div>
            )}

            {/* PASSPORT SPECIFIC FIELDS (MRZ + Optional Back Page) */}
            {docType === 'passport' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {renderField('passportNumber', t.fieldPassportNumber, data.passportNumber, true)}
                  {renderField('name', t.fieldFullName, data.name)}
                  {renderField('dob', t.fieldDob, data.dob)}
                  {renderField('passportExpiry', t.fieldPassportExpiry, data.passportExpiry)}
                  {renderField('gender', t.fieldGender, data.gender)}
                  {renderField('nationality', t.fieldNationality, data.nationality)}
                </div>
                {(data.fatherName || data.motherName || data.fullAddress || data.pincode) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {data.fatherName !== undefined && renderField('fatherName', t.fieldFatherName, data.fatherName)}
                    {data.motherName !== undefined && renderField('motherName', t.fieldMotherName, data.motherName)}
                    {data.pincode && renderField('pincode', t.fieldPincode, data.pincode)}
                    {data.fullAddress && renderField('fullAddress', t.fieldFullAddress, data.fullAddress)}
                  </div>
                )}
              </div>
            )}

            {/* AADHAAR SPECIFIC FIELDS */}
            {docType === 'aadhaar' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderField('name', t.fieldFullName, data.name)}
                  {renderField('dob', t.fieldDob, data.dob)}
                  {renderField('gender', t.fieldGender, data.gender)}
                  {renderField('pincode', t.fieldPincode, data.pincode)}
                </div>
                {formFields?.some((f) => f.subKey === 'givenName' || f.subKey === 'middleName' || f.subKey === 'surname') && data.name && (() => {
                  const suggested = splitPersonNameParts(data.name);
                  return (
                    <div className="grid grid-cols-3 gap-2">
                      <StatusEditableField label={t.fieldGivenName} value={data.givenName ?? suggested.givenName} status={data.fieldStatus?.givenName || 'check'} onChange={(v) => updateField('givenName', v)} onCopy={() => handleCopy('givenName', data.givenName ?? suggested.givenName)} copied={copiedKey === 'givenName'} t={t} />
                      <StatusEditableField label={t.fieldMiddleName} value={data.middleName ?? suggested.middleName} status={data.fieldStatus?.middleName || 'check'} onChange={(v) => updateField('middleName', v)} onCopy={() => handleCopy('middleName', data.middleName ?? suggested.middleName)} copied={copiedKey === 'middleName'} t={t} />
                      <StatusEditableField label={t.fieldSurname} value={data.surname ?? suggested.surname} status={data.fieldStatus?.surname || 'check'} onChange={(v) => updateField('surname', v)} onCopy={() => handleCopy('surname', data.surname ?? suggested.surname)} copied={copiedKey === 'surname'} t={t} />
                    </div>
                  );
                })()}

                {renderField('fatherName', t.fieldFatherName, data.fatherName)}
                {renderField('motherName', t.fieldMotherName, data.motherName)}
                {data.careOf && (
                <div
                  className={`p-3 rounded-2xl border space-y-2 ${
                    getFieldStatus('careOf', data.careOf) === 'verified'
                      ? 'bg-[#F0F9FF] border-[#BAE6FD]'
                      : getFieldStatus('careOf', data.careOf) === 'check'
                        ? 'bg-[#FFFBEB] border-[#FCD34D]'
                        : 'bg-[#FFF1F2] border-[#FECDD3]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#0F172A]">
                      {getFieldStatus('careOf', data.careOf) === 'verified'
                        ? '✓'
                        : getFieldStatus('careOf', data.careOf) === 'check'
                          ? '?'
                          : '✕'}{' '}
                      {t.aadhaarCoPrompt}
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

                )}

                {renderField('fullAddress', t.fieldFullAddress, data.fullAddress)}

                <div className="grid grid-cols-2 gap-2">
                  {renderField('district', t.fieldDistrict, data.district)}
                  {renderField('state', t.fieldState, data.state)}
                </div>

                {/* Extra Customer Packet Details (from WhatsApp message or portal demand) */}
                {(data.mobile || data.email || data.category || data.qualification || data.income ||
                  formFields?.some((f) => ['mobile', 'email', 'category', 'qualification', 'income'].includes(f.key))) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {renderField('mobile', t.fieldMobile, data.mobile)}
                    {renderField('email', t.fieldEmail, data.email)}
                    {renderField('category', t.fieldCategory, data.category)}
                    {renderField('qualification', t.fieldQualification, data.qualification)}
                    {renderField('income', t.fieldIncome, data.income)}
                  </div>
                )}
              </>
            )}

            {/* Collapsible WhatsApp Customer Message Note */}
            {onWhatsAppTextChange && (
              <details className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs">
                <summary className="cursor-pointer font-bold text-[#334155] flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-[#059669]" />
                  <span>{t.whatsappTextLabel}</span>
                </summary>
                <textarea
                  rows={2}
                  value={whatsAppText}
                  onChange={(e) => onWhatsAppTextChange(e.target.value)}
                  placeholder={t.whatsappTextPlaceholder}
                  className="mt-2 w-full p-2 text-xs bg-white border border-[#CBD5E1] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#38BDF8]"
                />
              </details>
            )}

            {/* Page-Driven Active Portal & Prepared Attachment Summary */}
            {isExtension && activePageMeta?.workflow && (
              <div className="p-2.5 rounded-2xl bg-[#F0F9FF] border border-[#BAE6FD] space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-[#0369A1]">
                    {t.activePortalLabel} {activePageMeta.workflow.label}
                  </span>
                  {onTeachField && (
                    <button
                      type="button"
                      disabled={teachBusy}
                      onClick={async () => {
                        setTeachBusy(true);
                        const label = await onTeachField('pick');
                        setTeachBusy(false);
                        if (label) setTeachPendingLabel(label);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#7DD3FC] text-[#0369A1] text-[10px] font-bold cursor-pointer hover:bg-[#E0F2FE]"
                    >
                      <Target className="w-3 h-3" />
                      <span>{teachBusy ? t.teachPickingMsg : t.teachFieldBtn}</span>
                    </button>
                  )}
                </div>

                {teachPendingLabel && (
                  <div className="flex flex-wrap items-center gap-1.5 bg-white p-2 rounded-xl border border-[#7DD3FC]">
                    <span className="text-[11px] font-bold text-[#0F172A] truncate max-w-[160px]">
                      &ldquo;{teachPendingLabel}&rdquo; → {t.teachPickKeyPrompt}
                    </span>
                    {['name', 'fatherName', 'motherName', 'dob', 'gender', 'mobile', 'email', 'category', 'qualification', 'income', 'fullAddress', 'district', 'state', 'pincode', 'panNumber', 'aadhaarNumber'].map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          onTeachField?.('save', teachPendingLabel, k);
                          setTeachPendingLabel('');
                        }}
                        className="px-2 py-0.5 rounded-lg bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0369A1] text-[10px] font-bold cursor-pointer"
                      >
                        {k}
                      </button>
                    ))}
                    <button type="button" onClick={() => setTeachPendingLabel('')} className="text-[10px] text-[#64748B] font-bold px-1 cursor-pointer">✕</button>
                  </div>
                )}

                {activePageMeta.attachmentsNeeded?.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-[#334155]">{t.attachmentsNeededLabel}</span>
                    {activePageMeta.attachmentsNeeded.map((hint, idx) => {
                      const ready = Boolean(preparedAttachments?.[hint]);
                      const labelText = hint === 'signature' ? t.attachSignature : hint === 'photo' ? t.attachPhoto : t.attachPdf;
                      return (
                        <span
                          key={`${hint}-${idx}`}
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            ready ? 'bg-[#D1FAE5] text-[#047857]' : 'bg-[#FEF3C7] text-[#92400E]'
                          }`}
                        >
                          {ready ? '✓' : '!'} {labelText} ({ready ? t.readyTag : t.missingTag})
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
                {/* Top All-in-One Confirm + Fill + Copy All + Undo Bar */}
            {docType !== 'unknown' && (
              <div className="space-y-2">
                <p className="text-xs text-slate-600">{t.singleReviewHint}</p>
                <div className="flex flex-wrap gap-2">
                  {isExtension ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (data.identityConflict) return;
                        const portalWantsSplit = formFields?.some((f) => f.subKey === 'givenName' || f.subKey === 'middleName' || f.subKey === 'surname');
                        const suggested = portalWantsSplit && data.name ? splitPersonNameParts(data.name) : null;
                        const withSplit = suggested
                          ? {
                              ...data,
                              givenName: data.givenName ?? suggested.givenName,
                              middleName: data.middleName ?? suggested.middleName,
                              surname: data.surname ?? suggested.surname,
                            }
                          : data;
                        const reviewed = confirmDisplayedFields(withSplit);
                        setAadhaarState(prev => ({ ...prev, data: reviewed }));
                        onFill(replaceExisting, reviewed);
                      }}
                      disabled={isBusy || Boolean(data.identityConflict)}
                      className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] hover:from-[#059669] hover:to-[#047857] disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all shadow-[0_6px_16px_-4px_rgba(16,185,129,0.4)]"
                    >
                      <Zap className="w-4 h-4 fill-white" />
                      <span>{t.confirmAndFill}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (data.identityConflict) return;
                        setAadhaarState(prev => ({ ...prev, data: confirmDisplayedFields(data) }));
                        handleCopyAll();
                      }}
                      disabled={isBusy || Boolean(data.identityConflict)}
                      className="flex-1 py-3 px-4 rounded-2xl bg-gradient-to-r from-[#10B981] to-[#059669] hover:from-[#059669] hover:to-[#047857] disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all shadow-[0_6px_16px_-4px_rgba(16,185,129,0.4)]"
                    >
                      {copiedAll ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedAll ? t.copiedAllBtn : t.copyAllBtn}</span>
                    </button>
                  )}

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

                {/* 1-Click Missing-Document WhatsApp Reply Helper */}
                <button
                  type="button"
                  onClick={() => {
                    const missing = ['name', 'dob', 'gender', 'fullAddress', 'pincode']
                      .filter((k) => !data?.[k])
                      .map((k) => ({ name: t.fieldFullName, dob: t.fieldDob, gender: t.fieldGender, fullAddress: t.fieldFullAddress, pincode: t.fieldPincode }[k]));
                    const reply = buildMissingDocsWhatsAppReply({
                      portalTitle: activePageMeta?.workflow?.label || '',
                      missingLabels: missing,
                      facts: data,
                      lang,
                    });
                    navigator.clipboard?.writeText(reply);
                    setCopiedReply(true);
                    setTimeout(() => setCopiedReply(false), 1800);
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E2E8F0] text-[#334155] text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedReply ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <MessageSquare className="w-3.5 h-3.5 text-[#059669]" />}
                  <span>{copiedReply ? t.copiedWhatsAppSlip : t.copyWhatsAppSlip}</span>
                </button>
              </div>
            )}

            {/* Quick-Open Top CSC Portals (Always Includes Ayushman, PAN, Voter, Passport, SSC, Parivahan) */}
            <div className="pt-2 border-t border-black/[0.05] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-extrabold uppercase tracking-wide text-[#64748B]">{t.openPortalHeading}</span>
                <button
                  type="button"
                  onClick={() => setShowAllPortals((v) => !v)}
                  className="text-[#0284C7] font-bold cursor-pointer"
                >
                  {showAllPortals ? '▲' : '▼'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(showAllPortals ? PORTAL_WORKFLOWS : PORTAL_WORKFLOWS.slice(0, 6)).map((p) => (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-[#E2E8F0] text-[11px] font-bold text-[#1E293B]"
                  >
                    <span>{p.label}</span>
                    <ExternalLink className="w-3 h-3 text-[#64748B]" />
                  </a>
                ))}
              </div>
            </div>

          </>
        )}
      </div>
    </div>
  );
}

function StatusEditableField({ label, value, status, onChange, onCopy, copied, t }) {
  const effectiveStatus = status || (Boolean((value || '').trim()) ? 'verified' : 'missing');
  const cardStyle =
    effectiveStatus === 'verified'
      ? 'bg-[#F8FAFC] border-[#E2E8F0]'
      : effectiveStatus === 'check'
        ? 'bg-[#FFFBEB] border-[#FCD34D]'
        : 'bg-[#FFF1F2]/70 border-[#FECDD3]';
  const badgeIcon = effectiveStatus === 'verified' ? '✓' : effectiveStatus === 'check' ? '?' : '✕';
  const badgeColor =
    effectiveStatus === 'verified'
      ? 'text-[#059669]'
      : effectiveStatus === 'check'
        ? 'text-[#D97706]'
        : 'text-[#DC2626]';

  return (
    <div className={`py-2 px-3 rounded-2xl border ${cardStyle}`}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <label className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wide">
          <span className={badgeColor}>{badgeIcon}</span>
          <span className="text-[#475569]">{label}</span>
          {effectiveStatus === 'check' && (
            <span className="ml-1 px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[9px] font-extrabold shrink-0">
              {t.checkThisBadge}
            </span>
          )}
        </label>
        {Boolean((value || '').trim()) && (
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-[#CBD5E1] hover:border-[#0284C7] text-[11px] font-bold text-[#1E293B] cursor-pointer active:scale-95 transition-all"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-[#10B981]" />
                <span className="text-[#059669]">{t.copied}</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-[#64748B]" />
                <span>{t.copy}</span>

          </>
            )}
          </button>
        )}
      </div>
      <input
        type="text"
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t.missingPrompt}
        className="w-full bg-transparent text-xs sm:text-sm font-bold text-[#0F172A] placeholder:text-[#DC2626]/70 placeholder:font-medium focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#38BDF8] rounded px-1 -ml-1 mt-1"
      />
    </div>
  );
}
