/**
 * Automatic zero-cost label mapper for unfamiliar web forms:
 * 1. Looks up cached label -> canonicalKey mappings per URL in localStorage (< 0.1 ms).
 * 2. If Chrome's built-in on-device Gemini Nano (`LanguageModel`) is available, maps ONLY
 *    the anonymized empty form labels locally (zero server requests, zero customer PII sent)
 *    and caches the result for future customers on that same portal URL.
 */

const CACHE_STORAGE_KEY = 'fm_site_field_maps_v1';

export const ALLOWED_CANONICAL_KEYS = new Set([
  'name',
  'givenName',
  'middleName',
  'surname',
  'dob',
  'gender',
  'fatherName',
  'husbandName',
  'motherName',
  'mobile',
  'email',
  'category',
  'qualification',
  'income',
  'pincode',
  'fullAddress',
  'district',
  'state',
  'panNumber',
  'aadhaarNumber',
  'passportNumber',
  'passportExpiry',
]);

export function normalizePageMapKey(urlOrKey, schemaHash = '') {
  const base = String(urlOrKey || '')
    .trim()
    .toLowerCase()
    .replace(/[?#].*$/, '')
    .slice(0, 160);
  return schemaHash ? `${base}#${schemaHash}` : base;
}

function readCacheStore(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem?.(CACHE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeCacheStore(store, storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(CACHE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function sanitizeFieldMappingResponse(rawObj) {
  const clean = {};
  if (!rawObj || typeof rawObj !== 'object') return clean;
  for (const [k, v] of Object.entries(rawObj)) {
    if (typeof v === 'string' && ALLOWED_CANONICAL_KEYS.has(v)) {
      clean[String(k)] = v;
    }
  }
  return clean;
}

export function getCachedSiteFieldMap(pageKey, storage = globalThis.localStorage, schemaHash = '') {
  const normKey = normalizePageMapKey(pageKey, schemaHash);
  if (!normKey) return {};
  const all = readCacheStore(storage);
  if (all[normKey]) return sanitizeFieldMappingResponse(all[normKey]);
  if (schemaHash) {
    // Do not reuse stale unhashed mappings if schema explicitly shifted; allow legacy only when no hash was saved
    return {};
  }
  return sanitizeFieldMappingResponse(all[normalizePageMapKey(pageKey)] || {});
}

export function saveCachedSiteFieldMap(pageKey, entries, storage = globalThis.localStorage, schemaHash = '') {
  const normKey = normalizePageMapKey(pageKey, schemaHash);
  if (!normKey || !entries || typeof entries !== 'object') return {};
  const all = readCacheStore(storage);
  const merged = {
    ...(all[normKey] || {}),
    ...sanitizeFieldMappingResponse(entries),
  };
  all[normKey] = merged;
  writeCacheStore(all, storage);
  return merged;
}

/**
 * Resolves unknown form labels using cached URL mappings first and Chrome's built-in
 * on-device `LanguageModel` (Gemini Nano) only when `'available'`.
 * Never transmits customer Aadhaar/PAN/Name values.
 */
export async function resolveUnknownFormLabels({
  pageKey,
  schemaHash = '',
  unmatched = [],
  storage = globalThis.localStorage,
  languageModelApi = globalThis.LanguageModel,
}) {
  const existing = getCachedSiteFieldMap(pageKey, storage, schemaHash);
  if (!Array.isArray(unmatched) || unmatched.length === 0) return existing;

  const unresolved = unmatched.filter((u) => u?.label && !existing[u.label]);
  if (unresolved.length === 0) return existing;

  if (!languageModelApi || typeof languageModelApi.availability !== 'function') {
    return existing;
  }

  let session = null;
  try {
    const nanoTextOptions = { expectedOutputs: [{ type: 'text', languages: ['en'] }] };
    const status = await languageModelApi.availability(nanoTextOptions);
    if (status !== 'available' && status !== 'readily') return existing;

    session = await languageModelApi.create({
      ...nanoTextOptions,
      systemPrompt:
        'Map empty government web form field labels to ONE canonical key from: ' +
        Array.from(ALLOWED_CANONICAL_KEYS).join(', ') +
        '. Skip email, mobile, loginId, captcha, otp, password, or unclear labels. Reply ONLY valid JSON object {"<exact label>": "<canonicalKey>"}.',
    });

    const promptList = unresolved.slice(0, 12).map((u) => u.label);
    const rawReply = await session.prompt(`Labels: ${JSON.stringify(promptList)}`);
    const jsonMatch = String(rawReply || '').match(/\{[\s\S]*\}/);
    if (!jsonMatch) return existing;

    const parsed = JSON.parse(jsonMatch[0]);
    const validUpdates = {};
    for (const [label, key] of Object.entries(parsed)) {
      if (promptList.includes(label) && ALLOWED_CANONICAL_KEYS.has(key)) {
        validUpdates[label] = key;
      }
    }
    if (Object.keys(validUpdates).length > 0) {
      return saveCachedSiteFieldMap(pageKey, validUpdates, storage, schemaHash);
    }
    return existing;
  } catch {
    return existing;
  } finally {
    try {
      session?.destroy?.();
    } catch {
      // Ignore cleanup errors
    }
  }
}
