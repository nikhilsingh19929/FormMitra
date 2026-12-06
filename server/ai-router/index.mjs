/**
 * Stage S5: Capability-Based Multi-Provider AI Router V2 (`FM_AI_ROUTER_V2`).
 * - 1 primary attempt + at most 1 targeted fallback (bounded latency & quota usage, D5)
 * - Hedging OFF by default (enable opt-in with AI_HEDGING=1)
 * - Structured error taxonomy (`no_providers`, `rate_limited`, `bad_output`, `timeout`, `aborted`)
 * - Content-free telemetry emission via ../ai-telemetry.mjs when AI_TELEMETRY=1
 * - Returns hierarchical `FM_SCHEMA_V2` payloads cleanly
 */

import { recordAttempt, recordRequest } from '../ai-telemetry.mjs';
import { normalizeV2Document } from '../../src/schema/v2/schemas.js';
import { createMemoryHealthStore } from './healthStore.mjs';
import { selectPromptForRequest } from './prompts.mjs';
import { buildProviderPoolV2, invokeProviderAdapter } from './adapters.mjs';

const defaultHealthStore = createMemoryHealthStore();

export function classifyAttemptError(err) {
  const msg = String(err?.message || err || '');
  const status = Number(err?.status) || 0;
  if (err?.name === 'AbortError' && !/timeout/i.test(msg)) return { kind: 'aborted', status: 499 };
  if (/timeout/i.test(msg)) return { kind: 'timeout', status: 504 };
  if (status === 429) return { kind: 'rate_limit', status: 429 };
  if (status === 401 || status === 403 || status === 404) return { kind: 'provider_config', status };
  if (status >= 500) return { kind: 'upstream_5xx', status };
  if (/bad_output/i.test(msg)) return { kind: 'bad_output', status: 422 };
  return { kind: 'upstream_error', status: status || 502 };
}

function isUsableV2Json(json, docKind) {
  if (!json || typeof json !== 'object') return false;
  if (docKind === 'id_card' || json.kind === 'id_card') {
    const doc = json.document || json.identity;
    return Boolean(doc && (doc.name || doc.aadhaarNumber || doc.panNumber || doc.identityConflict));
  }
  const hasSections = Array.isArray(json.sections) && json.sections.some((s) => Array.isArray(s?.items) && s.items.length > 0);
  const hasBlocks = Array.isArray(json.blocks) && json.blocks.length > 0;
  const hasSubjects = Array.isArray(json.subjects) && json.subjects.length > 0;
  const hasTitleOrParty = Boolean(json.title || json.studentName || json.party?.name);
  return hasSections || hasBlocks || hasSubjects || hasTitleOrParty;
}

