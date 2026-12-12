import React, { useMemo, useRef, useState } from 'react';
import {
  FileText,
  FolderKanban,
  BookOpen,
  Receipt,
  MessageSquareText,
  Package,
  ShoppingBag,
  BarChart3,
  Plus,
  ArrowRight,
  Check,
  Printer,
  Copy,
  Settings2,
  RotateCcw,
  AlertTriangle,
  Download,
  Upload,
  ScanBarcode,
  Trash2,
} from 'lucide-react';
import {
  addKhataEvent,
  addOrUpdateInventoryItem,
  addOrUpdateParty,
  addProjectAdvance,
  addProjectExpense,
  buildPartyWhatsAppReminder,
  buildQuotationWhatsAppSummary,
  computePartyBalances,
  convertQuotationToProject,
  createInvoiceFromQuotation,
  createQuotationFromNote,
  deleteInventoryItem,
  deleteParty,
  deleteProject,
  deleteProjectExpense,
  deletePurchaseBill,
  ensurePartyByName,
  exportBizBackup,
  findItemByBarcodeOrSku,
  mergeBizStates,
  parseBusinessEntryText,
  recordInvoicePayment,
  recordPurchaseBill,
  recordStockMovement,
  revertProjectAdvance,
  roundMoney,
  summarizeInventoryAndProfit,
  summarizeProject,
  voidKhataEvent,
} from '../core/bizmitraStore';
import { businessDocumentPayload, deleteBusinessDocument } from '../core/businessDocuments.js';
import PickerSheet from './PickerSheet.jsx';
import AttachmentLinks from './AttachmentLinks.jsx';

const money = (value) => `₹${roundMoney(value).toLocaleString('en-IN')}`;
const pickerBtn = 'flex min-h-[36px] w-full min-w-0 items-center justify-between gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-2.5 text-left text-xs font-bold text-[#0F172A] cursor-pointer';

