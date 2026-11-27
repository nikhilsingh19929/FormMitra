import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';

// Bundled locally via Vite so it satisfies Chrome Extension CSP (zero external CDN calls)
pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Renders pages of a PDF File/ArrayBuffer into HTMLCanvasElements.
 * Supports password-protected e-Aadhaar PDFs.
 */
export async function renderPdfToCanvases(file, password = '', scale = 2.5, maxPages = 10) {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    password: password || undefined,
  });

  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      return { needsPassword: true, incorrect: err.code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD };
    }
    throw err;
  }

  const canvases = [];
  const totalPages = Math.min(pdf.numPages, maxPages);

  for (let i = 1; i <= totalPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    await page.render({ canvasContext: ctx, viewport }).promise;
    canvases.push(canvas);
  }

  return { needsPassword: false, canvases, totalPages: pdf.numPages };
}

/**
 * Loads an Image File into an HTMLCanvasElement.
 */
export function loadImageFileToCanvas(file, maxDimension = 3000) {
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
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };
    img.src = url;
  });
}
