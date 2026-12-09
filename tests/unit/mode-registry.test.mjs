import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getModeConfig,
  isBusinessDeskVisible,
  listModes,
  registerMode,
} from '../../src/app/modeRegistry.js';
import {
  CANONICAL_APP_URL,
  getApiEndpoint,
  isTrustedAppOrigin,
} from '../../src/config/domains.js';
import { getAnonymousAiCredentials } from '../../src/utils/documentReader.js';

test('modeRegistry supports built-in cafe/business/both and allows registering a 3rd+ mode without altering existing modes', () => {
  const builtinIds = listModes().map((m) => m.id);
  assert.ok(builtinIds.includes('cafe'));
  assert.ok(builtinIds.includes('business'));
  assert.ok(builtinIds.includes('both'));

  assert.equal(isBusinessDeskVisible('cafe'), false);
  assert.equal(isBusinessDeskVisible('business'), true);
  assert.equal(isBusinessDeskVisible('both'), true);

  const taxMode = registerMode({
    id: 'tax_desk',
    labelEn: 'Tax / GST Practice',
    labelHi: 'टैक्स / GST प्रैक्टिस',
    showBizDesk: true,
    workspaces: ['biz_desk', 'documents'],
    toolOrder: ['note_excel', 'pdf', 'scanner'],
  });
  assert.equal(taxMode.dataNamespace, 'fm_mode_tax_desk_v1');
  assert.equal(getModeConfig('tax_desk').showBizDesk, true);
  assert.deepEqual(getModeConfig('tax_desk').toolOrder, ['note_excel', 'pdf', 'scanner']);
});

test('domains config resolves canonical & extension endpoints and validates trusted HTTPS app origins', () => {
  assert.equal(getApiEndpoint('/api/read-document'), '/api/read-document');
  assert.equal(
    getApiEndpoint('/api/read-note', { isExtension: true }),
    `${CANONICAL_APP_URL}/api/read-note`
  );
  assert.equal(isTrustedAppOrigin('https://docmitra1.vercel.app/'), true);
  assert.equal(isTrustedAppOrigin('https://form-mitra-three.vercel.app/?tool=aadhaar'), true);
  assert.equal(isTrustedAppOrigin('http://docmitra1.vercel.app/'), false);
  assert.equal(isTrustedAppOrigin('https://evil.example.com/'), false);
});

test('getAnonymousAiCredentials does not create a trial ID passively when createIfMissing=false', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const passive = getAnonymousAiCredentials({ createIfMissing: false });
  assert.equal(passive.trialId, '');
  assert.equal(store.has('fm_anonymous_trial_id'), false);

  const active = getAnonymousAiCredentials({ createIfMissing: true });
  assert.ok(active.trialId.length >= 16);
  assert.equal(store.get('fm_anonymous_trial_id'), active.trialId);
});

import { hasEntitlementFeature, resolveEntitlementTier } from '../../src/config/entitlements.js';
import { normalizeVisionReading } from '../../src/utils/documentReader.js';

test('entitlements stay decoupled across FormMitra Pro, BizMitra Pro, and Bundle tiers', () => {
  assert.equal(hasEntitlementFeature('free', 'local_ocr'), true);
  assert.equal(hasEntitlementFeature('free', 'biz_gst_invoice'), false);
  assert.equal(hasEntitlementFeature('formmitra_pro', 'advanced_doc_read'), true);
  assert.equal(hasEntitlementFeature('bizmitra_pro', 'biz_inventory'), true);
  assert.equal(hasEntitlementFeature('mitra_bundle', 'anything'), true);
  assert.equal(resolveEntitlementTier({ ok: true, tier: 'bizmitra_pro' }), 'bizmitra_pro');
  assert.equal(resolveEntitlementTier({ ok: false }), 'free');
});

test('normalizeVisionReading supports passing_certificate fields and confidence scores', () => {
  const reading = normalizeVisionReading({
    docType: 'passing_certificate',
    name: 'Asha Kumari',
    fatherName: 'Ramesh Kumar',
    seatNumber: '1234567',
    boardName: 'CBSE',
    passingYear: '2022',
    percentage: '88.4%',
    registrationNumber: 'REG-991',
    confidence: 0.94,
  });
  assert.equal(reading.docType, 'passing_certificate');
  assert.equal(reading.seatNumber, '1234567');
  assert.equal(reading.boardName, 'CBSE');
  assert.equal(reading.passingYear, '2022');
  assert.equal(reading.percentage, '88.4%');
  assert.equal(reading.confidence, 0.94);
});
