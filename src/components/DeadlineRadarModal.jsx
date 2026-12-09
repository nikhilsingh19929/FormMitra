import React, { useMemo, useState } from 'react';
import {
  X, Plus, Trash2, ExternalLink, CalendarClock, Search,
  CalendarDays, ChevronDown, Clock3, Link2, Check,
} from 'lucide-react';
import { combineAndSortDeadlines } from '../utils/deadlineRadar';

const formatDate = (value, isHi) => {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(isHi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export default function DeadlineRadarModal({ open, onClose, customDeadlines = [], setCustomDeadlines, lang = 'en' }) {
  const isHi = lang === 'hi';
  const [title, setTitle] = useState('');
  const [lastDate, setLastDate] = useState('');
  const [url, setUrl] = useState('');
  const [feeNote, setFeeNote] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('upcoming');

  const items = useMemo(() => combineAndSortDeadlines(customDeadlines), [customDeadlines]);
  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      const matchesQuery = !q || `${item.title || ''} ${item.category || ''} ${item.feeNote || ''}`.toLowerCase().includes(q);
      const isPast = item.daysLeft != null && item.daysLeft < 0;
      return matchesQuery && (scope === 'all' || (scope === 'upcoming' ? !isPast : isPast));
    });
  }, [items, query, scope]);

  if (!open) return null;

  const handleAdd = (event) => {
    event.preventDefault();
    if (!title.trim() || !lastDate) return;
    const cleanUrl = url.trim();
    const item = {
      id: `dl-${Date.now()}`,
      title: title.trim().slice(0, 90),
      category: 'Saved Exam',
      lastDate,
      url: /^https?:\/\//i.test(cleanUrl) ? cleanUrl : '',
      feeNote: feeNote.trim().slice(0, 60),
      statusNote: `Last date: ${lastDate}`,
    };
    setCustomDeadlines((previous) => [item, ...(previous || [])]);
    setTitle('');
    setLastDate('');
    setUrl('');
    setFeeNote('');
    setFormOpen(false);
    setScope('upcoming');
    setQuery('');
  };

  const openPortal = (portalUrl) => {
    if (!portalUrl) return;
    if (typeof window !== 'undefined' && window.FormMitraAndroid?.openPortalUrl) {
      window.FormMitraAndroid.openPortalUrl(portalUrl);
      onClose();
      return;
    }
    window.open(portalUrl, '_blank', 'noopener,noreferrer');
  };

  const statusFor = (item) => {
    if (item.daysLeft == null) return { label: item.category || (isHi ? 'पोर्टल' : 'Portal'), tone: 'neutral' };
    if (item.daysLeft < 0) return { label: isHi ? 'समाप्त' : 'Closed', tone: 'muted' };
    if (item.daysLeft === 0) return { label: isHi ? 'आज अंतिम दिन' : 'Due today', tone: 'urgent' };
    if (item.daysLeft <= 5) return { label: isHi ? `${item.daysLeft} दिन शेष` : `${item.daysLeft} days left`, tone: 'urgent' };
    return { label: isHi ? `${item.daysLeft} दिन शेष` : `${item.daysLeft} days left`, tone: 'open' };
  };

  const toneClass = {
    neutral: 'bg-[#F0F2F4] text-[#69747D]',
    muted: 'bg-[#F1F2F3] text-[#8A9298]',
    urgent: 'bg-[#FFF0E8] text-[#B95A2D]',
    open: 'bg-[#EAF3ED] text-[#3C7553]',
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#101828]/55 backdrop-blur-[3px] p-0 sm:p-5"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="radar-title"
        className="w-full sm:max-w-[760px] max-h-[94dvh] sm:max-h-[88vh] overflow-hidden bg-[#F7F8FA] text-[#17212B] rounded-t-[28px] sm:rounded-[26px] shadow-[0_28px_90px_rgba(0,0,0,.28)] flex flex-col">
        <div className="px-5 sm:px-7 pt-4 sm:pt-6 pb-4 border-b border-[#E6E9ED] bg-white">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[14px] bg-[#E8F2F7] text-[#28708B] flex items-center justify-center shrink-0">
                <CalendarClock size={19} strokeWidth={2.1} />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold tracking-[.14em] uppercase text-[#75818D]">{isHi ? 'आवेदन ट्रैकर' : 'APPLICATION TRACKER'}</div>
                <h2 id="radar-title" className="text-[17px] sm:text-[19px] leading-tight font-bold tracking-[-.025em]">
                  {isHi ? 'परीक्षा और पोर्टल की तिथियाँ' : 'Exam & portal deadlines'}
                </h2>
              </div>
            </div>
            <button type="button" onClick={onClose} aria-label="Close deadline radar"
              className="w-9 h-9 rounded-full border border-[#E6E9ED] bg-white text-[#64717D] hover:bg-[#F2F4F6] flex items-center justify-center">
              <X size={17} />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-5">
            <div className="rounded-[15px] bg-[#F0F3F5] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[#7A8790]">{isHi ? 'कुल' : 'All'}</div>
              <div className="mt-1 text-[21px] leading-none font-bold text-[#34434D]">{items.length}</div>
            </div>
            <div className="rounded-[15px] bg-[#EAF3ED] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[#5C8069]">{isHi ? 'आने वाली' : 'Upcoming'}</div>
              <div className="mt-1 text-[21px] leading-none font-bold text-[#285C3C]">{items.filter((item) => item.daysLeft == null || item.daysLeft >= 0).length}</div>
            </div>
            <div className="rounded-[15px] bg-[#FFF0E8] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[#A56A4D]">{isHi ? '5 दिन के भीतर' : 'Within 5 days'}</div>
              <div className="mt-1 text-[21px] leading-none font-bold text-[#9D4D2A]">{items.filter((item) => item.daysLeft != null && item.daysLeft >= 0 && item.daysLeft <= 5).length}</div>
            </div>
          </div>
        </div>

        <div className="overflow-y-auto overscroll-contain px-5 sm:px-7 py-5">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h3 className="text-[14px] font-bold">{isHi ? 'डेडलाइन सूची' : 'Deadline list'}</h3>
              <p className="text-[11px] text-[#89939C] mt-0.5">{isHi ? 'तिथि के अनुसार क्रमबद्ध' : 'Sorted by closing date'}</p>
            </div>
            <button type="button" onClick={() => setFormOpen((value) => !value)}
              className={`h-9 px-3.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors ${formOpen ? 'bg-[#E8ECEF] text-[#47545D]' : 'bg-[#174D67] hover:bg-[#123F55] text-white'}`}>
              {formOpen ? <X size={14} /> : <Plus size={14} />}
              {formOpen ? (isHi ? 'बंद करें' : 'Close form') : (isHi ? 'डेडलाइन जोड़ें' : 'Add deadline')}
            </button>
          </div>

          {formOpen && (
            <form onSubmit={handleAdd} className="mb-4 rounded-[20px] bg-white border border-[#E1E7EB] p-4 space-y-3 shadow-[0_2px_8px_rgba(16,24,40,.025)]">
              <div className="flex items-center gap-2 text-[#316D83]">
                <CalendarDays size={16} />
                <span className="text-[12px] font-bold">{isHi ? 'नई समय-सीमा' : 'New deadline'}</span>
              </div>
              <input autoFocus required value={title} onChange={(event) => setTitle(event.target.value)}
                placeholder={isHi ? 'परीक्षा / योजना का नाम' : 'Exam or scheme name'}
                className="w-full h-11 px-3 rounded-xl border border-[#DCE3E7] bg-[#FBFCFD] text-[12px] outline-none focus:border-[#7FA6B4]" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block">
                  <span className="block text-[10px] uppercase tracking-wide font-bold text-[#849099] mb-1.5">{isHi ? 'अंतिम तिथि' : 'Closing date'}</span>
                  <input type="date" required value={lastDate} onChange={(event) => setLastDate(event.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-[#DCE3E7] bg-[#FBFCFD] text-[12px] outline-none focus:border-[#7FA6B4]" />
                </label>
                <label className="block">
                  <span className="block text-[10px] uppercase tracking-wide font-bold text-[#849099] mb-1.5">{isHi ? 'फीस / नोट' : 'Fee or note'}</span>
                  <input value={feeNote} onChange={(event) => setFeeNote(event.target.value)}
                    placeholder={isHi ? 'जैसे ₹100' : 'e.g. ₹100'}
                    className="w-full h-11 px-3 rounded-xl border border-[#DCE3E7] bg-[#FBFCFD] text-[12px] outline-none focus:border-[#7FA6B4]" />
                </label>
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <Link2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98A2AA]" />
                  <input type="url" value={url} onChange={(event) => setUrl(event.target.value)}
                    placeholder="https://portal.gov.in"
                    className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#DCE3E7] bg-[#FBFCFD] text-[11px] outline-none focus:border-[#7FA6B4]" />
                </div>
                <button type="submit" disabled={!title.trim() || !lastDate}
                  className="h-10 px-4 rounded-xl bg-[#174D67] hover:bg-[#123F55] disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center gap-1.5">
                  <Check size={14} /> {isHi ? 'सेव' : 'Save'}
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-col sm:flex-row gap-2 mb-3">
            <div className="flex p-1 rounded-xl bg-[#EAEDEF] shrink-0">
              {[['upcoming', isHi ? 'आने वाली' : 'Upcoming'], ['past', isHi ? 'समाप्त' : 'Closed'], ['all', isHi ? 'सभी' : 'All']].map(([key, label]) => (
                <button key={key} type="button" onClick={() => setScope(key)}
                  className={`px-3 py-1.5 rounded-[9px] text-[11px] font-bold ${scope === key ? 'bg-white text-[#263B32] shadow-sm' : 'text-[#77828B]'}`}>{label}</button>
              ))}
            </div>
            <div className="flex-1 relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#98A2AA]" />
              <input value={query} onChange={(event) => setQuery(event.target.value)}
                placeholder={isHi ? 'परीक्षा या पोर्टल खोजें' : 'Search exams or portals'}
                className="w-full h-9 pl-9 pr-3 rounded-xl border border-[#E1E6EA] bg-white text-[11px] outline-none focus:border-[#9BAAB2]" />
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-[#D7DEE3] bg-white py-10 px-4 text-center">
              <div className="mx-auto w-10 h-10 rounded-full bg-[#EDF2F4] text-[#7D929C] flex items-center justify-center"><CalendarClock size={18} /></div>
              <p className="mt-3 text-[12px] font-semibold text-[#53616A]">{isHi ? 'कोई डेडलाइन नहीं मिली' : 'No deadlines found'}</p>
              <p className="mt-1 text-[11px] text-[#929CA3]">{isHi ? 'नई डेडलाइन जोड़ें या फ़िल्टर बदलें।' : 'Add a deadline or change the filters.'}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredItems.map((item) => {
                const status = statusFor(item);
                return (
                  <article key={item.id} className="rounded-[17px] border border-[#E2E7EA] bg-white p-3.5 sm:p-4 flex items-start gap-3">
                    <div className={`w-[46px] h-[52px] rounded-[12px] shrink-0 flex flex-col items-center justify-center ${status.tone === 'urgent' ? 'bg-[#FFF1E9] text-[#B95A2D]' : 'bg-[#EEF2F4] text-[#61717C]'}`}>
                      {item.daysLeft != null && item.daysLeft >= 0 ? (
                        <>
                          <span className="text-[17px] leading-none font-bold">{item.daysLeft}</span>
                          <span className="text-[8px] uppercase tracking-wide font-bold mt-1">{isHi ? 'दिन' : 'DAYS'}</span>
                        </>
                      ) : <CalendarDays size={18} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="text-[12px] sm:text-[13px] font-bold text-[#293740] leading-snug">{item.title}</h4>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${toneClass[status.tone]}`}>{status.label}</span>
                      </div>
                      <div className="mt-1.5 text-[10px] text-[#85919A] flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{item.lastDate ? formatDate(item.lastDate, isHi) : (item.statusNote || item.category)}</span>
                        {item.feeNote && <span>· {item.feeNote}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.url && (
                        <button type="button" onClick={() => openPortal(item.url)}
                          className="h-8 px-2.5 rounded-lg border border-[#DCE3E7] hover:border-[#8CA9B4] hover:bg-[#F6FAFB] text-[#3C6878] text-[10px] font-bold inline-flex items-center gap-1">
                          {isHi ? 'खोलें' : 'Open'} <ExternalLink size={11} />
                        </button>
                      )}
                      {item.custom && (
                        <button type="button" onClick={() => setCustomDeadlines((previous) => previous.filter((entry) => entry.id !== item.id))}
                          aria-label={isHi ? 'डेडलाइन हटाएँ' : 'Delete deadline'}
                          className="w-8 h-8 rounded-lg text-[#A5AEB4] hover:bg-[#FFF0EF] hover:text-[#B84B43] flex items-center justify-center">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
