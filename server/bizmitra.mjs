/**
 * Optional BizMitra cloud persistence & conflict-safe merge backed by MongoDB Atlas.
 * Keeps offline-first behavior intact: guests stay local; signed-in users merge & sync across devices.
 */
import { createEmptyBizState, mergeBizStates } from '../src/core/bizmitraStore.js';
import { getMongoDb, isMongoConfigured } from './mongo.mjs';
import { buildOriginHeaders } from './http.mjs';
import { readAuthUser } from './auth.mjs';

export async function handleBizMitra(
  { method, origin, headers: reqHeaders = {}, body = {} },
  env = process.env,
  deps = {}
) {
  const { originOk, headers } = buildOriginHeaders({
    origin,
    allowedOriginsFn: deps?.allowedOriginsFn,
    env,
    allowHeaders: 'Content-Type, Authorization',
  });
  if (method === 'OPTIONS') return { status: originOk ? 204 : 403, headers, json: null };
  if (method !== 'POST') return { status: 405, headers, json: { error: 'POST only' } };
  if (!originOk) return { status: 403, headers, json: { error: 'Origin not allowed' } };

  if (!deps?.db && !isMongoConfigured(env)) {
    return { status: 503, headers, json: { error: 'Cloud sync database is not configured.' } };
  }

  const user = await readAuthUser(reqHeaders, env, deps);
  if (!user) {
    return { status: 401, headers, json: { error: 'Sign in to sync your BizMitra workspace.' } };
  }

  const db = await getMongoDb(env, deps);
  const col = db.collection('biz_workspaces');
  const action = String(body?.action || 'load');

  if (action === 'load') {
    const doc = await col.findOne({ userId: user.id });
    return {
      status: 200,
      headers,
      json: { ok: true, state: doc?.state || null, updatedAt: doc?.updatedAt || null },
    };
  }

  if (action === 'sync') {
    const incoming = body?.state;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return { status: 400, headers, json: { error: 'Valid BizMitra state object required.' } };
    }
    const existing = await col.findOne({ userId: user.id });
    let merged;
    try {
      merged = mergeBizStates(existing?.state || createEmptyBizState(), incoming);
    } catch {
      return { status: 400, headers, json: { error: 'Invalid BizMitra workspace payload.' } };
    }
    const now = Date.now();
    await col.updateOne(
      { userId: user.id },
      { $set: { userId: user.id, state: merged, updatedAt: now }, $setOnInsert: { createdAt: now } },
      { upsert: true }
    );
    return { status: 200, headers, json: { ok: true, state: merged, updatedAt: now } };
  }

  return { status: 400, headers, json: { error: 'Unsupported action.' } };
}
