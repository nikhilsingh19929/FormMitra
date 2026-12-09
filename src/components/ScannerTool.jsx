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
  Loader2,
  Eye,
  ScanText,
  Share2,
} from 'lucide-react';
import ProcessingNotice from './ProcessingNotice';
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
    try {
      const added = [];
      for (let i = 0; i < imageOnly.length; i++) {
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
    }
  };

  const handleRotatePage = async (pageId, deltaDeg = 90) => {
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
          onProgress: (info) => setBusyMsg(info.stage),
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
    const rotated = await getRotatedCanvasForPage(activePage);
    if (!rotated) return;
    const processed = renderProcessedPageCanvas(rotated, { ...activePage, rotationDeg: 0 });
    if (!processed) return;
    try {
      const res = await recognizeCanvasWithWordBoxes(processed, { ocrLang, upscale: true });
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
  const polyPoints = activeCorners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ');

  return (
    <div
      className={fullTab ? 'space-y-4 select-none' : 'space-y-3'}
      onPointerUp={commitFullTabDrag}
      onPointerCancel={commitFullTabDrag}
    >
      {/* Hidden File Picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleAddFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Privacy & Full-Tab Banner */}
      <div className="bg-white/95 rounded-2xl border border-black/[0.06] p-3 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          <WhatsAppIcon className="w-6 h-6 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-extrabold text-[#0F172A] truncate">
              {t.cardScannerTitle || 'WhatsApp & Document Scanner'}
            </h2>
            <p className="text-xs sm:text-xs font-semibold text-[#059669] flex items-center gap-1 truncate">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{t.scannerPrivacyBanner}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-2 min-h-[40px] rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.scannerDropBtn || 'Add Photos'}</span>
          </button>

          {!fullTab ? (
            <button
              type="button"
              onClick={handleExpandFullTab}
              className="px-2.5 py-2 min-h-[40px] rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shadow-xs"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>{t.scannerExpandTab || 'Expand to Full Tab'}</span>
            </button>
          ) : (
            onExitFullTab && (
              <button
                type="button"
                onClick={onExitFullTab}
                className="px-3 py-2 min-h-[40px] rounded-xl bg-[#E2E8F0] hover:bg-[#CBD5E1] text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                {t.scannerBackToApp || 'Back to FormMitra'}
              </button>
            )
          )}
        </div>
      </div>

      {/* Busy / Error Feedback */}
      {(busyMsg || loadingBatch) && (
        <ProcessingNotice
          title={t.processingWaitTitle || 'Please wait — good things take time'}
          subtitle={t.processingWaitSub || 'Preparing your document'}
        />
      )}
      {errorMsg && (
        <div className="bg-[#FFF1F2] border border-[#FECDD3] rounded-2xl px-3 py-2 text-xs font-semibold text-[#BE123C]">
          {errorMsg}
        </div>
      )}

      {/* Empty Dropzone State */}
      {!batch?.pages?.length ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) handleAddFiles(e.dataTransfer.files);
          }}
          className="bg-white/95 rounded-3xl border-2 border-dashed border-[#CBD5E1] p-6 text-center space-y-3"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#ECFDF5] text-[#059669] mx-auto flex items-center justify-center">
            <FileText className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-extrabold text-[#0F172A]">{t.scannerEmptyTitle}</h3>
            <p className="text-xs font-medium text-[#64748B] leading-relaxed">{t.scannerEmptySub}</p>
          </div>
          <ol className="text-left max-w-xs mx-auto space-y-1.5">
            {[t.scannerStep1, t.scannerStep2, t.scannerStep3].map((label, i) => (
              <li key={i} className="flex items-start gap-2 text-xs font-semibold text-[#334155]">
                <span className="shrink-0 w-5 h-5 rounded-full bg-[#D1FAE5] text-[#047857] text-[11px] font-extrabold flex items-center justify-center">{i + 1}</span>
                <span className="leading-snug">{label}</span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2.5 rounded-2xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{t.scannerDropBtn}</span>
            </button>
          </div>
          {isExtension && t.scannerWaHint && (
            <p className="text-[11px] font-semibold text-[#64748B]">{t.scannerWaHint}</p>
          )}
        </div>
      ) : (
        <div className={fullTab ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start' : 'space-y-3'}>
          {/* Left / Top Column: Multi-Page Batch Strip + Export */}
          <div className={fullTab ? 'lg:col-span-4 space-y-3' : 'space-y-3'}>
            <div className="bg-white/95 rounded-2xl border border-black/[0.06] p-3 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#475569]">
                  Pages ({batch.pages.length})
                </span>
                <button
                  type="button"
                  onClick={handleClearBatch}
                  className="text-xs font-bold text-[#BE123C] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{t.scannerClearBatch || 'Clear Batch'}</span>
                </button>
              </div>

              <div className="flex gap-2 overflow-x-auto pb-1">
                {batch.pages.map((p, idx) => {
                  const isActive = p.id === activePage?.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => setActivePageId(p.id)}
                      className={`relative shrink-0 w-20 rounded-xl p-1 border cursor-pointer transition-all ${
                        isActive
                          ? 'border-[#2563EB] ring-2 ring-[#BFDBFE] bg-[#EFF6FF]'
                          : 'border-[#CBD5E1] bg-[#F8FAFC]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemovePage(p.id);
                        }}
                        aria-label={`Remove page ${idx + 1}`}
                        className="absolute -top-2 -right-2 z-10 w-8 h-8 rounded-full shadow-md bg-[#0F172A] text-white flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.2 rounded-full bg-[#0F172A]/80 text-white text-xs font-extrabold">
                        {idx + 1}
                      </span>
                      {pageThumbs[p.id] ? (
                        <img src={pageThumbs[p.id]} alt={p.name} className="w-full h-16 object-cover rounded-lg" />
                      ) : (
                        <div className="w-full h-16 rounded-lg bg-[#E2E8F0]" />
                      )}
                      <div className="flex items-center justify-between mt-1 px-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMovePage(idx, -1);
                          }}
                          className="p-0.5 rounded bg-white border border-[#CBD5E1] disabled:opacity-30 cursor-pointer"
                          title="Move earlier"
                        >
                          <ArrowLeft className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRotatePage(p.id, 90);
                          }}
                          className="p-0.5 rounded bg-white border border-[#CBD5E1] cursor-pointer"
                          title="Rotate 90°"
                        >
                          <RotateCw className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === batch.pages.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMovePage(idx, 1);
                          }}
                          className="p-0.5 rounded bg-white border border-[#CBD5E1] disabled:opacity-30 cursor-pointer"
                          title="Move later"
                        >
                          <ArrowRight className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Filter & Export Card */}
            <div className="bg-white/95 rounded-2xl border border-black/[0.06] p-3 space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#334155]">
                  {t.scanModeLabel || 'Enhance:'}
                </span>
                <button
                  type="button"
                  onClick={() => handleModeChange(activePage?.scanMode || SCAN_MODES.MAGIC_COLOR, true)}
                  className="text-xs font-bold text-[#2563EB] hover:underline cursor-pointer"
                >
                  {t.scannerApplyAllFilter || 'Apply Filter to All'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {modeOptions.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleModeChange(m.id, false)}
                    className={`py-2 min-h-[40px] px-2 rounded-xl text-xs font-extrabold border cursor-pointer transition-all ${
                      (activePage?.scanMode || SCAN_MODES.MAGIC_COLOR) === m.id
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:bg-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* Searchable PDF & OCR Options */}
              <div className="pt-2 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E293B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={searchablePdf}
                    onChange={(e) => setSearchablePdf(e.target.checked)}
                    className="rounded accent-[#059669]"
                  />
                  <span>{t.scannerSearchablePdf || 'Searchable PDF (300 DPI OCR)'}</span>
                </label>

                <select
                  value={ocrLang}
                  onChange={(e) => setOcrLang(e.target.value)}
                  className="px-2 py-2 min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white text-xs font-bold text-[#334155]"
                >
                  <option value="eng">English OCR</option>
                  <option value="eng+hin">Eng + Hindi OCR</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyMsg)}
                  onClick={handleDownloadPdf}
                  className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#059669] to-[#047857] hover:from-[#047857] hover:to-[#065F46] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <FileText className="w-4 h-4" />
                  <span>{t.scannerExportPdf || 'Download Multi-Page PDF'}</span>
                </button>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(busyMsg)}
                    onClick={handleDownloadPng}
                    className="py-2.5 px-2 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>PNG</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyMsg)}
                    onClick={handleRunActiveOcr}
                    className="py-2.5 px-2 rounded-xl bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ScanText className="w-3.5 h-3.5" />
                    <span>OCR</span>
                  </button>
                </div>
              </div>

              {canNativeFileShare && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(busyMsg)}
                    onClick={handleSharePdf}
                    className="py-2 px-2 rounded-xl bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#047857] text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{t.sharePdfBtn || 'Share PDF'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyMsg)}
                    onClick={handleSharePng}
                    className="py-2 px-2 rounded-xl bg-[#F0F9FF] hover:bg-[#E0F2FE] text-[#0369A1] text-xs font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{t.sharePngBtn || 'Share PNG'}</span>
                  </button>
                </div>
              )}

              {/* Send to FormMitra Tools */}
              {onSendToTool && (
                <div className="pt-2 border-t border-black/[0.06] space-y-1.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-[#64748B]">
                    {t.scannerSendToTitle || 'Send Scanned Pages to FormMitra:'}
                  </div>                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    {[
                      { id: 'aadhaar', label: t.cardAadhaarTitle || 'Read & Fill' },
                      { id: 'pvc', label: t.cardPvcTitle || 'PVC Print' },
                      { id: 'photo', label: t.cardPhotoTitle || 'Photo & Sign' },
                      { id: 'pdf', label: t.cardPdfTitle || 'Shrink PDF' },
                      { id: 'note_excel', label: t.cardNoteExcelTitle || 'Word / Excel' },
                    ].map((tool) => (
                      <button
                        key={tool.id}
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => handleSendToFormMitraTool(tool.id)}
                        className="py-2 min-h-[40px] px-2 rounded-xl bg-[#F8FAFC] hover:bg-[#E0F2FE] border border-[#CBD5E1] text-[#0F172A] text-xs font-bold cursor-pointer truncate"
                      >
                        {tool.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right / Bottom Column: Interactive Preview or Full-Tab 4-Corner Editor */}
          <div className={fullTab ? 'lg:col-span-8 space-y-3' : 'space-y-3'}>
            <div className="bg-white/95 rounded-2xl border border-black/[0.06] p-3 space-y-2.5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold text-[#0F172A]">
                    {activePage?.name || 'Document Page'}
                  </span>
                  {activePage?.detector && (
                    <span className="px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#475569] text-xs font-bold">
                      {activePage.detector}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => activePage && handleRotatePage(activePage.id, 90)}
                    className="px-2.5 py-2 min-h-[40px] rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>{t.rotate90 || 'Rotate 90°'}</span>
                  </button>

                  {fullTab ? (
                    <>
                      <button
                        type="button"
                        onClick={handleAutoDetectActive}
                        className="px-2.5 py-2 min-h-[40px] rounded-xl bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0369A1] text-xs font-bold cursor-pointer"
                      >
                        {t.scannerAutoDetectBtn || 'Auto-Detect'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          persistBatchUpdate((curr) => ({
                            ...curr,
                            pages: curr.pages.map((p) =>
                              p.id === activePage?.id ? { ...p, corners: FULL_FRAME_CORNERS, detector: 'manual' } : p
                            ),
                          }))
                        }
                        className="px-2.5 py-2 min-h-[40px] rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#334155] text-xs font-bold cursor-pointer"
                      >
                        {t.fullImageBtn || 'Full Image'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowEnhancedFull((v) => !v)}
                        className={`px-2.5 py-2 min-h-[40px] rounded-xl text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                          showEnhancedFull ? 'bg-[#059669] text-white' : 'bg-[#ECFDF5] text-[#047857]'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{showEnhancedFull ? (t.editCornersBtn || 'Edit Corners') : (t.previewScanBtn || 'Preview Scan')}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setCropModalOpen(true)}
                      className="px-2.5 py-2 min-h-[40px] rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                      <span>{t.adjustCropBtn || 'Adjust Corners / Crop'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Canvas Area */}
              {fullTab && !showEnhancedFull ? (
                <div
                  className="bg-[#0F172A] rounded-2xl p-3 flex items-center justify-center overflow-hidden"
                  onPointerMove={(e) => {
                    if (draggingIdx === -1) return;
                    e.preventDefault();
                    updateFullTabCornerFromPointer(e.clientX, e.clientY, draggingIdx);
                  }}
                >
                  <div
                    ref={editorContainerRef}
                    className="relative inline-block touch-none max-w-full"
                    style={{ maxHeight: '72vh' }}
                  >
                    {activeRawUrl && (
                      <img
                        src={activeRawUrl}
                        alt={activePage?.name || 'Scan source'}
                        draggable={false}
                        className="block max-h-[70vh] max-w-full w-auto h-auto rounded-lg"
                      />
                    )}
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      <polygon
                        points={polyPoints}
                        fill="rgba(16, 185, 129, 0.16)"
                        stroke="#34D399"
                        strokeWidth="0.7"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                    {activeCorners.map((pt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`Corner ${idx + 1}`}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDraggingIdx(idx);
                        }}
                        style={{
                          left: `${pt.x * 100}%`,
                          top: `${pt.y * 100}%`,
                          transform: 'translate(-50%, -50%)',
                        }}
                        className="absolute w-9 h-9 rounded-full bg-[#10B981] border-2 border-white shadow-lg cursor-grab active:cursor-grabbing flex items-center justify-center touch-none"
                      >
                        <span className="w-2 h-2 rounded-full bg-white" />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="bg-[#0F172A] rounded-2xl p-2.5 flex items-center justify-center">
                  {activeProcessedUrl ? (
                    <img
                      src={activeProcessedUrl}
                      alt={activePage?.name || 'Enhanced scan'}
                      className="max-h-[65vh] max-w-full w-auto h-auto rounded-lg shadow-md"
                    />
                  ) : (
                    <div className="h-48 flex items-center justify-center text-xs text-slate-400">
                      Rendering preview…
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Extracted OCR Text Box */}
            {ocrPreviewText && (
              <div className="bg-white/95 rounded-2xl border border-black/[0.06] p-3 space-y-2 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#0F172A] inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#059669]" />
                    <span>Extracted Text (300 DPI Local OCR)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(ocrPreviewText);
                      setOcrCopied(true);
                      setTimeout(() => setOcrCopied(false), 1800);
                    }}
                    className="px-2.5 py-2 min-h-[40px] rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] text-xs font-bold text-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{ocrCopied ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                <textarea
                  value={ocrPreviewText}
                  onChange={(e) => setOcrPreviewText(e.target.value)}
                  rows={5}
                  className="w-full rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-2.5 text-xs font-mono text-[#0F172A] focus:outline-none"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Compact Side-Panel Modal Fallback for Quick 4-Corner Crop */}
      {!fullTab && (
        <CardCropModal
          open={cropModalOpen}
          title={t.adjustCropBtn || 'Adjust Corners / Crop'}
          sourceCanvas={
            activePage
              ? rotatedCanvasCacheRef.current.get(`${activePage.id}:${((activePage.rotationDeg || 0) % 360 + 360) % 360}`) || null
              : null
          }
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
            await persistBatchUpdate((curr) => ({
              ...curr,
              pages: curr.pages.map((p) =>
                p.id === activePage.id
                  ? {
                      ...p,
                      corners: meta?.corners || p.corners,
                      scanMode: meta?.scanMode || p.scanMode,
                      detector: 'manual',
                    }
                  : p
              ),
            }));
          }}
        />
      )}
    </div>
  );
}