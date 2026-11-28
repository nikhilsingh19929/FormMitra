import { renderPdfToCanvases, loadImageFileToCanvas } from './pdfRenderer';
import { extractAadhaarFromCanvases } from './aadhaarQr';
import { extractAadhaarViaOcr } from './aadhaarOcr';

/**
 * Heuristic to check whether OCR text looks like an Indian Aadhaar card or Xerox.
 */
function looksLikeAadhaar(ocrData) {
  if (!ocrData) return false;
  const txt = (ocrData.rawOcrText || '').toLowerCase();
  const hasKeywords = /(aadhaar|aadhar|unique identification|government of india|vid\s*:|year of birth|dob\s*:)/i.test(txt);
  const hasUidAndMeta = Boolean(ocrData.aadhaarNumber && (ocrData.dob || ocrData.gender || ocrData.name));
  const hasNameAndAddr = Boolean(ocrData.name && (ocrData.pincode || ocrData.fullAddress));
  return hasKeywords || hasUidAndMeta || hasNameAndAddr;
}

/**
 * Inspects uploaded files (1 or multiple images/PDFs) locally in browser,
 * automatically classifies them (Aadhaar QR/OCR, Passport Photo, Signature, 2-Side ID PVC, or Document PDF),
 * and returns ready-to-render payloads without leaving the home page.
 */
export async function smartDetectAndProcess(files, options = {}) {
  const { password = '', onStage, onProgress } = options;
  const validFiles = Array.from(files || []).filter(Boolean);
  if (!validFiles.length) throw new Error('No file selected');

  onStage?.('loading');
  const loadedEntries = []; // { file, isPdf, canvases }

  for (const file of validFiles) {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      const res = await renderPdfToCanvases(file, password, 2.5, 10);
      if (res.needsPassword) {
        return { needsPassword: true, incorrect: res.incorrect, pendingFiles: validFiles };
      }
      loadedEntries.push({ file, isPdf: true, canvases: res.canvases });
    } else {
      const c = await loadImageFileToCanvas(file, 2400);
      loadedEntries.push({ file, isPdf: false, canvases: [c] });
    }
  }

  const allCanvases = loadedEntries.flatMap((e) => e.canvases);
  if (!allCanvases.length) throw new Error('Could not read file pages');

  // Step 1: Try instant QR detection first (0.2s)
  onStage?.('qr');
  const qrData = await extractAadhaarFromCanvases(allCanvases);
  if (qrData) {
    return {
      detectedType: 'aadhaar',
      reason: qrData.format,
      aadhaarData: qrData,
      canvases: allCanvases,
      files: validFiles,
    };
  }

  // Step 2: Check if multiple pages of a non-QR PDF -> quick Page-1 OCR check for Aadhaar Xerox PDF vs General Marksheet PDF
  const hasAnyPdf = loadedEntries.some((e) => e.isPdf);
  if (hasAnyPdf && allCanvases.length > 1) {
    onStage?.('ocr');
    const page1Ocr = await extractAadhaarViaOcr([allCanvases[0]], onProgress);
    if (looksLikeAadhaar(page1Ocr)) {
      return {
        detectedType: 'aadhaar',
        reason: 'Aadhaar PDF (OCR)',
        aadhaarData: page1Ocr,
        canvases: allCanvases,
        files: validFiles,
      };
    }
    return {
      detectedType: 'pdf',
      reason: `${allCanvases.length}-page Document PDF`,
      canvases: allCanvases,
      files: validFiles,
    };
  }

  // Step 3: Run fast local OCR on 1 or 2 images to distinguish Aadhaar/Xerox vs Portrait Photo/Signature vs Generic ID
  onStage?.('ocr');
  const ocrData = await extractAadhaarViaOcr(allCanvases.slice(0, 2), onProgress);

  if (looksLikeAadhaar(ocrData)) {
    return {
      detectedType: 'aadhaar',
      reason: 'Aadhaar Photo / Xerox (OCR)',
      aadhaarData: ocrData,
      canvases: allCanvases,
      files: validFiles,
    };
  }

  // Step 4: If 2 separate non-Aadhaar images uploaded -> Front + Back ID PVC sheet!
  if (validFiles.length >= 2) {
    return {
      detectedType: 'pvc',
      reason: '2 Card Sides Detected',
      canvases: allCanvases,
      files: validFiles,
    };
  }

  // Step 5: Single PDF without Aadhaar text -> Shrink PDF
  if (hasAnyPdf) {
    return {
      detectedType: 'pdf',
      reason: 'Document PDF',
      canvases: allCanvases,
      files: validFiles,
    };
  }

  // Step 6: Single non-text photo -> Portrait Photo vs Wide Paper Signature
  const c0 = allCanvases[0];
  const isWideSignature = c0.width > c0.height * 1.35;
  return {
    detectedType: 'photo',
    photoSubType: isWideSignature ? 'sign' : 'photo',
    reason: isWideSignature ? 'Signature Photo Detected' : 'Passport Photo Detected',
    canvases: allCanvases,
    files: validFiles,
  };
}
