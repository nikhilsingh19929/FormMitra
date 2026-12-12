import React, { useEffect, useRef, useState } from 'react';
import { Download, Share2, Plus, Trash2, Eye, Settings2, RotateCcw, AlertTriangle, Pencil } from 'lucide-react';
import { LABELS, devanagariToLatin } from '../utils/noteMeta.js';
import { businessCopy } from '../core/businessCopy.js';
import { BUSINESS_TYPES, INVOCATIONS, businessTypeById, applyBusinessType, docFormatLabel, docFormatOptions, pick } from '../core/businessTypes.js';
import PickerSheet from './PickerSheet.jsx';
import { businessId, businessNumber, createBusinessDraft, checkBusinessDraft, upsertBusinessDraft,
  saveBusinessDocument, convertBusinessQuotation, recordBusinessPayment, voidBusinessPayment, findBusinessDocument,
  getBusinessPayments, businessDocumentSummary, businessDocumentPayload, businessDraftPayload, businessDraftFromDocument, deleteBusinessDocument, deleteBusinessDraft,
  businessPurchasePayload, purchaseSupplier, purchaseLabel,
  purchaseSnapshot, savedPurchasePayload } from '../core/businessDocuments.js';
import { recordPurchaseBill, addProjectExpense, addProjectAdvance, convertQuotationToProject, deletePurchaseBill } from '../core/bizmitraStore.js';
import { createProjectWithoutQuotation, linkDocumentToProject, blankPurchaseDraft, purchaseDraftFromBill,
  hasBillExpense, linkLoggedExpensesToBill } from '../core/projectLinks.js';
import { saveAttachments } from '../core/attachments.js';
import AttachmentLinks from './AttachmentLinks.jsx';
import { noteSourceFingerprint, noteForBusinessDraft } from '../core/noteDocument.js';

const input = 'w-full min-w-0 px-3 py-2 rounded-xl bg-[#F8FAFC] border border-[#CBD5E1] text-sm font-semibold text-[#0F172A]';
const button = 'min-h-[40px] px-3 py-2 rounded-xl border border-[#CBD5E1] bg-white text-xs font-bold text-[#334155] cursor-pointer disabled:opacity-40';
const primary = 'min-h-[44px] px-4 py-2.5 rounded-xl bg-[#007AFF] text-white text-sm font-bold cursor-pointer disabled:opacity-40';
// kind stays 'quotation' | 'invoice' (validated on load and sync); a purchase is a separate flag.
const purchaseFields = row => row?.purchase
  ? { purchase: true, supplierName: row.supplierName, billNo: row.billNo, paidNow: row.paidNow, paidMode: row.paidMode,
    ...(row.editsBillId ? { editsBillId: row.editsBillId } : {}) }
  : {};
