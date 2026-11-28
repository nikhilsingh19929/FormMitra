import { PDFDocument, rgb } from 'pdf-lib';
import { prepareDocument, prepareDocumentAsync } from './docPrep.js';

/**
 * Async CR80 card preparation using the shared neural + heuristic `prepareDocumentAsync` pipeline.
 */
export async function prepareCardForPvcAsync(sourceCanvas, enhance = true, options = {}) {
  if (options.alreadyPrepared || options.corners) {
    return prepareCardForPvc(sourceCanvas, enhance, options);
  }
  const prepRes = await prepareDocumentAsync(sourceCanvas, 'id-card', {
    fixedAspect: 1.585,
    targetWidth: 1012,
  });
  const out = prepareCardForPvc(prepRes.canvas, enhance, { alreadyPrepared: true });
  if (prepRes.wasCropped && prepRes.canvas !== sourceCanvas) {
    prepRes.canvas.width = 0;
    prepRes.canvas.height = 0;
  }
  return out;
}

/**
 * Normalizes a card canvas to CR80 (85.6mm x 54mm -> 1012x638 @ ~300 DPI)
 * via the shared `prepareDocument(sourceCanvas, 'id-card')` pipeline rather than
 * cropping independently or stretching uncropped tall phone photos.
 */
export function prepareCardForPvc(sourceCanvas, enhance = true, options = {}) {
  let working = sourceCanvas;
  let autoCropped = false;

  if (!options.alreadyPrepared) {
    const prepRes = prepareDocument(sourceCanvas, 'id-card', {
      fixedAspect: 1.585,
      targetWidth: 1012,
      corners: options.corners || null,
    });
    working = prepRes.canvas;
    autoCropped = prepRes.wasCropped && working !== sourceCanvas;
  }

  const out = document.createElement('canvas');
  out.width = 1012;
  out.height = 638;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);

  if (enhance) {
    ctx.filter = 'contrast(1.10) brightness(1.05)';
  }
  ctx.drawImage(working, 0, 0, out.width, out.height);
  ctx.filter = 'none';

  if (autoCropped && working !== sourceCanvas) {
    working.width = 0;
    working.height = 0;
  }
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
 * Generates both the printable A4 PDF and a scaled A4 visual sheet preview image
 * placing Front & Back cards at exact standard CR80 PVC size (85.6 x 54 mm).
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

  // Also render visual A4 preview canvas (width 700px) so operator verifies sheet before printing
  const pvW = 700;
  const pvH = Math.round((841.89 / 595.28) * pvW);
  const scale = pvW / 595.28;
  const pv = document.createElement('canvas');
  pv.width = pvW;
  pv.height = pvH;
  const pctx = pv.getContext('2d');
  pctx.fillStyle = '#FFFFFF';
  pctx.fillRect(0, 0, pvW, pvH);

  const drawCardAt = async (canvas, xPt) => {
    // Cards sized 1012x638 from prepareCardForPvc(Async) are already prepared & enhanced once; avoid double-filtering
    const alreadyNormalized = canvas.width === 1012 && canvas.height === 638;
    const clean = alreadyNormalized ? canvas : prepareCardForPvc(canvas, enhance);
    const jpgBytes = await canvasToJpgBytes(clean);
    const img = await pdfDoc.embedJpg(jpgBytes);
    page.drawImage(img, { x: xPt, y: startY, width: cardW, height: cardH });
    page.drawRectangle({
      x: xPt,
      y: startY,
      width: cardW,
      height: cardH,
      borderColor: rgb(0.75, 0.78, 0.82),
      borderWidth: 0.75,
    });

    // Draw mirror on A4 visual preview canvas (Canvas Y is top-down)
    const cx = xPt * scale;
    const cy = 80 * scale;
    const cw = cardW * scale;
    const ch = cardH * scale;
    pctx.drawImage(clean, cx, cy, cw, ch);
    pctx.strokeStyle = '#94A3B8';
    pctx.lineWidth = 1;
    pctx.strokeRect(cx, cy, cw, ch);

    if (clean !== canvas) {
      clean.width = 0;
      clean.height = 0;
    }
  };

  if (frontCanvas) {
    await drawCardAt(frontCanvas, startX);
  }
  if (backCanvas) {
    await drawCardAt(backCanvas, frontCanvas ? startX + cardW + gap : startX);
  }

  const previewUrl = pv.toDataURL('image/jpeg', 0.84);
  pv.width = 0;
  pv.height = 0;

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  return {
    blob,
    url: URL.createObjectURL(blob),
    previewUrl,
    sizeKB: (blob.size / 1024).toFixed(1),
  };
}