export async function routeAiRequest({
  mode = 'note',
  docKind = 'unknown',
  images = [],
  hints = null,
  env = process.env,
  fetchImpl = fetch,
  healthStore = defaultHealthStore,
  requireStructured = false,
  signal,
  nowFn = () => Date.now(),
} = {}) {
  const tStart = nowFn();
  if (!Array.isArray(images) || images.length === 0) {
    return { ok: false, errorCode: 'bad_request', message: 'images array required', attemptCount: 0, latencyMs: 0, failedAttempts: [] };
  }

  const allEntries = buildProviderPoolV2(env, { mode, requireStructured });
  const candidates = allEntries.filter((e) => healthStore.isAvailable(e.slotId));

  if (candidates.length === 0) {
    recordRequest({ endpoint: mode, ok: false, attemptCount: 0, totalMs: 0, hedged: false, errorCode: 'no_providers' }, env);
    return { ok: false, errorCode: 'no_providers', message: 'No healthy AI providers configured or available', attemptCount: 0, latencyMs: 0, failedAttempts: [] };
  }

  const prompt = selectPromptForRequest({ mode, docKind, hints });
  // Bound to 1 primary + 1 targeted fallback (max 2 calls unless explicitly configured up to 2)
  const selected = [];
  selected.push(candidates[0]);
  if (candidates.length > 1) {
    // Prefer a different provider family for the targeted fallback when possible
    const diffProvider = candidates.find((c, idx) => idx > 0 && c.provider !== candidates[0].provider);
    selected.push(diffProvider || candidates[1]);
  }

  const failedAttempts = [];
  for (let i = 0; i < selected.length; i += 1) {
    const entry = selected[i];
    const aStart = nowFn();
    try {
      const { json } = await invokeProviderAdapter({
        entry,
        prompt,
        images,
        fetchImpl,
        signal,
      });

      if (!isUsableV2Json(json, docKind)) {
        const badErr = new Error('bad_output: unusable empty extraction');
        badErr.status = 422;
        throw badErr;
      }

      const attemptMs = Math.max(0, nowFn() - aStart);
      healthStore.markSuccess(entry.slotId);
      recordAttempt({ endpoint: mode, provider: entry.provider, model: entry.model, ok: true, status: 200, ms: attemptMs }, env);
      const totalMs = Math.max(0, nowFn() - tStart);
      recordRequest({ endpoint: mode, ok: true, attemptCount: i + 1, totalMs, winner: entry.provider, hedged: false }, env);

      const normalized = normalizeV2Document(json, docKind);
      return {
        ok: true,
        kind: normalized.kind,
        schemaVersion: 2,
        data: normalized,
        provider: entry.provider,
        model: entry.model,
        attemptCount: i + 1,
        latencyMs: totalMs,
        failedAttempts,
      };
    } catch (err) {
      const attemptMs = Math.max(0, nowFn() - aStart);
      const classified = classifyAttemptError(err);
      healthStore.markFailure(entry.slotId, { status: classified.status });
      failedAttempts.push({ provider: entry.provider, model: entry.model, kind: classified.kind, status: classified.status });
      recordAttempt({
        endpoint: mode,
        provider: entry.provider,
        model: entry.model,
        ok: false,
        status: classified.status,
        ms: attemptMs,
        errorKind: classified.kind,
      }, env);
      if (classified.kind === 'aborted') break;
    }
  }

  const totalMs = Math.max(0, nowFn() - tStart);
  const terminalCode = failedAttempts[failedAttempts.length - 1]?.kind || 'all_failed';
  recordRequest({ endpoint: mode, ok: false, attemptCount: failedAttempts.length, totalMs, hedged: false, errorCode: terminalCode }, env);
  return {
    ok: false,
    errorCode: terminalCode,
    message: 'AI extraction failed on primary and fallback providers',
    attemptCount: failedAttempts.length,
    latencyMs: totalMs,
    failedAttempts,
  };
}

export async function handleReadV2(req, res, deps = {}) {
  const env = deps.env || process.env;
  const healthStore = deps.healthStore || defaultHealthStore;
  const fetchImpl = deps.fetchImpl || fetch;

  const origin = String(req?.headers?.origin || '');
  const allowedList = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const originOk =
    !origin ||
    origin.startsWith('chrome-extension://') ||
    origin.startsWith('http://localhost') ||
    origin.startsWith('http://127.0.0.1') ||
    allowedList.includes(origin);

  const cors = origin && originOk ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
  const sendJson = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...cors });
    res.end(JSON.stringify(body));
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' });
    res.end();
    return;
  }
  if (!originOk) return sendJson(403, { error: 'Origin not allowed' });
  if (req.method !== 'POST') return sendJson(405, { error: 'Method not allowed' });

  const ip = String(req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const ipCheck = healthStore.checkIpRateLimit(ip, Number(env.AI_IP_LIMIT_PER_HOUR || 40));
  if (!ipCheck.allowed) return sendJson(429, { error: 'Hourly IP rate limit reached' });

  const dailyCheck = healthStore.checkDailyLimit(Number(env.AI_DAILY_LIMIT || 2000));
  if (!dailyCheck.allowed) return sendJson(429, { error: 'Daily quota limit reached' });

  const body = req.body || {};
  const images = Array.isArray(body.images) ? body.images.slice(0, 6) : [];
  if (!images.length || images.some((img) => typeof img !== 'string' || img.length > 6_000_000)) {
    return sendJson(400, { error: 'Invalid images payload' });
  }

  const result = await routeAiRequest({
    mode: body.mode || 'note',
    docKind: body.docKind || 'unknown',
    images,
    hints: body.hints || null,
    env,
    fetchImpl,
    healthStore,
  });

  if (!result.ok) {
    const status = result.errorCode === 'rate_limit' ? 429 : result.errorCode === 'no_providers' ? 503 : 502;
    return sendJson(status, { error: result.message, errorCode: result.errorCode, failedAttempts: result.failedAttempts });
  }
  return sendJson(200, result);
}
