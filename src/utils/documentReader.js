import { ALLOWED_DOCUMENT_KINDS, classifyDocument, familyForKind } from './classifyDocument.js';
import { getApiEndpoint } from '../config/domains.js';

const FIELDS = ['name', 'givenName', 'middleName', 'surname', 'fatherName', 'motherName', 'dob', 'gender', 'pincode', 'fullAddress', 'district', 'state', 'panNumber', 'passportNumber', 'passportExpiry', 'aadhaarNumber', 'careOf', 'nationality', 'mobile', 'email', 'category', 'qualification', 'income', 'seatNumber', 'boardName', 'passingYear', 'percentage', 'registrationNumber'];
const USABLE_IDENTITY_FIELDS = ['name', 'givenName', 'fatherName', 'motherName', 'dob', 'aadhaarNumber', 'panNumber', 'passportNumber', 'passportExpiry', 'pincode', 'fullAddress', 'careOf', 'mobile', 'email', 'seatNumber', 'registrationNumber', 'boardName'];
const clean = value => typeof value === 'string' ? value.trim().slice(0, 1500) : '';

export function hasUsableReading(data) {
  if (!data || typeof data !== 'object') return false;
  return USABLE_IDENTITY_FIELDS.some(key => Boolean(clean(data[key])));
}

export function normalizeDate(value) {
  const text = clean(value);
  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let yyyy, mm, dd;
  if (match) [, yyyy, mm, dd] = match;
  else { match = text.match(/^(\d{2})[\/.-](\d{2})[\/.-](\d{4})$/); if (!match) return ''; [, dd, mm, yyyy] = match; }
  const date = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
  if (date.getUTCFullYear() !== Number(yyyy) || date.getUTCMonth() + 1 !== Number(mm) || date.getUTCDate() !== Number(dd)) return '';
  if (Number(yyyy) < 1850 || Number(yyyy) > 2200) return '';
  return `${dd}-${mm}-${yyyy}`;
}

export function normalizeVisionReading(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Reader returned an invalid document.');
  const data = Object.fromEntries(FIELDS.map(key => [key, clean(raw[key])]));
  if (!data.seatNumber && raw.rollNumber) data.seatNumber = clean(raw.rollNumber);
  if (!data.boardName && raw.boardUniversity) data.boardName = clean(raw.boardUniversity);
  if (!data.passingYear && raw.yearOfPassing) data.passingYear = clean(raw.yearOfPassing);
  data.docType = ['aadhaar', 'pan', 'passport', 'birth_certificate', 'passing_certificate', 'marksheet', 'certificate'].includes(raw.docType) ? raw.docType : 'unknown';
  data.confidence = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
    ? Math.max(0, Math.min(1, raw.confidence))
    : null;
  data.dob = normalizeDate(data.dob);
  data.passportExpiry = normalizeDate(data.passportExpiry);
  data.panNumber = /^[A-Z]{5}\d{4}[A-Z]$/.test(data.panNumber.toUpperCase()) ? data.panNumber.toUpperCase() : '';
  data.passportNumber = /^[A-Z]\d{7}$/i.test(data.passportNumber) ? data.passportNumber.toUpperCase() : '';
  data.pincode = /^[1-8]\d{5}$/.test(data.pincode) ? data.pincode : '';
  data.aadhaarNumber = /^\d{12}$/.test(data.aadhaarNumber.replace(/\s/g, '')) ? data.aadhaarNumber.replace(/\s/g, '') : '';
  data.aadhaarLast4 = data.aadhaarNumber.slice(-4);
  if (data.docType !== 'passport' && (data.aadhaarNumber || (data.fullAddress && data.pincode))) {
    data.docType = 'aadhaar';
  }
  data.gender = ({ m: 'Male', male: 'Male', f: 'Female', female: 'Female', transgender: 'Transgender' })[data.gender.toLowerCase()] || '';
  // C/O alone never establishes father/husband. Keep these as separate facts.
  data.careOfRaw = data.careOf ? ({ father: 'S/O', husband: 'W/O' }[raw.relationship] || 'C/O') : '';
  data.sourceType = 'vision';
  data.format = 'Smart document reading';
  data.rawOcrText = '';
  data.uncertainFields = Array.isArray(raw.uncertainFields) ? raw.uncertainFields.filter(key => FIELDS.includes(key)) : [];
  data.readerIssues = Array.isArray(raw.issues) ? raw.issues.filter(x => typeof x === 'string' && x.trim()).slice(0, 3) : [];
  const explicitConflict = raw.identityConflict === true;
  const derivedConflict = data.docType === 'unknown' && hasUsableReading(data) && data.readerIssues.length > 0;
  data.identityConflict = explicitConflict || derivedConflict;
  data.conflictReasons = data.identityConflict
    ? (data.readerIssues.length ? [...data.readerIssues] : ['Conflicting details detected in document'])
    : [];
  data.fieldStatus = Object.fromEntries(FIELDS.map(key => [key, data[key] ? 'check' : 'missing']));
  return data;
}

