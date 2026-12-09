/**
 * Decoupled subscription entitlements vs AI scan quotas.
 * AI scan quotas remain enforced in Redis via server/ai-access.mjs;
 * feature entitlements stay modular per platform product tier.
 */

export const ENTITLEMENT_TIERS = Object.freeze({
  free: Object.freeze({
    id: 'free',
    label: 'Standard',
    features: Object.freeze(['local_ocr', 'photo_sign', 'pvc_print', 'pdf_shrink', 'wa_scan', 'note_excel', 'biz_basic']),
  }),
  formmitra_pro: Object.freeze({
    id: 'formmitra_pro',
    label: 'FormMitra Pro',
    proposedMonthlyInr: 99,
    features: Object.freeze(['local_ocr', 'photo_sign', 'pvc_print', 'pdf_shrink', 'wa_scan', 'note_excel', 'priority_ai', 'advanced_doc_read', 'operator_reports']),
  }),
  bizmitra_pro: Object.freeze({
    id: 'bizmitra_pro',
    label: 'BizMitra Pro',
    proposedMonthlyInr: 249,
    features: Object.freeze(['local_ocr', 'note_excel', 'biz_basic', 'biz_projects', 'biz_inventory', 'biz_gst_invoice', 'biz_sync_backup', 'priority_ai']),
  }),
  mitra_bundle: Object.freeze({
    id: 'mitra_bundle',
    label: 'Mitra Bundle',
    proposedMonthlyInr: 299,
    features: Object.freeze(['*']),
  }),
});

export function hasEntitlementFeature(tierId = 'free', feature = '') {
  const tier = ENTITLEMENT_TIERS[tierId] || ENTITLEMENT_TIERS.free;
  if (tier.features.includes('*')) return true;
  return tier.features.includes(feature);
}

export function resolveEntitlementTier(proStatus = null) {
  if (!proStatus || !proStatus.ok) return 'free';
  const raw = String(proStatus.tier || '').trim().toLowerCase();
  if (raw && ENTITLEMENT_TIERS[raw]) return raw;
  return 'mitra_bundle';
}
