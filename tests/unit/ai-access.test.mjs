import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleAdminKeys,
  releaseAiReservation,
  reserveAiAccess,
  resetAdminAuthState,
  verifyProKey,
} from '../../server/ai-access.mjs';
import { handleReadDocument, handleReadNote, resetRotationState } from '../../server/ai-rotation.mjs';

function makeMockRedisFetch() {
  const kv = new Map();
  const zsets = new Map();

  const fetchImpl = async (_url, opt) => {
    const cmd = JSON.parse(opt.body);
    const op = String(cmd[0] || '').toUpperCase();
    let result = null;
    if (op === 'GET') {
      result = kv.has(cmd[1]) ? kv.get(cmd[1]) : null;
    } else if (op === 'SET') {
      kv.set(cmd[1], cmd[2]);
      result = 'OK';
    } else if (op === 'DEL') {
      result = cmd.slice(1).reduce((count, key) => count + (kv.delete(key) ? 1 : 0), 0);
    } else if (op === 'ZADD') {
      const setName = cmd[1];
      const score = Number(cmd[2]);
      const member = cmd[3];
      if (!zsets.has(setName)) zsets.set(setName, new Map());
      zsets.get(setName).set(member, score);
      result = 1;
    } else if (op === 'ZREM') {
      result = zsets.get(cmd[1])?.delete(cmd[2]) ? 1 : 0;
    } else if (op === 'ZREVRANGE') {
      const m = zsets.get(cmd[1]);
      if (!m) result = [];
      else {
        const sorted = [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
        const start = Number(cmd[2]), stop = Number(cmd[3]);
        result = sorted.slice(start, stop < 0 ? undefined : stop + 1);
      }
    } else if (op === 'DECR') {
      const next = Number(kv.get(cmd[1]) || 0) - 1;
      kv.set(cmd[1], next);
      result = next;
    } else if (op === 'EVAL') {
      const script = String(cmd[1] || ''), numKeys = Number(cmd[2]);
      if (numKeys === 2 && script.includes('local maxScans')) {
        const counterKey = cmd[3], recordKey = cmd[4], raw = kv.get(recordKey);
        if (!raw) result = -2;
        else {
          const rec = JSON.parse(raw), now = Number(cmd[5] || Date.now());
          if (rec.active === false) result = -3;
          else if (rec.expiresAt != null && now > Number(rec.expiresAt)) result = -4;
          else {
            const stored = kv.get(counterKey);
            let used = stored == null ? Number(rec.usedScans || 0) : Number(stored);
            if (stored == null) kv.set(counterKey, String(used));
            if (rec.maxScans != null && used >= Number(rec.maxScans)) result = -1;
            else { used += 1; rec.usedScans = used; rec.lastUsedAt = now; kv.set(counterKey, String(used)); kv.set(recordKey, JSON.stringify(rec)); result = used; }
          }
        }
      } else if (numKeys === 2 && script.includes('if used > 0 then used = used - 1')) {
        const counterKey = cmd[3], recordKey = cmd[4], raw = kv.get(recordKey);
        if (!raw) { kv.delete(counterKey); result = 0; }
        else { const rec = JSON.parse(raw), stored = kv.get(counterKey); let used = stored == null ? Number(rec.usedScans || 0) : Number(stored); used = Math.max(0, used - 1); rec.usedScans = used; kv.set(counterKey, String(used)); kv.set(recordKey, JSON.stringify(rec)); result = used; }
      } else if (numKeys === 1 && cmd[5] !== undefined) {
        const key = cmd[3], cap = Number(cmd[5]), next = Number(kv.get(key) || 0) + 1;
        if (next > cap) result = -1; else { kv.set(key, next); result = next; }
      } else if (numKeys === 1) {
        const key = cmd[3], next = Number(kv.get(key) || 0) + 1; kv.set(key, next); result = next;
      }
    }
    return { ok: true, status: 200, json: async () => ({ result }) };
  };

  fetchImpl.kv = kv;
  return fetchImpl;
}

test('ai-access preserves legacy flow when Redis env vars are absent in development', async () => {
  const res = await reserveAiAccess({}, { NODE_ENV: 'test' });
  assert.equal(res.allowed, true);
  assert.equal(res.legacy, true);
});

test('ai-access fails closed in production when Redis env vars are absent', async () => {
  const env = { NODE_ENV: 'production', FM_PRO_ACCESS_KEYS: 'STATIC-KEY' };
  const res = await reserveAiAccess({}, env);
  assert.equal(res.allowed, false);
  assert.equal(res.status, 503);
  const staticKey = await reserveAiAccess({ accessKey: 'STATIC-KEY' }, env);
  assert.equal(staticKey.allowed, false);
  assert.equal(staticKey.status, 503);
  assert.equal((await verifyProKey('STATIC-KEY', env)).ok, false);
});

test('Vercel preview keeps non-production legacy behavior when Redis is absent', async () => {
  const res = await reserveAiAccess({}, { NODE_ENV: 'production', VERCEL_ENV: 'preview' });
  assert.equal(res.allowed, true);
  assert.equal(res.legacy, true);
});

test('ai-access supports Vercel KV_REST_API_* vars and enforces 10-scan trial across endpoints', async () => {
  resetRotationState();
  const mockRedis = makeMockRedisFetch();
  const env = {
    FORMMITRA_APP_ORIGIN: 'https://app.example',
    GEMINI_API_KEYS: 'g1',
    KV_REST_API_URL: 'https://redis.example',
    KV_REST_API_TOKEN: 'tok-1',
  };
  const trialId = '11111111-2222-4333-8444-555555555555';

  for (let i = 0; i < 10; i++) {
    const r = await reserveAiAccess({ trialId }, env, mockRedis);
    assert.equal(r.allowed, true);
    assert.equal(r.remaining, 9 - i);
  }
  const eleventh = await reserveAiAccess({ trialId }, env, mockRedis);
  assert.equal(eleventh.allowed, false);
  assert.equal(eleventh.status, 402);

  // Releasing one reservation opens one slot back up
  await releaseAiReservation({ reservation: 'formmitra:ai-trial:' + (await import('node:crypto')).createHash('sha256').update(trialId).digest('hex') }, env, mockRedis);
  const retry = await reserveAiAccess({ trialId }, env, mockRedis);
  assert.equal(retry.allowed, true);
});

test('admin console creates, lists, toggles, extends, verifies, and deletes Redis Pro keys automatically', async () => {
  resetAdminAuthState();
  resetRotationState();
  const mockRedis = makeMockRedisFetch();
  const env = {
    FORMMITRA_APP_ORIGIN: 'https://app.example',
    GEMINI_API_KEYS: 'g1',
    UPSTASH_REDIS_REST_URL: 'https://redis.example',
    UPSTASH_REDIS_REST_TOKEN: 'tok-1',
    FM_ADMIN_SECRET: 'SuperSecret123!',
    FM_ADMIN_FAIL_LIMIT: '3',
  };
  const baseReq = { method: 'POST', origin: 'https://app.example', ip: '9.9.9.9' };

  // Wrong password rejected & rate-limited on repeat failures
  const bad1 = await handleAdminKeys({ ...baseReq, headers: { 'x-admin-secret': 'wrong' }, body: { action: 'list' } }, env, mockRedis);
  assert.equal(bad1.status, 401);
  await handleAdminKeys({ ...baseReq, headers: { 'x-admin-secret': 'wrong' }, body: { action: 'list' } }, env, mockRedis);
  await handleAdminKeys({ ...baseReq, headers: { 'x-admin-secret': 'wrong' }, body: { action: 'list' } }, env, mockRedis);
  const locked = await handleAdminKeys({ ...baseReq, headers: { 'x-admin-secret': 'SuperSecret123!' }, body: { action: 'list' } }, env, mockRedis);
  assert.equal(locked.status, 429);

  // Valid admin session creates key immediately usable on /api/read-document & /api/read-note
  resetAdminAuthState();
  const stillLocked = await handleAdminKeys({ ...baseReq, headers: { 'x-admin-secret': 'SuperSecret123!' }, body: { action: 'list' } }, env, mockRedis);
  assert.equal(stillLocked.status, 429);
  baseReq.ip = '8.8.8.8';
  const created = await handleAdminKeys(
    {
      ...baseReq,
      headers: { 'x-admin-secret': 'SuperSecret123!' },
      body: { action: 'create', label: 'Nikhil Cafe', daysValid: 30, maxScans: 5 },
    },
    env,
    mockRedis
  );
  assert.equal(created.status, 200);
  const code = created.json.item.code;
  assert.match(code, /^FM-PRO-/);
  assert.ok(created.json.item.codeMasked);

  // Public non-consuming verify_key accepts it
  const ver = await handleReadDocument(
    { method: 'POST', origin: 'https://app.example', ip: '3.3.3.3', body: { mode: 'verify_key', accessKey: code } },
    env,
    mockRedis
  );
  assert.equal(ver.status, 200);
  assert.equal(ver.json.pro, true);
  assert.equal(ver.json.label, 'Nikhil Cafe');

  // Calling with the new Pro key succeeds even without a trialId
  const allowed = await reserveAiAccess({ accessKey: code }, env, mockRedis);
  assert.equal(allowed.allowed, true);
  assert.equal(allowed.pro, true);
  assert.equal(allowed.remaining, 4);

  const listedAfterUse = await handleAdminKeys(
    { ...baseReq, headers: { 'x-admin-secret': 'SuperSecret123!' }, body: { action: 'list' } },
    env,
    mockRedis
  );
  assert.equal(Object.hasOwn(listedAfterUse.json.items[0], 'code'), false);
  assert.equal(listedAfterUse.json.items[0].usedScans, 1);

  // Pausing key blocks further use cleanly
  const toggled = await handleAdminKeys(
    {
      ...baseReq,
      headers: { 'x-admin-secret': 'SuperSecret123!' },
      body: { action: 'toggle', id: created.json.item.id, active: false },
    },
    env,
    mockRedis
  );
  assert.equal(toggled.status, 200);
  const pausedCheck = await verifyProKey(code, env, mockRedis);
  assert.equal(pausedCheck.ok, false);

  // Deleting key removes it cleanly
  const del = await handleAdminKeys(
    {
      ...baseReq,
      headers: { 'x-admin-secret': 'SuperSecret123!' },
      body: { action: 'delete', id: created.json.item.id },
    },
    env,
    mockRedis
  );
  assert.equal(del.status, 200);
  const listAfter = await handleAdminKeys(
    { ...baseReq, headers: { 'x-admin-secret': 'SuperSecret123!' }, body: { action: 'list' } },
    env,
    mockRedis
  );
  assert.equal(listAfter.json.items.length, 0);
});


test('Pro scan reservations remain atomic under concurrent requests', async () => {
  const mockRedis = makeMockRedisFetch();
  const env = { UPSTASH_REDIS_REST_URL: 'https://redis.example', UPSTASH_REDIS_REST_TOKEN: 'tok-1', FM_ADMIN_SECRET: 'SuperSecret123!' };
  const created = await handleAdminKeys(
    { method: 'POST', origin: 'https://app.example', ip: '7.7.7.7', headers: { 'x-admin-secret': 'SuperSecret123!' },
      body: { action: 'create', label: 'Concurrent', daysValid: 30, maxScans: 20 } }, env, mockRedis
  );
  const code = created.json.item.code;
  const reservations = await Promise.all(Array.from({ length: 30 }, () => reserveAiAccess({ accessKey: code }, env, mockRedis)));
  assert.equal(reservations.filter((item) => item.allowed).length, 20);
  assert.equal(reservations.filter((item) => !item.allowed && item.status === 402).length, 10);
  assert.equal(reservations.filter((item) => item.remaining === 0).length, 1);
  assert.equal((await verifyProKey(code, env, mockRedis)).usedScans, 20);
});

test('admin list migrates existing plaintext Pro codes once and keeps them verifiable', async () => {
  const { createHash } = await import('node:crypto');
  const mockRedis = makeMockRedisFetch();
  const env = { UPSTASH_REDIS_REST_URL: 'https://redis.example', UPSTASH_REDIS_REST_TOKEN: 'tok-1', FM_ADMIN_SECRET: 'SuperSecret123!' };
  const code = 'FM-PRO-OLD-LEGACY', id = createHash('sha256').update(code).digest('hex');
  const legacy = { id, code, codeMasked: 'FM-PRO-••••GACY', label: 'Legacy', active: true, createdAt: Date.now(),
    expiresAt: null, maxScans: 10, usedScans: 2, lastUsedAt: null };
  mockRedis.kv.set(`formmitra:pro:key:${id}`, JSON.stringify(legacy));
  await mockRedis('https://redis.example', { method: 'POST', body: JSON.stringify(['ZADD', 'formmitra:pro:index', String(Date.now()), id]) });
  const listed = await handleAdminKeys(
    { method: 'POST', origin: 'https://app.example', ip: '6.6.6.6', headers: { 'x-admin-secret': 'SuperSecret123!' }, body: { action: 'list' } }, env, mockRedis
  );
  assert.equal(listed.status, 200);
  const stored = JSON.parse(mockRedis.kv.get(`formmitra:pro:key:${id}`));
  assert.equal(Object.hasOwn(stored, 'code'), false);
  assert.ok(stored.codeMasked);
  assert.equal((await verifyProKey(code, env, mockRedis)).ok, true);
  // First post-migration reservation seeds the new counter from legacy usedScans.
  const next = await reserveAiAccess({ accessKey: code }, env, mockRedis);
  assert.equal(next.allowed, true);
  assert.equal(next.remaining, 7);
  assert.equal((await verifyProKey(code, env, mockRedis)).usedScans, 3);
});
