import { PDFDocument, rgb } from 'pdf-lib';

/**
 * Gently boosts contrast & brightness on scanned ID cards so gray backgrounds print clean.
 */
function enhanceCardCanvas(sourceCanvas, enhance) {
  const out = document.createElement('canvas');
  out.width = 1012; // ~300 DPI for 85.6mm card width
  out.height = 638; // ~300 DPI for 54mm card height
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);

  if (enhance) {
    ctx.filter = 'contrast(1.12) brightness(1.06)';
  }
  ctx.drawImage(sourceCanvas, 0, 0, out.width, out.height);
  ctx.filter = 'none';
  return out;
}

function canvasToJpgBytes(canvas, quality = 0.92) {
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      const buf = await blob.arrayBuffer();
      resolve(new Uint8Array(buf));
    }, 'image/jpeg', quality);
  });
}

/**
 * Generates an A4 print-ready PDF placing Front & Back cards at exact standard CR80 PVC size (85.6 x 54 mm).
 */
export async function buildPvcPrintSheet(frontCanvas, backCanvas, enhance = true) {
  const pdfDoc = await PDFDocument.create();
  // A4 size in points: 595.28 x 841.89
  const page = pdfDoc.addPage([595.28, 841.89]);

  // CR80 card size in points (1 mm = 2.83465 pt): 85.6mm x 54mm
  const cardW = 242.65;
  const cardH = 153.07;
  const gap = 24;
  const startX = (595.28 - (cardW * 2 + gap)) / 2;
  const startY = 841.89 - 80 - cardH; // Top margin ~28mm

  const drawCardAt = async (canvas, x) => {
    const clean = enhanceCardCanvas(canvas, enhance);
    const jpgBytes = await canvasToJpgBytes(clean);
    const img = await pdfDoc.embedJpg(jpgBytes);
    page.drawImage(img, { x, y: startY, width: cardW, height: cardH });
    // Subtle hairline cut border
    page.drawRectangle({
      x,
      y: startY,
      width: cardW,
      height: cardH,
      borderColor: rgb(0.75, 0.78, 0.82),
      borderWidth: 0.75,
    });
  };

  if (frontCanvas) {
    await drawCardAt(frontCanvas, startX);
  }
  if (backCanvas) {
    await drawCardAt(backCanvas, frontCanvas ? startX + cardW + gap : startX);
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  return {
    blob,
    url: URL.createObjectURL(blob),
    sizeKB: (blob.size / 1024).toFixed(1),
  };
}
