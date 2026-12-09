import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { haptic } from '../utils/haptics';

const SPRING = 'cubic-bezier(0.32, 0.72, 0, 1)';
const DOCK_SPACE = 96; // floating dock height + gap
const PEEK = 56;

function useMq(query) {
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false);
  const [m, setM] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, [query]);
  return m;
}

/**
 * Result panel: inline on desktop; on phones a draggable sheet (peek / half / full).
 * Children stay mounted, so no state is ever lost.
 */
export function ResultSheet({ children, className = '', actions = null }) {
  const mobile = useMq('(max-width: 1023px)');
  const anchorRef = useRef(null);
  const [shown, setShown] = useState(true);
  const [snap, setSnap] = useState(0); // 0 peek (default, never forces a preview), 1 half, 2 full
  const actRef = useRef(null);
  const [actH, setActH] = useState(0);
  useEffect(() => {
    const el = actRef.current;
    if (!el) { setActH(0); return undefined; }
    const ro = new ResizeObserver(() => setActH(el.offsetHeight));
    ro.observe(el); setActH(el.offsetHeight);
    return () => ro.disconnect();
  }, [Boolean(actions), mobile]);
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [vh, setVh] = useState(typeof window !== 'undefined' ? window.innerHeight : 800);
  const startY = useRef(null);
  const moved = useRef(false);

  useEffect(() => {
    const onR = () => setVh(window.innerHeight);
    window.addEventListener('resize', onR);
    return () => window.removeEventListener('resize', onR);
  }, []);

  // Tools stay mounted (display:none) when another tool is open; hide the portal sheet then.
  useEffect(() => {
    if (!mobile) return undefined;
    const check = () => {
      const el = anchorRef.current;
      setShown(Boolean(el && el.getClientRects().length > 0));
    };
    check();
    const id = setInterval(check, 300);
    return () => clearInterval(id);
  }, [mobile]);

  if (!mobile) {
    return (
      <div className={className}>
        {children}
        {actions && <div className="pt-1">{actions}</div>}
      </div>
    );
  }

  const panelH = Math.round(vh * 0.92);
  const offsets = [panelH - (PEEK + actH + DOCK_SPACE), panelH - Math.round(vh * 0.55), 0];
  const base = offsets[snap];
  const y = Math.min(offsets[0], Math.max(0, base + dy));

  const onDown = (e) => {
    startY.current = e.clientY;
    moved.current = false;
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (startY.current == null) return;
    const d = e.clientY - startY.current;
    if (Math.abs(d) > 6) moved.current = true;
    setDy(d);
  };
  const onUp = () => {
    if (startY.current == null) return;
    startY.current = null;
    setDragging(false);
    if (!moved.current) {
      setSnap((s) => (s === 0 ? 1 : s === 1 ? 2 : 1));
    } else {
      const pos = Math.min(offsets[0], Math.max(0, base + dy));
      let best = 0;
      offsets.forEach((o, i) => { if (Math.abs(o - pos) < Math.abs(offsets[best] - pos)) best = i; });
      setSnap(best);
    }
    setDy(0);
    haptic(8);
  };

  return (
    <>
      <div ref={anchorRef} className="h-px" aria-hidden="true" />
      {createPortal(
        <section
          className="fixed inset-x-0 bottom-0 z-[35] flex flex-col rounded-t-[28px] border border-black/[0.06] bg-[#F2F2F7] shadow-[0_-12px_40px_-12px_rgba(0,0,0,0.3)]"
          style={{
            height: panelH,
            transform: `translateY(${y}px)`,
            transition: dragging ? 'none' : `transform 380ms ${SPRING}`,
            visibility: shown ? 'visible' : 'hidden',
            pointerEvents: shown ? 'auto' : 'none',
          }}
        >
          <div
            role="button"
            tabIndex={0}
            aria-label="Resize panel"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            className="flex shrink-0 cursor-grab touch-none select-none items-center justify-center gap-2 py-2.5"
            style={{ height: PEEK }}
          >
            <span className="h-1.5 w-10 rounded-full bg-[#C7C7CC]" />
            {snap === 2 ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronUp className="h-4 w-4 text-slate-400" />}
          </div>
          {actions && <div ref={actRef} className="shrink-0 px-3 pb-2.5">{actions}</div>}
          <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 ${className}`}
            style={{ paddingBottom: `calc(${DOCK_SPACE + 16}px + env(safe-area-inset-bottom))` }}
          >
            {children}
          </div>
        </section>,
        document.body
      )}
    </>
  );
}

/** Modal frame: bottom sheet with drag-to-dismiss on phones, centered dialog on larger screens. */
export function SheetFrame({ onClose, overlayClassName = '', overlayProps = {}, panelClassName = '', children }) {
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startY = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const onDown = (e) => {
    startY.current = e.clientY;
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (startY.current != null) setDy(Math.max(0, e.clientY - startY.current));
  };
  const onUp = () => {
    if (startY.current == null) return;
    startY.current = null;
    setDragging(false);
    if (dy > 110) { haptic(10); onClose?.(); }
    setDy(0);
  };

  return (
    <div className={`fixed inset-0 flex items-end justify-center sm:items-center ${overlayClassName}`} {...overlayProps}>
      <div
        className={panelClassName}
        style={{
          transform: dy ? `translateY(${dy}px)` : undefined,
          transition: dragging ? 'none' : `transform 300ms ${SPRING}`,
        }}
      >
        <div
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className="flex shrink-0 touch-none select-none justify-center pb-1 sm:hidden"
        >
          <span className="h-1.5 w-10 rounded-full bg-[#C7C7CC]" />
        </div>
        {children}
      </div>
    </div>
  );
}
