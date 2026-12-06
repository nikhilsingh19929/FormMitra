/**
 * Content-free telemetry for the AI provider router.
 *
 * Off by default (set AI_TELEMETRY=1 to emit). When on, each provider attempt and each finished request
 * is written as ONE JSON line prefixed "[ai-telemetry]", so Vercel function logs can be filtered and
 * summarised (provider mix, latency, failure reasons, wasted/hedged calls).
 *
 * Never records images, prompts, model output, API keys, or IP addresses. `keyId` is the pool label
 * ("gemini#1"), not the key. Telemetry can never throw into the request path.
 */

const MAX_REASON = 48;

export function telemetryEnabled(env = process.env) {
  return /^(1|true|on)$/i.test(String(env?.AI_TELEMETRY || '').trim());
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const short = (v, n = MAX_REASON) => String(v ?? '').replace(/\s+/g, ' ').slice(0, n);

/** Builds the safe, fixed-shape record. Unknown fields are dropped on purpose. */
export function buildRecord(type, e = {}) {
  const base = { type, task: short(e.task, 24), ts: new Date().toISOString() };
  if (type === 'attempt') {
    return {
      ...base,
      provider: short(e.provider, 24),
      model: short(e.model, 64),
      keyId: short(e.keyId, 32),
      ok: Boolean(e.ok),
      ms: Math.round(num(e.ms)),
      status: num(e.status),
      reason: e.ok ? '' : short(e.reason),
      hedged: Boolean(e.hedged),
      images: num(e.images),
      imageChars: num(e.imageChars),
    };
  }
  return {
    ...base,
    ok: Boolean(e.ok),
    provider: short(e.provider, 24),
    attemptsLaunched: num(e.attemptsLaunched),
    abandoned: num(e.abandoned),
    totalMs: Math.round(num(e.totalMs)),
    images: num(e.images),
  };
}

/** Emits one record when enabled. `sink` is injectable for tests. */
export function emit(type, event, env = process.env, sink = console.log) {
  try {
    if (!telemetryEnabled(env)) return null;
    const record = buildRecord(type, event);
    sink(`[ai-telemetry] ${JSON.stringify(record)}`);
    return record;
  } catch {
    return null;
  }
}

export const recordAttempt = (event, env, sink) => emit('attempt', event, env, sink);
export const recordRequest = (event, env, sink) => emit('request', event, env, sink);
