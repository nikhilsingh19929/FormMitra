import React, { useMemo, useState } from 'react';
import {
  X, Plus, Trash2, Download, IndianRupee, Search, Wallet,
  Smartphone, CalendarDays, ChevronDown, Check, ArrowUpRight,
} from 'lucide-react';
import {
  DEFAULT_SERVICE_PRESETS,
  addLedgerEntry,
  exportLedgerCsv,
  removeLedgerEntry,
  summarizeLedger,
} from '../utils/operatorLedger';

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

export default function OperatorLedgerModal({ open, onClose, entries = [], setEntries, lang = 'en' }) {
  const isHi = lang === 'hi';
  const [service, setService] = useState('Form Fill');
  const [amount, setAmount] = useState('100');
  const [mode, setMode] = useState('cash');
  const [note, setNote] = useState('');
  const [customService, setCustomService] = useState(false);
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState('today');

  const summary = useMemo(() => summarizeLedger(entries), [entries]);
  const visibleEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      const matchesQuery = !q || `${entry.service || ''} ${entry.note || ''}`.toLowerCase().includes(q);
      const date = new Date(entry.timestamp);
      const today = new Date();
      const isToday = date.toDateString() === today.toDateString();
      const isMonth = date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
      return matchesQuery && (period === 'all' || (period === 'today' ? isToday : isMonth));
    }).slice(0, 60);
  }, [entries, query, period]);

  if (!open) return null;

  const choosePreset = (preset) => {
    setService(preset.en);
    setAmount(String(preset.defaultFee));
    setCustomService(false);
  };

  const handleAdd = (event) => {
    event.preventDefault();
    const value = Number(amount);
    if (!service.trim() || !Number.isFinite(value) || value <= 0) return;
    setEntries((previous) => addLedgerEntry(previous, {
      service: service.trim(),
      amount: value,
      mode,
      note: note.trim(),
    }));
    setNote('');
    setCustomService(false);
  };

  const handleExport = () => {
    const csv = exportLedgerCsv(entries);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `formmitra-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#101828]/55 backdrop-blur-[3px] p-0 sm:p-5"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="ledger-title"
        className="w-full sm:max-w-[720px] max-h-[94dvh] sm:max-h-[88vh] overflow-hidden bg-[#F7F8FA] text-[#17212B] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_90px_rgba(0,0,0,.28)] flex flex-col">
        <div className="px-5 sm:px-7 pt-4 sm:pt-6 pb-4 border-b border-[#E6E9ED] bg-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[14px] bg-[#EAF5F0] text-[#087A53] flex items-center justify-center shrink-0">
                <IndianRupee size={19} strokeWidth={2.2} />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold tracking-[.14em] uppercase text-[#75818D]">
                  {isHi ? 'व्यवसाय रिकॉर्ड' : 'BUSINESS RECORD'}
                </div>
                <h2 id="ledger-title" className="text-[17px] sm:text-[19px] leading-tight font-bold tracking-[-.025em]">
                  {isHi ? 'कमाई का बहीखाता' : 'Earnings ledger'}
                </h2>
              </div>
            </div>
            <button type="button" onClick={onClose} aria-label="Close ledger"
              className="w-9 h-9 rounded-full border border-[#E6E9ED] bg-white text-[#64717D] hover:bg-[#F2F4F6] flex items-center justify-center">
              <X size={17} />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-5">
            <div className="rounded-[17px] bg-[#EAF5F0] border border-[#D5EADF] p-3 min-w-0">
              <div className="text-[10px] uppercase tracking-wide font-bold text-[#36765D]">{isHi ? 'आज' : 'Today'}</div>
              <div className="mt-1 text-[21px] leading-none font-bold tracking-tight text-[#145D43]">{money(summary.todayTotal)}</div>
              <div className="mt-1.5 text-[10px] font-medium text-[#4F806B]">{summary.todayCount} {isHi ? 'काम' : 'jobs'}</div>
            </div>
            <div className="rounded-[17px] bg-white border border-[#E5E9ED] p-3 min-w-0">
              <div className="text-[10px] uppercase tracking-wide font-bold text-[#75818D]">{isHi ? 'नकद / UPI' : 'Cash / UPI'}</div>
              <div className="mt-1 text-[14px] leading-tight font-bold text-[#263542]">{money(summary.todayCash)} <span className="text-[10px] font-semibold text-[#87919A]">Cash</span></div>
              <div className="mt-1 text-[14px] leading-tight font-bold text-[#087C9B]">{money(summary.todayUpi)} <span className="text-[10px] font-semibold text-[#87919A]">UPI</span></div>
            </div>
            <div className="rounded-[17px] bg-[#EEF3FA] border border-[#DDE6F1] p-3 min-w-0">
              <div className="text-[10px] uppercase tracking-wide font-bold text-[#60748D]">{isHi ? 'इस महीने' : 'This month'}</div>
              <div className="mt-1 text-[21px] leading-none font-bold tracking-tight text-[#294B70]">{money(summary.monthTotal)}</div>
              <div className="mt-1.5 text-[10px] font-medium text-[#758AA1]">{isHi ? 'कुल प्राप्ति' : 'Total collected'}</div>
            </div>
          </div>
        </div>

        <div className="overflow-y-auto overscroll-contain px-5 sm:px-7 py-5 space-y-5">
          <form onSubmit={handleAdd} className="rounded-[21px] bg-white border border-[#E4E8EC] p-4 sm:p-5 shadow-[0_2px_8px_rgba(16,24,40,.025)]">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <h3 className="text-[14px] font-bold">{isHi ? 'नई एंट्री' : 'New entry'}</h3>
                <p className="text-[11px] text-[#85909A] mt-0.5">{isHi ? 'सेवा चुनें और राशि दर्ज करें' : 'Choose a service and enter the amount'}</p>
              </div>
              <span className="text-[10px] font-semibold tracking-wide text-[#8A949D]">{isHi ? 'चरण 01' : 'ENTRY 01'}</span>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:none]">
              {DEFAULT_SERVICE_PRESETS.map((preset) => {
                const selected = !customService && service === preset.en;
                return (
                  <button key={preset.id} type="button" onClick={() => choosePreset(preset)}
                    className={`shrink-0 min-h-[54px] min-w-[105px] px-3 py-2 rounded-[14px] border text-left transition-colors ${
                      selected ? 'bg-[#123F32] border-[#123F32] text-white' : 'bg-[#FAFBFC] border-[#E5E9ED] text-[#34424E] hover:border-[#AAB7C1]'
                    }`}>
                    <span className={`block text-[11px] font-bold leading-tight ${selected ? 'text-white' : 'text-[#35434E]'}`}>{isHi ? preset.hi : preset.en}</span>
                    <span className={`block mt-1 text-[10px] font-semibold ${selected ? 'text-[#B9D8CC]' : 'text-[#89949D]'}`}>₹{preset.defaultFee}</span>
                  </button>
                );
              })}
              <button type="button" onClick={() => { setCustomService(true); setService(''); }}
                className={`shrink-0 min-w-[90px] min-h-[54px] rounded-[14px] border border-dashed px-3 text-[11px] font-bold flex items-center justify-center gap-1.5 ${
                  customService ? 'border-[#123F32] bg-[#EDF5F1] text-[#123F32]' : 'border-[#C9D1D8] text-[#64717D]'
                }`}>
                <Plus size={14} /> {isHi ? 'अन्य सेवा' : 'Other'}
              </button>
            </div>

            {customService && (
              <input autoFocus value={service} onChange={(event) => setService(event.target.value)}
                placeholder={isHi ? 'सेवा का नाम' : 'Service name'}
                className="mt-3 w-full h-11 px-3 rounded-xl border border-[#DCE2E7] bg-[#FBFCFD] text-sm outline-none focus:border-[#6B9C87] focus:ring-3 focus:ring-[#DCECE4]" />
            )}

            <div className="grid grid-cols-[1fr_auto] gap-3 mt-4">
              <label className="block min-w-0">
                <span className="block text-[10px] font-bold tracking-[.09em] uppercase text-[#77838D] mb-1.5">{isHi ? 'राशि' : 'Amount received'}</span>
                <div className="h-[54px] flex items-center rounded-[14px] border border-[#DCE2E7] bg-[#FBFCFD] focus-within:border-[#6B9C87] focus-within:ring-3 focus-within:ring-[#DCECE4] px-3">
                  <span className="text-[17px] font-semibold text-[#849099] mr-2">₹</span>
                  <input type="number" min="1" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)}
                    className="w-full min-w-0 bg-transparent outline-none text-[21px] font-bold text-[#172B24]" />
                </div>
              </label>
              <div className="min-w-[132px]">
                <span className="block text-[10px] font-bold tracking-[.09em] uppercase text-[#77838D] mb-1.5">{isHi ? 'भुगतान' : 'Payment'}</span>
                <div className="h-[54px] rounded-[14px] border border-[#DCE2E7] bg-[#FBFCFD] p-1 flex">
                  <button type="button" onClick={() => setMode('cash')}
                    className={`flex-1 rounded-[10px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${mode === 'cash' ? 'bg-[#E6F1EB] text-[#145D43]' : 'text-[#8A949D]'}`}>
                    <Wallet size={15} /> Cash
                  </button>
                  <button type="button" onClick={() => setMode('upi')}
                    className={`flex-1 rounded-[10px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold ${mode === 'upi' ? 'bg-[#E6F1EB] text-[#145D43]' : 'text-[#8A949D]'}`}>
                    <Smartphone size={15} /> UPI
                  </button>
                </div>
              </div>
            </div>

            <div className="flex gap-2 mt-3">
              <input value={note} onChange={(event) => setNote(event.target.value)}
                placeholder={isHi ? 'नोट / ग्राहक संदर्भ (वैकल्पिक)' : 'Note or customer reference (optional)'}
                className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-[#E1E6EA] bg-white text-[12px] outline-none focus:border-[#6B9C87]" />
              <button type="submit" disabled={!service.trim() || !Number(amount) || Number(amount) <= 0}
                className="h-11 px-4 rounded-xl bg-[#123F32] hover:bg-[#0D3328] disabled:opacity-40 text-white text-[12px] font-bold inline-flex items-center gap-2 transition-colors">
                <Plus size={15} /> {isHi ? 'जोड़ें' : 'Add entry'}
              </button>
            </div>
          </form>

          <section>
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <h3 className="text-[14px] font-bold">{isHi ? 'लेन-देन' : 'Transactions'}</h3>
                <p className="text-[11px] text-[#89939C] mt-0.5">{visibleEntries.length} {isHi ? 'दिखाई गई एंट्री' : 'entries shown'}</p>
              </div>
              {entries.length > 0 && (
                <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#315E4B] hover:text-[#123F32]">
                  <Download size={14} /> CSV
                </button>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-2 mb-3">
              <div className="flex p-1 rounded-xl bg-[#EAEDEF]">
                {[['today', isHi ? 'आज' : 'Today'], ['month', isHi ? 'महीना' : 'Month'], ['all', isHi ? 'सभी' : 'All']].map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setPeriod(key)}
                    className={`px-3 py-1.5 rounded-[9px] text-[11px] font-bold ${period === key ? 'bg-white text-[#263B32] shadow-sm' : 'text-[#77828B]'}`}>{label}</button>
                ))}
              </div>
              <div className="flex-1 relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98A2AA]" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={isHi ? 'खोजें' : 'Search service or note'}
                  className="w-full h-9 pl-9 pr-3 rounded-xl border border-[#E1E6EA] bg-white text-[11px] outline-none focus:border-[#9BAAA2]" />
              </div>
            </div>

            {visibleEntries.length === 0 ? (
              <div className="rounded-[18px] border border-dashed border-[#D7DEE3] bg-white py-9 px-4 text-center">
                <div className="mx-auto w-10 h-10 rounded-full bg-[#EEF2F0] text-[#82928A] flex items-center justify-center"><CalendarDays size={18} /></div>
                <p className="mt-3 text-[12px] font-semibold text-[#53615A]">{isHi ? 'इस अवधि में कोई एंट्री नहीं' : 'No entries in this period'}</p>
                <p className="mt-1 text-[11px] text-[#929CA3]">{isHi ? 'नई एंट्री ऊपर जोड़ें।' : 'New entries will appear here.'}</p>
              </div>
            ) : (
              <div className="rounded-[18px] border border-[#E3E8EB] bg-white overflow-hidden divide-y divide-[#EEF1F3]">
                {visibleEntries.map((entry) => (
                  <div key={entry.id} className="px-3.5 py-3 flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${entry.mode === 'upi' ? 'bg-[#EAF3F8] text-[#38728E]' : 'bg-[#EEF4EF] text-[#4E785E]'}`}>
                      {entry.mode === 'upi' ? <Smartphone size={16} /> : <Wallet size={16} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-bold text-[#26352E] truncate">{entry.service}</div>
                      <div className="text-[10px] text-[#8B9690] mt-0.5 truncate">
                        {new Date(entry.timestamp).toLocaleString(isHi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[13px] font-bold text-[#236347]">{money(entry.amount)}</div>
                      <div className="text-[9px] uppercase tracking-wide font-bold text-[#9AA49E]">{entry.mode === 'upi' ? 'UPI' : 'Cash'}</div>
                    </div>
                    <button type="button" onClick={() => setEntries((previous) => removeLedgerEntry(previous, entry.id))}
                      aria-label={isHi ? 'एंट्री हटाएँ' : 'Remove entry'} className="w-8 h-8 rounded-lg text-[#A5AEB4] hover:bg-[#FFF0EF] hover:text-[#B84B43] flex items-center justify-center shrink-0">
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}
