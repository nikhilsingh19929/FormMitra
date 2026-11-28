import React, { useState, useRef, useEffect } from 'react';
import { X, RotateCw, Check, Scissors, Sparkles } from 'lucide-react';
import {
  proposeCardCorners,
  rotateCanvas90,
  warpPerspectiveCanvas,
  computeTargetQuadDimensions,
  getEAadhaarCutoutQuad,
} from '../utils/docPrep';

/**
 * Interactive 4-Corner Perspective Crop & Rotate Modal.
 * Shared across Read & Fill and PVC Print so angled handheld photos become crisp flat cards.
 */
export default function CardCropModal({
  open,
  title = 'Straighten & Crop Card',
  sourceCanvas,
  initialCorners = null,
  fixedAspect = 1.585,
  targetWidth = 1400,
  showEAadhaarShortcuts = false,
  files = [],
  activeFileId = null,
  croppedFileIds = [],
  onSelectFile = null,
  t,
  onCancel,
  onApply,
}) {
  const [workingCanvas, setWorkingCanvas] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [corners, setCorners] = useState([
    { x: 0.05, y: 0.25 },
    { x: 0.95, y: 0.25 },
    { x: 0.95, y: 0.75 },
    { x: 0.05, y: 0.75 },
  ]);
  const [draggingIdx, setDraggingIdx] = useState(-1);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open || !sourceCanvas) return;
    setWorkingCanvas(sourceCanvas);
    setPreviewUrl(sourceCanvas.toDataURL('image/jpeg', 0.88));
    if (initialCorners && initialCorners.length === 4) {
      setCorners(initialCorners);
    } else {
      const proposal = proposeCardCorners(sourceCanvas);
      setCorners(proposal.corners);
    }
  }, [open, sourceCanvas, initialCorners]);

  if (!open || !workingCanvas) return null;

  const handleRotate = () => {
    const rotated = rotateCanvas90(workingCanvas, 90);
    setWorkingCanvas(rotated);
    setPreviewUrl(rotated.toDataURL('image/jpeg', 0.88));
    const proposal = proposeCardCorners(rotated);
    setCorners(proposal.corners);
  };

  const updatePointFromPointer = (clientX, clientY, idx) => {
    const el = containerRef.current;
    if (!el || idx < 0 || idx > 3) return;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width));
    const ny = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height));
    setCorners((prev) => prev.map((pt, i) => (i === idx ? { x: nx, y: ny } : pt)));
  };

  const handlePointerMove = (e) => {
    if (draggingIdx === -1) return;
    e.preventDefault();
    updatePointFromPointer(e.clientX, e.clientY, draggingIdx);
  };

  const handleApply = () => {
    const { px, outW, outH } = computeTargetQuadDimensions(
      workingCanvas.width,
      workingCanvas.height,
      corners,
      fixedAspect,
      targetWidth
    );
    const flatCanvas = warpPerspectiveCanvas(workingCanvas, px, outW, outH);
    onApply?.(flatCanvas, { corners, sourceCanvas: workingCanvas });
  };

  const polyPoints = corners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 select-none"
      onPointerUp={() => setDraggingIdx(-1)}
      onPointerCancel={() => setDraggingIdx(-1)}
    >
      <div className="bg-white rounded-3xl max-w-xl w-full p-4 space-y-3 shadow-2xl max-h-[95vh] flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Scissors className="w-4 h-4 text-[#0284C7] shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] truncate">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-full bg-[#F1F5F9] text-[#0F172A] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-[11px] sm:text-xs font-medium text-[#475569]">
          {t?.cropModalHint || 'Drag the 4 blue corner handles onto the 4 corners of your ID card to straighten perspective & remove background.'}
        </p>

        {files.length > 1 && onSelectFile && (
          <div className="flex flex-wrap items-center gap-1.5">
            {files.map((f, idx) => {
              const isSelected = f.id === activeFileId;
              const isCropped = croppedFileIds.includes(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFile(f.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-bold border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-[#0284C7] text-white border-[#0284C7] shadow-xs'
                      : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:bg-[#E2E8F0]'
                  }`}
                >
                  <span>#{idx + 1}</span>
                  <span className="max-w-[90px] truncate">{f.name}</span>
                  {isCropped && (
                    <Check className={`w-3 h-3 shrink-0 ${isSelected ? 'text-white' : 'text-[#059669]'}`} />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Controls: Rotate + Quick Card/e-Aadhaar shortcuts */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRotate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-xs font-bold text-[#0F172A] cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>{t?.rotate90 || 'Rotate 90°'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setCorners([
                { x: 0.01, y: 0.01 },
                { x: 0.99, y: 0.01 },
                { x: 0.99, y: 0.99 },
                { x: 0.01, y: 0.99 },
              ])
            }
            className="px-3 py-1.5 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-xs font-bold text-[#334155] cursor-pointer"
          >
            {t?.fullImageBtn || 'Full Image'}
          </button>

          {showEAadhaarShortcuts && (
            <>
              <button
                type="button"
                onClick={() => setCorners(getEAadhaarCutoutQuad(true))}
                className="px-2.5 py-1.5 rounded-xl bg-[#E0F2FE] hover:bg-[#BAE6FD] text-xs font-bold text-[#0369A1] cursor-pointer"
              >
                {t?.eAadhaarFrontPreset || 'e-Aadhaar Front Cutout'}
              </button>
              <button
                type="button"
                onClick={() => setCorners(getEAadhaarCutoutQuad(false))}
                className="px-2.5 py-1.5 rounded-xl bg-[#E0F2FE] hover:bg-[#BAE6FD] text-xs font-bold text-[#0369A1] cursor-pointer"
              >
                {t?.eAadhaarBackPreset || 'e-Aadhaar Back Cutout'}
              </button>
            </>
          )}
        </div>

        {/* Interactive Image + 4-Corner SVG Overlay */}
        <div className="flex-1 min-h-0 flex items-center justify-center bg-[#0F172A] rounded-2xl p-2 overflow-hidden">
          <div
            ref={containerRef}
            onPointerMove={handlePointerMove}
            className="relative inline-block max-h-[54vh] max-w-full touch-none"
          >
            <img
              src={previewUrl}
              alt="Crop source"
              draggable={false}
              className="max-h-[54vh] w-auto max-w-full block rounded-lg pointer-events-none"
            />
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full pointer-events-none"
            >
              <polygon
                points={polyPoints}
                fill="rgba(2, 132, 199, 0.14)"
                stroke="#0284C7"
                strokeWidth="0.9"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {corners.map((pt, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Corner ${idx + 1}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  setDraggingIdx(idx);
                }}
                style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none"
              >
                <span className="w-5 h-5 rounded-full bg-[#0284C7] border-2 border-white shadow-md block" />
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 rounded-2xl border border-[#CBD5E1] text-xs sm:text-sm font-bold text-[#334155] cursor-pointer"
          >
            {t?.cancelJob || 'Cancel'}
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="flex-1 py-2.5 px-4 rounded-2xl bg-gradient-to-r from-[#0284C7] to-[#0369A1] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Check className="w-4 h-4" />
            <span>{t?.applyCropBtn || 'Apply Straightened Crop'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
