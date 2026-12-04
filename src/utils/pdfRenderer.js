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
 */
export function loadImageFileToCanvas(file, maxDimension = 2600) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        const ratio = Math.min(maxDimension / width, maxDimension / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      resolve(canvas);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Failed to load image: ${file.name}`));
    };
    img.src = url;
  });
}
