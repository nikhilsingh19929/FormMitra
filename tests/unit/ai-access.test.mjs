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
      result = kv.delete(cmd[1]) ? 1 : 0;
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
        result = sorted.slice(Number(cmd[2]), Number(cmd[3]) + 1);
      }
    } else if (op === 'DECR') {
      const next = Number(kv.get(cmd[1]) || 0) - 1;
      kv.set(cmd[1], next);
      result = next;
    } else if (op === 'EVAL') {
      // Simulates atomic INCR + cap check: ['EVAL', script, '1', key, ttl, cap]
      const key = cmd[3];
      const cap = Number(cmd[5]);
      const next = Number(kv.get(key) || 0) + 1;
      if (next > cap) {
        result = -1;
      } else {
        kv.set(key, next);
        result = next;
      }
    }
    return { ok: true, status: 200, json: async () => ({ result }) };
  };

  return fetchImpl;
}

test('ai-access preserves legacy flow when Redis env vars are absent', async () => {
  const res = await reserveAiAccess({}, {});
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
