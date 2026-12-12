import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ShieldCheck,
  Maximize2,
  RotateCw,
  Scissors,
  Download,
  FileText,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Upload,
  CheckCircle2,
  Copy,
  ScanText,
  Share2,
} from 'lucide-react';
import ProcessingNotice from './ProcessingNotice';
import PickerSheet from './PickerSheet';
import {
  detectDocumentCornersAsync,
  rotateCanvas90,
  warpPerspectiveCanvas,
  computeTargetQuadDimensions,
} from '../utils/docPrep';
import { SCAN_MODES, enhanceDocumentCanvas } from '../utils/docEnhancer';
import {
  getLatestBatch,
  saveBatch as saveStoredBatch,
  deleteBatch,
  subscribeBatchSync,
  decodeImageBytesToCanvas,
  fileToBatchPageEntry,
  getCachedOcrResult,
  saveCachedOcrResult as saveStoredOcrResult,
  getCustomerGeneration,
  buildOcrCacheKey,
  computeContentSha256,
} from '../utils/whatsappBatchStore';
import {
  exportPagesToPdf,
  exportCanvasToPngBlob,
  recognizeCanvasWithWordBoxes,
} from '../utils/scannerExport';
import { openPdfDocument, renderSinglePdfPage } from '../utils/pdfRenderer';
import CardCropModal from './CardCropModal';
import { WhatsAppIcon } from './AppIcons';

const FULL_FRAME_CORNERS = [
  { x: 0.02, y: 0.02 },
  { x: 0.98, y: 0.02 },
  { x: 0.98, y: 0.98 },
  { x: 0.02, y: 0.98 },
];

const VIEW_TAG =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'scanner'
    ? 'fulltab'
    : 'sidepanel';

function renderProcessedPageCanvas(rawCanvas, page) {
  if (!rawCanvas?.width || !rawCanvas?.height) return null;
  const rotated = page.rotationDeg ? rotateCanvas90(rawCanvas, page.rotationDeg) : rawCanvas;
  const corners = Array.isArray(page.corners) && page.corners.length === 4 ? page.corners : FULL_FRAME_CORNERS;

  const isFull =
    Math.min(...corners.map((c) => c.x)) <= 0.03 &&
    Math.max(...corners.map((c) => c.x)) >= 0.97 &&
    Math.min(...corners.map((c) => c.y)) <= 0.03 &&
    Math.max(...corners.map((c) => c.y)) >= 0.97;

  let rectified = rotated;
  if (!isFull) {
    const targetW = Math.min(2200, Math.max(1400, rotated.width));
    const dims = computeTargetQuadDimensions(rotated.width, rotated.height, corners, null, targetW);
    rectified = warpPerspectiveCanvas(rotated, dims.px, dims.outW, dims.outH, { interpolation: 'bicubic' });
  }

  const mode = page.scanMode || SCAN_MODES.MAGIC_COLOR;
  const enhanceOpts = {
    source: page.source || 'whatsapp',
    gentleSharpen: page.source !== 'local',
  };
  const enhanced =
    mode !== SCAN_MODES.ORIGINAL
      ? enhanceDocumentCanvas(rectified, mode, enhanceOpts)
      : { canvas: rectified, mode: SCAN_MODES.ORIGINAL };

  const outCanvas = enhanced.canvas;
  if (rectified !== rotated && rectified !== outCanvas) {
    rectified.width = 0;
    rectified.height = 0;
  }
  if (rotated !== rawCanvas && rotated !== outCanvas) {
    rotated.width = 0;
    rotated.height = 0;
  }
  return outCanvas;
}

