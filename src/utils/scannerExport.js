import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { getWarmOcrWorker } from './aadhaarOcr.js';

/**
 * Upscales a warped document canvas by ~1.5-2x (targeting ~300 DPI for compressed WhatsApp JPEGs)
 * before running Tesseract OCR.
 */
export function upscaleCanvasForOcr(sourceCanvas, options = {}) {
  const sw = sourceCanvas?.width || 0;
  const sh = sourceCanvas?.height || 0;
  if (!sourceCanvas || !sw || !sh) return { canvas: sourceCanvas, scale: 1 };

  const targetLongSide = options.targetLongSide || 2400;
  const maxLongSide = options.maxLongSide || 3200;
  const currentLong = Math.max(sw, sh);

  let scale = 1;
  if (currentLong < targetLongSide) {
    scale = Math.min(2.0, Math.max(1.5, targetLongSide / currentLong));
  } else if (currentLong < maxLongSide && options.forceUpscale) {
    scale = Math.min(1.5, maxLongSide / currentLong);
  }

  if (scale <= 1.02) {
    return { canvas: sourceCanvas, scale: 1 };
  }

  const out = document.createElement('canvas');
  out.width = Math.min(maxLongSide, Math.round(sw * scale));
  out.height = Math.min(maxLongSide, Math.round(sh * scale));
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, out.width, out.height);
  return { canvas: out, scale: out.width / sw };
}

/**
 * Runs local Tesseract OCR on a canvas (upscaled ~1.5-2x for compressed WhatsApp photos)
 * and maps recognized word bounding boxes back to the original canvas pixel coordinates.
 */
export async function recognizeCanvasWithWordBoxes(sourceCanvas, options = {}) {
  const { ocrLang = 'eng', upscale = true, onProgress = null } = options;
  const worker = await getWarmOcrWorker(ocrLang, onProgress);
  const { canvas: ocrCanvas, scale } = upscale ? upscaleCanvasForOcr(sourceCanvas) : { canvas: sourceCanvas, scale: 1 };

  try {
    const { data } = await worker.recognize(ocrCanvas, {}, { text: true, blocks: true });
    const words = [];
    for (const blk of data?.blocks || []) {
      for (const para of blk.paragraphs || []) {
        for (const ln of para.lines || []) {
          for (const w of ln.words || []) {
            const text = (w?.text || '').trim();
            if (!text || !w?.bbox) continue;
            words.push({
              text,
              confidence: typeof w.confidence === 'number' ? w.confidence : 0,
              bbox: {
                x0: w.bbox.x0 / scale,
                y0: w.bbox.y0 / scale,
                x1: w.bbox.x1 / scale,
                y1: w.bbox.y1 / scale,
              },
            });
          }
        }
      }
    }
    return {
      text: (data?.text || '').trim(),
      words,
      imgWidth: sourceCanvas.width,
      imgHeight: sourceCanvas.height,
    };
  } finally {
    if (ocrCanvas !== sourceCanvas) {
      ocrCanvas.width = 0;
      ocrCanvas.height = 0;
    }
  }
}

export function exportCanvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (!canvas) {
      reject(new Error('No canvas to export'));
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode PNG'));
    }, 'image/png');
  });
}

function canvasToJpegBytes(canvas, quality = 0.90) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('Failed to encode page JPEG'));
        return;
      }
      const buf = await blob.arrayBuffer();
      resolve(new Uint8Array(buf));
    }, 'image/jpeg', quality);
  });
}

/**
 * Sanitizes OCR text to WinAnsi-safe characters when using Helvetica StandardFont in pdf-lib.
 */
function toPdfSafeWord(str) {
  return String(str || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Exports an array of scanned page canvases to a single multi-page PDF via pdf-lib.
 * When `searchable` is true, runs upscaled local Tesseract OCR and overlays an invisible text layer.
 */
export async function exportPagesToPdf(pages, options = {}) {
  const {
    searchable = false,
    ocrLang = 'eng',
    title = 'FormMitra Scan',
    jpegQuality = 0.90,
    onProgress = null,
    shouldAbort = null,
  } = options;

  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('No pages to export');
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title);
  pdfDoc.setCreator('FormMitra Local Document Scanner');
  const font = searchable ? await pdfDoc.embedFont(StandardFonts.Helvetica) : null;
  const pageTexts = [];

  for (let i = 0; i < pages.length; i++) {
    if (shouldAbort?.()) throw new Error('ABORTED');
    const pageEntry = pages[i];
    const canvas = pageEntry?.canvas || pageEntry;
    if (!canvas?.width || !canvas?.height) continue;

    onProgress?.({
      pageIndex: i,
      totalPages: pages.length,
      stage: searchable ? `OCR & building page ${i + 1}/${pages.length}…` : `Adding page ${i + 1}/${pages.length}…`,
    });

    const jpgBytes = await canvasToJpegBytes(canvas, jpegQuality);
    const jpgImg = await pdfDoc.embedJpg(jpgBytes);
    const pageW = 595.28; // A4 width in PDF points
    const pageH = (canvas.height / canvas.width) * pageW;
    const pdfPage = pdfDoc.addPage([pageW, pageH]);
    pdfPage.drawImage(jpgImg, { x: 0, y: 0, width: pageW, height: pageH });

    if (searchable && font) {
      const ocr = pageEntry.ocrResult?.words?.length
        ? pageEntry.ocrResult
        : await recognizeCanvasWithWordBoxes(canvas, { ocrLang, upscale: true });
      if (ocr.text) pageTexts.push(ocr.text);

      const scaleX = pageW / Math.max(1, ocr.imgWidth || canvas.width);
      const scaleY = pageH / Math.max(1, ocr.imgHeight || canvas.height);

      for (const word of ocr.words || []) {
        const safeText = toPdfSafeWord(word.text);
        if (!safeText || !word.bbox) continue;
        const boxH = Math.max(4, (word.bbox.y1 - word.bbox.y0) * scaleY);
        const fontSize = Math.max(4, Math.min(48, boxH * 0.85));
        const pdfX = Math.max(0, word.bbox.x0 * scaleX);
        const pdfY = Math.max(0, pageH - word.bbox.y1 * scaleY);
        try {
          pdfPage.drawText(safeText, {
            x: pdfX,
            y: pdfY,
            size: fontSize,
            font,
            color: rgb(0, 0, 0),
            opacity: 0,
          });
        } catch {
          // Skip unencodable glyphs cleanly without failing the whole PDF export
        }
      }
    }
  }

  const bytes = await pdfDoc.save();
  const blob = new Blob([bytes], { type: 'application/pdf' });
  return {
    bytes,
    blob,
    pageCount: pdfDoc.getPageCount(),
    searchable,
    ocrText: pageTexts.join('\n\n'),
  };
}
