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
 * Read pixel dimensions from common image headers without decoding the full
 * image. JPEG EXIF orientation is included for orientation-aware bitmap resize.
 */
async function readImageHeaderDimensions(file) {
  const bytes = new Uint8Array(await file.slice(0, 2 * 1024 * 1024).arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o, le = false) => view.getUint16(o, le);
  const u32 = (o, le = false) => view.getUint32(o, le);
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { width: u32(16), height: u32(20) };
  if (bytes.length >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return { width: u16(6, true), height: u16(8, true) };
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let width = 0, height = 0, orientation = 1, offset = 2;
    while (offset + 4 < bytes.length && bytes[offset] === 0xff) {
      const marker = bytes[offset + 1]; offset += 2;
      if (marker === 0xd9 || marker === 0xda) break;
      const length = u16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      const data = offset + 2;
      if (marker === 0xe1 && length >= 14 && bytes[data] === 0x45 && bytes[data + 1] === 0x78 && bytes[data + 2] === 0x69 && bytes[data + 3] === 0x66) {
        const tiff = data + 6, little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
        if (little || (bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d)) {
          const ifd = tiff + u32(tiff + 4, little);
          if (ifd + 2 <= bytes.length) {
            const count = u16(ifd, little);
            for (let i = 0; i < count; i++) {
              const entry = ifd + 2 + i * 12;
              if (entry + 12 > bytes.length) break;
              if (u16(entry, little) === 0x0112) { orientation = u16(entry + 8, little); break; }
            }
          }
        }
      }
      if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker) && length >= 7) { height = u16(data + 1); width = u16(data + 3); }
      offset += length;
    }
    if (width && height) return orientation >= 5 && orientation <= 8 ? { width: height, height: width } : { width, height };
  }
  return null;
}

/**
 * Loads an image into a canvas. Decode-time resizing is used when header
 * dimensions are available; unsupported formats use the compatibility path.
 */
export async function loadImageFileToCanvas(file, maxDimension = 2600) {
  const limit = Number.isFinite(maxDimension) && maxDimension > 0 ? Math.floor(maxDimension) : 2600;
  const createCanvas = (width, height) => {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to create image canvas');
    return { canvas, ctx };
  };
  if (typeof createImageBitmap === 'function') {
    let bitmap = null;
    try {
      const dimensions = await readImageHeaderDimensions(file);
      if (dimensions?.width > 0 && dimensions?.height > 0) {
        const ratio = Math.min(1, limit / Math.max(dimensions.width, dimensions.height));
        const options = ratio < 1
          ? { resizeWidth: Math.max(1, Math.round(dimensions.width * ratio)), resizeHeight: Math.max(1, Math.round(dimensions.height * ratio)), resizeQuality: 'high', imageOrientation: 'from-image' }
          : { imageOrientation: 'from-image' };
        bitmap = await createImageBitmap(file, options);
        if (bitmap.width <= limit && bitmap.height <= limit) {
          const { canvas, ctx } = createCanvas(bitmap.width, bitmap.height);
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          return canvas;
        }
      }
    } catch { /* use the established Image fallback */ }
    finally { bitmap?.close?.(); }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    const cleanup = () => URL.revokeObjectURL(url);
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > limit || height > limit) {
          const ratio = Math.min(limit / width, limit / height);
          width = Math.max(1, Math.round(width * ratio)); height = Math.max(1, Math.round(height * ratio));
        }
        const { canvas, ctx } = createCanvas(width, height);
        ctx.drawImage(img, 0, 0, width, height); cleanup(); resolve(canvas);
      } catch (error) { cleanup(); reject(error); }
    };
    img.onerror = () => { cleanup(); reject(new Error(`Failed to load image: ${file.name}`)); };
    img.src = url;
  });
}
