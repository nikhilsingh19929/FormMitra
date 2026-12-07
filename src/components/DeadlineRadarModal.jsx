import React, { useMemo, useState } from 'react';
import { X, CalendarClock, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { combineAndSortDeadlines } from '../utils/deadlineRadar';

export default function DeadlineRadarModal({ open, onClose, customDeadlines = [], setCustomDeadlines, lang = 'en' }) {
  const isHi = lang === 'hi';
  const [title, setTitle] = useState('');
  const [lastDate, setLastDate] = useState('');
  const [url, setUrl] = useState('');
  const [feeNote, setFeeNote] = useState('');

  const items = useMemo(() => combineAndSortDeadlines(customDeadlines), [customDeadlines]);

  if (!open) return null;

  const handleAdd = (e) => {
    e.preventDefault();
    if (!title.trim() || !lastDate) return;
    const item = {
      id: `dl-${Date.now()}`,
      title: title.trim().slice(0, 90),
      category: 'Saved Exam',
      lastDate,
      url: url.trim() && /^https?:\/\//i.test(url.trim()) ? url.trim() : '',
      feeNote: feeNote.trim().slice(0, 60),
      statusNote: `Last date: ${lastDate}`,
    };
    setCustomDeadlines((prev) => [item, ...(prev || [])]);
    setTitle('');
    setLastDate('');
    setUrl('');
    setFeeNote('');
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

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-[#CBD5E1] rounded-3xl max-w-lg w-full p-5 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[#0284C7] text-white flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#0F172A]">
                {isHi ? 'परीक्षा व फॉर्म डेडलाइन रडार' : 'Exam & Portal Deadline Radar'}
              </h3>
              <p className="text-[11px] text-[#64748B]">
                {isHi ? 'आने वाली अंतिम तिथियाँ जोड़ें और सीधे पोर्टल खोलें' : 'Track upcoming application last dates & open CSC portals fast'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Deadline Radar"
            className="p-1.5 rounded-full bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Add Custom Deadline */}
        <form onSubmit={handleAdd} className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-3 space-y-2">
          <div className="grid grid-cols-12 gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isHi ? 'परीक्षा / योजना (जैसे SSC GD)' : 'Exam / Scheme (e.g. SSC CGL)'}
              className="col-span-7 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold"
            />
            <input
              type="date"
              value={lastDate}
              onChange={(e) => setLastDate(e.target.value)}
              className="col-span-5 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-xs font-semibold"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={isHi ? 'पोर्टल लिंक (वैकल्पिक https://...)' : 'Portal URL (optional https://...)'}
              className="flex-1 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-xs"
            />
            <input
              type="text"
              value={feeNote}
              onChange={(e) => setFeeNote(e.target.value)}
              placeholder={isHi ? 'फीस नोट' : 'Fee note'}
              className="w-24 px-2.5 py-1.5 rounded-xl border border-[#CBD5E1] bg-white text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-extrabold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isHi ? 'सेव' : 'Save'}</span>
            </button>
          </div>
        </form>

        {/* Sorted Deadlines & Portals List */}
        <div className="overflow-y-auto space-y-2 flex-1 pr-1">
          {items.map((it) => {
            const badgeCls =
              it.daysLeft == null
                ? 'bg-[#F1F5F9] text-[#475569]'
                : it.daysLeft < 0
                  ? 'bg-[#FFF1F2] text-[#BE123C]'
                  : it.daysLeft <= 5
                    ? 'bg-[#FFFBEB] text-[#B45309]'
                    : 'bg-[#ECFDF5] text-[#047857]';
            const badgeText =
              it.daysLeft == null
                ? it.category
                : it.daysLeft < 0
                  ? (isHi ? 'समाप्त' : 'Closed')
                  : it.daysLeft === 0
                    ? (isHi ? 'आज अंतिम दिन' : 'Last Day Today')
                    : (isHi ? `${it.daysLeft} दिन शेष` : `${it.daysLeft}d left`);

            return (
              <div key={it.id} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]/80 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-extrabold text-[#0F172A]">{it.title}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${badgeCls}`}>
                      {badgeText}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#475569]">
                    {it.statusNote}{it.feeNote ? ` • ${it.feeNote}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {it.url && (
                    <button
                      type="button"
                      onClick={() => openPortal(it.url)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#CBD5E1] hover:border-[#0284C7] text-[11px] font-bold text-[#0F172A] cursor-pointer"
                    >
                      <span>{isHi ? 'खोलें' : 'Open'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                  {it.custom && (
                    <button
                      type="button"
                      onClick={() => setCustomDeadlines((prev) => prev.filter((x) => x.id !== it.id))}
                      aria-label="Delete deadline"
                      className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