export default function BizMitraDesk({ state, setState, lang = 'en' }) {
  const activeQuotations = state.quotations.filter(row => !row.deletedAt);
  const activeProjects = state.projects.filter(row => !row.deletedAt);
  const activeInvoices = state.invoices.filter(row => !row.deletedAt);
  const activeParties = (state.parties || []).filter(row => !row.deletedAt);
  const activeItems = (state.items || []).filter(row => !row.deletedAt);
  const activePurchaseBills = (state.purchaseBills || []).filter(row => !row.deletedAt);
  const isHi = lang === 'hi';
  const ui = (en, hi) => (isHi ? hi : en);

  const [tab, setTab] = useState('quick'); // quick | quotes | projects | khata | invoices | inventory | purchases | analytics
  const [showProfile, setShowProfile] = useState(false);
  const [copiedId, setCopiedId] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const [khataMsg, setKhataMsg] = useState('');
  const backupInputRef = useRef(null);

  // Quick Hinglish / text assistant state
  const [quickText, setQuickText] = useState('');
  const [parsedDraft, setParsedDraft] = useState(null);
  const [draftAmounts, setDraftAmounts] = useState({});
  const [draftProjectId, setDraftProjectId] = useState('');
  const [draftPartyName, setDraftPartyName] = useState('');

  // New Quote form
  const [quoteTitle, setQuoteTitle] = useState('');
  const [quoteParty, setQuoteParty] = useState('');
  const [quotePhone, setQuotePhone] = useState('');
  const [quoteItemText, setQuoteItemText] = useState('');
  const [quoteQty, setQuoteQty] = useState('1');
  const [quoteRate, setQuoteRate] = useState('');
  const [quoteGst, setQuoteGst] = useState('0');
  const [quoteTaxType, setQuoteTaxType] = useState('none');

  // Project Expense / Advance inputs
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [expCategory, setExpCategory] = useState('material');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [advAmount, setAdvAmount] = useState('');
  const [advMode, setAdvMode] = useState('upi');

  // Khata Party / Event inputs
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyPhone, setNewPartyPhone] = useState('');
  const [newPartyKind, setNewPartyKind] = useState('customer');
  const [khataPartyId, setKhataPartyId] = useState('');
  const [khataKind, setKhataKind] = useState('debit');
  const [khataAmount, setKhataAmount] = useState('');
  const [khataMode, setKhataMode] = useState('cash');
  const [khataNote, setKhataNote] = useState('');

  // Inventory & Barcode
  const [skuSearch, setSkuSearch] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemSku, setItemSku] = useState('');
  const [itemUnit, setItemUnit] = useState('pcs');
  const [itemBuyRate, setItemBuyRate] = useState('');
  const [itemSellRate, setItemSellRate] = useState('');
  const [itemStockQty, setItemStockQty] = useState('');
  const [barcodeStatus, setBarcodeStatus] = useState('');
  const barcodeImgInputRef = useRef(null);

  // Purchase Bill
  const [pbSupplier, setPbSupplier] = useState('');
  const [pbBillNo, setPbBillNo] = useState('');
  const [pbItemName, setPbItemName] = useState('');
  const [pbQty, setPbQty] = useState('1');
  const [pbRate, setPbRate] = useState('');
  const [pbPaidNow, setPbPaidNow] = useState(false);

  const balances = useMemo(() => computePartyBalances(state), [state]);
  const analytics = useMemo(() => summarizeInventoryAndProfit(state), [state]);
  const activeProject = activeProjects.find((p) => p.id === selectedProjectId) || activeProjects[0] || null;
  const barcodeHit = useMemo(() => (skuSearch.trim() ? findItemByBarcodeOrSku(state, skuSearch) : null), [state, skuSearch]);

  const copyText = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleExportBackup = () => {
    const json = exportBizBackup(state);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bizmitra-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportBackupFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const txt = await file.text();
      setState((prev) => mergeBizStates(prev, txt));
      setSyncMsg(ui('Backup merged safely.', 'बैकअप सफलतापूर्वक मर्ज हो गया।'));
    } catch {
      setSyncMsg(ui('Invalid backup JSON file.', 'अमान्य बैकअप फ़ाइल।'));
    }
    setTimeout(() => setSyncMsg(''), 3000);
  };

  const handleScanBarcodeImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
      setBarcodeStatus(ui('Barcode detector unavailable here; type SKU or barcode manually.', 'इस ब्राउज़र में बारकोड डिटेक्टर उपलब्ध नहीं है; SKU टाइप करें।'));
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const detector = new window.BarcodeDetector();
      const codes = await detector.detect(bitmap);
      bitmap.close?.();
      if (codes?.length && codes[0].rawValue) {
        const code = codes[0].rawValue.trim();
        setSkuSearch(code);
        setItemSku(code);
        setBarcodeStatus(`${ui('Detected', 'पहचाना गया')}: ${code}`);
      } else {
        setBarcodeStatus(ui('No barcode found in image.', 'इमेज में बारकोड नहीं मिला।'));
      }
    } catch {
      setBarcodeStatus(ui('Could not read barcode image.', 'बारकोड पढ़ा नहीं जा सका।'));
    }
  };

  const handleAnalyzeQuickText = (e) => {
    e.preventDefault();
    const parsed = parseBusinessEntryText(quickText, {
      parties: state.parties,
      projects: state.projects,
    });
    if (!parsed) return;
    setParsedDraft(parsed);
    setDraftProjectId(parsed.projectId || state.projects[0]?.id || '');
    setDraftPartyName(parsed.partyName || '');
    const initAmts = {};
    parsed.items.forEach((it, idx) => {
      initAmts[idx] = it.amount != null ? String(it.amount) : '';
    });
    setDraftAmounts(initAmts);
  };

  const handleConfirmQuickDraft = () => {
    if (!parsedDraft) return;
    let next = state;
    let targetPartyId = parsedDraft.partyId;
    if (!targetPartyId && draftPartyName.trim()) {
      const ensured = ensurePartyByName(next, draftPartyName.trim(), '', 'customer');
      next = ensured.state;
      targetPartyId = ensured.party?.id || '';
    }

    if (parsedDraft.actionKind === 'project_expense' && draftProjectId) {
      for (let i = 0; i < parsedDraft.items.length; i++) {
        const it = parsedDraft.items[i];
        const amt = Number(draftAmounts[i] ?? it.amount ?? 0);
        if (amt > 0 || it.description) {
          next = addProjectExpense(next, draftProjectId, {
            category: it.category,
            description: it.description,
            qty: it.qty,
            unit: it.unit,
            amount: amt,
          });
        }
      }
    } else if (targetPartyId) {
      const totalAmt = parsedDraft.items.reduce((s, it, i) => s + Math.max(0, Number(draftAmounts[i] ?? it.amount ?? 0)), 0);
      if (totalAmt > 0) {
        next = addKhataEvent(next, {
          partyId: targetPartyId,
          kind: parsedDraft.actionKind === 'payment_in' ? 'payment_in' : parsedDraft.actionKind === 'payment_out' ? 'payment_out' : 'debit',
          amount: totalAmt,
          mode: 'cash',
          note: parsedDraft.rawText.slice(0, 120),
        });
      }
    }
    setState(next);
    setQuickText('');
    setParsedDraft(null);
    setDraftAmounts({});
  };

  const handleCreateQuickQuote = (e) => {
    e.preventDefault();
    const qty = Number(quoteQty) || 1;
    const rate = Number(quoteRate) || 0;
    if (!quoteItemText.trim() && rate <= 0) return;
    const { state: next } = createQuotationFromNote(state, {
      title: quoteTitle.trim() || quoteParty.trim() || ui('Work Quotation', 'कार्य कोटेशन'),
      partyName: quoteParty.trim(),
      phone: quotePhone.trim(),
      gstRate: Number(quoteGst) || 0,
      taxType: quoteTaxType,
      rows: [{ item: quoteItemText.trim() || 'Work / Supply', qty, rateMin: rate, amount: roundMoney(qty * rate) }],
    });
    setState(next);
    setQuoteTitle('');
    setQuoteItemText('');
    setQuoteRate('');
  };

  const handleAddInventoryItem = (e) => {
    e.preventDefault();
    if (!itemName.trim()) return;
    setState((s) =>
      addOrUpdateInventoryItem(s, {
        name: itemName,
        sku: itemSku,
        barcode: itemSku,
        unit: itemUnit,
        purchaseRate: Number(itemBuyRate) || 0,
        sellingRate: Number(itemSellRate) || 0,
        stockQty: Number(itemStockQty) || 0,
      })
    );
    setItemName('');
    setItemSku('');
    setItemBuyRate('');
    setItemSellRate('');
    setItemStockQty('');
  };

  const handleAddPurchaseBill = (e) => {
    e.preventDefault();
    if (!pbItemName.trim()) return;
    const qty = Number(pbQty) || 1;
    const rate = Number(pbRate) || 0;
    const { state: next } = recordPurchaseBill(state, {
      supplierName: pbSupplier,
      billNo: pbBillNo,
      paidNow: pbPaidNow,
      items: [{ name: pbItemName, qty, purchaseRate: rate, amount: roundMoney(qty * rate) }],
    });
    setState(next);
    setPbBillNo('');
    setPbItemName('');
    setPbRate('');
  };

  const handlePrintInvoice = (inv) => {
    const biz = state.businessProfile || {};
    const rowsHtml = (inv.items || [])
      .map(
        (it, i) =>
          `<tr><td>${i + 1}</td><td>${it.item || ''}</td><td>${it.measure || '-'}</td><td>${[it.qty ?? '', it.unit || ''].filter(x => x !== '').join(' ')}</td><td>${it.rate == null ? '' : money(it.rate)}</td><td>${it.amount == null ? '' : money(it.amount)}</td></tr>`
      )
      .join('');
    const html = `<!doctype html><html><head><title>${inv.invoiceNo}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left;font-size:13px}th{background:#f1f5f9}.totals{margin-top:16px;text-align:right;font-size:14px}</style></head><body><h2>${biz.name || 'Tax / Work Invoice'}</h2><p>${biz.phone ? `Phone: ${biz.phone}` : ''} ${biz.gstin ? `| GSTIN: ${biz.gstin}` : ''}</p><hr/><p><strong>Invoice:</strong> ${inv.invoiceNo}${inv.partyName ? ` &nbsp; <strong>Party:</strong> ${inv.partyName}` : ''}${inv.phone ? ` (${inv.phone})` : ''}</p><table><thead><tr><th>#</th><th>Item</th><th>Size</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rowsHtml}</tbody></table><div class="totals"><div>Subtotal: ${money(inv.subtotal)}</div>${inv.cgst > 0 ? `<div>CGST (${inv.gstRate / 2}%): ${money(inv.cgst)}</div><div>SGST (${inv.gstRate / 2}%): ${money(inv.sgst)}</div>` : ''}${inv.igst > 0 ? `<div>IGST (${inv.gstRate}%): ${money(inv.igst)}</div>` : ''}<h3>Total: ${money(inv.total)}</h3>${biz.upiId ? `<p>UPI: ${biz.upiId}</p>` : ''}</div></body></html>`;
    const frame = document.createElement('iframe');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    frame.srcdoc = html;
    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } finally {
        setTimeout(() => frame.remove(), 2000);
      }
    };
    document.body.appendChild(frame);
  };

  const handleInvoicePdf = async (inv, share = false) => {
    try {
      const { exportTableToPdf } = await import('../utils/tableExport.js');
      const payload = businessDocumentPayload(state, { kind: 'invoice', id: inv.id }, { lang: inv.outputLang || lang });
      const { blob } = await exportTableToPdf(payload);
      const filename = `${inv.invoiceNo || 'Invoice'}.pdf`.replace(/[^\w.\-]/g, '_');
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      // Ignore user cancel
    }
  };

  const handleInvoiceWhatsApp = (inv) => {
    try {
      const payload = businessDocumentPayload(state, { kind: 'invoice', id: inv.id }, { lang: inv.outputLang || lang });
      const body = [payload.header.invocation, payload.header.title, ...payload.docBlocks.map(block => block.type === 'table'
        ? block.rows.map(row => row.join(' | ')).join('\n') : block.text)].filter(Boolean).join('\n');
      window.open(`https://wa.me/?text=${encodeURIComponent(body)}`, '_blank', 'noopener,noreferrer');
    } catch {
      // Fallback
    }
  };

  const tabs = [
    { id: 'quick', label: ui('Quick Entry', 'त्वरित एंट्री'), Icon: MessageSquareText },
    { id: 'quotes', label: `${ui('Quotations', 'कोटेशन')} (${activeQuotations.length})`, Icon: FileText },
    { id: 'projects', label: `${ui('Projects', 'प्रोजेक्ट')} (${activeProjects.length})`, Icon: FolderKanban },
    { id: 'khata', label: `${ui('Party Khata', 'पार्टी खाता')} (${activeParties.length})`, Icon: BookOpen },
    { id: 'invoices', label: `${ui('Invoices', 'इनवॉइस')} (${activeInvoices.length})`, Icon: Receipt },
    { id: 'inventory', label: `${ui('Inventory', 'स्टॉक')} (${activeItems.length})`, Icon: Package },
    { id: 'purchases', label: `${ui('Purchases', 'खरीद')} (${activePurchaseBills.length})`, Icon: ShoppingBag },
    { id: 'analytics', label: ui('Analytics', 'रिपोर्ट'), Icon: BarChart3 },
  ];

  return (
    <section className="rounded-3xl bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08)] overflow-hidden">
      <div className="px-4 py-4 sm:px-5 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold tracking-[0.06em] uppercase text-[#FF9500]">
              {ui('BIZMITRA WORKSPACE', 'बिज़मित्र कार्यक्षेत्र')}
            </div>
            <h2 className="text-[22px] font-bold tracking-tight text-black">
              {ui('Business Dashboard', 'बिज़नेस डैशबोर्ड')}
            </h2>
            {state.businessProfile?.name ? (
              <div className="mt-0.5 text-[13px] font-semibold text-[#6C6C70]">{state.businessProfile.name}</div>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setShowProfile((v) => !v)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-bold text-[#007AFF] cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>{ui('Profile & Backup', 'प्रोफ़ाइल व बैकअप')}</span>
          </button>
        </div>

        {showProfile && (
          <div className="mt-3 space-y-2.5 rounded-2xl bg-white border border-[#E4E8EC] p-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                value={state.businessProfile.name}
                onChange={(e) => setState((s) => ({ ...s, businessProfile: { ...s.businessProfile, name: e.target.value } }))}
                placeholder={ui('Business / Shop Name', 'दुकान / व्यवसाय का नाम')}
                className="px-2.5 py-2 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl"
              />
              <input
                type="text"
                value={state.businessProfile.phone}
                onChange={(e) => setState((s) => ({ ...s, businessProfile: { ...s.businessProfile, phone: e.target.value } }))}
                placeholder={ui('Phone', 'फ़ोन नंबर')}
                className="px-2.5 py-2 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl"
              />
              <input
                type="text"
                value={state.businessProfile.upiId}
                onChange={(e) => setState((s) => ({ ...s, businessProfile: { ...s.businessProfile, upiId: e.target.value } }))}
                placeholder={ui('UPI ID (for reminders)', 'UPI ID')}
                className="px-2.5 py-2 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl"
              />
              <input
                type="text"
                value={state.businessProfile.gstin}
                onChange={(e) => setState((s) => ({ ...s, businessProfile: { ...s.businessProfile, gstin: e.target.value.toUpperCase() } }))}
                placeholder={ui('GSTIN (optional)', 'GSTIN (वैकल्पिक)')}
                className="px-2.5 py-2 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl uppercase"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#F1F5F9]">
              <input ref={backupInputRef} type="file" accept="application/json,.json" className="hidden" onChange={handleImportBackupFile} />
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#17212B] text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{ui('Export Backup (.json)', 'बैकअप डाउनलोड (.json)')}</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[#0F172A] text-xs font-bold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{ui('Merge / Restore Backup', 'बैकअप मर्ज / पुनर्स्थापित करें')}</span>
              </button>
              {syncMsg && <span className="text-xs font-bold text-[#059669]">{syncMsg}</span>}
            </div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl bg-[#F2F2F7] px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: '#248A3D' }}><span className="h-2 w-2 rounded-full" style={{ background: '#34C759' }} />{ui('Receivable', 'लेना बाकी')}</div>
            <div className="mt-1 text-[24px] font-bold leading-tight text-black">{money(balances.totalReceivable)}</div>
          </div>
          <div className="rounded-2xl bg-[#F2F2F7] px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: '#C93400' }}><span className="h-2 w-2 rounded-full" style={{ background: '#FF9500' }} />{ui('Payable', 'देना बाकी')}</div>
            <div className="mt-1 text-[24px] font-bold leading-tight text-black">{money(balances.totalPayable)}</div>
          </div>
          <div className="rounded-2xl bg-[#F2F2F7] px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: '#0062CC' }}><span className="h-2 w-2 rounded-full" style={{ background: '#007AFF' }} />{ui('Active Projects', 'सक्रिय प्रोजेक्ट')}</div>
            <div className="mt-1 text-[24px] font-bold leading-tight text-black">{activeProjects.filter((p) => p.status === 'active').length}</div>
          </div>
          <div className="rounded-2xl bg-[#F2F2F7] px-3.5 py-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: '#D70015' }}><span className="h-2 w-2 rounded-full" style={{ background: '#FF3B30' }} />{ui('Low Stock', 'कम स्टॉक')}</div>
            <div className={`mt-1 text-[24px] font-bold leading-tight ${analytics.lowStockCount > 0 ? 'text-[#D70015]' : 'text-black'}`}>{analytics.lowStockCount}</div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-1.5 overflow-x-auto fm-no-scrollbar pb-0.5">
          {tabs.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`shrink-0 inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  active
                    ? 'bg-[#007AFF] text-white'
                    : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {tab === 'quick' && (
          <div className="space-y-3">
            <form onSubmit={handleAnalyzeQuickText} className="space-y-2">
              <label className="block text-xs font-extrabold text-[#17212B]">
                {ui(
                  'Quick Business Entry (Hindi / Hinglish / English)',
                  'त्वरित व्यवसाय एंट्री (हिंदी / हिंग्लिश / अंग्रेज़ी)'
                )}
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  placeholder={ui(
                    'e.g. Aaj Sharma ji ke project mein 12 cement bags, 8 labour hours aur 1500 transport laga',
                    'उदा: आज शर्मा जी के प्रोजेक्ट में 12 सीमेंट बैग, 8 लेबर और 1500 ट्रांसपोर्ट लगा'
                  )}
                  className="flex-1 px-3 py-2.5 text-xs sm:text-sm font-semibold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-[#0F172A]"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-xl bg-[#007AFF] hover:bg-[#0062CC] text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  {ui('Parse Entry', 'एंट्री जांचें')}
                </button>
              </div>
            </form>

            {parsedDraft && (
              <div className="rounded-2xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#0F172A]">
                    {ui('Confirm Extracted Entry', 'निकाली गई एंट्री की पुष्टि करें')} —{' '}
                    <span className="text-[#2F5BFF]">{parsedDraft.actionKind}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setParsedDraft(null)}
                    className="text-xs font-bold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                  >
                    {ui('Discard', 'हटाएं')}
                  </button>
                </div>

                {parsedDraft.ambiguities.length > 0 && (
                  <div className="rounded-xl bg-[#FFFBEB] border border-[#FCD34D] px-3 py-2 text-[11px] font-bold text-[#92400E] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>{parsedDraft.ambiguities.join(' · ')}</div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">
                      {ui('Party', 'पार्टी')}
                    </label>
                    <input
                      type="text"
                      value={draftPartyName}
                      onChange={(e) => setDraftPartyName(e.target.value)}
                      placeholder={ui('Party / Customer name', 'पार्टी का नाम')}
                      className="w-full px-2.5 py-1.5 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
                    />
                  </div>
                  {parsedDraft.actionKind === 'project_expense' && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">
                        {ui('Target Project', 'प्रोजेक्ट')}
                      </label>
                      <PickerSheet
                        label={ui('Target Project', 'प्रोजेक्ट')}
                        hideLabel
                        value={draftProjectId}
                        onChange={(val) => setDraftProjectId(val)}
                        options={[
                          { id: '', label: ui('-- Select Project --', '-- प्रोजेक्ट चुनें --') },
                          ...activeProjects.map((p) => ({ id: p.id, label: p.name })),
                        ]}
                        triggerClassName={pickerBtn}
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  {parsedDraft.items.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-white border border-[#E4E8EC] rounded-xl px-2.5 py-1.5 text-xs">
                      <span className="col-span-3 sm:col-span-2 font-bold uppercase text-[10px] text-[#475569]">{it.category}</span>
                      <span className="col-span-5 sm:col-span-6 font-bold text-[#0F172A] truncate">
                        {it.description} {it.qty > 1 || it.unit ? `(${it.qty} ${it.unit})` : ''}
                      </span>
                      <input
                        type="number"
                        value={draftAmounts[idx] ?? ''}
                        onChange={(e) => setDraftAmounts((prev) => ({ ...prev, [idx]: e.target.value }))}
                        placeholder={ui('Amount ₹', 'राशि ₹')}
                        className="col-span-4 px-2 py-1 text-xs font-extrabold bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
                      />
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleConfirmQuickDraft}
                  className="min-h-[38px] px-4 rounded-xl bg-[#123F32] hover:bg-[#0D2E25] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{ui('Confirm & Save Entry', 'पुष्टि करें और सहेजें')}</span>
                </button>
              </div>
            )}

            <p className="text-xs text-[#64748B]">
              {ui(
                'Any note or bill read in Note → Excel can be saved directly into Quotations or Purchase Bills.',
                'Note → Excel में पढ़ा गया कोई भी नोट या बिल सीधे कोटेशन या खरीद बिल में सहेजा जा सकता है।'
              )}
            </p>
          </div>
        )}

        {tab === 'quotes' && (
          <div className="space-y-4">
            <form onSubmit={handleCreateQuickQuote} className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-[#F8FAFC] border border-[#E4E8EC] rounded-2xl p-3">
              <input
                type="text"
                value={quoteTitle}
                onChange={(e) => setQuoteTitle(e.target.value)}
                placeholder={ui('Work / Quote title', 'काम का शीर्षक')}
                className="col-span-2 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
              />
              <input
                type="text"
                value={quoteParty}
                onChange={(e) => setQuoteParty(e.target.value)}
                placeholder={ui('Customer name', 'ग्राहक का नाम')}
                className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
              />
              <input
                type="text"
                value={quotePhone}
                onChange={(e) => setQuotePhone(e.target.value)}
                placeholder={ui('Phone', 'फ़ोन')}
                className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
              />
              <div className="col-span-1">
                <PickerSheet
                  label="GST"
                  hideLabel
                  value={quoteTaxType}
                  onChange={(val) => setQuoteTaxType(val)}
                  options={[
                    { id: 'none', label: ui('No GST', 'बिना GST') },
                    { id: 'cgst_sgst', label: 'CGST+SGST' },
                    { id: 'igst', label: 'IGST' },
                  ]}
                  triggerClassName={pickerBtn}
                />
              </div>
              <input
                type="number"
                value={quoteGst}
                onChange={(e) => setQuoteGst(e.target.value)}
                placeholder="GST %"
                className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
              />
              <input
                type="text"
                value={quoteItemText}
                onChange={(e) => setQuoteItemText(e.target.value)}
                placeholder={ui('Main item / scope', 'मुख्य कार्य / आइटम')}
                className="col-span-2 sm:col-span-3 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
              />
              <input
                type="number"
                value={quoteQty}
                onChange={(e) => setQuoteQty(e.target.value)}
                placeholder={ui('Qty', 'मात्रा')}
                className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
              />
              <input
                type="number"
                value={quoteRate}
                onChange={(e) => setQuoteRate(e.target.value)}
                placeholder={ui('Rate ₹', 'दर ₹')}
                className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
              />
              <button
                type="submit"
                className="col-span-2 sm:col-span-1 min-h-[38px] px-3 rounded-xl bg-[#17212B] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{ui('Add Quote', 'जोड़ें')}</span>
              </button>
            </form>

            {activeQuotations.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">
                {ui('No quotations yet. Create one above or save from Note → Excel.', 'अभी कोई कोटेशन नहीं है। ऊपर बनाएं या Note → Excel से सहेजें।')}
              </p>
            ) : (
              <div className="space-y-2">
                {activeQuotations.map((qt) => (
                  <div key={qt.id} className="rounded-2xl border border-[#E4E8EC] p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-extrabold text-[#2F5BFF]">{qt.quoteNo}</span>
                        <span className="text-xs sm:text-sm font-extrabold text-[#17212B] truncate">{qt.title}</span>
                        <span className="px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[10px] font-bold uppercase text-[#475569]">{qt.status}</span>
                      </div>
                      <div className="text-[11px] text-[#64748B] mt-0.5">
                        {qt.partyName || ui('Walk-in', 'ग्राहक')} · {qt.items.length} {ui('items', 'आइटम')} ·{' '}
                        <strong className="text-[#0F172A]">{money(qt.total)}</strong>
                      </div>
                      <AttachmentLinks sourceDocKey={qt.sourceDocKey} lang={lang} />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" aria-label={ui('Delete', 'हटाएं')} onClick={() => {
                        if (globalThis.confirm?.(`${ui('Quotations', 'कोटेशन')} · ${qt.quoteNo} · ${ui('Delete', 'हटाएं')}?`)) setState(previous => deleteBusinessDocument(previous, { kind: 'quotation', id: qt.id }).state);
                      }} className="px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white cursor-pointer"><Trash2 className="w-3 h-3" /></button>
                      <button
                        type="button"
                        onClick={() => copyText(qt.id, buildQuotationWhatsAppSummary({ quotation: qt, businessProfile: state.businessProfile, lang }))}
                        className="px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedId === qt.id ? ui('Copied', 'कॉपी हुआ') : 'WhatsApp'}</span>
                      </button>
                      {!qt.projectId && (
                        <button
                          type="button"
                          onClick={() => {
                            const { state: next, project } = convertQuotationToProject(state, qt.id);
                            setState(next);
                            if (project) {
                              setSelectedProjectId(project.id);
                              setTab('projects');
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-[#EEF3FA] text-[#1E3A5F] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{ui('Start Project', 'प्रोजेक्ट शुरू करें')}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                      {!qt.invoiceId && (
                        <button
                          type="button"
                          onClick={() => {
                            const { state: next } = createInvoiceFromQuotation(state, qt.id);
                            setState(next);
                            setTab('invoices');
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-[#123F32] text-white text-[11px] font-extrabold cursor-pointer"
                        >
                          {ui('Make Invoice', 'इनवॉइस बनाएं')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'projects' && (
          <div className="space-y-3">
            {activeProjects.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">
                {ui('Convert any quotation into a project to track materials, labour, advances, and profit.', 'लागत और मुनाफा ट्रैक करने के लिए किसी कोटेशन को प्रोजेक्ट में बदलें।')}
              </p>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {activeProjects.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedProjectId(p.id)}
                        className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                          activeProject?.id === p.id
                            ? 'bg-[#17212B] text-white'
                            : 'bg-[#F1F5F9] text-[#334155]'
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                  {activeProject && (
                    <button
                      type="button"
                      aria-label={ui('Delete', 'हटाएं')}
                      onClick={() => {
                        if (globalThis.confirm?.(`${ui('Projects', 'प्रोजेक्ट')} · ${activeProject.name} · ${ui('Delete', 'हटाएं')}?`)) {
                          setState(previous => deleteProject(previous, activeProject.id).state);
                          setSelectedProjectId('');
                        }
                      }}
                      className="shrink-0 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {activeProject && (() => {
                  const sum = summarizeProject(activeProject);
                  return (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E8EC] p-2.5">
                          <div className="text-[10px] font-bold uppercase text-[#64748B]">{ui('Quoted', 'कोटेशन')}</div>
                          <div className="text-sm font-extrabold">{money(sum.quotedTotal)}</div>
                        </div>
                        <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E8EC] p-2.5">
                          <div className="text-[10px] font-bold uppercase text-[#64748B]">{ui('Expenses', 'खर्च')}</div>
                          <div className="text-sm font-extrabold">{money(sum.expenseTotal)}</div>
                        </div>
                        <div className="rounded-xl bg-[#F8FAFC] border border-[#E4E8EC] p-2.5">
                          <div className="text-[10px] font-bold uppercase text-[#64748B]">{ui('Advances', 'अग्रिम प्राप्त')}</div>
                          <div className="text-sm font-extrabold">{money(sum.advanceTotal)}</div>
                        </div>
                        <div className="rounded-xl bg-[#EAF5F0] border border-[#D5EADF] p-2.5">
                          <div className="text-[10px] font-bold uppercase text-[#36765D]">{ui('Net Margin', 'शुद्ध बचत')}</div>
                          <div className="text-sm font-extrabold text-[#145D43]">{money(sum.netProfit)}</div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-2xl border border-[#E4E8EC] p-3 space-y-2">
                          <div className="text-xs font-extrabold text-[#17212B]">{ui('Add Expense', 'खर्च जोड़ें')}</div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <PickerSheet
                              label={ui('Category', 'श्रेणी')}
                              hideLabel
                              value={expCategory}
                              onChange={(val) => setExpCategory(val)}
                              options={[
                                { id: 'material', label: ui('Material', 'सामग्री') },
                                { id: 'labour', label: ui('Labour', 'मजदूरी') },
                                { id: 'transport', label: ui('Transport', 'ट्रांसपोर्ट') },
                                { id: 'vendor', label: ui('Vendor', 'वेंडर') },
                                { id: 'other', label: ui('Other', 'अन्य') },
                              ]}
                              triggerClassName={pickerBtn}
                            />
                            <input type="text" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder={ui('Details', 'विवरण')} className="px-2 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl" />
                            <input type="number" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} placeholder="₹" className="px-2 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl" />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (!expDesc.trim() && !(Number(expAmount) > 0)) return;
                              setState((s) => addProjectExpense(s, activeProject.id, { category: expCategory, description: expDesc, amount: Number(expAmount) || 0 }));
                              setExpDesc('');
                              setExpAmount('');
                            }}
                            className="w-full py-2 rounded-xl bg-[#17212B] text-white text-xs font-extrabold cursor-pointer"
                          >
                            {ui('Log Expense', 'खर्च दर्ज करें')}
                          </button>
                        </div>

                        <div className="rounded-2xl border border-[#E4E8EC] p-3 space-y-2">
                          <div className="text-xs font-extrabold text-[#17212B]">{ui('Record Advance / Payment', 'अग्रिम / भुगतान दर्ज करें')}</div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <input type="number" value={advAmount} onChange={(e) => setAdvAmount(e.target.value)} placeholder="₹" className="px-2 py-1.5 text-xs font-bold bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl" />
                            <PickerSheet
                              label={ui('Payment Mode', 'भुगतान माध्यम')}
                              hideLabel
                              value={advMode}
                              onChange={(val) => setAdvMode(val)}
                              options={[
                                { id: 'upi', label: 'UPI' },
                                { id: 'cash', label: ui('Cash', 'नकद') },
                                { id: 'bank', label: ui('Bank', 'बैंक') },
                              ]}
                              triggerClassName={pickerBtn}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (!(Number(advAmount) > 0)) return;
                              setState((s) => addProjectAdvance(s, activeProject.id, { amount: Number(advAmount), mode: advMode }));
                              setAdvAmount('');
                            }}
                            className="w-full py-2 rounded-xl bg-[#123F32] text-white text-xs font-extrabold cursor-pointer"
                          >
                            {ui('Add Advance', 'भुगतान जोड़ें')}
                          </button>
                        </div>
                      </div>

                      {(activeProject.expenses || []).filter(ex => !ex.deletedAt).length > 0 && (
                        <div className="divide-y divide-[#E6E9ED] border border-[#E4E8EC] rounded-2xl">
                          {(activeProject.expenses || []).filter(ex => !ex.deletedAt).slice(0, 20).map((ex) => (
                            <div key={ex.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                              <div>
                                <span className="font-bold uppercase text-[10px] text-[#64748B] mr-2">{ex.category}</span>
                                <span className="font-bold text-[#0F172A]">{ex.description}</span>
                                <AttachmentLinks sourceDocKey={ex.sourceDocKey} lang={lang} />
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-[#0F172A]">{money(ex.amount)}</span>
                                <button
                                  type="button"
                                  aria-label={ui('Delete', 'हटाएं')}
                                  onClick={() => setState((s) => deleteProjectExpense(s, activeProject.id, ex.id))}
                                  className="text-[#64748B] hover:text-[#B91C1C] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {(activeProject.advances || []).filter(adv => !adv.deletedAt).length > 0 && (
                        <div className="divide-y divide-[#E6E9ED] border border-[#E4E8EC] rounded-2xl">
                          {(activeProject.advances || []).filter(adv => !adv.deletedAt).slice(0, 20).map((adv) => (
                            <div key={adv.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                              <div>
                                <span className="font-bold uppercase text-[10px] text-[#145D43] mr-2">{adv.mode}</span>
                                <span className="font-bold text-[#0F172A]">{ui('Advances', 'अग्रिम प्राप्त')}</span>
                                <AttachmentLinks sourceDocKey={adv.sourceDocKey} lang={lang} />
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-[#145D43]">{money(adv.amount)}</span>
                                <button
                                  type="button"
                                  aria-label={ui('Revert', 'निरस्त करें')}
                                  onClick={() => {
                                    if (globalThis.confirm?.(`${ui('Advances', 'अग्रिम प्राप्त')} · ${money(adv.amount)} · ${ui('Delete', 'हटाएं')}?`)) {
                                      setState((s) => revertProjectAdvance(s, activeProject.id, adv.id));
                                    }
                                  }}
                                  className="text-[#64748B] hover:text-[#B91C1C] cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}

        {tab === 'khata' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-[#E4E8EC] p-3 space-y-2 bg-[#F8FAFC]">
                <div className="text-xs font-extrabold text-[#17212B]">{ui('Add Party (Customer / Vendor)', 'नई पार्टी जोड़ें')}</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <input type="text" value={newPartyName} onChange={(e) => setNewPartyName(e.target.value)} placeholder={ui('Name', 'नाम')} className="px-2.5 py-1.5 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
                  <input type="text" value={newPartyPhone} onChange={(e) => setNewPartyPhone(e.target.value)} placeholder={ui('Phone', 'फ़ोन')} className="px-2.5 py-1.5 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
                  <PickerSheet
                    label={ui('Party Type', 'पार्टी प्रकार')}
                    hideLabel
                    value={newPartyKind}
                    onChange={(val) => setNewPartyKind(val)}
                    options={[
                      { id: 'customer', label: ui('Customer', 'ग्राहक') },
                      { id: 'vendor', label: ui('Vendor', 'वेंडर') },
                      { id: 'both', label: ui('Both', 'दोनों') },
                    ]}
                    triggerClassName={pickerBtn}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!newPartyName.trim()) return;
                    setState((s) => addOrUpdateParty(s, { name: newPartyName, phone: newPartyPhone, kind: newPartyKind }));
                    setNewPartyName('');
                    setNewPartyPhone('');
                  }}
                  className="px-3 py-2 rounded-xl bg-[#17212B] text-white text-xs font-extrabold cursor-pointer"
                >
                  {ui('Save Party', 'पार्टी सहेजें')}
                </button>
              </div>

              <div className="rounded-2xl border border-[#E4E8EC] p-3 space-y-2 bg-[#F8FAFC]">
                <div className="text-xs font-extrabold text-[#17212B]">{ui('Post Khata Entry', 'खाता एंट्री दर्ज करें')}</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <PickerSheet
                    label={ui('Party', 'पार्टी')}
                    hideLabel
                    value={khataPartyId || activeParties[0]?.id || ''}
                    onChange={(val) => setKhataPartyId(val)}
                    placeholder={ui('Add party first', 'पहले पार्टी जोड़ें')}
                    options={activeParties.length
                      ? activeParties.map((p) => ({ id: p.id, label: p.name }))
                      : [{ id: '', label: ui('Add party first', 'पहले पार्टी जोड़ें') }]}
                    triggerClassName={pickerBtn}
                  />
                  <PickerSheet
                    label={ui('Entry Type', 'एंट्री प्रकार')}
                    hideLabel
                    value={khataKind}
                    onChange={(val) => setKhataKind(val)}
                    options={[
                      { id: 'debit', label: ui('You Gave / Billed', 'उधार दिया / बिल') },
                      { id: 'payment_in', label: ui('Payment Received', 'भुगतान मिला') },
                      { id: 'credit', label: ui('Vendor Bill', 'वेंडर बिल') },
                      { id: 'payment_out', label: ui('Paid Vendor', 'वेंडर को दिया') },
                    ]}
                    triggerClassName={pickerBtn}
                  />
                  <input type="number" value={khataAmount} onChange={(e) => setKhataAmount(e.target.value)} placeholder="₹" className="px-2 py-1.5 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
                  <PickerSheet
                    label={ui('Payment Mode', 'माध्यम')}
                    hideLabel
                    value={khataMode}
                    onChange={(val) => setKhataMode(val)}
                    options={[
                      { id: 'cash', label: ui('Cash', 'नकद') },
                      { id: 'upi', label: 'UPI' },
                      { id: 'bank', label: ui('Bank', 'बैंक') },
                    ]}
                    triggerClassName={pickerBtn}
                  />
                </div>
                <div className="flex gap-1.5">
                  <input type="text" value={khataNote} onChange={(e) => setKhataNote(e.target.value)} placeholder={ui('Note (optional)', 'टिप्पणी')} className="flex-1 px-2.5 py-1.5 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
                  <button
                    type="button"
                    onClick={() => {
                      const pid = khataPartyId || activeParties[0]?.id;
                      if (!pid || !(Number(khataAmount) > 0)) return;
                      setState((s) => addKhataEvent(s, { partyId: pid, kind: khataKind, amount: Number(khataAmount), mode: khataMode, note: khataNote }));
                      setKhataAmount('');
                      setKhataNote('');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#123F32] text-white text-xs font-extrabold cursor-pointer"
                  >
                    {ui('Post', 'दर्ज करें')}
                  </button>
                </div>
              </div>
            </div>

            {khataMsg && (
              <div role="alert" className="rounded-xl border border-[#FCD34D] bg-[#FFFBEB] px-3 py-2 text-xs font-semibold text-[#92400E]">
                {khataMsg}
              </div>
            )}

            <div className="space-y-2">
              {balances.rows.map(({ party, balance, eventCount }) => (
                <div key={party.id} className="rounded-2xl border border-[#E4E8EC] p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs sm:text-sm font-extrabold text-[#17212B]">
                      {party.name} <span className="text-[10px] font-bold uppercase text-[#64748B] ml-1">{party.kind}</span>
                    </div>
                    <div className="text-[11px] text-[#64748B]">{party.phone || ui('No phone', 'फ़ोन नहीं')} · {eventCount} {ui('entries', 'एंट्री')}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-extrabold ${balance > 0 ? 'text-[#145D43]' : balance < 0 ? 'text-[#B91C1C]' : 'text-[#475569]'}`}>
                      {balance > 0 ? `${ui('Due', 'लेना')} ${money(balance)}` : balance < 0 ? `${ui('Pay', 'देना')} ${money(Math.abs(balance))}` : ui('Settled', 'बराबर')}
                    </span>
                    {balance > 0 && (
                      <button
                        type="button"
                        onClick={() => copyText(party.id, buildPartyWhatsAppReminder({ party, balance, businessProfile: state.businessProfile, lang }))}
                        className="px-2.5 py-1 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold cursor-pointer"
                      >
                        {copiedId === party.id ? ui('Copied', 'कॉपी हुआ') : ui('Reminder', 'रिमाइंडर')}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={ui('Delete', 'हटाएं')}
                      onClick={() => {
                        setKhataMsg('');
                        const check = deleteParty(state, party.id, { protectLinked: true });
                        if (!check.deleted) {
                          setKhataMsg(ui('Void or delete linked entries/documents before removing this party.', 'इस पार्टी को हटाने से पहले जुड़ी एंट्री/दस्तावेज़ निरस्त या डिलीट करें।'));
                          return;
                        }
                        if (globalThis.confirm?.(`${party.name} · ${ui('Delete', 'हटाएं')}?`)) {
                          setState(previous => deleteParty(previous, party.id, { protectLinked: true }).state);
                          if (khataPartyId === party.id) setKhataPartyId('');
                        }
                      }}
                      className="px-2.5 py-1 rounded-xl border border-[#CBD5E1] bg-white cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {state.khataEvents.length > 0 && (
              <div className="rounded-2xl border border-[#E4E8EC] divide-y divide-[#E6E9ED]">
                {state.khataEvents.slice(0, 15).map((ev) => {
                  const pName = state.parties.find((p) => p.id === ev.partyId)?.name || 'Party';
                  const isVoided = state.khataEvents.some((other) => other.kind === 'void' && other.voidOfId === ev.id);
                  return (
                    <div key={ev.id} className={`px-3 py-2 flex items-center justify-between text-xs ${isVoided ? 'opacity-45 line-through' : ''}`}>
                      <div>
                        <span className="font-bold text-[#0F172A]">{pName}</span>
                        <span className="text-[#64748B] ml-2">{ev.kind} · {ev.note || ev.mode}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold">{ev.kind === 'void' ? 'VOID' : money(ev.amount)}</span>
                        {ev.kind !== 'void' && !isVoided && (
                          <button
                            type="button"
                            onClick={() => setState((s) => voidKhataEvent(s, ev.id))}
                            title={ui('Void entry', 'एंट्री निरस्त करें')}
                            className="text-[#64748B] hover:text-[#B91C1C] cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'invoices' && (
          <div className="space-y-2">
            {activeInvoices.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">
                {ui('Create an invoice from any quotation in the Quotations tab.', 'इनवॉइस बनाने के लिए कोटेशन टैब से "Make Invoice" चुनें।')}
              </p>
            ) : (
              activeInvoices.map((inv) => {
                const due = roundMoney(Math.max(0, inv.total - inv.paidAmount));
                return (
                  <div key={inv.id} className="rounded-2xl border border-[#E4E8EC] p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-[#2F5BFF]">{inv.invoiceNo}</span>
                        <span className="text-xs sm:text-sm font-extrabold text-[#17212B]">{inv.partyName || inv.title || ui('Customer', 'ग्राहक')}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          inv.status === 'paid' ? 'bg-[#EAF5F0] text-[#145D43]' : 'bg-[#FFFBEB] text-[#92400E]'
                        }`}>
                          {inv.status}
                        </span>
                      </div>
                      <AttachmentLinks sourceDocKey={inv.sourceDocKey || state.quotations.find(row => row.id === inv.quotationId)?.sourceDocKey} lang={lang} />
                      <div className="text-[11px] text-[#64748B] mt-0.5">
                        {ui('Total', 'कुल')}: <strong>{money(inv.total)}</strong> · {ui('Paid', 'प्राप्त')}: {money(inv.paidAmount)} · {ui('Due', 'बकाया')}: {money(due)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {due > 0 && (
                        <button
                          type="button"
                          onClick={() => setState((s) => recordInvoicePayment(s, inv.id, { amount: due, mode: 'upi' }))}
                          className="px-2.5 py-1.5 rounded-xl bg-[#123F32] text-white text-[11px] font-extrabold cursor-pointer"
                        >
                          {ui('Mark Paid', 'भुगतान पूर्ण')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleInvoicePdf(inv, false)}
                        className="px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInvoiceWhatsApp(inv)}
                        className="px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrintInvoice(inv)}
                        className="px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{ui('Print', 'प्रिंट')}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={ui('Delete', 'हटाएं')}
                        onClick={() => {
                          if (globalThis.confirm?.(`${ui('Invoices', 'इनवॉइस')} · ${inv.invoiceNo} · ${ui('Delete', 'हटाएं')}?`)) {
                            setState(previous => deleteBusinessDocument(previous, { kind: 'invoice', id: inv.id }, { protectLinked: true, confirmPaid: true }).state);
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'inventory' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 bg-[#F8FAFC] border border-[#E4E8EC] rounded-2xl p-2.5">
              <input ref={barcodeImgInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleScanBarcodeImage} />
              <input
                type="text"
                value={skuSearch}
                onChange={(e) => setSkuSearch(e.target.value)}
                placeholder={ui('Lookup by SKU, Barcode, or Item name', 'SKU, बारकोड या आइटम नाम से खोजें')}
                className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl"
              />
              <button
                type="button"
                onClick={() => barcodeImgInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ScanBarcode className="w-3.5 h-3.5" />
                <span>{ui('Scan Barcode', 'बारकोड स्कैन')}</span>
              </button>
              {barcodeStatus && <span className="text-[11px] font-bold text-[#475569]">{barcodeStatus}</span>}
              {barcodeHit && (
                <span className="text-xs font-extrabold text-[#123F32]">
                  {barcodeHit.name}: {barcodeHit.stockQty} {barcodeHit.unit} ({money(barcodeHit.sellingRate)})
                </span>
              )}
            </div>

            <form onSubmit={handleAddInventoryItem} className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-[#F8FAFC] border border-[#E4E8EC] rounded-2xl p-3">
              <input type="text" value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder={ui('Item name', 'आइटम का नाम')} className="col-span-2 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="text" value={itemSku} onChange={(e) => setItemSku(e.target.value)} placeholder={ui('SKU / Barcode', 'SKU / बारकोड')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="text" value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} placeholder={ui('Unit', 'इकाई')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="number" value={itemBuyRate} onChange={(e) => setItemBuyRate(e.target.value)} placeholder={ui('Buy ₹', 'खरीद ₹')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="number" value={itemSellRate} onChange={(e) => setItemSellRate(e.target.value)} placeholder={ui('Sell ₹', 'बिक्री ₹')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="number" value={itemStockQty} onChange={(e) => setItemStockQty(e.target.value)} placeholder={ui('Opening stock', 'शुरुआती स्टॉक')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <button type="submit" className="col-span-1 sm:col-span-2 px-3 py-2 rounded-xl bg-[#17212B] text-white text-xs font-extrabold cursor-pointer">
                {ui('Save Item', 'आइटम सहेजें')}
              </button>
            </form>

            {activeItems.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">
                {ui('No inventory items yet. Add items above or save a supplier Purchase Bill.', 'अभी कोई स्टॉक आइटम नहीं है। ऊपर जोड़ें या खरीद बिल दर्ज करें।')}
              </p>
            ) : (
              <div className="space-y-2">
                {activeItems.map((it) => {
                  const low = Number(it.stockQty) <= Number(it.lowStockThreshold ?? 5);
                  const margin = roundMoney((it.sellingRate || 0) - (it.purchaseRate || 0));
                  return (
                    <div key={it.id} className="rounded-2xl border border-[#E4E8EC] p-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs sm:text-sm font-extrabold text-[#17212B]">{it.name}</span>
                          {it.sku && <span className="px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[10px] font-bold text-[#475569]">{it.sku}</span>}
                          {low && <span className="px-2 py-0.5 rounded-full bg-[#FFF1F2] text-[10px] font-extrabold text-[#BE123C]">{ui('Low Stock', 'कम स्टॉक')}</span>}
                        </div>
                        <div className="text-[11px] text-[#64748B] mt-0.5">
                          {ui('Stock', 'स्टॉक')}: <strong>{it.stockQty} {it.unit}</strong> · {ui('Buy', 'खरीद')}: {money(it.purchaseRate)} · {ui('Sell', 'बिक्री')}: {money(it.sellingRate)} · {ui('Margin', 'मार्जिन')}: {money(margin)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setState((s) => recordStockMovement(s, { itemId: it.id, kind: 'sale_out', deltaQty: 1, unitRate: it.sellingRate, note: 'Quick sale -1' }))}
                          className="px-2.5 py-1 rounded-xl border border-[#CBD5E1] bg-white text-[11px] font-bold cursor-pointer"
                        >
                          -1 {ui('Sale', 'बिक्री')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setState((s) => recordStockMovement(s, { itemId: it.id, kind: 'return_in', deltaQty: 1, unitRate: it.purchaseRate, note: 'Restock +1' }))}
                          className="px-2.5 py-1 rounded-xl bg-[#EAF5F0] text-[#145D43] text-[11px] font-extrabold cursor-pointer"
                        >
                          +1 {ui('Stock', 'स्टॉक')}
                        </button>
                        <button
                          type="button"
                          aria-label={ui('Delete', 'हटाएं')}
                          onClick={() => {
                            if (globalThis.confirm?.(`${it.name} · ${ui('Delete', 'हटाएं')}?`)) {
                              setState((s) => deleteInventoryItem(s, it.id));
                            }
                          }}
                          className="px-2.5 py-1 rounded-xl border border-[#CBD5E1] bg-white cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'purchases' && (
          <div className="space-y-4">
            <form onSubmit={handleAddPurchaseBill} className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-[#F8FAFC] border border-[#E4E8EC] rounded-2xl p-3">
              <input type="text" value={pbSupplier} onChange={(e) => setPbSupplier(e.target.value)} placeholder={ui('Supplier name', 'सप्लायर का नाम')} className="col-span-2 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="text" value={pbBillNo} onChange={(e) => setPbBillNo(e.target.value)} placeholder={ui('Bill No.', 'बिल नंबर')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="text" value={pbItemName} onChange={(e) => setPbItemName(e.target.value)} placeholder={ui('Item name', 'आइटम')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="number" value={pbQty} onChange={(e) => setPbQty(e.target.value)} placeholder={ui('Qty', 'मात्रा')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <input type="number" value={pbRate} onChange={(e) => setPbRate(e.target.value)} placeholder={ui('Buy Rate ₹', 'खरीद दर ₹')} className="col-span-1 px-2.5 py-2 text-xs font-bold bg-white border border-[#CBD5E1] rounded-xl" />
              <label className="col-span-1 sm:col-span-2 inline-flex items-center gap-1.5 text-xs font-bold text-[#334155] px-1">
                <input type="checkbox" checked={pbPaidNow} onChange={(e) => setPbPaidNow(e.target.checked)} className="rounded accent-[#123F32]" />
                <span>{ui('Paid immediately', 'तुरंत भुगतान किया')}</span>
              </label>
              <button type="submit" className="col-span-1 sm:col-span-2 py-2 px-3 rounded-xl bg-[#123F32] text-white text-xs font-extrabold cursor-pointer">
                {ui('Record Purchase & Add Stock', 'खरीद दर्ज करें और स्टॉक जोड़ें')}
              </button>
            </form>

            {activePurchaseBills.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">
                {ui('No purchase bills recorded yet.', 'अभी कोई खरीद बिल दर्ज नहीं है।')}
              </p>
            ) : (
              <div className="space-y-2">
                {activePurchaseBills.map((pb) => (
                  <div key={pb.id} className="rounded-2xl border border-[#E4E8EC] p-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-extrabold text-[#2F5BFF] mr-2">{pb.billNo}</span>
                      <span className="font-extrabold text-[#17212B]">{pb.supplierName}</span>
                      <span className="text-[#64748B] ml-2">({pb.items.length} {ui('items', 'आइटम')})</span>
                      <AttachmentLinks sourceDocKey={pb.sourceDocKey} lang={lang} />
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="font-extrabold text-[#0F172A]">{money(pb.total)}</div>
                      <button
                        type="button"
                        aria-label={ui('Delete', 'हटाएं')}
                        onClick={() => {
                          if (globalThis.confirm?.(`${pb.billNo} · ${pb.supplierName} · ${ui('Delete', 'हटाएं')}?`)) {
                            setState((s) => deletePurchaseBill(s, pb.id));
                          }
                        }}
                        className="px-2.5 py-1 rounded-xl border border-[#CBD5E1] bg-white cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'analytics' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E4E8EC] p-3">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">{ui('Total Billed', 'कुल बिलिंग')}</div>
                <div className="text-base font-extrabold text-[#0F172A]">{money(analytics.totalBilledRevenue)}</div>
              </div>
              <div className="rounded-2xl bg-[#EAF5F0] border border-[#D5EADF] p-3">
                <div className="text-[10px] font-bold uppercase text-[#36765D]">{ui('Collected', 'कुल प्राप्ति')}</div>
                <div className="text-base font-extrabold text-[#145D43]">{money(analytics.totalCollected)}</div>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E4E8EC] p-3">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">{ui('Purchase Spend', 'खरीद खर्च')}</div>
                <div className="text-base font-extrabold text-[#0F172A]">{money(analytics.totalPurchaseSpend)}</div>
              </div>
              <div className="rounded-2xl bg-[#EEF3FA] border border-[#DDE6F1] p-3">
                <div className="text-[10px] font-bold uppercase text-[#4B6380]">{ui('Project Net Profit', 'प्रोजेक्ट शुद्ध लाभ')}</div>
                <div className="text-base font-extrabold text-[#1E3A5F]">{money(analytics.totalProjectNetProfit)}</div>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E4E8EC] p-3">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">{ui('Stock Cost Value', 'स्टॉक लागत मूल्य')}</div>
                <div className="text-base font-extrabold text-[#0F172A]">{money(analytics.totalStockValueCost)}</div>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E4E8EC] p-3">
                <div className="text-[10px] font-bold uppercase text-[#64748B]">{ui('Stock Retail Value', 'स्टॉक बिक्री मूल्य')}</div>
                <div className="text-base font-extrabold text-[#0F172A]">{money(analytics.totalStockValueRetail)}</div>
              </div>
            </div>

            {analytics.itemMargins.length > 0 && (
              <div className="rounded-2xl border border-[#E4E8EC] divide-y divide-[#E6E9ED]">
                <div className="px-3 py-2 bg-[#F8FAFC] text-[10px] font-extrabold uppercase text-[#64748B] flex justify-between">
                  <span>{ui('Item Margin Breakdown', 'आइटम लाभ विवरण')}</span>
                  <span>{ui('Unit Margin', 'प्रति इकाई लाभ')}</span>
                </div>
                {analytics.itemMargins.slice(0, 12).map((m) => (
                  <div key={m.id} className="px-3 py-2 flex items-center justify-between text-xs">
                    <span className="font-bold text-[#0F172A]">{m.name} ({m.stockQty} {m.unit})</span>
                    <span className="font-extrabold text-[#145D43]">{money(m.marginPerUnit)} ({m.marginPct}%)</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
