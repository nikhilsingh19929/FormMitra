import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Opens a PDF safely without rendering pages yet.
 * Handles password-protected PDFs uniformly across all tools.
 */
export async function openPdfDocument(file, password = '') {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    password: password || undefined,
  });

  try {
    const pdf = await loadingTask.promise;
    return { needsPassword: false, pdf, totalPages: pdf.numPages };
  } catch (err) {
    if (err?.name === 'PasswordException') {
      return {
        needsPassword: true,
        incorrect: err.code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD,
      };
    }
    throw err;
  }
}

/**
 * Renders ONE single page from an open PDFDocumentProxy into an HTMLCanvasElement.
 */
export async function renderSinglePdfPage(pdf, pageNum, scale = 2.0) {
  const page = await pdf.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

/**
 * Extracts spatial text lines directly from digital vector PDF pages before resorting to OCR.
 * Preserves sharp original digital documents (e-Aadhaar, Ayushman PDF) without photocopy filters.
 */
export async function extractDigitalPdfText(pdf, maxPages = 2) {
  if (!pdf) return '';
  const total = Math.min(pdf.numPages || 1, maxPages);
  const pageTexts = [];
  for (let p = 1; p <= total; p++) {
    try {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const rows = new Map();
      for (const item of tc?.items || []) {
        const str = (item?.str || '').trim();
        if (!str) continue;
        const yBucket = Math.round((item.transform?.[5] || 0) / 6) * 6;
        if (!rows.has(yBucket)) rows.set(yBucket, []);
        rows.get(yBucket).push({ x: item.transform?.[4] || 0, str });
      }
      const sortedYs = Array.from(rows.keys()).sort((a, b) => b - a);
      const lines = sortedYs.map((y) =>
        rows
          .get(y)
          .sort((a, b) => a.x - b.x)
          .map((c) => c.str)
          .join(' ')
      );
      pageTexts.push(lines.join('\n'));
    } catch {
      // Ignore single page vector text failure
    }
  }
  return pageTexts.join('\n').trim();
}

/**
 * Extracts structured vector lines with top-down coordinates & tab-column splits for ALL pages (or `maxPages`)
 * of a PDF so Word & Excel conversion reuses digital PDF text directly without OCR when present.
 */
export async function extractDigitalPdfStructuredPages(pdf, maxPages = null) {
  if (!pdf) return [];
  const total = maxPages ? Math.min(pdf.numPages || 1, maxPages) : pdf.numPages || 1;
  const pages = [];

  for (let p = 1; p <= total; p++) {
    try {
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 1.0 });
      const tc = await page.getTextContent();
      const rows = new Map();

      for (const item of tc?.items || []) {
        const str = String(item?.str || '').trim();
        if (!str) continue;
        const x = Number(item.transform?.[4] || 0);
        const yBottom = Number(item.transform?.[5] || 0);
        const h = Math.max(8, Math.abs(Number(item.height || item.transform?.[3] || 12)));
        const w = Math.max(4, Number(item.width || str.length * h * 0.45));
        const yTop = Math.max(0, viewport.height - yBottom - h);
        const yBucket = Math.round(yTop / 6) * 6;
        if (!rows.has(yBucket)) rows.set(yBucket, []);
        rows.get(yBucket).push({ x0: x, x1: x + w, y0: yTop, y1: yTop + h, height: h, str });
      }

      const sortedYs = Array.from(rows.keys()).sort((a, b) => a - b);
      const lines = sortedYs.map((yb) => {
        const tokens = rows.get(yb).sort((a, b) => a.x0 - b.x0);
        const colThreshold = Math.max(18, viewport.width * 0.032);
        const cells = [];
        let curCellTokens = [];
        for (let i = 0; i < tokens.length; i++) {
          const tk = tokens[i];
          if (i > 0 && tk.x0 - tokens[i - 1].x1 > colThreshold) {
            cells.push({
              text: curCellTokens.map((t) => t.str).join(' ').trim(),
              x0: curCellTokens[0].x0,
              x1: curCellTokens[curCellTokens.length - 1].x1,
            });
            curCellTokens = [];
          }
          curCellTokens.push(tk);
        }
        if (curCellTokens.length) {
          cells.push({
            text: curCellTokens.map((t) => t.str).join(' ').trim(),
            x0: curCellTokens[0].x0,
            x1: curCellTokens[curCellTokens.length - 1].x1,
          });
        }
        return {
          text: tokens.map((t) => t.str).join(' ').replace(/\s+/g, ' ').trim(),
          x0: tokens[0].x0,
          x1: tokens[tokens.length - 1].x1,
          y0: Math.min(...tokens.map((t) => t.y0)),
          y1: Math.max(...tokens.map((t) => t.y1)),
          height: Math.max(...tokens.map((t) => t.height)),
          pageNum: p,
          cells: cells.length >= 2 ? cells.map((c) => c.text) : null,
          positionedCells: cells,
        };
      });

      const plain = lines.map((l) => l.text).join('\n').trim();
      const nonWsLen = plain.replace(/\s+/g, '').length;
      pages.push({
        pageNum: p,
        width: viewport.width,
        height: viewport.height,
        hasDigitalText: nonWsLen >= 20,
        text: plain,
        lines,
      });
    } catch {
      pages.push({
        pageNum: p,
        width: 595,
        height: 842,
        hasDigitalText: false,
        text: '',
        lines: [],
      });
    }
  }
  return pages;
}

