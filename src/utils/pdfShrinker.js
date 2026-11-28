import { PDFDocument } from 'pdf-lib';
import { openPdfDocument, renderSinglePdfPage, loadImageFileToCanvas } from './pdfRenderer';

function scaleCanvasToJpg(canvas, maxWidth, quality) {
  const ratio = canvas.width > maxWidth ? maxWidth / canvas.width : 1;
  const out = document.createElement('canvas');
  out.width = Math.max(100, Math.round(canvas.width * ratio));
  out.height = Math.max(100, Math.round(canvas.height * ratio));
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, out.width, out.height);

  return new Promise((resolve) => {
    out.toBlob(async (blob) => {
      const buf = await blob.arrayBuffer();
      const previewUrl = out.toDataURL('image/jpeg', Math.min(0.75, quality + 0.15));
      // Immediately free intermediate canvas RAM
      out.width = 0;
      out.height = 0;
      resolve({
        bytes: new Uint8Array(buf),
        width: out.width,
        height: out.height,
        scaledW: Math.max(100, Math.round(canvas.width * ratio)),
        scaledH: Math.max(100, Math.round(canvas.height * ratio)),
        previewUrl,
      });
    }, 'image/jpeg', quality);
  });
}

/**
 * Compresses a single page canvas to fit comfortably inside perPageByteBudget.
 */
async function compressPageForBudget(canvas, perPageByteBudget, isPage1) {
  const tiers = [
    { maxWidth: 1400, quality: 0.78 },
    { maxWidth: 1150, quality: 0.60 },
    { maxWidth: 950, quality: 0.45 },
    { maxWidth: 800, quality: 0.34 },
    { maxWidth: 680, quality: 0.25 },
  ];

  let best = null;
  for (const t of tiers) {
    const res = await scaleCanvasToJpg(canvas, t.maxWidth, t.quality);
    best = res;
    if (res.bytes.length <= perPageByteBudget) {
      break;
    }
  }
  if (!isPage1) {
    best.previewUrl = ''; // don't retain base64 previews for pages 2..N
  }
  return best;
}

/**
 * Streams through ALL pages of mixed PDF/Image files sequentially (one page at a time in RAM).
 * Zero silent page truncation: guarantees includedPages === totalPages or throws.
 */
export async function shrinkFilesToPdf(items, targetKB = 200, options = {}) {
  const { passwords = {}, onProgress, shouldAbort } = options;

  // 1. Inventory total pages across all files first (fast metadata read, zero heavy canvas RAM)
  const sources = [];
  let totalPages = 0;

  for (const item of items) {
    const file = item.file || item;
    const pwd = item.password || passwords[file.name] || '';
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

    if (isPdf) {
      const opened = await openPdfDocument(file, pwd);
      if (opened.needsPassword) {
        return { needsPassword: true, incorrect: opened.incorrect, lockedFile: file };
      }
      sources.push({ type: 'pdf', pdf: opened.pdf, pages: opened.totalPages, file });
      totalPages += opened.totalPages;
    } else {
      sources.push({ type: 'image', file, pages: 1 });
      totalPages += 1;
    }
  }

  if (totalPages === 0) throw new Error('No pages found.');

  // Reserve ~1.5 KB for PDF overhead, divide remaining budget cleanly across all pages
  const totalBudgetBytes = Math.max(20 * 1024, targetKB * 1024 - 1500);
  const perPageBudget = Math.max(4 * 1024, Math.floor(totalBudgetBytes / totalPages));

  const pdfDoc = await PDFDocument.create();
  let page1Preview = '';
  let processed = 0;

  for (const src of sources) {
    if (src.type === 'pdf') {
      for (let p = 1; p <= src.pages; p++) {
        if (shouldAbort?.()) throw new Error('ABORTED');
        const canvas = await renderSinglePdfPage(src.pdf, p, 1.8);
        processed++;
        const compressed = await compressPageForBudget(canvas, perPageBudget, processed === 1);
        // Immediately free source page canvas
        canvas.width = 0;
        canvas.height = 0;

        if (processed === 1) page1Preview = compressed.previewUrl;
        const jpgImg = await pdfDoc.embedJpg(compressed.bytes);
        const pageW = 595.28;
        const pageH = (compressed.scaledH / compressed.scaledW) * pageW;
        const page = pdfDoc.addPage([pageW, pageH]);
        page.drawImage(jpgImg, { x: 0, y: 0, width: pageW, height: pageH });

        onProgress?.(processed, totalPages);
        // Yield briefly to keep UI buttons & Cancel completely responsive
        await new Promise((r) => setTimeout(r, 0));
      }
      await src.pdf.destroy?.();
    } else {
      if (shouldAbort?.()) throw new Error('ABORTED');
      const canvas = await loadImageFileToCanvas(src.file, 2000);
      processed++;
      const compressed = await compressPageForBudget(canvas, perPageBudget, processed === 1);
      canvas.width = 0;
      canvas.height = 0;

      if (processed === 1) page1Preview = compressed.previewUrl;
      const jpgImg = await pdfDoc.embedJpg(compressed.bytes);
      const pageW = 595.28;
      const pageH = (compressed.scaledH / compressed.scaledW) * pageW;
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(jpgImg, { x: 0, y: 0, width: pageW, height: pageH });

      onProgress?.(processed, totalPages);
    }
  }

  if (processed !== totalPages) {
    throw new Error(`Incomplete PDF: processed ${processed} of ${totalPages} pages.`);
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const sizeKB = Number((blob.size / 1024).toFixed(1));

  return {
    needsPassword: false,
    blob,
    url: URL.createObjectURL(blob),
    sizeKB: sizeKB.toFixed(1),
    hitTarget: sizeKB <= targetKB,
    totalPages,
    includedPages: processed,
    previewUrl: page1Preview,
  };
}
