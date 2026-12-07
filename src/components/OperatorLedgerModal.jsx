import React, { useMemo, useState } from 'react';
import { X, Plus, Trash2, Download, IndianRupee } from 'lucide-react';
import {
  DEFAULT_SERVICE_PRESETS,
  addLedgerEntry,
  exportLedgerCsv,
  removeLedgerEntry,
  summarizeLedger,
} from '../utils/operatorLedger';

export default function OperatorLedgerModal({ open, onClose, entries = [], setEntries, lang = 'en' }) {
  const isHi = lang === 'hi';
  const [service, setService] = useState('Form Fill');
  const [amount, setAmount] = useState('100');
  const [mode, setMode] = useState('cash');
  const [note, setNote] = useState('');

  const summary = useMemo(() => summarizeLedger(entries), [entries]);

  if (!open) return null;

  const handleAdd = (e) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) return;
    setEntries((prev) => addLedgerEntry(prev, { service, amount: num, mode, note }));
    setNote('');
  };

  const handleExportCsv = () => {
    const csv = exportLedgerCsv(entries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `formmitra-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-[#CBD5E1] rounded-3xl max-w-lg w-full p-5 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[#0F172A] text-white flex items-center justify-center shrink-0">
              <IndianRupee className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#0F172A]">
                {isHi ? 'ऑपरेटर कमाई खाता' : 'Operator Earnings Ledger'}
              </h3>
              <p className="text-[11px] text-[#64748B]">
                {isHi ? 'रोज़ की नकद और UPI एंट्री (फोन/PC में सुरक्षित)' : 'Daily Cash & UPI job register saved locally'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ledger"
            className="p-1.5 rounded-full bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-2xl p-2.5">
            <div className="text-[10px] font-bold uppercase text-[#047857]">{isHi ? 'आज की कमाई' : 'Today'}</div>
            <div className="text-lg font-extrabold text-[#0F172A]">₹{summary.todayTotal}</div>
            <div className="text-[10px] font-semibold text-[#047857]">{summary.todayCount} {isHi ? 'काम' : 'jobs'}</div>
          </div>
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-2.5">
            <div className="text-[10px] font-bold uppercase text-[#64748B]">{isHi ? 'नकद / UPI' : 'Cash / UPI'}</div>
            <div className="text-xs font-extrabold text-[#0F172A] mt-1">₹{summary.todayCash} Cash</div>
            <div className="text-xs font-extrabold text-[#0284C7]">₹{summary.todayUpi} UPI</div>
          </div>
          <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-2xl p-2.5">
            <div className="text-[10px] font-bold uppercase text-[#1D4ED8]">{isHi ? 'इस महीने' : 'This Month'}</div>
            <div className="text-lg font-extrabold text-[#0F172A]">₹{summary.monthTotal}</div>
          </div>
        </div>

        {/* Quick Preset Chips + Entry Form */}
        <form onSubmit={handleAdd} className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-3 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {DEFAULT_SERVICE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setService(p.en);
                  setAmount(String(p.defaultFee));
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                  service === p.en
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white text-[#334155] border-[#CBD5E1]'
                }`}
              >
                {isHi ? p.hi : p.en} (₹{p.defaultFee})
              </button>
            ))}
          </div>
          <div className="grid grid-cols-12 gap-2">
            <input
              type="text"
              value={service}
              onChange={(e) => setService(e.target.value)}
              placeholder={isHi ? 'काम का नाम' : 'Service'}
              className="col-span-5 px-2.5 py-2 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold"
            />
            <input
              type="number"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="₹"
              className="col-span-3 px-2.5 py-2 rounded-xl border border-[#CBD5E1] bg-white text-xs font-bold"
            />
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="col-span-4 px-2 py-2 rounded-xl border border-[#CBD5E1] bg-white text-xs font-bold"
            >
              <option value="cash">{isHi ? 'नकद (Cash)' : 'Cash'}</option>
              <option value="upi">UPI</option>
            </select>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={isHi ? 'वैकल्पिक नोट (जैसे SSC फॉर्म)' : 'Optional note (e.g. SSC form)'}
              className="flex-1 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-extrabold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isHi ? 'जोड़ें' : 'Add'}</span>
            </button>
          </div>
        </form>

        {/* Recent Entries */}
        <div className="flex items-center justify-between text-xs font-extrabold text-[#334155]">
          <span>{isHi ? `हाल की एंट्री (${entries.length})` : `Recent Jobs (${entries.length})`}</span>
          {entries.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0284C7] hover:underline cursor-pointer"
            >
              <Download className="w-3 h-3" />
              <span>Export CSV</span>
            </button>
          )}
        </div>

        <div className="overflow-y-auto space-y-1.5 flex-1 pr-1 max-h-48">
          {entries.length === 0 ? (
            <p className="text-xs text-center text-[#64748B] py-4">
              {isHi ? 'अभी कोई एंट्री नहीं है।' : 'No ledger entries logged yet.'}
            </p>
          ) : (
            entries.slice(0, 40).map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-[#0F172A] truncate">
                    {e.service}{e.note ? ` — ${e.note}` : ''}
                  </div>
                  <div className="text-[10px] text-[#64748B]">
                    {new Date(e.timestamp).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} • {e.mode === 'upi' ? 'UPI' : 'Cash'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-extrabold text-[#047857]">₹{e.amount}</span>
                  <button
                    type="button"
                    onClick={() => setEntries((prev) => removeLedgerEntry(prev, e.id))}
                    aria-label="Remove entry"
                    className="p-1 text-[#94A3B8] hover:text-[#DC2626] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