export function confirmDisplayedFields(data) {
  if (!data || data.identityConflict) return data;
  const fieldStatus = { ...data.fieldStatus };
  for (const key of FIELDS) fieldStatus[key] = clean(data[key]) ? 'verified' : 'missing';
  return { ...data, fieldStatus };
}

function checkAbort(signal) {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

export function createExtractionCoordinator() {
  let jobId = 0;
  let controller = null;
  return {
    start() {
      controller?.abort();
      controller = new AbortController();
      const myJobId = ++jobId;
      const signal = controller.signal;
      return {
        jobId: myJobId,
        signal,
        isCurrent: () => jobId === myJobId && !signal.aborted,
        run: async (task, { onSuccess, onError } = {}) => {
          try {
            const result = await task(signal, () => jobId === myJobId && !signal.aborted);
            if (jobId === myJobId && !signal.aborted) {
              onSuccess?.(result);
              return result;
            }
            return null;
          } catch (err) {
            if (err?.name === 'AbortError' || err?.message === 'ABORTED' || jobId !== myJobId || signal.aborted) {
              return null;
            }
            onError?.(err);
            throw err;
          }
        },
      };
    },
    cancel() {
      controller?.abort();
      controller = null;
      jobId += 1;
    },
    get currentJobId() {
      return jobId;
    },
  };
}

export async function readDocument(canvases, { readQr, readLocal, readVision, aiEnabled = false, signal, onStage }) {
  checkAbort(signal);
  onStage?.('qr');
  const qr = await readQr(canvases);
  checkAbort(signal);
  if (qr) return qr;
  let readerNotice = '';
  if (aiEnabled) {
    try {
      onStage?.('vision');
      const result = await readVision(canvases);
      checkAbort(signal);
      return result;
    } catch (error) {
      checkAbort(signal);
      if (error.name === 'AbortError') throw error;
      readerNotice = error.message || 'AI reader unavailable';
    }
  }
  onStage?.('local');
  const result = await readLocal(canvases);
  checkAbort(signal);
  return readerNotice ? { ...result, readerNotice } : result;
}

function encodeCanvasesToDataUrls(canvases, maxDim = 2200, quality = 0.9) {
  if (canvases.length > 4) throw new Error('AI supports up to four document pages together.');
  return canvases.map(canvas => {
    const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
    if (scale === 1) return canvas.toDataURL('image/jpeg', quality);
    const resized = document.createElement('canvas');
    resized.width = Math.round(canvas.width * scale); resized.height = Math.round(canvas.height * scale);
    resized.getContext('2d').drawImage(canvas, 0, 0, resized.width, resized.height);
    const image = resized.toDataURL('image/jpeg', quality);
    resized.width = resized.height = 0;
    return image;
  });
}

function resolveReaderToken(token) {
  if (token !== undefined) return token;
  try { return sessionStorage.getItem('fm_reader_token') || ''; } catch { return ''; }
}

export function getAnonymousAiCredentials({ createIfMissing = false } = {}) {
  try {
    let trialId = localStorage.getItem('fm_anonymous_trial_id') || '';
    if (!trialId && createIfMissing) {
      trialId = typeof crypto?.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random() * 16 | 0;
          return (c === 'x' ? r : (r & 3 | 8)).toString(16);
        });
      localStorage.setItem('fm_anonymous_trial_id', trialId);
    }
    return { trialId, accessKey: localStorage.getItem('fm_pro_access_key') || '' };
  } catch {
    return { trialId: '', accessKey: '' };
  }
}

