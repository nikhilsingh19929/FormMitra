/**
 * Anonymous AI trial + dynamic Redis Pro access keys + Admin key CRUD.
 * Supports UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN or Vercel KV_REST_API_URL / KV_REST_API_TOKEN.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const FREE_SCANS = 10;
const TRIAL_TTL_SECONDS = 60 * 60 * 24 * 365 * 5;
const PRO_INDEX_KEY = 'formmitra:pro:index';
const ADMIN_FAIL_LIMIT = 10;
const ADMIN_LOCK_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_LOCK_WINDOW_SECONDS = Math.ceil(ADMIN_LOCK_WINDOW_MS / 1000);

function safeEqual(a, b) {
  const aa = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  if (aa.length === 0 || aa.length !== bb.length) return false;
  return timingSafeEqual(aa, bb);
}

function getRedisConfig(env = process.env) {
  const url = String(env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || '').trim().replace(/\/$/, '');
  const token = String(env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || '').trim();
  return { url, token, configured: Boolean(url && token) };
}

function isProductionEnvironment(env) {
  // Vercel preview deployments set NODE_ENV=production too; VERCEL_ENV is authoritative there.
  return env.VERCEL_ENV ? env.VERCEL_ENV === 'production' : env.NODE_ENV === 'production';
}

function normalizeProCode(raw) {
  return String(raw || '').trim();
}

function hashKey(code) {
  return createHash('sha256').update(code).digest('hex');
}

function proRedisKey(idHash) {
  return `formmitra:pro:key:${idHash}`;
}
function proUsageRedisKey(idHash) { return `formmitra:pro:usage:${idHash}`; }
async function getProUsedScans(idHash, rec, env, fetchImpl = fetch) {
  const raw = await redisCommand(env, ['GET', proUsageRedisKey(idHash)], fetchImpl);
  return raw == null ? Number(rec?.usedScans || 0) : Math.max(0, Number(raw) || 0);
}
const RESERVE_PRO_SCAN_SCRIPT = `
local raw = redis.call('GET', KEYS[2])
if not raw then return -2 end
local rec = cjson.decode(raw)
if rec.active == false then return -3 end
local expiresAt = rec.expiresAt
if expiresAt and expiresAt ~= cjson.null and tonumber(expiresAt) and tonumber(ARGV[1]) > tonumber(expiresAt) then return -4 end
local stored = redis.call('GET', KEYS[1])
local used = tonumber(stored)
if not used then used = tonumber(rec.usedScans or 0) or 0; redis.call('SET', KEYS[1], tostring(used)); end
local maxScans = rec.maxScans
if maxScans and maxScans ~= cjson.null and tonumber(maxScans) and used >= tonumber(maxScans) then return -1 end
used = used + 1
rec.usedScans = used
rec.lastUsedAt = tonumber(ARGV[1])
redis.call('SET', KEYS[1], tostring(used))
redis.call('SET', KEYS[2], cjson.encode(rec))
return used
`;
const RELEASE_PRO_SCAN_SCRIPT = `
local raw = redis.call('GET', KEYS[2])
if not raw then redis.call('DEL', KEYS[1]); return 0 end
local rec = cjson.decode(raw)
local stored = redis.call('GET', KEYS[1])
local used = tonumber(stored)
if not used then used = tonumber(rec.usedScans or 0) or 0 end
if used > 0 then used = used - 1 end
rec.usedScans = used
redis.call('SET', KEYS[1], tostring(used))
redis.call('SET', KEYS[2], cjson.encode(rec))
return used
`;

function maskProCode(code) {
  if (code.length <= 8) return `${code.slice(0, 2)}****`;
  return `${code.slice(0, 7)}••••${code.slice(-4)}`;
}

function validEnvProKey(candidate, env) {
  const clean = normalizeProCode(candidate);
  if (!clean || clean.length > 256) return false;
  const keys = String(env.FM_PRO_ACCESS_KEYS || '').split(',').map((x) => x.trim()).filter(Boolean);
  return keys.some((key) => safeEqual(clean, key));
}

async function redisCommand(env, command, fetchImpl = fetch) {
  const { url, token, configured } = getRedisConfig(env);
  if (!configured) throw new Error('AI access storage is not configured.');
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  if (!response.ok) throw new Error(`AI access storage returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (payload.error) throw new Error('AI access storage command failed.');
  return payload.result;
}

async function getRedisProRecord(idHash, env, fetchImpl = fetch) {
  const raw = await redisCommand(env, ['GET', proRedisKey(idHash)], fetchImpl);
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function evaluateProRecord(rec, now = Date.now()) {
  if (!rec) return { ok: false, error: 'Invalid Pro access key.' };
  if (rec.active === false) return { ok: false, error: 'This Pro access key has been revoked.' };
  if (rec.expiresAt != null && now > Number(rec.expiresAt)) {
    return { ok: false, error: 'This Pro access key has expired. Renew to continue.' };
  }
  if (rec.maxScans != null && Number(rec.usedScans || 0) >= Number(rec.maxScans)) {
    return { ok: false, error: 'This Pro access key scan quota has been reached.' };
  }
  return { ok: true };
}

export async function verifyProKey(accessKey, env = process.env, fetchImpl = fetch) {
  const clean = normalizeProCode(accessKey);
  if (!clean || clean.length > 256) {
    return { ok: false, error: 'Enter a valid Pro access key.' };
  }
  const redis = getRedisConfig(env);
  if (!redis.configured && isProductionEnvironment(env)) {
    return { ok: false, error: 'Key verification requires Redis configuration.' };
  }
  if (validEnvProKey(clean, env)) {
    return { ok: true, pro: true, label: 'Operator Pro Key', expiresAt: null, maxScans: null, usedScans: null };
  }
  if (!redis.configured) {
    return { ok: false, error: 'Key verification requires Redis configuration.' };
  }
  try {
    const idHash = hashKey(clean);
    const rec = await getRedisProRecord(idHash, env, fetchImpl);
    if (rec) rec.usedScans = await getProUsedScans(idHash, rec, env, fetchImpl);
    const verdict = evaluateProRecord(rec);
    if (!verdict.ok) {
      return rec
        ? { ...verdict, usedScans: Number(rec.usedScans || 0), maxScans: rec.maxScans ?? null }
        : verdict;
    }
    return {
      ok: true,
      pro: true,
      label: rec.label || 'Pro User',
      expiresAt: rec.expiresAt ?? null,
      maxScans: rec.maxScans ?? null,
      usedScans: Number(rec.usedScans || 0),
    };
  } catch {
    return { ok: false, error: 'Unable to verify Pro key right now. Please try again.' };
  }
}

export async function reserveAiAccess({ trialId, accessKey }, env = process.env, fetchImpl = fetch) {
  const cleanKey = normalizeProCode(accessKey);
  const redis = getRedisConfig(env);
  // Keep the legacy development/test flow, but never allow unmetered AI in production.
  if (!redis.configured && isProductionEnvironment(env)) {
    return { allowed: false, status: 503, error: 'AI access storage is not configured.' };
  }
  if (cleanKey && validEnvProKey(cleanKey, env)) {
    return { allowed: true, pro: true, reservation: null, remaining: null };
  }
  if (!redis.configured) {
    return { allowed: true, pro: false, legacy: true, reservation: null, remaining: null };
  }

  if (cleanKey) {
    if (cleanKey.length > 256) {
      return { allowed: false, status: 402, error: 'Invalid Pro access key.' };
    }
    try {
      const idHash = hashKey(cleanKey);
      const rec = await getRedisProRecord(idHash, env, fetchImpl);
      if (!rec) return { allowed: false, status: 402, error: 'Invalid Pro access key.' };
      rec.usedScans = await getProUsedScans(idHash, rec, env, fetchImpl);
      const verdict = evaluateProRecord(rec);
      if (!verdict.ok) return { allowed: false, status: 402, error: verdict.error };
      const nextUsed = Number(await redisCommand(env, ['EVAL', RESERVE_PRO_SCAN_SCRIPT, '2',
        proUsageRedisKey(idHash), proRedisKey(idHash), String(Date.now())], fetchImpl));
      if (nextUsed === -1) return { allowed: false, status: 402, error: 'This Pro access key scan quota has been reached.' };
      if (nextUsed === -2) return { allowed: false, status: 402, error: 'Invalid Pro access key.' };
      if (nextUsed === -3) return { allowed: false, status: 402, error: 'This Pro access key has been revoked.' };
      if (nextUsed === -4) return { allowed: false, status: 402, error: 'This Pro access key has expired. Renew to continue.' };
      if (nextUsed < 0) return { allowed: false, status: 402, error: 'This Pro access key is no longer valid.' };
      const remaining = rec.maxScans != null ? Math.max(0, Number(rec.maxScans) - nextUsed) : null;
      return { allowed: true, pro: true, reservation: null, proKeyHash: idHash, remaining };
    } catch {
      return { allowed: false, status: 503, error: 'AI access check temporarily unavailable. Please try again.' };
    }
  }

  if (typeof trialId !== 'string' || !/^[a-f0-9-]{32,64}$/i.test(trialId)) {
    return { allowed: false, status: 400, error: 'A valid anonymous trial ID is required.' };
  }

  const id = createHash('sha256').update(trialId).digest('hex');
  const key = `formmitra:ai-trial:${id}`;
  const script = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; if n>tonumber(ARGV[2]) then redis.call('DECR',KEYS[1]); return -1; end; return n";
  try {
    const count = Number(await redisCommand(env, ['EVAL', script, '1', key, String(TRIAL_TTL_SECONDS), String(FREE_SCANS)], fetchImpl));
    if (count < 0) return { allowed: false, status: 402, error: 'Your 10 free AI scans have been used. Enter a FormMitra Pro access key to continue.' };
    return { allowed: true, pro: false, reservation: key, remaining: Math.max(0, FREE_SCANS - count) };
  } catch {
    return { allowed: false, status: 503, error: 'AI trial service is temporarily unavailable. Please try again later.' };
  }
}

export async function releaseAiReservation(access, env = process.env, fetchImpl = fetch) {
  if (!access) return;
  try {
    if (access.reservation) {
      await redisCommand(env, ['DECR', access.reservation], fetchImpl);
      return;
    }
    if (access.proKeyHash) {
      await redisCommand(env, ['EVAL', RELEASE_PRO_SCAN_SCRIPT, '2',
        proUsageRedisKey(access.proKeyHash), proRedisKey(access.proKeyHash)], fetchImpl);
    }
  } catch {
    // Keep the reservation rather than risk allowing free usage beyond the cap.
  }
}

function generateReadableProCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(10);
  const pick = (i) => alphabet[bytes[i] % alphabet.length];
  const part1 = `${pick(0)}${pick(1)}${pick(2)}${pick(3)}${pick(4)}`;
  const part2 = `${pick(5)}${pick(6)}${pick(7)}${pick(8)}${pick(9)}`;
  return `FM-PRO-${part1}-${part2}`;
}

function adminRateKey(ip) {
  const fingerprint = createHash('sha256').update(String(ip || 'unknown')).digest('hex');
  return `formmitra:admin:login-fails:${fingerprint}`;
}
async function adminRateBlocked(ip, env, fetchImpl = fetch) {
  const raw = await redisCommand(env, ['GET', adminRateKey(ip)], fetchImpl);
  return Number(raw || 0) >= Number(env.FM_ADMIN_FAIL_LIMIT || ADMIN_FAIL_LIMIT);
}
async function recordAdminFail(ip, env, fetchImpl = fetch) {
  const script = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n";
  return Number(await redisCommand(env, ['EVAL', script, '1', adminRateKey(ip), String(ADMIN_LOCK_WINDOW_SECONDS)], fetchImpl));
}
// Kept as a no-op for backwards compatibility; rate-limit state now lives in Redis.
export function resetAdminAuthState() {}

// One-time migration: existing Redis keys are already addressed by their code hash.
async function migrateLegacyPlaintextKeys(env, fetchImpl = fetch) {
  const markerKey = 'formmitra:pro:migration:plaintext-v1';
  if (await redisCommand(env, ['GET', markerKey], fetchImpl) === '1') return 0;
  const ids = await redisCommand(env, ['ZREVRANGE', PRO_INDEX_KEY, '0', '-1'], fetchImpl);
  let migrated = 0;
  for (const idHash of (Array.isArray(ids) ? ids : [])) {
    const rec = await getRedisProRecord(idHash, env, fetchImpl);
    if (!rec || typeof rec.code !== 'string') continue;
    const { code, ...safeRecord } = rec;
    if (!safeRecord.codeMasked) safeRecord.codeMasked = maskProCode(code);
    await redisCommand(env, ['SET', proRedisKey(idHash), JSON.stringify(safeRecord)], fetchImpl);
    migrated += 1;
  }
  await redisCommand(env, ['SET', markerKey, '1'], fetchImpl);
  return migrated;
}

export async function handleAdminKeys(
  { method, origin, ip, headers: reqHeaders = {}, body = {} },
  env = process.env,
  fetchImpl = fetch,
  allowedOriginsFn = null
) {
  const allowedList = typeof allowedOriginsFn === 'function' ? allowedOriginsFn(env) : [];
  const originOk = allowedList.length === 0 || (Boolean(origin) && allowedList.includes(origin));
  const cors = origin && originOk
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Secret',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' };
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...cors };

  if (method === 'OPTIONS') return { status: originOk ? 204 : 403, headers, json: null };
  if (method !== 'POST') return { status: 405, headers, json: { error: 'POST only' } };
  if (!originOk) return { status: 403, headers, json: { error: 'Origin not allowed' } };

  const expectedSecret = String(env.FM_ADMIN_SECRET || '');
  if (!expectedSecret) {
    return {
      status: 503,
      headers,
      json: { error: 'FM_ADMIN_SECRET is not set in Vercel Environment Variables.' },
    };
  }

  const redis = getRedisConfig(env);
  if (!redis.configured) {
    return { status: 503, headers, json: { error: 'Redis is not connected (UPSTASH_REDIS_REST_URL / KV_REST_API_URL missing).' } };
  }
  try {
    if (await adminRateBlocked(ip, env, fetchImpl)) {
      return { status: 429, headers, json: { error: 'Too many failed login attempts. Try again in 15 minutes.' } };
    }
  } catch {
    return { status: 503, headers, json: { error: 'Admin login protection is temporarily unavailable.' } };
  }
  const providedSecret = String(
    reqHeaders['x-admin-secret'] || reqHeaders['X-Admin-Secret'] || body?.adminSecret || ''
  );
  if (!safeEqual(providedSecret, expectedSecret)) {
    try { await recordAdminFail(ip, env, fetchImpl); }
    catch { return { status: 503, headers, json: { error: 'Admin login protection is temporarily unavailable.' } }; }
    return { status: 401, headers, json: { error: 'Incorrect admin password.' } };
  }
  try { await redisCommand(env, ['DEL', adminRateKey(ip)], fetchImpl); }
  catch { return { status: 503, headers, json: { error: 'Admin login protection is temporarily unavailable.' } }; }

  const action = String(body?.action || 'list');
  const now = Date.now();

  if (action === 'list') {
    await migrateLegacyPlaintextKeys(env, fetchImpl);
    const ids = (await redisCommand(env, ['ZREVRANGE', PRO_INDEX_KEY, '0', '199'], fetchImpl)) || [];
    const items = [];
    const rawItems = await Promise.all(
      (Array.isArray(ids) ? ids : []).map((idHash) => getRedisProRecord(idHash, env, fetchImpl))
    );
    for (const rec of rawItems) {
      if (rec) items.push(rec);
    }
    const envKeysCount = String(env.FM_PRO_ACCESS_KEYS || '').split(',').map((x) => x.trim()).filter(Boolean).length;
    return {
      status: 200,
      headers,
      json: { ok: true, items, envKeysCount, freeScansLimit: FREE_SCANS },
    };
  }

  if (action === 'create') {
    const rawCustom = normalizeProCode(body?.customCode || '');
    const code = rawCustom || generateReadableProCode();
    if (code.length < 6 || code.length > 64 || /\s/.test(code)) {
      return { status: 400, headers, json: { error: 'Key must be 6-64 characters with no spaces.' } };
    }
    const idHash = hashKey(code);
    const existing = await getRedisProRecord(idHash, env, fetchImpl);
    if (existing) {
      return { status: 409, headers, json: { error: 'A key with this code already exists.' } };
    }
    const daysValid = body?.daysValid === '' || body?.daysValid == null ? 30 : Number(body.daysValid);
    const expiresAt = Number.isFinite(daysValid) && daysValid > 0 ? now + Math.round(daysValid * 86_400_000) : null;
    const maxScansRaw = body?.maxScans === '' || body?.maxScans == null ? null : Number(body.maxScans);
    const maxScans = Number.isFinite(maxScansRaw) && maxScansRaw > 0 ? Math.round(maxScansRaw) : null;
    const label = String(body?.label || '').trim().slice(0, 80) || 'Cafe User';

    const record = {
      id: idHash,
      codeMasked: maskProCode(code),
      label,
      active: true,
      createdAt: now,
      expiresAt,
      maxScans,
      usedScans: 0,
      lastUsedAt: null,
    };
    await redisCommand(env, ['SET', proRedisKey(idHash), JSON.stringify(record)], fetchImpl);
    await redisCommand(env, ['ZADD', PRO_INDEX_KEY, String(now), idHash], fetchImpl);
    return { status: 200, headers, json: { ok: true, item: { ...record, code } } };
  }

  if (action === 'toggle') {
    const idHash = String(body?.id || '').trim();
    const rec = idHash ? await getRedisProRecord(idHash, env, fetchImpl) : null;
    if (!rec) return { status: 404, headers, json: { error: 'Key not found.' } };
    const updated = { ...rec, active: body?.active != null ? Boolean(body.active) : !rec.active };
    await redisCommand(env, ['SET', proRedisKey(idHash), JSON.stringify(updated)], fetchImpl);
    return { status: 200, headers, json: { ok: true, item: updated } };
  }

  if (action === 'extend') {
    const idHash = String(body?.id || '').trim();
    const addDays = Number(body?.addDays || 30);
    const rec = idHash ? await getRedisProRecord(idHash, env, fetchImpl) : null;
    if (!rec) return { status: 404, headers, json: { error: 'Key not found.' } };
    const base = rec.expiresAt && Number(rec.expiresAt) > now ? Number(rec.expiresAt) : now;
    const updated = {
      ...rec,
      active: true,
      expiresAt: Number.isFinite(addDays) && addDays > 0 ? base + Math.round(addDays * 86_400_000) : null,
    };
    await redisCommand(env, ['SET', proRedisKey(idHash), JSON.stringify(updated)], fetchImpl);
    return { status: 200, headers, json: { ok: true, item: updated } };
  }

  if (action === 'delete') {
    const idHash = String(body?.id || '').trim();
    if (!idHash) return { status: 404, headers, json: { error: 'Key not found.' } };
    // Remove the dedicated usage counter too, so re-issuing the same custom code starts clean.
    await redisCommand(env, ['DEL', proRedisKey(idHash), proUsageRedisKey(idHash)], fetchImpl);
    await redisCommand(env, ['ZREM', PRO_INDEX_KEY, idHash], fetchImpl);
    return { status: 200, headers, json: { ok: true, deletedId: idHash } };
  }

  return { status: 400, headers, json: { error: 'Unsupported action.' } };
}
