import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

export default function PickerSheet({ label, value, options, onChange, placeholder = '', ariaLabel }) {
  const [open, setOpen] = useState(false);
  const selected = options.find(option => option.id === value);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = event => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const groups = [];
  for (const option of options) {
    const key = option.group || '';
    let bucket = groups.find(row => row.key === key);
    if (!bucket) { bucket = { key, items: [] }; groups.push(bucket); }
    bucket.items.push(option);
  }
  const choose = id => { setOpen(false); onChange(id); };
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[11px] font-bold text-[#334155]">{label}</div>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel || label} onClick={() => setOpen(true)}
        className="flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 text-left text-[13px] font-semibold text-[#0F172A] shadow-sm transition active:scale-[0.98]">
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-[#94A3B8]'}`}>{selected?.label || placeholder}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" />
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={label}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[78vh] w-full max-w-md flex-col rounded-t-[28px] border border-white/60 bg-[#F5F5F7]/95 shadow-[0_-20px_60px_-20px_rgba(15,23,42,0.45)] backdrop-blur-2xl"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}>
            <div className="flex shrink-0 flex-col items-center pb-1 pt-2.5">
              <span className="h-1.5 w-10 rounded-full bg-slate-300" />
              <h2 className="mt-2 text-[17px] font-bold tracking-tight text-slate-900">{label}</h2>
            </div>
            <div className="overflow-y-auto overscroll-contain px-3 pb-2">
              {groups.map(group => (
                <div key={group.key || 'all'} className="mb-3">
                  {group.key && <div className="px-2 pb-1 pt-1 text-[11px] font-bold uppercase tracking-wide text-[#6C6C70]">{group.key}</div>}
                  <div className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08)]">
                    {group.items.map((option, index) => {
                      const on = option.id === value;
                      return (
                        <button key={option.id || `empty-${index}`} type="button" role="option" aria-selected={on} onClick={() => choose(option.id)}
                          className={`flex min-h-[48px] w-full items-center gap-3 px-4 text-left text-[15px] font-semibold text-black transition active:bg-[#F2F2F7] ${index ? 'border-t border-black/[0.06]' : ''} ${on ? 'bg-[#007AFF]/[0.06]' : ''}`}>
                          <span className="min-w-0 flex-1">{option.label}</span>
                          {on && <Check className="h-4 w-4 shrink-0 text-[#007AFF]" strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