export function saveProAccessKey(key) {
  try {
    const clean = String(key || '').trim();
    if (clean) localStorage.setItem('fm_pro_access_key', clean);
    else localStorage.removeItem('fm_pro_access_key');
  } catch {
    // Ignore storage unavailable errors
  }
}

export function getSavedProAccessKey() {
  try { return localStorage.getItem('fm_pro_access_key') || ''; } catch { return ''; }
}

export function notifyProAccessRequired(message = '') {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent('formmitra:pro-required', { detail: { message } }));
}

export function isAiServiceError(errOrMsg) {
  if (!errOrMsg) return false;
  if (typeof errOrMsg === 'object') {
    if (errOrMsg.accessRequired === true) return true;
    if ([0, 402, 429, 500, 502, 503, 504].includes(errOrMsg.status)) return true;
  }
  const msg = typeof errOrMsg === 'string' ? errOrMsg : String(errOrMsg?.message || '');
  return /\b(402|429|502|503|504)\b|ai reader|ai server|no internet|unavailable|timed out|too many requests|free ai trial|pro access key|demo|quota|rate.?limit|document reader busy|automatic reading/i.test(msg);
}

export async function verifyProKeyOnServer(accessKey, endpoint) {
  const clean = String(accessKey || '').trim();
  if (!clean) return { ok: false, error: 'Enter your Pro access key.' };
  const target = endpoint || getApiEndpoint('/api/read-document');
  const resp = await fetch(target, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'verify_key', accessKey: clean }),
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok || !body?.ok) {
    return { ok: false, error: body?.error || 'Invalid or expired Pro access key.' };
  }
  saveProAccessKey(clean);
  return body;
}

async function postAiRead(endpoint, images, mode, headers, signal, { translateToEnglish = false } = {}) {
  const credentials = getAnonymousAiCredentials({ createIfMissing: true });
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      images,
      ...(mode ? { mode } : {}),
      ...(translateToEnglish ? { translateToEnglish: true } : {}),
      trialId: credentials.trialId,
      accessKey: credentials.accessKey,
    }),
    signal,
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 402 && body.accessRequired) {
    notifyProAccessRequired(body.error || 'Free AI trial scans finished. Enter a Pro access key to continue.');
  }
  return { response, body };
}

const inFlightVision = new Map();
const inFlightUnified = new Map();

export async function readVisionDocument(canvases, { endpoint, signal, cache, cacheKey, token, maxDim = 1280, quality = 0.82, timeoutMs = 38_000, forceFresh = false, retryTransient = false } = {}) {
  if (!forceFresh && cacheKey && cache?.has(cacheKey)) return cache.get(cacheKey);
  if (!forceFresh && cacheKey && inFlightVision.has(cacheKey)) {
    return inFlightVision.get(cacheKey);
  }
  const run = async () => {
    const images = encodeCanvasesToDataUrls(canvases, maxDim, quality);
    const resolvedToken = resolveReaderToken(token);
    const totalAttempts = retryTransient ? 2 : 1;
    let lastErr = null;
    for (let attempt = 0; attempt < totalAttempts; attempt++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        const { response, body } = await postAiRead(endpoint, images, null, { 'Content-Type': 'application/json', ...(resolvedToken ? { Authorization: `Bearer ${resolvedToken}` } : {}) }, AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)].filter(Boolean)));
        if (!response.ok) {
          const err = new Error(body.error || 'AI reader unavailable. Start npm run dev:ai.');
          err.status = response.status;
          if ([500, 502, 503, 504].includes(response.status) && attempt + 1 < totalAttempts) {
            lastErr = err;
            await new Promise((r) => setTimeout(r, 700));
            continue;
          }
          throw err;
        }
        const result = normalizeVisionReading(body);
        if (!hasUsableReading(result) && !result.identityConflict) throw new Error('Reader returned no usable fields.');
        if (cache && cacheKey) cache.set(cacheKey, result);
        return result;
      } catch (err) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        lastErr = err;
        if (err?.status && ![500, 502, 503, 504].includes(err.status)) throw err;
        if (attempt + 1 < totalAttempts) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
      }
    }
    throw lastErr || new Error('AI reader unavailable.');
  };
  const promise = run().finally(() => {
    if (cacheKey && inFlightVision.get(cacheKey) === promise) inFlightVision.delete(cacheKey);
  });
  if (!forceFresh && cacheKey) inFlightVision.set(cacheKey, promise);
  return promise;
}

