/**
 * Single source of truth for FormMitra tool IDs.
 *
 * Tool IDs are a public contract: they appear in shared URLs (?tool=...), saved
 * workspace snapshots (IndexedDB), the Android wrapper and the Chrome extension.
 *
 * `surfacedIn` is the seam for operating modes. It controls which tools a mode puts
 * on its home surface. It NEVER controls availability: every tool stays reachable in
 * every mode, so no capability is removed.
 *
 * Adding a tool = one entry here. tests/unit/route.test.mjs fails if App.jsx or
 * HomeHub.jsx reference an ID that is missing from this registry.
 */

export const DEFAULT_TOOL = 'note_excel';

export const TOOL_REGISTRY = Object.freeze({
  note_excel: Object.freeze({ id: 'note_excel', surfacedIn: Object.freeze(['cafe', 'business']) }),
  aadhaar: Object.freeze({ id: 'aadhaar', surfacedIn: Object.freeze(['cafe', 'business']) }),
  scanner: Object.freeze({ id: 'scanner', surfacedIn: Object.freeze(['cafe', 'business']) }),
  photo: Object.freeze({ id: 'photo', surfacedIn: Object.freeze(['cafe']) }),
  pvc: Object.freeze({ id: 'pvc', surfacedIn: Object.freeze(['cafe']) }),
  pdf: Object.freeze({ id: 'pdf', surfacedIn: Object.freeze(['cafe']) }),
});

export const TOOL_IDS = Object.freeze(Object.keys(TOOL_REGISTRY));

export function isKnownTool(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(TOOL_REGISTRY, id);
}

/** Returns a valid tool ID, or `fallback` for anything unknown (stale snapshot, typo, hostile link). */
export function resolveTool(id, fallback = DEFAULT_TOOL) {
  return isKnownTool(id) ? id : fallback;
}

export function toolsSurfacedIn(mode) {
  return TOOL_IDS.filter((id) => TOOL_REGISTRY[id].surfacedIn.includes(mode));
}

/**
 * Operating modes (PR 5). A mode changes ORDER and what sits under "More tools" on the home screen.
 * It preserves tool routing; business profiles surface only relevant tools. 'both' (and anything unknown or unset) keeps the original order, all tools up front.
 */
export const MODES = Object.freeze(['cafe', 'business', 'both']);

const DEFAULT_ORDER = Object.freeze(['note_excel', 'scanner', 'aadhaar', 'photo', 'pvc', 'pdf']);
const MODE_ORDER = Object.freeze({
  cafe: Object.freeze(['note_excel', 'scanner', 'aadhaar', 'photo', 'pvc', 'pdf']),
  business: Object.freeze(['note_excel', 'scanner', 'aadhaar', 'photo', 'pvc', 'pdf']),
});

export function isKnownMode(mode) {
  return typeof mode === 'string' && MODES.includes(mode);
}

/** Returns surfaced primary/more tools and optional hidden tools; all IDs remain routable. `more` is shown under "More tools". */
export function orderForMode(mode) {
  const order = MODE_ORDER[mode];
  if (!order) return { primary: [...DEFAULT_ORDER], more: [] };
  const primary = order.filter((id) => TOOL_REGISTRY[id].surfacedIn.includes(mode));
  const more = order.filter((id) => !primary.includes(id));
  return mode === 'business' ? { primary, more: [], hidden: more } : { primary, more, hidden: [] };
}