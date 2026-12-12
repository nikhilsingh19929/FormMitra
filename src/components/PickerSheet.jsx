import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

export default function PickerSheet({ label, value, options = [], onChange, placeholder = '', ariaLabel, hideLabel = false, triggerClassName = '' }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const [drag, setDrag] = useState(0);
  const startY = useRef(null);
  const listRef = useRef(null);
  const timer = useRef(null);
  const openSheet = () => {
    clearTimeout(timer.current);
    setDrag(0);
    setOpen(true);
    requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
  };
  const closeSheet = () => {
    setShown(false);
    startY.current = null;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setOpen(false); setDrag(0); }, 300);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const selected = options.find(option => option.id === value);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = event => { if (event.key === 'Escape') closeSheet(); };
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
  const choose = id => { closeSheet(); onChange(id); };
  const begin = y => { startY.current = y; };
  const move = y => { if (startY.current != null) setDrag(Math.max(0, y - startY.current)); };
  const end = () => {
    if (startY.current == null) return;
    startY.current = null;
    if (drag > 90) closeSheet(); else setDrag(0);
  };
  const listStart = event => { begin(listRef.current && listRef.current.scrollTop <= 0 ? event.touches[0].clientY : null); };
  const listMove = event => { if (startY.current != null) move(event.touches[0].clientY); };
  return (
    <div className="min-w-0">
      {!hideLabel && <div className="mb-1 text-[11px] font-bold text-[#334155]">{label}</div>}
      <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={ariaLabel || label} onClick={openSheet}
        className={triggerClassName || "flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 text-left text-[13px] font-semibold text-[#0F172A] shadow-sm transition active:scale-[0.98]"}>
        <span className={`min-w-0 flex-1 truncate ${selected ? '' : 'text-[#94A3B8]'}`}>{selected?.label || placeholder}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" />
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={label}>
          <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px] transition-opacity duration-300" style={{ opacity: shown ? Math.max(0, 1 - drag / 400) : 0 }} onClick={closeSheet} />
          <div className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[78vh] w-full max-w-md flex-col rounded-t-[28px] border border-white/60 bg-[#F5F5F7]/95 shadow-[0_-20px_60px_-20px_rgba(15,23,42,0.45)] backdrop-blur-2xl"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)',
              transform: shown ? `translateY(${drag}px)` : 'translateY(100%)',
              transition: startY.current != null ? 'none' : 'transform 360ms cubic-bezier(0.32, 0.72, 0, 1)' }}>
            <div className="flex shrink-0 cursor-grab touch-none flex-col items-center pb-2 pt-2.5"
              onPointerDown={event => { begin(event.clientY); event.currentTarget.setPointerCapture?.(event.pointerId); }}
              onPointerMove={event => move(event.clientY)} onPointerUp={end} onPointerCancel={end}>
              <span className="h-1.5 w-10 rounded-full bg-slate-300" />
              <h2 className="mt-2 text-[17px] font-bold tracking-tight text-slate-900">{label}</h2>
            </div>
            <div ref={listRef} className="overflow-y-auto overscroll-contain px-3 pb-2"
              onTouchStart={listStart} onTouchMove={listMove} onTouchEnd={end} onTouchCancel={end}>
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