/**
 * Renders pages of a PDF up to an explicit caller limit (default: ALL pages, never silent truncation).
 */
export async function renderPdfToCanvases(file, password = '', scale = 2.5, limitPages = null) {
  const opened = await openPdfDocument(file, password);
  if (opened.needsPassword) {
    return opened;
  }

  const { pdf, totalPages } = opened;
  const count = limitPages ? Math.min(totalPages, limitPages) : totalPages;
  const canvases = [];

  for (let i = 1; i <= count; i++) {
    canvases.push(await renderSinglePdfPage(pdf, i, scale));
  }

  return { needsPassword: false, canvases, totalPages, includedPages: canvases.length };
}

/**
 * Loads an Image File into an HTMLCanvasElement.
 *
 * Prefer createImageBitmap's decode-time resize so large phone photos do not
 * need to be fully decoded into memory before being scaled down. Keep the
 * Image/object-URL path as a compatibility fallback for older browsers.
 */
export async function loadImageFileToCanvas(file, maxDimension = 2600) {
  const limit = Number.isFinite(maxDimension) && maxDimension > 0
    ? Math.floor(maxDimension)
    : 2600;

  const createCanvas = (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to create image canvas');
    return { canvas, ctx };
  };

  // Modern browsers can downsample during decode, reducing peak memory use.
  if (typeof createImageBitmap === 'function') {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const sourceWidth = bitmap.width;
      const sourceHeight = bitmap.height;
      const ratio = Math.min(1, limit / Math.max(sourceWidth, sourceHeight));
      const width = Math.max(1, Math.round(sourceWidth * ratio));
      const height = Math.max(1, Math.round(sourceHeight * ratio));

      // If the initial decode is already small, use it directly. For large
      // images, request a resized bitmap and release the original immediately.
      if (ratio < 1) {
        const resized = await createImageBitmap(file, {
          resizeWidth: width,
          resizeHeight: height,
          resizeQuality: 'high',
        });
        if (resized.width <= limit && resized.height <= limit) {
          bitmap.close();
          bitmap = resized;
        } else {
          resized.close();
        }
      }

      const { canvas, ctx } = createCanvas(
        Math.min(width, bitmap.width),
        Math.min(height, bitmap.height)
      );
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas;
    } catch (error) {
      // Fall through to the broadly supported Image path if bitmap decoding
      // or resize options are unavailable in this browser.
    } finally {
      bitmap?.close?.();
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const cleanup = () => URL.revokeObjectURL(url);
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > limit || height > limit) {
          const ratio = Math.min(limit / width, limit / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const { canvas, ctx } = createCanvas(width, height);
        ctx.drawImage(img, 0, 0, width, height);
        cleanup();
        resolve(canvas);
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    img.onerror = () => {
      cleanup();
      reject(new Error(`Failed to load image: ${file.name}`));
    };
    img.src = url;
  });
}
