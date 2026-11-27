import { PDFDocument } from 'pdf-lib';

function renderScaledJpgBytes(canvas, maxWidth, quality) {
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
      resolve({
        bytes: new Uint8Array(buf),
        width: out.width,
        height: out.height,
        previewUrl: out.toDataURL('image/jpeg', quality),
      });
    }, 'image/jpeg', quality);
  });
}

/**
 * Compresses an array of page canvases into a single PDF aiming to stay under targetKB.
 * Returns both the final PDF blob AND a Page 1 readability preview data URL.
 */
export async function shrinkCanvasesToPdf(canvases, targetKB = 200) {
  if (!canvases || canvases.length === 0) {
    throw new Error('No pages provided');
  }

  const attempts = [
    { maxWidth: 1400, quality: 0.78 },
    { maxWidth: 1200, quality: 0.62 },
    { maxWidth: 1000, quality: 0.48 },
    { maxWidth: 850, quality: 0.36 },
    { maxWidth: 700, quality: 0.28 },
  ];

  let bestResult = null;

  for (const cfg of attempts) {
    const pdfDoc = await PDFDocument.create();
    let page1Preview = '';

    for (let i = 0; i < canvases.length; i++) {
      const rendered = await renderScaledJpgBytes(canvases[i], cfg.maxWidth, cfg.quality);
      if (i === 0) page1Preview = rendered.previewUrl;

      const jpgImg = await pdfDoc.embedJpg(rendered.bytes);
      // Scale onto standard A4 width (595pt) preserving aspect ratio
      const pageW = 595.28;
      const pageH = (rendered.height / rendered.width) * pageW;
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(jpgImg, { x: 0, y: 0, width: pageW, height: pageH });
    }

    const pdfBytes = await pdfDoc.save();
    const sizeKB = pdfBytes.length / 1024;
    bestResult = {
      blob: new Blob([pdfBytes], { type: 'application/pdf' }),
      sizeKB: sizeKB.toFixed(1),
      hitTarget: sizeKB <= targetKB,
      pageCount: canvases.length,
      previewUrl: page1Preview,
    };

    if (sizeKB <= targetKB) {
      break;
    }
  }

  bestResult.url = URL.createObjectURL(bestResult.blob);
  return bestResult;
}
