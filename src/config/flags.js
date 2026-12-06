/**
 * Feature flag registry (all default OFF so existing flag-off behaviour is untouched).
 * Browser builds read VITE_<NAME> (via Vite env replacement or explicit overrides);
 * server/Node code uses isServerFlagOn(name, env).
 */

export const FLAG_DEFS = Object.freeze({
  FM_CLASSIFIER_V2: {
    key: 'FM_CLASSIFIER_V2',
    default: true,
    description: 'Per-page taxonomy & local document-type classification v2',
  },
  FM_AI_ROUTER_V2: {
    key: 'FM_AI_ROUTER_V2',
    default: false,
    description: 'Capability-based multi-provider AI router v2 with bounded fallback & D1/D6/D7/D10/D15 prompt fixes',
  },
  FM_SCHEMA_V2: {
    key: 'FM_SCHEMA_V2',
    default: false,
    description: 'Hierarchical v2 extraction schemas with lossless legacy adapter',
  },
  FM_VALIDATOR_V2: {
    key: 'FM_VALIDATOR_V2',
    default: true,
    description: 'Deterministic cross-check validator (Verified / Warning / Incomplete / Uncertain)',
  },
  FM_PREPROCESS_V2: {
    key: 'FM_PREPROCESS_V2',
    default: true,
    description: 'Non-destructive preprocessing & cheap orientation for non-ID pages (D2)',
  },
  FM_PERF_V2: {
    key: 'FM_PERF_V2',
    default: true,
    description: 'Skip redundant pre-OCR on handwriting/AI route (D3), distribute PDF AI pages (D4), bound client retries (D5)',
  },
  FM_CACHE_V2: {
    key: 'FM_CACHE_V2',
    default: true,
    description: 'Persistent content-hash IndexedDB cache for unified auto-routed reads (D13)',
  },
  FM_OUTPUT_RECO: {
    key: 'FM_OUTPUT_RECO',
    default: true,
    description: 'Recommend best output format (Excel / Word / PDF) with manual override + validation summary',
  },
  FM_SHADOW: {
    key: 'FM_SHADOW',
    default: false,
    description: 'Run classifyV2 & validator v2 in shadow mode, storing non-PII comparison telemetry only',
  },
});

export const FLAG_NAMES = Object.freeze(Object.keys(FLAG_DEFS));

function parseBoolEnv(val) {
  if (typeof val === 'boolean') return val;
  if (val == null) return null;
  const s = String(val).trim().toLowerCase();
  if (s === '1' || s === 'true' || s === 'yes' || s === 'on') return true;
  if (s === '0' || s === 'false' || s === 'no' || s === 'off' || s === '') return false;
  return null;
}

// Explicit static accesses allow Vite to inline VITE_* at build time if configured,
// while runtime env / overrides still work cleanly in Node unit tests.
function readViteEnv(name) {
  const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : null;
  if (!env) return undefined;
  switch (name) {
    case 'FM_CLASSIFIER_V2': return env.VITE_FM_CLASSIFIER_V2;
    case 'FM_AI_ROUTER_V2': return env.VITE_FM_AI_ROUTER_V2;
    case 'FM_SCHEMA_V2': return env.VITE_FM_SCHEMA_V2;
    case 'FM_VALIDATOR_V2': return env.VITE_FM_VALIDATOR_V2;
    case 'FM_PREPROCESS_V2': return env.VITE_FM_PREPROCESS_V2;
    case 'FM_PERF_V2': return env.VITE_FM_PERF_V2;
    case 'FM_CACHE_V2': return env.VITE_FM_CACHE_V2;
    case 'FM_OUTPUT_RECO': return env.VITE_FM_OUTPUT_RECO;
    case 'FM_SHADOW': return env.VITE_FM_SHADOW;
    default: return env[`VITE_${name}`];
  }
}

export function isFlagOn(name, overrides = null) {
  if (!name || !(name in FLAG_DEFS)) return false;
  if (overrides && typeof overrides === 'object' && name in overrides) {
    const parsed = parseBoolEnv(overrides[name]);
    if (parsed !== null) return parsed;
  }
  const viteParsed = parseBoolEnv(readViteEnv(name));
  if (viteParsed !== null) return viteParsed;

  const procEnv = typeof globalThis !== 'undefined' && globalThis.process?.env ? globalThis.process.env : null;
  if (procEnv) {
    const pVite = parseBoolEnv(procEnv[`VITE_${name}`]);
    if (pVite !== null) return pVite;
    const pDirect = parseBoolEnv(procEnv[name]);
    if (pDirect !== null) return pDirect;
  }
  return Boolean(FLAG_DEFS[name]?.default);
}

export function isServerFlagOn(name, env = null, overrides = null) {
  if (!name || !(name in FLAG_DEFS)) return false;
  if (overrides && typeof overrides === 'object' && name in overrides) {
    const parsed = parseBoolEnv(overrides[name]);
    if (parsed !== null) return parsed;
  }
  const srcEnv = env || (typeof globalThis !== 'undefined' && globalThis.process?.env ? globalThis.process.env : null);
  if (srcEnv) {
    const parsed = parseBoolEnv(srcEnv[name]);
    if (parsed !== null) return parsed;
  }
  return Boolean(FLAG_DEFS[name]?.default);
}

export function getActiveFlags(overrides = null) {
  const out = {};
  for (const name of FLAG_NAMES) out[name] = isFlagOn(name, overrides);
  return out;
}

export function getActiveServerFlags(env = null, overrides = null) {
  const out = {};
  for (const name of FLAG_NAMES) out[name] = isServerFlagOn(name, env, overrides);
  return out;
}
