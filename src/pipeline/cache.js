/**
 * Stage S8: Persistent Content-Hash Unified Extraction Cache Helpers (`FM_CACHE_V2`, D13).
 * Uses the existing `FormMitraScanDB` `ocrCache` key scheme so schema v3 remains unchanged.
 */

export function buildUnifiedCacheKey({
  contentHash = '',
  mode = 'auto',
  docKindHint = 'unknown',
  schemaVersion = 2,
} = {}) {
  const hash = String(contentHash || '').trim() || 'nohash';
  return `unified::v${schemaVersion}::${mode}::${docKindHint}::${hash}`;
}

export function createMemoryUnifiedCache() {
  const store = new Map();
  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    set(key, value, ttlMs = 24 * 3_600_000) {
      store.set(key, {
        value,
        expiresAt: ttlMs ? Date.now() + ttlMs : 0,
      });
    },
    delete(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
    size() {
      return store.size;
    },
  };
}