const compactPicker = 'flex min-h-[38px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-left text-sm font-semibold text-[#0F172A]';
const cash = value => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default function BusinessDocumentWorkspace({ state, setState, scan = {}, lang = 'en', t, onFiles }) {
  const c = key => businessCopy(key, lang), L = LABELS[lang] || LABELS.en;
  const [draft, setDraft] = useState(null), [kind, setKind] = useState('quotation'), [docType, setDocType] = useState('');
  const [selected, setSelected] = useState(null), [errors, setErrors] = useState([]);
  const [amount, setAmount] = useState(''), [paymentMode, setPaymentMode] = useState('cash');
  const [working, setWorking] = useState(false);
  const [projectId, setProjectId] = useState(''), [category, setCategory] = useState('material');
  const [newProjectName, setNewProjectName] = useState(''), [newProjectParty, setNewProjectParty] = useState('');
  const [recordedKey, setRecordedKey] = useState('');
  const [preview, setPreview] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [invocationCustom, setInvocationCustom] = useState(false);
  const [confirmMismatchSave, setConfirmMismatchSave] = useState(false);
  const [localOutputLang, setLocalOutputLang] = useState(lang === 'hi' ? 'hi' : 'en');
  const activeOutputLang = scan.outputLang || localOutputLang;
  const setOutputLang = nextLang => {
    setLocalOutputLang(nextLang);
    scan.onOutputLangChange?.(nextLang);
  };
  const sourceRef = useRef('');
  const sourceKeyRef = useRef('');
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const fingerprint = noteSourceFingerprint(scan);
  useEffect(() => {
    if (!fingerprint || fingerprint === sourceRef.current) return;
    const first = sourceKeyRef.current !== scan.sourceDocKey;
    sourceKeyRef.current = scan.sourceDocKey;
    sourceRef.current = fingerprint;
    const saved = first && (state.businessDrafts || []).find(row => !row.deletedAt && row?.payload?.sourceDocKey === scan.sourceDocKey);
    if (first && !saved) {
      const bill = (state.purchaseBills || []).find(row => !row.deletedAt && scan.sourceDocKey && row.sourceDocKey === scan.sourceDocKey);
      if (bill) { setRecordedKey(bill.sourceDocKey); setDraft(null); setSelected(null); setErrors([]); return; }
      const existing = state.invoices.find(row => !row.deletedAt && row.workflow === 'simple' && row.sourceDocKey === scan.sourceDocKey)
        || state.quotations.find(row => !row.deletedAt && row.workflow === 'simple' && row.sourceDocKey === scan.sourceDocKey);
      if (existing) {
        if (!existing.quotationId && !existing.invoiceId && (scan.sourceNote?.revision || 0) > (existing.sourceRevision || 0)) {
          setDraft({ ...createBusinessDraft(scan, state.businessProfile, kind), id: existing.id.replace(/^quote-/, ''), editing: true });
          setSelected(null);
        } else {
          setSelected(existing.quotationId ? {kind:'invoice',id:existing.id} : {quotationId:existing.id});
          setDraft(null);
        }
        setErrors([]); return;
      }
    }
    const prev = draftRef.current;
    const baseDraft = createBusinessDraft(scan, state.businessProfile, saved?.payload?.kind || kind);
    const next = {
      ...baseDraft,
      ...(saved
        ? { id: saved.id, editing: saved.payload.editing, docType: saved.payload.docType || '', ...purchaseFields(saved.payload) }
        : !first && prev?.sourceDocKey === scan.sourceDocKey
          ? { id: prev.id, editing: prev.editing, docType: prev.docType ?? docType, ...purchaseFields(prev) }
          : {}),
    };
    if (saved) {
      setKind(saved.payload.kind);
      setDocType(saved.payload.docType || '');
    } else if (!prev || prev.sourceDocKey !== scan.sourceDocKey) {
      setDocType(next.docType || '');
    }
    setDraft(next);
    setSelected(null); setRecordedKey(''); setErrors([]); setConfirmMismatchSave(false);
  }, [fingerprint]);
  useEffect(() => {
    if (!scan.sourceDocKey && sourceRef.current && !scan.busy) {
      sourceRef.current = ''; sourceKeyRef.current = ''; setDraft(null); setSelected(null); setPreview(''); setRecordedKey(''); setProjectId('');
    }
  }, [scan.sourceDocKey, scan.busy]);
  useEffect(() => {
    if (draft?.rows.length) setState(previous => upsertBusinessDraft(previous, draft));
  }, [draft]);

  const profile = state.businessProfile;
  const bizType = businessTypeById(profile.businessCategory);
  const hi = lang === 'hi';
  const categoryForFormats = scan.sourceDocKey && profile.businessCategory === 'pharmacy' ? '' : profile.businessCategory;
  const docOptions = [['quotation', L.sheet], ['invoice', c('Invoices')]].flatMap(([family, group]) =>
    docFormatOptions(family, categoryForFormats, lang).map(option => ({ id: `${family}:${option.id}`, label: option.label, group })));
  // A purchase bill is always available: a bill can be plain paper that could not be read.
  docOptions.push({ id: 'purchase:', label: purchaseLabel(lang), group: c('Purchases') });
  const typeOptions = [{ id: '', label: hi ? 'कोई नहीं' : 'None' },
    ...BUSINESS_TYPES.map(row => ({ id: row.id, label: hi ? row.hi : row.en }))];
  const invocation = Object.hasOwn(draft?.header || {}, 'invocation')
    ? (draft.header.invocation || '')
    : Object.hasOwn(scan.header || {}, 'invocation')
      ? (scan.header.invocation || '')
      : (selected || scan.sourceDocKey ? '' : (profile.invocation || ''));
  const invocationMode = invocationCustom ? '__custom' : invocation;
  const invocationOptions = [{ id: '', label: hi ? 'कोई नहीं' : 'None' },
    ...(invocation && !INVOCATIONS.includes(invocation) ? [{ id: invocation, label: invocation }] : []),
    ...INVOCATIONS.map(text => ({ id: text, label: text })),
    { id: '__custom', label: hi ? 'अपना लिखें…' : 'Write your own…' }];
  const selectedRef = selected?.quotationId
    ? (() => { const invoice = state.invoices.find(row => !row.deletedAt && row.quotationId === selected.quotationId);
      return invoice ? { kind: 'invoice', id: invoice.id } : { kind: 'quotation', id: selected.quotationId }; })()
    : selected;
  const document = selectedRef ? findBusinessDocument(state, selectedRef) : null;
  const summary = document ? businessDocumentSummary(state, selectedRef) : null;
  const payments = document ? getBusinessPayments(state, selectedRef) : [];
  const checked = draft ? checkBusinessDraft(draft) : null;
  const purchase = Boolean(draft?.purchase);
  const projects = state.projects.filter(row => !row.deletedAt);
  const project = projects.find(row => row.id === projectId) || null;
  const recordedBill = (recordedKey && (state.purchaseBills || []).find(row => row.sourceDocKey === recordedKey && !row.deletedAt)) || null;
  // One scan is one entry per project, so a double tap cannot count the money twice.
  const logged = (key, list) => Boolean(key && (project?.[list] || []).some(row => !row.deletedAt && row.sourceDocKey === key));
  const update = patch => {
    const next = { ...draft, ...patch, reviewed: false };
    if (next.sourceDocKey && scan.sourceDocKey === next.sourceDocKey) {
      const sourceNote = scan.onChange?.(next);
      if (sourceNote) {
        next.sourceNote = sourceNote;
        sourceRef.current = noteSourceFingerprint({ ...scan, ...noteForBusinessDraft(sourceNote, next.sourceDocKey, scan.outputLang) });
      }
    }
    setDraft(next); setErrors([]); setConfirmMismatchSave(false);
  };
  const setProfile = (key, value) => setState(previous => ({ ...previous,
    businessProfile: { ...previous.businessProfile, [key]: value.slice(0, key === 'terms' ? 1500 : 160) } }));
  const editRow = (index, key, value) => {
    update({ rows: draft.rows.map((row, i) => {
      if (i !== index) return row;
      const next = { ...row, [key]: value };
      if (['qty', 'rate'].includes(key) && next.pricingMode !== 'fixed') {
        const qty = businessNumber(next.qty), rate = businessNumber(next.rate);
        next.amount = qty != null && rate != null ? Math.round(qty * rate * 100) / 100 : '';
        if (key === 'rate') next.rateMax = '';
      }
      return next;
    }) });
  };
  const keepOriginal = async key => {
    if (!key || key !== scan.sourceDocKey || !scan.files?.length) return;
    try { await saveAttachments(key, scan.files); }
    catch { setErrors([{ code: 'attachment' }]); }
  };
  const reviewedDraft = () => {
    const candidate = { ...draft, reviewed: true };
    const result = checkBusinessDraft(candidate);
    setErrors(result.errors);
    return result.errors.length ? null : result;
  };
  const finishPurchase = () => {
    const id = draft.id;
    setState(previous => deleteBusinessDraft(previous, id));
    setDraft(null); setConfirmMismatchSave(false);
  };
  const savePurchase = forceTotalConfirmed => {
    const candidate = { ...draft, reviewed: true,
      ...(forceTotalConfirmed ? { totalConfirmed: true, writtenTotal: checked.total } : {}) };
    const result = checkBusinessDraft(candidate);
    if (result.errors.length && result.errors.every(issue => issue.code === 'total_mismatch')) { setConfirmMismatchSave(true); setErrors([]); return; }
    setErrors(result.errors);
    if (result.errors.length) return;
    const record = previous => {
      // Editing a saved bill replaces it: the old bill's stock, ledger and project entries are reversed first.
      const carried = draft.editsBillId
        ? (previous.projects || []).flatMap(p => (p.expenses || [])
          .filter(e => !e.deletedAt && e.purchaseBillId === draft.editsBillId).map(e => ({ projectId: p.id, category: e.category })))
        : [];
      const base = draft.editsBillId ? deletePurchaseBill(previous, draft.editsBillId) : previous;
      let { state: next, bill } = recordPurchaseBill(base, {
        supplierName: purchaseSupplier(draft), phone: draft.phone, billNo: draft.billNo || '',
        items: result.items.filter(row => row.pricingMode !== 'description'), billTotal: result.total,
        paidNow: Boolean(draft.paidNow), mode: draft.paidMode || 'cash', sourceDocKey: draft.sourceDocKey,
      });
      if (bill && !bill.snapshot) next = { ...next, purchaseBills: next.purchaseBills.map(row => row.id === bill.id ? { ...row, snapshot: purchaseSnapshot(candidate) } : row) };
      if (bill) {
        // An expense logged earlier for this scan now belongs to the saved bill, so deleting the bill removes it too.
        next = linkLoggedExpensesToBill(next, draft.sourceDocKey, bill.id);
        for (const item of carried) {
          if (!hasBillExpense(next.projects.find(p => p.id === item.projectId), bill.id)) {
            next = addProjectExpense(next, item.projectId, { category: item.category, description: bill.supplierName, amount: bill.total,
              paid: bill.paid, sourceDocKey: draft.sourceDocKey, purchaseBillId: bill.id });
          }
        }
      }
      // "Log Expense" then "Save as Purchase Bill" on one scan must count the money once.
      if (!bill || !projectId || next.projects.some(p => (p.expenses || []).some(e => !e.deletedAt
        && (e.purchaseBillId === bill.id || (p.id === projectId && draft.sourceDocKey && e.sourceDocKey === draft.sourceDocKey))))) return { next, bill };
      return { bill, next: addProjectExpense(next, projectId, { category, description: bill.supplierName, amount: bill.total,
        paid: bill.paid, sourceDocKey: draft.sourceDocKey, purchaseBillId: bill.id }) };
    };
    const { bill } = record(state);
    if (!bill) { setErrors([{ code: 'rows' }]); return; }
    setState(previous => record(previous).next);
    setRecordedKey(draft.sourceDocKey);
    keepOriginal(draft.sourceDocKey);
    finishPurchase();
  };
  const addBillToProject = () => {
    if (!project || !recordedBill || hasBillExpense(project, recordedBill.id)) return;
    setState(previous => addProjectExpense(previous, project.id, { category, description: recordedBill.supplierName, amount: recordedBill.total,
      paid: recordedBill.paid, sourceDocKey: recordedBill.sourceDocKey, purchaseBillId: recordedBill.id }));
  };
  const editSavedBill = bill => {
    const next = purchaseDraftFromBill(state, bill);
    // Saved first, so restoring the scan below finds this draft instead of the finished bill.
    setState(previous => upsertBusinessDraft(previous, next));
    setDraft(next); setKind('quotation'); setSelected(null); setRecordedKey(''); setErrors([]);
    if (bill.sourceDocKey) scan.onRestore?.(next.sourceNote, next.sourceDocKey);
  };
  const startProject = () => {
    const result = createProjectWithoutQuotation(state, { name: newProjectName, partyName: newProjectParty });
    if (!result.project) return;
    setState(previous => createProjectWithoutQuotation(previous, { name: newProjectName, partyName: newProjectParty }).state);
    setNewProjectName(''); setNewProjectParty('');
  };
  const logExpense = () => {
    const result = reviewedDraft();
    if (!result || !project || logged(draft.sourceDocKey, 'expenses')) return;
    const entry = { category, description: purchaseSupplier(draft), amount: result.total, paid: Boolean(draft.paidNow), sourceDocKey: draft.sourceDocKey };
    setState(previous => addProjectExpense(previous, project.id, entry));
    keepOriginal(draft.sourceDocKey);
  };
  const receiveAdvance = () => {
    const value = businessNumber(amount);
    if (!project || !(value > 0) || logged(draft.sourceDocKey, 'advances')) return;
    setState(previous => addProjectAdvance(previous, project.id, { amount: value, mode: paymentMode, sourceDocKey: draft.sourceDocKey }));
    setAmount('');
    keepOriginal(draft.sourceDocKey);
  };
  const save = (forceTotalConfirmed = false) => {
    if (scan.busy || (scan.sourceDocKey && !scan.ready)) return;
    if (purchase) { savePurchase(forceTotalConfirmed); return; }
    const candidate = {
      ...draft,
      kind,
      docType,
      reviewed: true,
      ...(forceTotalConfirmed ? { totalConfirmed: true, sourceWrittenTotal: draft.writtenTotal, writtenTotal: checked?.total ?? draft.writtenTotal } : {}),
    };
    const result = saveBusinessDocument(state, candidate);
    if (!result.document && result.errors.some(issue => issue.code === 'total_mismatch') && result.errors.every(issue => issue.code === 'total_mismatch')) {
      setConfirmMismatchSave(true);
      setErrors([]);
      return;
    }
    setConfirmMismatchSave(false);
    setErrors(result.errors);
    if (!result.document) {
      const issue = result.errors.find(row => row.row != null);
      if (issue) globalThis.document.getElementById(`business-${issue.row}-${issue.field}`)?.focus();
      return;
    }
    setState(previous => saveBusinessDocument(previous, candidate).state);
    keepOriginal(candidate.sourceDocKey);
    setSelected(result.document.quotationId ? { kind: 'invoice', id: result.document.id } : { quotationId: result.document.id }); setDraft(null); setAmount('');
  };
  const addPayment = event => {
    event.preventDefault();
    const payment = { id: businessId(), amount, mode: paymentMode, confirmed: true };
    const result = recordBusinessPayment(state, selectedRef, payment);
    setErrors(result.errors);
    if (result.errors.length) return;
    setState(previous => recordBusinessPayment(previous, selectedRef, payment).state);
    setAmount('');
  };
  const download = (blob, filename) => {
    const url = URL.createObjectURL(blob), anchor = globalThis.document.createElement('a');
    anchor.href = url; anchor.download = filename; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };
  const modeOptions = [{ id: 'cash', label: c('Cash') }, { id: 'upi', label: 'UPI' }, { id: 'bank', label: c('Bank') }];
  const savedBill = !draft && !document ? recordedBill : null;
  const activePayload = (paymentId = '') => savedBill
    ? savedPurchasePayload(state, savedBill, { lang: activeOutputLang })
    : document
    ? businessDocumentPayload(state, selectedRef, { paymentId, lang: activeOutputLang })
    : purchase
      ? businessPurchasePayload(state, draft, { lang: activeOutputLang })
      : businessDraftPayload(state, { ...draft, kind, docType }, { lang: activeOutputLang });
  const cleanFileName = raw => (activeOutputLang === 'en' ? devanagariToLatin(raw) : raw)
    .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 90) || 'Document';
  const activeFileBase = () => {
    if (savedBill) return cleanFileName([savedBill.billNo, savedBill.supplierName].filter(Boolean).join(' - '));
    const activeKind = document ? (selectedRef?.kind || kind) : kind;
    const activeDocType = document ? document.docType : docType;
    const label = !document && purchase ? purchaseLabel(activeOutputLang)
      : docFormatLabel(activeDocType, activeKind, activeOutputLang) || (activeKind === 'invoice' ? c('Invoices') : L.sheet);
    const docNo = document ? (document.invoiceNo || document.quoteNo) : '';
    const party = document ? document.partyName : purchase ? purchaseSupplier(draft) : draft?.partyName;
    const title = document ? document.title : purchase ? '' : draft?.title;
    const date = document ? (document.header?.date || document.sourceNote?.header?.date) : draft?.header?.date;
    const parts = [docNo || label, party, title, date]
      .map(value => String(value || '').trim())
      .filter((value, index, arr) => value && arr.findIndex(other => other.toLowerCase() === value.toLowerCase()) === index);
    const raw = parts.join(' - ') || (activeKind === 'invoice' ? 'Invoice' : 'Quotation');
    return cleanFileName(raw);
  };
  const exportPdf = async (share = false, paymentId = '') => {
    setWorking(true); setErrors([]);
    try {
      const { exportTableToPdf } = await import('../utils/tableExport.js');
      const payload = activePayload(paymentId);
      const { blob } = await exportTableToPdf(payload);
      const filename = `${paymentId ? `Receipt_${activeFileBase()}` : activeFileBase()}.pdf`;
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (share && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else download(blob, filename);
    } catch (error) {
      if (error.name !== 'AbortError') setErrors([{ code: 'export' }]);
    } finally { setWorking(false); }
  };
  const exportEditable = async exportKind => {
    setWorking(true); setErrors([]);
    try {
      const exporters = await import('../utils/tableExport.js');
      const payload = activePayload();
      const { blob } = await (exportKind === 'docx' ? exporters.exportTableToDocx : exporters.exportTableToXlsx)(payload);
      download(blob, `${activeFileBase()}.${exportKind}`);
    } catch { setErrors([{ code: 'export' }]); } finally { setWorking(false); }
  };
  const removeQuote = id => {
    const quote = state.quotations.find(row => row.id === id);
    if (!quote) return;
    const linkedInvoice = state.invoices.find(inv => !inv.deletedAt && (inv.quotationId === id || inv.id === quote.invoiceId));
    if (linkedInvoice) {
      setErrors([{ code: 'linked_invoice' }]);
      return;
    }
    const linkedPayments = getBusinessPayments(state, { kind: 'quotation', id });
    const promptText = linkedPayments.length
      ? `${c('Quotations')} · ${quote.quoteNo || ''} · ${linkedPayments.length} ${c('Payment Received')} · ${t.remove || 'Remove'}?`
      : `${c('Quotations')} · ${quote.quoteNo || ''} · ${t.remove || 'Remove'}?`;
    if (!globalThis.confirm?.(promptText)) return;
    setState(previous => deleteBusinessDocument(previous, { kind: 'quotation', id }, { protectLinked: true }).state);
    if (selected?.quotationId === id) { setSelected(null); setDraft(null); }
  };
  const removeInvoice = id => {
    const inv = state.invoices.find(row => row.id === id && !row.deletedAt);
    if (!inv) return;
    const paid = Number(inv.paidAmount || 0);
    const promptText = paid > 0
      ? `${c('Invoices')} · ${inv.invoiceNo || ''} · ${c('Paid')}: ${cash(paid)} · ${t.remove || 'Remove'}?`
      : `${c('Invoices')} · ${inv.invoiceNo || ''} · ${t.remove || 'Remove'}?`;
    if (!globalThis.confirm?.(promptText)) return;
    setState(previous => deleteBusinessDocument(previous, { kind: 'invoice', id }, { protectLinked: true, confirmPaid: true }).state);
    if (selectedRef?.kind === 'invoice' && selectedRef.id === id) { setSelected(null); setDraft(null); }
  };
  const whatsApp = () => {
    const payload = activePayload();
    const h = payload.header || {};
    const headLines = [
      h.invocation,
      h.sellerLine,
      h.title,
      h.subtitle,
      h.customerName ? `${c('Customer name')}: ${[h.customerName, h.customerPhone].filter(Boolean).join(' ')}` : '',
      h.customerAddress,
      h.date ? `${L.date}: ${h.date}` : '',
    ];
    const body = [...headLines, ...payload.docBlocks.map(block => block.type === 'table'
      ? block.rows.map(row => row.join(' | ')).join('\n') : block.text)].filter(Boolean).join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(body)}`, '_blank', 'noopener,noreferrer');
  };
  const history = [...state.invoices.filter(row => !row.deletedAt).map(row => ({ kind: 'invoice', row })),
    ...state.quotations.filter(row => !row.deletedAt && !state.invoices.some(invoice => !invoice.deletedAt && invoice.quotationId === row.id)).map(row => ({ kind: 'quotation', row }))]
    .sort((a, b) => b.row.createdAt - a.row.createdAt);
  const documentProject = document?.projectId ? projects.find(row => row.id === document.projectId) : null;

  return <section id="business-operations" className="space-y-3 scroll-mt-20" data-testid="business-document-workspace">
    <div className="space-y-2" data-testid="business-output-picker">
      <div className="grid grid-cols-2 gap-2">
        <PickerSheet label={hi ? 'दस्तावेज़ का प्रकार' : 'Document type'} value={purchase ? 'purchase:' : `${kind}:${docType}`} options={docOptions}
          onChange={id => {
            const [family, name] = id.split(':');
            if (family === 'purchase') {
              if (draft) update({ purchase: true });
              else { setDraft(blankPurchaseDraft(profile)); setSelected(null); setRecordedKey(''); setErrors([]); }
              return;
            }
            setKind(family); setDocType(name); if (draft) update({ kind: family, docType: name, purchase: false });
          }} />
        <PickerSheet label={hi ? 'व्यवसाय का प्रकार' : 'Business type'} value={profile.businessCategory || ''} options={typeOptions}
          placeholder={hi ? 'चुनें' : 'Select'}
          onChange={id => { setDocType(''); setState(previous => ({ ...previous, businessProfile: applyBusinessType(previous.businessProfile, id, lang) })); }} />
      </div>
      <PickerSheet label={hi ? 'दस्तावेज़ के ऊपर (वैकल्पिक)' : 'Header line (optional)'} value={invocationMode} options={invocationOptions}
        onChange={id => {
          if (id === '__custom') { setInvocationCustom(true); return; }
          setInvocationCustom(false); if (draft) update({ header: { ...draft.header, invocation: id } }); else setProfile('invocation', id);
        }} />
      {invocationMode === '__custom' && <input className={input} aria-label={hi ? 'अपना शीर्ष वाक्य' : 'Custom header line'} value={invocation} onChange={e => draft ? update({ header: { ...draft.header, invocation: e.target.value } }) : setProfile('invocation', e.target.value)} />}
    </div>

    <details className="rounded-2xl border border-[#E4E8EC] bg-white p-3" open={profileOpen} onToggle={event => setProfileOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-xs font-bold text-[#007AFF] flex items-center gap-1.5"><Settings2 className="w-4 h-4" />{c('Business / Shop Name')}</summary>
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="text-xs font-bold">{c('Business / Shop Name')}<input className={input} aria-label={c('Business / Shop Name')} value={profile.name} onChange={e => setProfile('name', e.target.value)} /></label>
        <label className="text-xs font-bold">{c('Main item / scope')}<input className={input} aria-label={c('Main item / scope')} value={profile.workType || ''} onChange={e => setProfile('workType', e.target.value)} /></label>
        <label className="text-xs font-bold">{c('Phone')}<input className={input} aria-label={c('Phone')} value={profile.phone} onChange={e => setProfile('phone', e.target.value)} /></label>
        <label className="text-xs font-bold">{c('UPI ID (for reminders)')}<input className={input} value={profile.upiId} onChange={e => setProfile('upiId', e.target.value)} /></label>
        <label className="text-xs font-bold">{c('GSTIN (optional)')}<input className={input} value={profile.gstin} onChange={e => setProfile('gstin', e.target.value.toUpperCase())} /></label>
        <label className="text-xs font-bold sm:col-span-2">{c('Note (optional)')}<textarea className={input} value={profile.terms || ''} onChange={e => setProfile('terms', e.target.value)} /></label>
      </div>
    </details>

    {errors.length > 0 && <div role="alert" className="rounded-xl border border-[#FCD34D] bg-[#FFFBEB] p-3 text-xs font-semibold text-[#92400E]">
      {errors.some(issue => issue.code === 'attachment')
        ? <span className="flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0" />{c('Original files could not be saved')}{(scan.files || []).length ? `: ${(scan.files || []).map(file => file.name).join(', ')}` : ''}</span>
        : errors.some(issue => issue.code === 'payment')
        ? `${c('Amount ₹')} · ${c('Due')}: ${cash(summary?.balance)}`
        : errors.some(issue => issue.code === 'linked_invoice')
          ? (hi ? 'इस कोटेशन से जुड़ा इनवॉइस मौजूद है — पहले इनवॉइस हटाएं।' : 'This quotation has a linked invoice. Delete the invoice first.')
          : t.lowQualitySub}
      <div className="flex flex-wrap gap-2 mt-1">{errors.filter(issue => issue.row != null).map((issue, i) => <button type="button" key={i}
        onClick={() => globalThis.document.getElementById(`business-${issue.row}-${issue.field}`)?.focus()} className="underline">
        {issue.row + 1} · {issue.field === 'qty' ? L.qty : issue.field === 'rate' ? L.rate : issue.field === 'item' ? L.item : L.amount}
      </button>)}</div>
    </div>}

    {draft && checked && !document && <div className="rounded-2xl border border-[#E4E8EC] bg-white p-3 space-y-3" data-testid="business-draft">
      {draft.uncertainFields?.length > 0 && <p role="alert" className="text-xs font-bold text-[#92400E]">{t.lowQualitySub} ({draft.uncertainFields.join(', ')})</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {purchase ? <>
        <label className="text-xs font-bold">{c('Supplier name')}<input className={input} aria-label={c('Supplier name')} value={purchaseSupplier(draft)} onChange={e => update({ supplierName: e.target.value })} /></label>
        <label className="text-xs font-bold">{c('Bill No.')}<input className={input} aria-label={c('Bill No.')} value={draft.billNo || ''} onChange={e => update({ billNo: e.target.value })} /></label>
        <label className="text-xs font-bold">{c('Phone')}<input className={input} value={draft.phone} onChange={e => update({ phone: e.target.value })} /></label>
        <label className="text-xs font-bold">{L.date}<input className={input} aria-label={L.date} value={draft.header?.date || ''} onChange={e => update({ header: { ...draft.header, date: e.target.value } })} /></label>
        </> : <>
        <label className="text-xs font-bold">{c('Work / Quote title')}<input className={input} value={draft.title} onChange={e => update({ title: e.target.value })} /></label>
        <label className="text-xs font-bold">{c('Customer name')}<input className={input} aria-label={c('Customer name')} value={draft.partyName} onChange={e => update({ partyName: e.target.value })} /></label>
        <label className="text-xs font-bold">{c('Phone')}<input className={input} value={draft.phone} onChange={e => update({ phone: e.target.value })} /></label>
        <label className="text-xs font-bold">{L.date}<input className={input} aria-label={L.date} value={draft.header?.date || ''} onChange={e => update({ header: { ...draft.header, date: e.target.value } })} /></label>
        <label className="text-xs font-bold">{t.address || 'Address'}<textarea className={input} value={draft.customerAddress || ''} onChange={e => update({ customerAddress: e.target.value })} /></label>
        </>}
      </div>
      {(draft.rows || []).map((row, index) => <div key={row.id || index} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2" data-testid="business-line">
        <div className="flex items-center gap-2"><span className="text-xs font-bold">{index + 1}</span>
          <textarea id={`business-${index}-item`} className={input} rows={Math.min(6, Math.max(2, Math.ceil(String(row.item ?? '').length / 35)))} aria-label={`${L.item} ${index + 1}`} value={row.item ?? ''} onChange={e => editRow(index,'item',e.target.value)} />
          <button className="p-2 text-slate-500 cursor-pointer" type="button" aria-label={c('Details')} onClick={() => setPreview(row.cropUrl || scan.pagePreviews?.[row.page] || scan.previewUrl || '')}><Eye className="w-4 h-4" /></button>
          <button className="p-2 text-slate-500 cursor-pointer" type="button" aria-label={`Remove row ${index + 1}`} onClick={() => update({ rows: draft.rows.filter((_,i) => i !== index) })}><Trash2 className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input className={input} aria-label={`${L.size} ${index + 1}`} placeholder={bizType ? pick(bizType.measure, lang) : L.size} value={row.measure} onChange={e => editRow(index,'measure',e.target.value)} />
          <input className={input} aria-label={`${L.unit} ${index + 1}`} placeholder={L.unit} list={bizType ? 'business-units' : undefined} value={row.unit} onChange={e => editRow(index,'unit',e.target.value)} />
        </div>
        <div className="flex gap-2 text-xs">
          {['quantity','fixed','description'].map(value => <button key={value} className={`${button} ${row.pricingMode === value ? 'border-[#007AFF] text-[#007AFF]' : ''}`} type="button" onClick={() => editRow(index,'pricingMode',value)}>{value === 'description' ? c('Details') : value === 'fixed' ? L.amount : `${L.qty} × ${L.rate}`}</button>)}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {row.pricingMode === 'quantity' && <><label className="text-[11px] font-bold">{L.qty}<input id={`business-${index}-qty`} className={input} inputMode="decimal" aria-label={`${L.qty} ${index+1}`} value={row.qty} onChange={e => editRow(index,'qty',e.target.value)} /></label>
            <label className="text-[11px] font-bold">{L.rate}<input id={`business-${index}-rate`} className={input} inputMode="decimal" aria-label={`${L.rate} ${index+1}`} value={row.rate} onChange={e => editRow(index,'rate',e.target.value)} /></label></>}
          <label className="text-[11px] font-bold">{L.amount}<input id={`business-${index}-amount`} className={input} inputMode="decimal" aria-label={`${L.amount} ${index+1}`}
            value={row.pricingMode === 'fixed' ? row.amount : checked.items[index]?.amount ?? ''} readOnly={row.pricingMode !== 'fixed'} onChange={e => editRow(index,'amount',e.target.value)} /></label>
        </div>
        {checked.errors.some(issue => issue.row === index) && <p className="text-xs font-bold text-[#92400E]">{t.lowQualitySub}</p>}
      </div>)}
      {bizType && <datalist id="business-units">{bizType.units.map(unit => <option key={unit} value={unit} />)}</datalist>}
      {preview && <img src={preview} alt={c('Details')} className="max-h-80 w-full object-contain rounded-xl border border-[#E2E8F0]" />}
      <button className={button} type="button" onClick={() => update({ rows: [...draft.rows, { id: businessId(), item: '', measure:'', unit:'', qty:'', rate:'', amount:'', pricingMode:'quantity' }] })}><Plus className="w-3.5 h-3.5 inline mr-1" />{c('Add Row')}</button>
      <details className="rounded-xl border border-[#E2E8F0] p-3">
        <summary className="text-xs font-bold cursor-pointer">{c('Details')}</summary>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
          <label className="text-xs font-bold">{`${L.subtotal} − ${L.amount}`}<input className={input} inputMode="decimal" value={draft.discount} onChange={e => update({ discount:e.target.value })} /></label>
          <label className="text-xs font-bold">GST<input className={input} inputMode="decimal" value={draft.gstRate} onChange={e => update({ gstRate:e.target.value })} /></label>
          <PickerSheet label="GST" hideLabel value={draft.taxType}
            onChange={val => update({ taxType: val })}
            options={[{ id: 'none', label: '0%' }, { id: 'cgst_sgst', label: 'CGST+SGST' }, { id: 'igst', label: 'IGST' }]}
            triggerClassName="flex min-h-[38px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-left text-sm font-semibold text-[#0F172A]" />
          <textarea className={input} aria-label={c('Note (optional)')} placeholder={c('Note (optional)')} value={draft.notes} onChange={e => update({ notes:e.target.value })} />
        </div>
      </details>
      <div className="flex justify-between gap-3 text-lg font-bold"><span>{c('Grand Total')}</span><span>{cash(checked.total)}</span></div>
      {(confirmMismatchSave || (businessNumber(draft.writtenTotal) != null && Math.abs(businessNumber(draft.writtenTotal) - checked.total) > 0.01 && !draft.totalConfirmed)) && <div className="rounded-xl bg-[#FFFBEB] p-3 text-xs text-[#92400E] space-y-2">
        <div>{hi ? `लिखा कुल योग (${draft.writtenTotal}) पंक्तियों के योग (${checked.total}) से अलग है।` : `Grand total (${draft.writtenTotal}) does not match row sum (${checked.total}).`}</div>
        {confirmMismatchSave && <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} onClick={() => save(true)}>{c('Grand Total')} {cash(checked.total)} · {c('Confirm & Save Entry')}</button>
          <button type="button" className={button} onClick={() => setConfirmMismatchSave(false)}>{t.cancelJob || (hi ? 'रद्द करें' : 'Cancel')}</button>
        </div>}
      </div>}
      {purchase && <div className="space-y-2">
        <label className="inline-flex items-center gap-1.5 text-xs font-bold"><input type="checkbox" checked={Boolean(draft.paidNow)} onChange={e => update({ paidNow: e.target.checked })} />{c('Paid immediately')}</label>
        {draft.paidNow && <PickerSheet triggerClassName={compactPicker} label={c('Payment Mode')} value={draft.paidMode || 'cash'} options={modeOptions} onChange={value => update({ paidMode: value })} />}
      </div>}
      {scan.sourceDocKey && projects.length > 0 && <div className="rounded-xl border border-[#E2E8F0] p-3 space-y-2" data-testid="business-project">
        <PickerSheet triggerClassName={compactPicker} label={c('Projects')} value={project?.id || ''} onChange={setProjectId}
          options={[{ id: '', label: hi ? 'कोई नहीं' : 'None' }, ...projects.map(row => ({ id: row.id, label: row.name }))]} />
        {project && purchase && <PickerSheet triggerClassName={compactPicker} label={c('Category')} value={category} onChange={setCategory}
          options={['Material', 'Labour', 'Transport', 'Vendor', 'Other'].map(key => ({ id: key.toLowerCase(), label: c(key) }))} />}
        {project && purchase && <button type="button" className={`${button} w-full`} disabled={!scan.ready || logged(draft.sourceDocKey, 'expenses')} onClick={logExpense}>{logged(draft.sourceDocKey, 'expenses') ? '✓ ' : ''}{c('Log Expense')}</button>}
        {project && !purchase && <>
          <div className="grid grid-cols-2 gap-2"><input className={input} aria-label={c('Amount ₹')} placeholder={c('Amount ₹')} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
            <PickerSheet triggerClassName={compactPicker} label={c('Payment Mode')} hideLabel value={paymentMode} onChange={setPaymentMode} options={modeOptions} /></div>
          <button type="button" className={`${button} w-full`} disabled={!scan.ready || logged(draft.sourceDocKey, 'advances')} onClick={receiveAdvance}>{logged(draft.sourceDocKey, 'advances') ? '✓ ' : ''}{c('Add Advance')}</button>
        </>}
        {(logged(draft.sourceDocKey, 'expenses') || logged(draft.sourceDocKey, 'advances')) && <AttachmentLinks sourceDocKey={draft.sourceDocKey} lang={lang} />}
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {[{ id: 'en', label: 'English' }, { id: 'hi', label: 'हिंदी' }].map(opt => (
            <button key={opt.id} type="button" aria-pressed={activeOutputLang === opt.id}
              onClick={() => setOutputLang(opt.id)}
              className={`${button} ${activeOutputLang === opt.id ? 'border-[#007AFF] text-[#007AFF]' : ''}`}>
              {opt.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={button} type="button" disabled={working || !draft.rows.length} onClick={() => exportEditable('xlsx')}><Download className="w-4 h-4 inline mr-1" />Excel</button>
          <button className={button} type="button" disabled={working || !draft.rows.length} onClick={() => exportEditable('docx')}><Download className="w-4 h-4 inline mr-1" />Word</button>
          <button className={button} type="button" disabled={working || !draft.rows.length} onClick={() => exportPdf()}><Download className="w-4 h-4 inline mr-1" />PDF</button>
          <button className={button} type="button" disabled={working || !draft.rows.length} aria-label={t.shareWhatsApp || 'Share PDF'} onClick={() => exportPdf(true)}><Share2 className="w-4 h-4 inline mr-1" />PDF</button>
          <button className={button} type="button" disabled={!draft.rows.length} onClick={whatsApp}>WhatsApp</button>
        </div>
      </div>
      <button className={`${primary} w-full`} type="button" disabled={Boolean(scan.busy || (scan.sourceDocKey && !scan.ready))} onClick={() => save(false)}>{purchase ? c('Save as Purchase Bill (Stock In)') : kind === 'quotation' ? c('Save as Business Quotation') : c('Make Invoice')}</button>
    </div>}

    {recordedBill && !draft && !document && <div className="rounded-2xl border border-[#E4E8EC] bg-white p-3 space-y-2" data-testid="business-purchase">
      <div className="text-xs font-bold text-[#007AFF]">{purchaseLabel(lang)} · {recordedBill.billNo}</div>
      <div className="flex justify-between gap-2 text-lg font-bold"><span className="min-w-0 break-words">{recordedBill.supplierName}</span><span>{cash(recordedBill.total)}</span></div>
      <AttachmentLinks sourceDocKey={recordedBill.sourceDocKey} lang={lang} />
      <div className="flex flex-wrap gap-2">
        <button className={button} type="button" disabled={working} onClick={() => exportEditable('xlsx')}><Download className="w-4 h-4 inline mr-1" />Excel</button>
        <button className={button} type="button" disabled={working} onClick={() => exportEditable('docx')}><Download className="w-4 h-4 inline mr-1" />Word</button>
        <button className={button} type="button" disabled={working} onClick={() => exportPdf()}><Download className="w-4 h-4 inline mr-1" />PDF</button>
        <button className={button} type="button" aria-label={c('Details')} onClick={() => editSavedBill(recordedBill)}><Pencil className="w-4 h-4" /></button>
        <button className={button} type="button" aria-label={t.remove || 'Remove'} onClick={() => {
          if (!globalThis.confirm?.(`${purchaseLabel(lang)} · ${recordedBill.billNo} · ${t.remove || 'Remove'}?`)) return;
          setState(previous => deletePurchaseBill(previous, recordedBill.id));
          setRecordedKey('');
        }}><Trash2 className="w-4 h-4" /></button>
      </div>
      {projects.length > 0 && <div className="rounded-xl border border-[#E2E8F0] p-3 space-y-2" data-testid="business-bill-project">
        <PickerSheet triggerClassName={compactPicker} label={c('Projects')} value={project?.id || ''} onChange={setProjectId}
          options={[{ id: '', label: hi ? 'कोई नहीं' : 'None' }, ...projects.map(row => ({ id: row.id, label: row.name }))]} />
        {project && <PickerSheet triggerClassName={compactPicker} label={c('Category')} value={category} onChange={setCategory}
          options={['Material', 'Labour', 'Transport', 'Vendor', 'Other'].map(key => ({ id: key.toLowerCase(), label: c(key) }))} />}
        {project && <button type="button" className={`${button} w-full`} disabled={hasBillExpense(project, recordedBill.id)} onClick={addBillToProject}>{hasBillExpense(project, recordedBill.id) ? '✓ ' : ''}{c('Log Expense')}</button>}
      </div>}
    </div>}

    {document && <div className="rounded-2xl border border-[#E4E8EC] bg-white p-3 space-y-3" data-testid="business-document">
      <div className="text-xs font-bold text-[#007AFF]">{document.invoiceNo || document.quoteNo}</div>
      <h3 className="text-lg font-bold">{document.partyName || c('Customer name')}</h3><p className="text-sm">{document.title}</p>
      <AttachmentLinks sourceDocKey={document.sourceDocKey} lang={lang} />
      {documentProject && <p className="text-xs font-bold text-[#007AFF]">{c('Projects')} · {documentProject.name}</p>}
      {!document.projectId && projects.length > 0 && <PickerSheet triggerClassName={compactPicker} label={c('Projects')} value="" placeholder={hi ? 'चुनें' : 'Select'}
        onChange={id => { if (id) setState(previous => linkDocumentToProject(previous, selectedRef, id)); }}
        options={projects.map(row => ({ id: row.id, label: row.name }))} />}
      {selectedRef.kind === 'quotation' && !document.projectId && <button className={button} type="button" onClick={() => setState(previous => convertQuotationToProject(previous, document.id).state)}>{c('Start Project')}</button>}
      <div className="grid grid-cols-3 gap-2">{[[c('Total'),summary.total],[c('Paid'),summary.paid],[c('Due'),summary.balance]].map(([label,value]) => <div key={label} className="rounded-xl bg-[#F2F2F7] p-3"><div className="text-xs font-semibold">{label}</div><strong className="text-base break-words">{cash(value)}</strong></div>)}</div>
      <div className="flex flex-wrap gap-2">
        <button className={button} type="button" disabled={working} onClick={() => exportEditable('xlsx')}><Download className="w-4 h-4 inline mr-1" />Excel</button>
        <button className={button} type="button" disabled={working} onClick={() => exportEditable('docx')}><Download className="w-4 h-4 inline mr-1" />Word</button>
        <button className={button} type="button" disabled={working} onClick={() => exportPdf()}><Download className="w-4 h-4 inline mr-1" />PDF</button>
        <button className={button} type="button" disabled={working} aria-label={t.shareWhatsApp} onClick={() => exportPdf(true)}><Share2 className="w-4 h-4" />PDF</button>
        <button className={button} type="button" onClick={whatsApp}>WhatsApp</button>
        {selectedRef.kind === 'quotation' && !document.invoiceId && <button className={button} type="button" onClick={() => { const next = businessDraftFromDocument(document); setDraft(next); setKind('quotation'); setDocType(next.docType || ''); setSelected(null); scan.onRestore?.(next.sourceNote, next.sourceDocKey); }}>{c('Details')}</button>}
        <button className={button} type="button" aria-label={t.remove || 'Remove'} onClick={() => selectedRef.kind === 'invoice' ? removeInvoice(document.id) : removeQuote(document.id)}><Trash2 className="w-4 h-4" /></button>
        {selectedRef.kind === 'quotation' && <button className={primary} type="button" onClick={() => { setState(previous => convertBusinessQuotation(previous,document.id).state); setSelected({quotationId:document.id}); }}>{c('Make Invoice')}</button>}
      </div>
      {summary.balance > 0 && <form onSubmit={addPayment} className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 space-y-2">
        <h4 className="text-xs font-bold">{c('Record Advance / Payment')}</h4>
        <div className="grid grid-cols-2 gap-2"><input className={input} aria-label={c('Amount ₹')} placeholder={c('Amount ₹')} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} required />
          <PickerSheet label={c('Payment Received')} hideLabel ariaLabel={c('Payment Received')} value={paymentMode}
            onChange={val => setPaymentMode(val)}
            options={[{ id: 'cash', label: c('Cash') }, { id: 'upi', label: 'UPI' }, { id: 'bank', label: c('Bank') }]}
            triggerClassName="flex min-h-[38px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-left text-sm font-semibold text-[#0F172A]" /></div>
        <button className={`${primary} w-full`} type="submit">{c('Payment Received')}</button>
      </form>}
      {payments.length > 0 && <div className="space-y-2">{payments.map(payment => <div key={payment.id} className="flex items-center justify-between gap-2 text-xs border-t border-[#E2E8F0] pt-2"><span>{new Date(payment.createdAt || payment.timestamp).toLocaleDateString()} · {payment.mode} · {cash(payment.amount)}</span>
        <div className="flex items-center gap-1.5">
          <button type="button" className={button} onClick={() => exportPdf(false,payment.id)} disabled={working}><Download className="w-3.5 h-3.5 inline mr-1" />{c('Payment Received')}</button>
          <button type="button" className={button} aria-label={t.remove || 'Revert'} onClick={() => {
            if (!globalThis.confirm?.(`${c('Payment Received')} · ${cash(payment.amount)} · ${t.remove || 'Remove'}?`)) return;
            setState(previous => voidBusinessPayment(previous, selectedRef, payment.id).state);
          }}><RotateCcw className="w-3.5 h-3.5" /></button>
        </div></div>)}</div>}
    </div>}

    {!draft && !document && <details className="rounded-2xl border border-[#E4E8EC] bg-white p-3" data-testid="business-new-project">
      <summary className="text-xs font-bold cursor-pointer">{c('Projects')}</summary>
      <div className="mt-2 space-y-2">
        <input className={input} aria-label={c('Work / Quote title')} placeholder={c('Work / Quote title')} value={newProjectName} onChange={e => setNewProjectName(e.target.value)} />
        <input className={input} aria-label={c('Customer name')} placeholder={c('Customer name')} value={newProjectParty} onChange={e => setNewProjectParty(e.target.value)} />
        <button className={`${primary} w-full`} type="button" disabled={!newProjectName.trim()} onClick={startProject}>{c('Start Project')}</button>
      </div>
    </details>}

    {((state.businessDrafts || []).some(row => !row.deletedAt) || history.length > 0) && <details className="rounded-2xl border border-[#E4E8EC] bg-white p-3" open={!draft && !document || undefined}>
      <summary className="text-xs font-bold cursor-pointer">{c('Quotations')} · {c('Invoices')}</summary>
      <div className="mt-2 space-y-2">{(state.businessDrafts || []).filter(row => !row.deletedAt).map(row => <div key={row.id} className="flex gap-2"><button type="button" className={`${button} w-full text-left`} onClick={() => {setDraft({...row.payload,reviewed:false});setKind(row.payload.kind);setSelected(null);setRecordedKey('');setErrors([]);scan.onRestore?.(row.payload.sourceNote,row.payload.sourceDocKey);}}>{row.payload.purchase ? `${purchaseLabel(lang)} · ${purchaseSupplier(row.payload)}` : `${c('Work Quotation')} · ${row.payload.partyName || row.payload.title}`}</button><button className={button} type="button" aria-label={t.remove || 'Remove'} onClick={() => {if(globalThis.confirm?.(`${c('Work Quotation')} · ${t.remove || 'Remove'}?`)){setState(previous => deleteBusinessDraft(previous,row.id));if(draft?.id === row.id)setDraft(null);}}}><Trash2 className="w-4 h-4" /></button></div>)}
        {history.map(({kind:docKind,row}) => <div key={row.id} className="flex gap-2"><button type="button" className={`${button} w-full text-left flex justify-between gap-2`} onClick={() => {setSelected(docKind === 'quotation' ? {quotationId:row.id} : {kind:docKind,id:row.id});setDraft(null);setRecordedKey('');setErrors([]);setAmount('');scan.onRestore?.(row.sourceNote,row.sourceDocKey);}}>
          <span>{row.invoiceNo || row.quoteNo} · {row.partyName || row.title}</span><span>{cash(row.total)}</span>
        </button><button className={button} type="button" aria-label={t.remove || 'Remove'} onClick={() => docKind === 'invoice' ? removeInvoice(row.id) : removeQuote(row.id)}><Trash2 className="w-4 h-4" /></button></div>)}
      </div>
    </details>}
  </section>;
}
