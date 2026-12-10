import { TOOL_IDS, orderForMode } from './toolRegistry.js';

/**
 * Extensible operating-mode manifest registry.
 * Adding a 3rd+ mode requires registering a manifest here (or via registerMode)
 * without rebuilding AppShell, tool routing, or existing CSC capabilities.
 */

const BUILTIN_MODES = [
  {
    id: 'cafe',
    labelEn: 'Cyber Cafe / CSC',
    labelHi: 'साइबर कैफे / CSC',
    dataNamespace: 'fm_cafe_v1',
    workspaces: ['documents', 'autofill', 'operator_ledger', 'deadline_radar'],
    showBizDesk: false,
    allowDualMode: false,
    toolOrder: orderForMode('cafe').primary,
  },
  {
    id: 'business',
    labelEn: 'Shop / Business',
    labelHi: 'दुकान / व्यवसाय',
    dataNamespace: 'fm_bizmitra_v1',
    workspaces: ['biz_desk', 'documents'],
    showBizDesk: true,
    allowDualMode: false,
    toolOrder: orderForMode('business').primary,
  },
  {
    id: 'both',
    labelEn: 'Cafe + Business',
    labelHi: 'कैफे + व्यवसाय',
    dataNamespace: 'fm_dual_v1',
    workspaces: ['documents', 'autofill', 'biz_desk', 'operator_ledger', 'deadline_radar'],
    showBizDesk: true,
    allowDualMode: true,
    toolOrder: orderForMode('both').primary,
  },
];

const registry = new Map(BUILTIN_MODES.map((m) => [m.id, Object.freeze({ ...m })]));

export function registerMode(manifest) {
  if (!manifest || typeof manifest.id !== 'string' || !/^[a-z0-9_-]{2,32}$/.test(manifest.id)) {
    throw new Error('Mode manifest requires a lowercase alphanumeric id (2-32 chars).');
  }
  const normalized = Object.freeze({
    id: manifest.id,
    labelEn: String(manifest.labelEn || manifest.id),
    labelHi: String(manifest.labelHi || manifest.labelEn || manifest.id),
    dataNamespace: String(manifest.dataNamespace || `fm_mode_${manifest.id}_v1`),
    workspaces: Object.freeze(Array.isArray(manifest.workspaces) ? [...manifest.workspaces] : ['documents']),
    showBizDesk: Boolean(manifest.showBizDesk),
    allowDualMode: Boolean(manifest.allowDualMode),
    toolOrder: Object.freeze(
      Array.isArray(manifest.toolOrder)
        ? manifest.toolOrder.filter((id) => TOOL_IDS.includes(id))
        : [...TOOL_IDS]
    ),
  });
  registry.set(normalized.id, normalized);
  return normalized;
}

export function getModeConfig(modeId) {
  if (!modeId) return null;
  return registry.get(modeId) || null;
}

export function listModes() {
  return [...registry.values()];
}

export function isBusinessDeskVisible(modeId) {
  const cfg = getModeConfig(modeId);
  return Boolean(cfg?.showBizDesk);
}