export function normalizeUnifiedKind(rawKind) {
  const k = typeof rawKind === 'string' ? rawKind.trim().toLowerCase() : 'unknown';
  return ALLOWED_DOCUMENT_KINDS.includes(k) ? k : 'unknown';
}

export function normalizeUnifiedVisionReading(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Reader returned an invalid document.');
  const kind = normalizeUnifiedKind(raw.kind);
  const family = kind !== 'unknown' ? familyForKind(kind) : 'unknown';

  let document = null;
  const rawDoc = raw.document && typeof raw.document === 'object' && !Array.isArray(raw.document)
    ? raw.document
    : (raw.docType || (!raw.note && !Array.isArray(raw.rows) && !Array.isArray(raw.paragraphs)) ? raw : null);
  if (rawDoc) {
    const normalized = normalizeVisionReading(rawDoc);
    if (hasUsableReading(normalized) || normalized.identityConflict) {
      document = normalized;
    }
  }

  let note = null;
  const rawNote = raw.note && typeof raw.note === 'object' && !Array.isArray(raw.note)
    ? raw.note
    : (Array.isArray(raw.rows) || Array.isArray(raw.paragraphs) ? raw : null);
  if (rawNote) {
    const hasRows = Array.isArray(rawNote.rows) && rawNote.rows.length > 0;
    const hasText = Array.isArray(rawNote.paragraphs) && rawNote.paragraphs.some(x => String(x?.text ?? x ?? '').trim().length > 0);
    if (hasRows || hasText) {
      note = {
        ...rawNote,
        kind: rawNote.kind === 'letter' || kind === 'letter' ? 'letter' : 'table',
        rows: Array.isArray(rawNote.rows) ? rawNote.rows : [],
        paragraphs: Array.isArray(rawNote.paragraphs) ? rawNote.paragraphs : [],
      };
    }
  }

  if (!document && !note) throw new Error('Reader returned no usable fields.');
  const resolvedFamily = family !== 'unknown' ? family : document ? 'id' : 'note_excel';
  return {
    kind,
    family: resolvedFamily,
    provider: typeof raw.provider === 'string' ? raw.provider : '',
    document,
    note,
  };
}

export async function readUnifiedVisionDocument(canvases, { endpoint, signal, cache, cacheKey, token, maxDim = 1500, quality = 0.84, timeoutMs = 45_000, forceFresh = false, retryTransient = false, translateToEnglish = true } = {}) {
  if (!forceFresh && cacheKey && cache?.has(cacheKey)) return cache.get(cacheKey);
  if (!forceFresh && cacheKey && inFlightUnified.has(cacheKey)) {
    return inFlightUnified.get(cacheKey);
  }
  const run = async () => {
    const images = encodeCanvasesToDataUrls(canvases, maxDim, quality);
    const resolvedToken = resolveReaderToken(token);
    const totalAttempts = retryTransient ? 2 : 1;
    let lastErr = null;
    for (let attempt = 0; attempt < totalAttempts; attempt++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        const { response, body } = await postAiRead(endpoint, images, 'auto', { 'Content-Type': 'application/json', ...(resolvedToken ? { Authorization: `Bearer ${resolvedToken}` } : {}) }, AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)].filter(Boolean)), { translateToEnglish });
        if (!response.ok) {
          const err = new Error(body.error || 'AI reader unavailable. Start npm run dev:ai.');
          err.status = response.status;
          if ([500, 502, 503, 504].includes(response.status) && attempt + 1 < totalAttempts) {
            lastErr = err;
            await new Promise((r) => setTimeout(r, 700));
            continue;
          }
          throw err;
        }
        const result = normalizeUnifiedVisionReading(body);
        if (cache && cacheKey) cache.set(cacheKey, result);
        return result;
      } catch (err) {
        if (err?.name === 'AbortError' && signal?.aborted) throw err;
        lastErr = err;
        if (err?.status && ![500, 502, 503, 504].includes(err.status)) throw err;
        if (attempt + 1 < totalAttempts) {
          await new Promise((r) => setTimeout(r, 700));
          continue;
        }
      }
    }
    throw lastErr || new Error('AI reader unavailable.');
  };
  const promise = run().finally(() => {
    if (cacheKey && inFlightUnified.get(cacheKey) === promise) inFlightUnified.delete(cacheKey);
  });
  if (!forceFresh && cacheKey) inFlightUnified.set(cacheKey, promise);
  return promise;
}