export default function ScannerTool({
  t,
  fullTab = false,
  isExtension = false,
  requestedBatchId = '',
  onBatchChange = null,
  onIntakeFiles = null,
  onSendToTool = null,
  onEnterFullTab = null,
  onExitFullTab = null,
}) {
  const [batch, setBatch] = useState(null);
  const generationRef = useRef(getCustomerGeneration());
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const isCurrentCustomer = () => mountedRef.current && generationRef.current === getCustomerGeneration();
  const saveBatch = (value, sender) => saveStoredBatch(value, sender, generationRef.current);
  const saveCachedOcrResult = (key, result) => saveStoredOcrResult(key, result, generationRef.current);
  const [activePageId, setActivePageId] = useState(null);
  const [loadingBatch, setLoadingBatch] = useState(false);
  const [busyMsg, setBusyMsg] = useState('');
  const [busyPct, setBusyPct] = useState(0);
  const [searchablePdf, setSearchablePdf] = useState(true);
  const [ocrLang, setOcrLang] = useState('eng');
  const [ocrPreviewText, setOcrPreviewText] = useState('');
  const [ocrCopied, setOcrCopied] = useState(false);
  const [showEnhancedFull, setShowEnhancedFull] = useState(false);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [pageThumbs, setPageThumbs] = useState({}); // pageId -> dataUrl
  const [activeRawUrl, setActiveRawUrl] = useState('');
  const [activeProcessedUrl, setActiveProcessedUrl] = useState('');
  const [draggingIdx, setDraggingIdx] = useState(-1);
  const [errorMsg, setErrorMsg] = useState('');

  const fileInputRef = useRef(null);
  const rawCanvasCacheRef = useRef(new Map()); // pageId -> rawCanvas (unrotated)
  const rotatedCanvasCacheRef = useRef(new Map()); // `${pageId}:${rot}` -> rotatedCanvas
  const editorContainerRef = useRef(null);
  const batchRef = useRef(null);
  batchRef.current = batch;

  const activePage = batch?.pages?.find((p) => p.id === activePageId) || batch?.pages?.[0] || null;

  const getRotatedCanvasForPage = useCallback(async (page) => {
    if (!page) return null;
    const rot = ((page.rotationDeg || 0) % 360 + 360) % 360;
    const rotKey = `${page.id}:${rot}`;
    if (rotatedCanvasCacheRef.current.has(rotKey)) {
      return rotatedCanvasCacheRef.current.get(rotKey);
    }

    let raw = rawCanvasCacheRef.current.get(page.id);
    if (!raw && page.bytes) {
      raw = await decodeImageBytesToCanvas(page.bytes, page.mimeType, 2400);
      rawCanvasCacheRef.current.set(page.id, raw);
    }
    if (!raw) return null;

    const rotated = rot ? rotateCanvas90(raw, rot) : raw;
    rotatedCanvasCacheRef.current.set(rotKey, rotated);
    return rotated;
  }, []);

  const refreshActivePreviews = useCallback(
    async (page) => {
      if (!page) {
        setActiveRawUrl('');
        setActiveProcessedUrl('');
        return;
      }
      const rotated = await getRotatedCanvasForPage(page);
      if (!rotated) return;
      setActiveRawUrl(rotated.toDataURL('image/jpeg', 0.88));

      const processed = renderProcessedPageCanvas(rotated, { ...page, rotationDeg: 0 });
      if (processed) {
        setActiveProcessedUrl(processed.toDataURL('image/jpeg', 0.90));
        if (processed !== rotated) {
          processed.width = 0;
          processed.height = 0;
        }
      }
    },
    [getRotatedCanvasForPage]
  );

  const loadBatchFromStore = useCallback(async (explicitId = requestedBatchId) => {
    setLoadingBatch(true);
    try {
      const latest = await getLatestBatch(explicitId || null);
      if (!latest?.pages?.length) {
        setBatch(null);
        setActivePageId(null);
        setPageThumbs({});
        setActiveRawUrl('');
        setActiveProcessedUrl('');
        return;
      }

      // Expand any shared PDFs (e.g. from Android Share Target) into individual editable page images
      let expandedPages = [];
      let updated = false;
      for (const p of latest.pages) {
        if ((p.isPdf || p.mimeType === 'application/pdf') && p.bytes) {
          try {
            const pdfFile = new File([p.bytes], p.name || 'shared.pdf', { type: 'application/pdf' });
            const opened = await openPdfDocument(pdfFile);
            if (!opened.needsPassword && opened.pdf) {
              for (let pg = 1; pg <= opened.totalPages; pg++) {
                const c = await renderSinglePdfPage(opened.pdf, pg, 2.0);
                const jpgBlob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
                c.width = 0;
                c.height = 0;
                if (jpgBlob) {
                  const buf = await jpgBlob.arrayBuffer();
                  expandedPages.push({
                    ...p,
                    id: `${p.id}-pg${pg}`,
                    name: `${p.name.replace(/\.pdf$/i, '')}-p${pg}.jpg`,
                    mimeType: 'image/jpeg',
                    isPdf: false,
                    bytes: buf,
                    corners: null,
                  });
                }
              }
              updated = true;
              continue;
            }
          } catch {
            // Skip unreadable PDF cleanly
          }
        }
        expandedPages.push(p);
      }

      // Run initial auto-corner detection for any newly received pages lacking corners
      const hydratedPages = [];
      for (const p of expandedPages) {
        let nextPage = p;
        const rotated = await getRotatedCanvasForPage(p);
        if (rotated && (!Array.isArray(p.corners) || p.corners.length !== 4)) {
          try {
            const det = await detectDocumentCornersAsync(rotated, p.kind || 'document-page');
            nextPage = {
              ...p,
              corners: det?.corners || FULL_FRAME_CORNERS,
              detector: det?.detector || 'manual',
            };
            updated = true;
          } catch {
            nextPage = { ...p, corners: FULL_FRAME_CORNERS, detector: 'manual' };
            updated = true;
          }
        }
        hydratedPages.push(nextPage);
      }

      const finalBatch = updated ? { ...latest, pages: hydratedPages } : latest;
      if (updated) {
        await saveBatch(finalBatch, VIEW_TAG);
      }

      const nextThumbs = {};
      for (const p of finalBatch.pages) {
        const c = await getRotatedCanvasForPage(p);
        if (c) nextThumbs[p.id] = c.toDataURL('image/jpeg', 0.55);
      }
      setPageThumbs(nextThumbs);
      setBatch(finalBatch);
      if (isCurrentCustomer()) onBatchChange?.(finalBatch.id);
      setActivePageId((prev) =>
        finalBatch.pages.some((p) => p.id === prev) ? prev : finalBatch.activePageId || finalBatch.pages[0]?.id || null
      );
    } catch (err) {
      setErrorMsg(err?.message || 'Could not load scanner batch');
    } finally {
      setLoadingBatch(false);
    }
  }, [getRotatedCanvasForPage, requestedBatchId, onBatchChange]);

  useEffect(() => {
    loadBatchFromStore(requestedBatchId);
    const unsub = subscribeBatchSync((ev) => {
      if (!ev || ev.sender === VIEW_TAG) return;
      if (ev.type === 'BATCH_UPDATED' || ev.type === 'BATCH_CLEARED') {
        loadBatchFromStore(ev.batchId || requestedBatchId);
      }
    });
    return unsub;
  }, [loadBatchFromStore, requestedBatchId]);

  useEffect(() => {
    refreshActivePreviews(activePage);
  }, [activePage, refreshActivePreviews]);

  const persistBatchUpdate = async (updater) => {
    const curr = batchRef.current;
    if (!curr) return;
    const next = updater(curr);
    setBatch(next);
    await saveBatch(next, VIEW_TAG);
  };

  const handleAddFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f && (f.type?.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')));
    if (!files.length) return;
    if (typeof onIntakeFiles === 'function') {
      await onIntakeFiles(files, 'scanner');
      return;
    }
    const imageOnly = files.filter((f) => f.type?.startsWith('image/'));
    if (!imageOnly.length) return;
    setErrorMsg('');
    setBusyMsg('Loading photos…');
    setBusyPct(10);
    try {
      const added = [];
      for (let i = 0; i < imageOnly.length; i++) {
        setBusyPct(Math.max(10, Math.round(((i + 1) / imageOnly.length) * 85)));
        const entry = await fileToBatchPageEntry(imageOnly[i], i);
        const canvas = await getRotatedCanvasForPage(entry);
        if (canvas) {
          const det = await detectDocumentCornersAsync(canvas, 'document-page').catch(() => null);
          entry.corners = det?.corners || FULL_FRAME_CORNERS;
          entry.detector = det?.detector || 'manual';
          setPageThumbs((prev) => ({ ...prev, [entry.id]: canvas.toDataURL('image/jpeg', 0.55) }));
        } else {
          entry.corners = FULL_FRAME_CORNERS;
          entry.detector = 'manual';
        }
        added.push(entry);
      }

      const curr = batchRef.current;
      const nextBatch = curr
        ? { ...curr, activePageId: curr.activePageId || added[0].id, pages: [...curr.pages, ...added] }
        : {
            id: `local-${Date.now()}`,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            source: 'local',
            activePageId: added[0].id,
            pages: added,
          };
      setBatch(nextBatch);
      setActivePageId(added[0].id);
      await saveBatch(nextBatch, VIEW_TAG);
      if (isCurrentCustomer()) onBatchChange?.(nextBatch.id);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to add image(s)');
    } finally {
      setBusyMsg('');
      setBusyPct(0);
    }
    const target = batchRef.current?.pages?.find((p) => p.id === pageId);
    if (!target) return;
    const nextRot = (((target.rotationDeg || 0) + deltaDeg) % 360 + 360) % 360;
    const updatedPage = { ...target, rotationDeg: nextRot };
    const rotated = await getRotatedCanvasForPage(updatedPage);
    if (rotated) {
      const det = await detectDocumentCornersAsync(rotated, 'document-page').catch(() => null);
      if (det?.corners) {
        updatedPage.corners = det.corners;
        updatedPage.detector = det.detector || 'auto';
      }
      setPageThumbs((prev) => ({ ...prev, [pageId]: rotated.toDataURL('image/jpeg', 0.55) }));
    }
    await persistBatchUpdate((curr) => ({
      ...curr,
      pages: curr.pages.map((p) => (p.id === pageId ? updatedPage : p)),
    }));
  };

  const handleMovePage = async (idx, dir) => {
    const pages = batchRef.current?.pages || [];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= pages.length) return;
    await persistBatchUpdate((curr) => {
      const nextPages = [...curr.pages];
      [nextPages[idx], nextPages[targetIdx]] = [nextPages[targetIdx], nextPages[idx]];
      return { ...curr, pages: nextPages };
    });
  };

  const handleRemovePage = async (pageId) => {
    rawCanvasCacheRef.current.delete(pageId);
    const remaining = (batchRef.current?.pages || []).filter((p) => p.id !== pageId);
    if (!remaining.length) {
      if (batchRef.current?.id) await deleteBatch(batchRef.current.id);
      setBatch(null);
      setActivePageId(null);
      return;
    }
    if (activePageId === pageId) setActivePageId(remaining[0].id);
    await persistBatchUpdate((curr) => ({
      ...curr,
      activePageId: remaining.some((p) => p.id === curr.activePageId) ? curr.activePageId : remaining[0].id,
      pages: remaining,
    }));
  };

  const handleClearBatch = async () => {
    if (batchRef.current?.id) await deleteBatch(batchRef.current.id);
    rawCanvasCacheRef.current.clear();
    rotatedCanvasCacheRef.current.clear();
    setBatch(null);
    setActivePageId(null);
    setPageThumbs({});
    setOcrPreviewText('');
  };

  const handleModeChange = async (mode, applyAll = false) => {
    if (!activePage) return;
    await persistBatchUpdate((curr) => ({
      ...curr,
      pages: curr.pages.map((p) => (applyAll || p.id === activePage.id ? { ...p, scanMode: mode } : p)),
    }));
  };

  const handleAutoDetectActive = async () => {
    if (!activePage) return;
    const rotated = await getRotatedCanvasForPage(activePage);
    if (!rotated) return;
    setBusyMsg('Detecting document edges…');
    try {
      const det = await detectDocumentCornersAsync(rotated, 'document-page');
      await persistBatchUpdate((curr) => ({
        ...curr,
        pages: curr.pages.map((p) =>
          p.id === activePage.id
            ? { ...p, corners: det?.corners || FULL_FRAME_CORNERS, detector: det?.detector || 'manual' }
            : p
        ),
      }));
    } finally {
      setBusyMsg('');
    }
  };

  const handleExpandFullTab = () => {
    if (isExtension && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'FM_OPEN_SCANNER_TAB', batchId: batchRef.current?.id || '' });
      return;
    }
    if (typeof onEnterFullTab === 'function') {
      onEnterFullTab(batchRef.current?.id || '');
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('tool', 'scanner');
    url.searchParams.set('layout', 'fulltab');
    if (batchRef.current?.id) url.searchParams.set('batch', batchRef.current.id);
    window.open(url.toString(), '_blank', 'noopener');
  };

  const buildAllProcessedCanvases = async () => {
    const pages = batchRef.current?.pages || [];
    const results = [];
    for (const p of pages) {
      const rotated = await getRotatedCanvasForPage(p);
      if (!rotated) continue;
      const processed = renderProcessedPageCanvas(rotated, { ...p, rotationDeg: 0 });
      if (processed) results.push({ page: p, canvas: processed });
    }
    return results;
  };

  const canNativeFileShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function';

  const buildPdfExportFile = async () => {
    const built = await buildAllProcessedCanvases();
    try {
      const res = await exportPagesToPdf(
        built.map((b) => ({ canvas: b.canvas, name: b.page.name })),
        {
          searchable: searchablePdf,
          ocrLang,
          onProgress: (info) => {
            setBusyMsg(info.stage);
            const pct = info.percent ?? (info.total ? Math.round(((info.pageIndex + 1) / info.total) * 90) : 0);
            if (pct > 0) setBusyPct(pct);
          },
        }
      );
      if (res.ocrText) setOcrPreviewText(res.ocrText);
      const filename = `FormMitra-Scan-${res.pageCount}p-${Date.now()}.pdf`;
      return { res, filename };
    } finally {
      built.forEach((b) => {
        b.canvas.width = 0;
        b.canvas.height = 0;
      });
    }
  };

  const handleDownloadPdf = async () => {
    if (!batch?.pages?.length) return;
    setErrorMsg('');
    setBusyMsg(searchablePdf ? 'Running 300 DPI OCR & building searchable PDF…' : 'Building multi-page PDF…');
    setBusyPct(20);
    try {
      const { res, filename } = await buildPdfExportFile();
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setErrorMsg(err?.message || 'PDF export failed');
    } finally {
      setBusyMsg('');
    }
  };

  const handleSharePdf = async () => {
    if (!batch?.pages?.length || !canNativeFileShare) return;
    setErrorMsg('');
    setBusyMsg('Preparing PDF to share…');
    setBusyPct(20);
    try {
      const { res, filename } = await buildPdfExportFile();
      const file = new File([res.blob], filename, { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') setErrorMsg(err?.message || 'Share failed');
    } finally {
      setBusyMsg('');
    }
  };

  const handleDownloadPng = async () => {
    if (!activePage) return;
    setErrorMsg('');
    const rotated = await getRotatedCanvasForPage(activePage);
    if (!rotated) return;
    const processed = renderProcessedPageCanvas(rotated, { ...activePage, rotationDeg: 0 });
    if (!processed) return;
    try {
      const blob = await exportCanvasToPngBlob(processed);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activePage.name.replace(/\.[^.]+$/, '')}-scan.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } finally {
      if (processed !== rotated) {
        processed.width = 0;
        processed.height = 0;
      }
    }
  };

  const handleSharePng = async () => {
    if (!activePage || !canNativeFileShare) return;
    const rotated = await getRotatedCanvasForPage(activePage);
    if (!rotated) return;
    const processed = renderProcessedPageCanvas(rotated, { ...activePage, rotationDeg: 0 });
    if (!processed) return;
    try {
      const blob = await exportCanvasToPngBlob(processed);
      const filename = `${activePage.name.replace(/\.[^.]+$/, '')}-scan.png`;
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') setErrorMsg(err?.message || 'Share failed');
    } finally {
      if (processed !== rotated) {
        processed.width = 0;
        processed.height = 0;
      }
    }
  };

  const handleRunActiveOcr = async () => {
    if (!activePage) return;
    setErrorMsg('');
    const contentHash = activePage.contentHash || (activePage.bytes ? await computeContentSha256(activePage.bytes) : activePage.id);
    const cacheKey = buildOcrCacheKey({
      contentHash,
      pageIndex: 0,
      crop: { rot: activePage.rotationDeg || 0, corners: activePage.corners || [] },
      lang: ocrLang,
      mode: activePage.scanMode || 'magic-color',
      kind: 'scan-ocr',
    });
    if (activePage.ocrResult?.text && activePage.ocrResult?.cacheKey === cacheKey) {
      setOcrPreviewText(activePage.ocrResult.text);
      return;
    }
    const cached = await getCachedOcrResult(cacheKey);
    if (cached?.text) {
      setOcrPreviewText(cached.text);
      await persistBatchUpdate((curr) => ({
        ...curr,
        pages: curr.pages.map((p) => (p.id === activePage.id ? { ...p, contentHash, ocrResult: { ...cached, cacheKey } } : p)),
      }));
      return;
    }

    setBusyMsg('Upscaling ~2x & running local OCR…');
    setBusyPct(25);
    const rotated = await getRotatedCanvasForPage(activePage);
    if (!rotated) return;
    const processed = renderProcessedPageCanvas(rotated, { ...activePage, rotationDeg: 0 });
    if (!processed) return;
    try {
      const res = await recognizeCanvasWithWordBoxes(processed, { ocrLang, upscale: true, onProgress: (pct) => { if (Number.isFinite(Number(pct))) setBusyPct(Math.max(25, Number(pct))); } });
      const enriched = { ...res, cacheKey };
      setOcrPreviewText(res.text || '(No text detected)');
      await saveCachedOcrResult(cacheKey, enriched);
      await persistBatchUpdate((curr) => ({
        ...curr,
        pages: curr.pages.map((p) => (p.id === activePage.id ? { ...p, contentHash, ocrResult: enriched } : p)),
      }));
    } catch (err) {
      setErrorMsg(err?.message || 'OCR failed');
    } finally {
      if (processed !== rotated) {
        processed.width = 0;
        processed.height = 0;
      }
      setBusyMsg('');
    }
  };

  const handleSendToFormMitraTool = async (toolId) => {
    if (!onSendToTool || !batch?.pages?.length) return;
    setBusyMsg('Preparing scanned pages…');
    setBusyPct(30);
    const built = await buildAllProcessedCanvases();
    try {
      const files = [];
      for (let i = 0; i < built.length; i++) {
        const { page, canvas } = built[i];
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.93));
        if (blob) {
          const baseName = (page.name || `scan-${i + 1}`).replace(/\.[^.]+$/, '');
          files.push(new File([blob], `${baseName}-scan.jpg`, { type: 'image/jpeg' }));
        }
      }
      if (files.length && isCurrentCustomer()) onSendToTool(toolId, files);
    } finally {
      built.forEach((b) => {
        b.canvas.width = 0;
        b.canvas.height = 0;
      });
      setBusyMsg('');
    }
  };

  const updateFullTabCornerFromPointer = (clientX, clientY, idx) => {
    const el = editorContainerRef.current;
    if (!el || !activePage || idx < 0 || idx > 3) return;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width));
    const ny = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height));
    const baseCorners = activePage.corners?.length === 4 ? activePage.corners : FULL_FRAME_CORNERS;
    const nextCorners = baseCorners.map((pt, i) => (i === idx ? { x: nx, y: ny } : pt));
    setBatch((curr) =>
      curr
        ? { ...curr, pages: curr.pages.map((p) => (p.id === activePage.id ? { ...p, corners: nextCorners, detector: 'manual' } : p)) }
        : curr
    );
  };

  const commitFullTabDrag = async () => {
    if (draggingIdx === -1) return;
    setDraggingIdx(-1);
    if (batchRef.current) {
      await saveBatch(batchRef.current, VIEW_TAG);
    }
  };

  const modeOptions = [
    { id: SCAN_MODES.ORIGINAL, label: t.scanModeOriginal || 'Original' },
    { id: SCAN_MODES.MAGIC_COLOR, label: t.scanModeMagicColor || 'Magic Color' },
    { id: SCAN_MODES.GRAYSCALE, label: t.scanModeGrayscale || 'Grayscale' },
    { id: SCAN_MODES.BW, label: t.scanModeBw || 'Crisp B&W' },
  ];
  const activeCorners = activePage?.corners?.length === 4 ? activePage.corners : FULL_FRAME_CORNERS;
  const polyPoints = activeCorners.map((c) => (c.x * 100) + ',' + (c.y * 100)).join(' ');
  const pageCount = batch?.pages?.length || 0;
  const busy = Boolean(busyMsg || loadingBatch);

  return (
    <div className={fullTab ? 'space-y-5 select-none' : 'space-y-4'} onPointerUp={commitFullTabDrag} onPointerCancel={commitFullTabDrag}>
      <input ref={fileInputRef} type="file" accept="image/*,application/pdf,.pdf" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) handleAddFiles(e.target.files); e.target.value = ''; }} />

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><WhatsAppIcon className="h-6 w-6" /></div>
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold tracking-tight text-slate-950">{t.cardScannerTitle || 'WhatsApp Scan'}</h2>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-emerald-700"><ShieldCheck className="h-3.5 w-3.5" /><span>{t.scannerPrivacyBanner || 'Private · processed on this device'}</span></div>
          </div>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:flex-none"><Upload className="h-4 w-4" />{t.scannerDropBtn || 'Add files'}</button>
          {!fullTab ? (
            <button type="button" onClick={handleExpandFullTab} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-950 px-3.5 text-sm font-semibold text-white transition hover:bg-slate-800 sm:flex-none"><Maximize2 className="h-4 w-4" />{t.scannerExpandTab || 'Open workspace'}</button>
          ) : onExitFullTab && (
            <button type="button" onClick={onExitFullTab} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-slate-100 px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-200 sm:flex-none">{t.scannerBackToApp || 'Back to FormMitra'}</button>
          )}
        </div>
      </header>

      {busy && <ProcessingNotice title={busyMsg || (t.processingWaitTitle || 'Preparing your scan')} subtitle={t.processingWaitSub || 'Your files stay on this device'} progress={busyPct} />}

      {!pageCount ? (
        <section onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files?.length) handleAddFiles(e.dataTransfer.files); }} className="relative overflow-hidden rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-emerald-100/70 blur-2xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 -left-12 h-56 w-56 rounded-full bg-teal-50 blur-2xl" />
          <div className="relative mx-auto flex max-w-xl flex-col items-center py-5 text-center sm:py-10">
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100"><FileText className="h-8 w-8" /></div>
            <h3 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">{t.scannerEmptyTitle || 'Create a document scan'}</h3>
            <p className="mt-2 max-w-sm text-sm leading-6 text-slate-500">{t.scannerEmptySub || 'Select document photos from WhatsApp or add files to combine them into one PDF.'}</p>
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy} className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 text-sm font-bold text-white shadow-lg shadow-emerald-600/20 transition hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-50 sm:w-auto"><Upload className="h-4 w-4" />{t.scannerDropBtn || 'Add photos or PDF'}</button>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs font-medium text-slate-400"><span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />Private on-device processing</span><span>Images · PDF</span></div>
          </div>
        </section>
      ) : (
        <div className={fullTab ? 'grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]' : 'space-y-4'}>
          <aside className="space-y-4">
            <section className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div><h3 className="text-sm font-bold text-slate-900">Pages</h3><p className="mt-0.5 text-xs text-slate-500">{pageCount} {pageCount === 1 ? 'page' : 'pages'} in this scan</p></div>
                <button type="button" onClick={handleClearBatch} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" />Clear</button>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {batch.pages.map((p, idx) => {
                  const isActive = p.id === activePage?.id;
                  return (
                    <div key={p.id} className={isActive ? 'group relative w-[88px] shrink-0 rounded-xl border border-emerald-500 bg-emerald-50/60 p-1.5 ring-2 ring-emerald-100' : 'group relative w-[88px] shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-1.5'}>
                      <button type="button" onClick={() => setActivePageId(p.id)} aria-label={'Open page ' + (idx + 1)} className="block w-full text-left">
                        <div className="relative h-[92px] overflow-hidden rounded-lg bg-slate-200">
                          {pageThumbs[p.id] ? <img src={pageThumbs[p.id]} alt={p.name || ('Page ' + (idx + 1))} className="h-full w-full object-cover" /> : <div className="h-full w-full bg-slate-200" />}
                          <span className="absolute bottom-1 left-1 rounded-md bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-bold text-white">{idx + 1}</span>
                          {isActive && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-white" />}
                        </div>
                        <span className="mt-1.5 block truncate px-0.5 text-[11px] font-semibold text-slate-600">{p.name || ('Page ' + (idx + 1))}</span>
                      </button>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <button type="button" disabled={idx === 0} onClick={() => handleMovePage(idx, -1)} aria-label="Move page earlier" className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white disabled:opacity-25"><ArrowLeft className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => handleRotatePage(p.id, 90)} aria-label="Rotate page" className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white"><RotateCw className="h-3.5 w-3.5" /></button>
                        <button type="button" disabled={idx === pageCount - 1} onClick={() => handleMovePage(idx, 1)} aria-label="Move page later" className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white disabled:opacity-25"><ArrowRight className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => handleRemovePage(p.id)} aria-label={'Remove page ' + (idx + 1)} className="flex h-7 w-7 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  );
                })}
                <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy} className="flex h-[154px] w-[88px] shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs font-semibold text-slate-500 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50"><Upload className="h-5 w-5" />Add</button>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-bold text-slate-900">Export</h3><p className="mt-0.5 text-xs text-slate-500">Save your pages as a file</p></div><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">{pageCount} {pageCount === 1 ? 'page' : 'pages'}</span></div>
              <button type="button" disabled={busy} onClick={handleDownloadPdf} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-md shadow-emerald-600/15 transition hover:bg-emerald-700 disabled:opacity-50"><Download className="h-4 w-4" />Download PDF</button>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" disabled={busy} onClick={handleDownloadPng} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><FileText className="h-3.5 w-3.5" />Image</button>
                <button type="button" disabled={busy} onClick={handleRunActiveOcr} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><ScanText className="h-3.5 w-3.5" />Extract text</button>
              </div>
              <details className="mt-3 border-t border-slate-100 pt-3">
                <summary className="cursor-pointer list-none text-xs font-semibold text-slate-500 hover:text-slate-800">More export options</summary>
                <div className="mt-3 space-y-3">
                  <label className="flex items-center justify-between gap-3 text-xs font-medium text-slate-600"><span>Searchable PDF</span><input type="checkbox" checked={searchablePdf} onChange={(e) => setSearchablePdf(e.target.checked)} className="h-4 w-4 rounded accent-emerald-600" /></label>
                  <div className="flex items-center justify-between gap-3 text-xs font-medium text-slate-600">
                    <span>OCR language</span>
                    <div className="w-40">
                      <PickerSheet
                        label="OCR language"
                        hideLabel
                        value={ocrLang}
                        onChange={(val) => setOcrLang(val)}
                        options={[
                          { id: 'eng', label: 'English' },
                          { id: 'eng+hin', label: 'English + Hindi' },
                        ]}
                        triggerClassName="flex min-h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-left text-xs font-semibold text-slate-700"
                      />
                    </div>
                  </div>
                  {canNativeFileShare && <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={busy} onClick={handleSharePdf} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"><Share2 className="h-3.5 w-3.5" />Share PDF</button>
                    <button type="button" disabled={busy} onClick={handleSharePng} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-sky-50 px-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"><Share2 className="h-3.5 w-3.5" />Share image</button>
                  </div>}
                </div>
              </details>
              {onSendToTool && <details className="mt-3 border-t border-slate-100 pt-3">
                <summary className="cursor-pointer list-none text-xs font-semibold text-slate-500 hover:text-slate-800">Use in another tool</summary>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {[
                    { id: 'aadhaar', label: t.cardAadhaarTitle || 'Read & Fill' },
                    { id: 'pvc', label: t.cardPvcTitle || 'PVC Print' },
                    { id: 'photo', label: t.cardPhotoTitle || 'Photo & Sign' },
                    { id: 'pdf', label: t.cardPdfTitle || 'Shrink PDF' },
                    { id: 'note_excel', label: t.cardNoteExcelTitle || 'Word / Excel' },
                  ].map((tool) => <button key={tool.id} type="button" disabled={busy} onClick={() => handleSendToFormMitraTool(tool.id)} className="min-h-10 rounded-xl border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">{tool.label}</button>)}
                </div>
              </details>}
            </section>

            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-sm font-bold text-slate-900">Image quality</h3><p className="mt-0.5 text-xs text-slate-500">Choose how the page should look</p></div><button type="button" onClick={() => handleModeChange(activePage?.scanMode || SCAN_MODES.MAGIC_COLOR, true)} className="text-xs font-semibold text-emerald-700 hover:underline">Apply to all</button></div>
              <div className="grid grid-cols-2 gap-2">{modeOptions.map((m) => <button key={m.id} type="button" onClick={() => handleModeChange(m.id, false)} className={((activePage?.scanMode || SCAN_MODES.MAGIC_COLOR) === m.id) ? 'min-h-10 rounded-xl border border-emerald-600 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800' : 'min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50'}>{m.label}</button>)}</div>
            </section>
          </aside>

          <main className="min-w-0 space-y-4">
            <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                <div className="min-w-0"><h3 className="truncate text-sm font-bold text-slate-900">{activePage?.name || 'Preview'}</h3><p className="mt-0.5 text-xs text-slate-500">Page {Math.max(0, batch.pages.findIndex((p) => p.id === activePage?.id) + 1)} of {pageCount}</p></div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => activePage && handleRotatePage(activePage.id, 90)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"><RotateCw className="h-3.5 w-3.5" />Rotate</button>
                  {fullTab ? <>
                    <button type="button" onClick={handleAutoDetectActive} className="min-h-9 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Auto crop</button>
                    <button type="button" onClick={() => persistBatchUpdate((curr) => ({ ...curr, pages: curr.pages.map((p) => p.id === activePage?.id ? { ...p, corners: FULL_FRAME_CORNERS, detector: 'manual' } : p) }))} className="min-h-9 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Full image</button>
                    <button type="button" onClick={() => setShowEnhancedFull((v) => !v)} className="min-h-9 rounded-lg bg-slate-900 px-2.5 text-xs font-semibold text-white hover:bg-slate-700">{showEnhancedFull ? 'Edit crop' : 'Preview result'}</button>
                  </> : <button type="button" onClick={() => setCropModalOpen(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 text-xs font-semibold text-white hover:bg-slate-700"><Scissors className="h-3.5 w-3.5" />Crop</button>}
                </div>
              </div>
              {fullTab && !showEnhancedFull ? (
                <div className="flex min-h-[320px] items-center justify-center overflow-hidden bg-slate-950 p-3 sm:min-h-[520px]" onPointerMove={(e) => { if (draggingIdx === -1) return; e.preventDefault(); updateFullTabCornerFromPointer(e.clientX, e.clientY, draggingIdx); }}>
                  <div ref={editorContainerRef} className="relative inline-block max-w-full touch-none" style={{ maxHeight: '72vh' }}>
                    {activeRawUrl && <img src={activeRawUrl} alt={activePage?.name || 'Original page'} draggable={false} className="block max-h-[70vh] max-w-full rounded-lg object-contain" />}
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full"><polygon points={polyPoints} fill="rgba(16,185,129,.15)" stroke="#34D399" strokeWidth="0.7" vectorEffect="non-scaling-stroke" /></svg>
                    {activeCorners.map((pt, idx) => <button key={idx} type="button" aria-label={'Crop corner ' + (idx + 1)} onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); setDraggingIdx(idx); }} style={{ left: (pt.x * 100) + '%', top: (pt.y * 100) + '%', transform: 'translate(-50%, -50%)' }} className="absolute flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-emerald-500 shadow-lg touch-none"><span className="h-2 w-2 rounded-full bg-white" /></button>)}
                  </div>
                </div>
              ) : <div className="flex min-h-[280px] items-center justify-center bg-slate-950 p-3 sm:min-h-[440px]">{activeProcessedUrl ? <img src={activeProcessedUrl} alt={activePage?.name || 'Processed page'} className="max-h-[65vh] max-w-full rounded-lg object-contain shadow-2xl" /> : <div className="py-16 text-sm text-slate-400">Preparing preview…</div>}</div>}
            </section>

            {ocrPreviewText && <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center justify-between gap-3"><h3 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900"><CheckCircle2 className="h-4 w-4 text-emerald-600" />Extracted text</h3><button type="button" onClick={() => { navigator.clipboard?.writeText(ocrPreviewText); setOcrCopied(true); setTimeout(() => setOcrCopied(false), 1800); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Copy className="h-3.5 w-3.5" />{ocrCopied ? 'Copied' : 'Copy'}</button></div>
              <textarea value={ocrPreviewText} onChange={(e) => setOcrPreviewText(e.target.value)} rows={5} className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </section>}
          </main>
        </div>
      )}

      {!fullTab && <CardCropModal
        open={cropModalOpen}
        title={t.adjustCropBtn || 'Crop page'}
        sourceCanvas={activePage ? rotatedCanvasCacheRef.current.get(activePage.id + ':' + (((activePage.rotationDeg || 0) % 360 + 360) % 360)) || null : null}
        initialCorners={activePage?.corners || FULL_FRAME_CORNERS}
        fixedAspect={null}
        targetWidth={1800}
        showEAadhaarShortcuts={false}
        showScanModes={true}
        defaultScanMode={activePage?.scanMode || SCAN_MODES.MAGIC_COLOR}
        t={t}
        onCancel={() => setCropModalOpen(false)}
        onApply={async (_flatCanvas, meta) => {
          setCropModalOpen(false);
          if (!activePage) return;
          await persistBatchUpdate((curr) => ({ ...curr, pages: curr.pages.map((p) => p.id === activePage.id ? { ...p, corners: meta?.corners || p.corners, scanMode: meta?.scanMode || p.scanMode, detector: 'manual' } : p) }));
        }}
      />}
    </div>
  );
}