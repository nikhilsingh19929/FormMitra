import React, { useEffect, useRef, useState } from 'react';
import { haptic } from '../utils/haptics';

const SPRING = 'cubic-bezier(0.32, 0.72, 0, 1)';

/** Result panel: always inline (no drawer). Actions render first so downloads need no scrolling. */
export function ResultSheet({ children, className = '', actions = null }) {
  return (
    <div className={className}>
      {actions && <div className="mb-3">{actions}</div>}
      {children}
    </div>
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
