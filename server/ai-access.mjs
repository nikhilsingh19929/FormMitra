/**
 * Anonymous AI trial and Pro access gate.
 * Required production env: UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN,
 * FM_PRO_ACCESS_KEYS (comma-separated access keys).
 */
import { createHash, timingSafeEqual } from 'node:crypto';

const FREE_SCANS = 10;
const TRIAL_TTL_SECONDS = 60 * 60 * 24 * 365 * 5;

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}

function validProKey(candidate, env) {
  if (!candidate || typeof candidate !== 'string' || candidate.length > 256) return false;
  const keys = String(env.FM_PRO_ACCESS_KEYS || '').split(',').map(x => x.trim()).filter(Boolean);
  return keys.some(key => safeEqual(candidate, key));
}

async function redisCommand(env, command) {
  const url = String(env.UPSTASH_REDIS_REST_URL || '').replace(/\/$/, '');
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('AI access storage is not configured.');
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  if (!response.ok) throw new Error(`AI access storage returned HTTP ${response.status}.`);
  const payload = await response.json();
  if (payload.error) throw new Error('AI access storage command failed.');
  return payload.result;
}

export async function reserveAiAccess({ trialId, accessKey }, env = process.env) {
  if (validProKey(accessKey, env)) return { allowed: true, pro: true, reservation: null, remaining: null };
  if (typeof trialId !== 'string' || !/^[a-f0-9-]{32,64}$/i.test(trialId)) {
    return { allowed: false, status: 400, error: 'A valid anonymous trial ID is required.' };
  }
  // Preserve the existing AI experience until the operator connects Redis.
  // Trial enforcement becomes active automatically as soon as both Redis values are set.
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    return { allowed: true, pro: false, legacy: true, reservation: null, remaining: null };
  }
  const id = createHash('sha256').update(trialId).digest('hex');
  const key = `formmitra:ai-trial:${id}`;
  const script = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; if n>tonumber(ARGV[2]) then redis.call('DECR',KEYS[1]); return -1; end; return n";
  try {
    const count = Number(await redisCommand(env, ['EVAL', script, '1', key, String(TRIAL_TTL_SECONDS), String(FREE_SCANS)]));
    if (count < 0) return { allowed: false, status: 402, error: 'Your 10 free AI scans have been used. Enter a FormMitra Pro access key to continue.' };
    return { allowed: true, pro: false, reservation: key, remaining: Math.max(0, FREE_SCANS - count) };
  } catch (error) {
    return { allowed: false, status: 503, error: 'AI trial service is temporarily unavailable. Please try again later.' };
  }
}

export async function releaseAiReservation(access, env = process.env) {
  if (!access?.reservation) return;
  try {
    await redisCommand(env, ['DECR', access.reservation]);
  } catch {
    // Keep the reservation rather than risk allowing free usage beyond the cap.
  }
}