export async function routeWithConfidenceGate({
  classifyInput = {},
  classificationCache = null,
  cacheKey = null,
  forceFresh = false,
  aiEnabled = false,
  canvases = [],
  readUnified = null,
  readIdVision = null,
  signal = null,
  onClassified = null,
} = {}) {
  checkAbort(signal);
  let classification = !forceFresh && classificationCache && cacheKey ? classificationCache.get(cacheKey) : null;
  if (!classification) {
    classification = classifyDocument(classifyInput);
    if (classificationCache && cacheKey) classificationCache.set(cacheKey, classification);
  }
  checkAbort(signal);
  onClassified?.(classification);

  if (!classification.needsAi || !aiEnabled || (!readUnified && !readIdVision) || !canvases?.length) {
    return { classification, unified: null, usedAi: false, readerNotice: '' };
  }

  // Keep IDs off Gemini / high-tier Note providers when a fast ID reader is provided.
  if (classification.family === 'id' && readIdVision) {
    try {
      const doc = await readIdVision(canvases);
      checkAbort(signal);
      const docKind = ['aadhaar', 'pan', 'passport'].includes(doc?.docType) ? doc.docType : (classification.kind || 'other_id');
      classification = {
        ...classification,
        kind: docKind,
        family: 'id',
        needsAi: false,
        evidence: Array.from(new Set([...(classification.evidence || []), 'ai_id_fast'])),
      };
      if (classificationCache && cacheKey) classificationCache.set(cacheKey, classification);
      onClassified?.(classification);
      return {
        classification,
        unified: { kind: docKind, family: 'id', provider: doc?.provider || '', document: doc, note: null },
        usedAi: true,
        readerNotice: '',
      };
    } catch (error) {
      checkAbort(signal);
      if (error?.name === 'AbortError') throw error;
      return {
        classification,
        unified: null,
        usedAi: false,
        readerNotice: error?.message || 'AI reader unavailable',
      };
    }
  }

  if (!readUnified) {
    return { classification, unified: null, usedAi: false, readerNotice: '' };
  }

  try {
    const unified = await readUnified(canvases);
    checkAbort(signal);
    const validatedKind = normalizeUnifiedKind(unified?.kind);
    const resolvedFamily = validatedKind !== 'unknown'
      ? familyForKind(validatedKind)
      : (unified?.family === 'id' || unified?.family === 'note_excel' ? unified.family : 'unknown');
    if (validatedKind !== 'unknown') {
      classification = {
        ...classification,
        kind: validatedKind,
        family: resolvedFamily,
        needsAi: false,
        evidence: Array.from(new Set([...(classification.evidence || []), 'ai_unified'])),
      };
      if (classificationCache && cacheKey) classificationCache.set(cacheKey, classification);
      onClassified?.(classification);
    }
    return {
      classification,
      unified: { ...unified, kind: validatedKind, family: resolvedFamily },
      usedAi: true,
      readerNotice: '',
    };
  } catch (error) {
    checkAbort(signal);
    if (error?.name === 'AbortError') throw error;
    return {
      classification,
      unified: null,
      usedAi: false,
      readerNotice: error?.message || 'AI reader unavailable',
    };
  }
}
