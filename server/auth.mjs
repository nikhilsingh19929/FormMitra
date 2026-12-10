/**
 * Optional User & Admin authentication backed by MongoDB Atlas.
 * Supports Phone or Email + Password with salted scrypt hashes and signed HttpOnly/Bearer tokens.
 */
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { getMongoDb, isMongoConfigured } from './mongo.mjs';
import { buildOriginHeaders, formatCookie, parseCookies } from './http.mjs';

export const SESSION_COOKIE_NAME = 'fm_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

function isProdEnv(env = process.env) {
  return env.VERCEL_ENV ? env.VERCEL_ENV === 'production' : env.NODE_ENV === 'production';
}

function resolveSigningSecret(env = process.env) {
  const explicit = String(env.AUTH_SECRET || '').trim();
  if (explicit) return explicit;
  const fallbackSeed = String(env.FM_ADMIN_SECRET || env.MONGODB_URI || 'formmitra-dev-secret').trim();
  return createHash('sha256').update(`fm-auth::${fallbackSeed}`).digest('hex');
}

function safeEqualText(a, b) {
  const aa = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  if (aa.length === 0 || aa.length !== bb.length) return false;
  return timingSafeEqual(aa, bb);
}

/**
 * Accepts an Indian 10-digit mobile number (with optional +91/0) or an email address.
 * Returns `{ identifier, email, phone, kind }` or `null` if invalid.
 */
export function normalizeIdentifier(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 160) return null;
  if (s.includes('@')) {
    const email = s.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
    return { identifier: `email:${email}`, email, phone: '', kind: 'email' };
  }
  const digits = s.replace(/[\s\-()+]/g, '');
  const ten = digits.length === 12 && digits.startsWith('91')
    ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0')
      ? digits.slice(1)
      : digits;
  if (!/^[6-9]\d{9}$/.test(ten)) return null;
  return { identifier: `phone:${ten}`, email: '', phone: ten, kind: 'phone' };
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, expectedHex] = String(storedHash || '').split(':');
  if (!salt || !expectedHex) return false;
  const derived = scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function signSessionToken(user, env = process.env) {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    sub: String(user.id || user._id),
    role: user.role === 'admin' ? 'admin' : 'user',
    exp: nowSec + SESSION_TTL_SECONDS,
  })).toString('base64url');
  const sig = createHmac('sha256', resolveSigningSecret(env)).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token, env = process.env) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = createHmac('sha256', resolveSigningSecret(env)).update(payload).digest('base64url');
  if (!safeEqualText(sig, expectedSig)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data?.sub || !data?.exp || Date.now() / 1000 > Number(data.exp)) return null;
    return { userId: String(data.sub), role: data.role === 'admin' ? 'admin' : 'user' };
  } catch {
    return null;
  }
}

function toPublicUser(doc) {
  if (!doc) return null;
  return {
    id: String(doc._id),
    name: String(doc.name || ''),
    email: String(doc.email || ''),
    phone: String(doc.phone || ''),
    identifier: String(doc.identifier || ''),
    role: doc.role === 'admin' ? 'admin' : 'user',
    createdAt: doc.createdAt || null,
    lastLoginAt: doc.lastLoginAt || null,
  };
}

export function extractRequestToken(headers = {}) {
  const auth = String(headers.authorization || headers.Authorization || '');
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(headers.cookie || headers.Cookie || '');
  return cookies[SESSION_COOKIE_NAME] || '';
}

export async function readAuthUser(headers = {}, env = process.env, deps = {}) {
  const token = extractRequestToken(headers);
  const verified = verifySessionToken(token, env);
  if (!verified) return null;
  if (!deps?.db && !isMongoConfigured(env)) return null;
  const db = await getMongoDb(env, deps);
  const doc = await db.collection('users').findOne({ _id: verified.userId });
  return toPublicUser(doc);
}

function isSeededAdminIdentifier(parsedId, env) {
  const list = String(env.ADMIN_IDENTIFIERS || '').split(',').map((x) => x.trim()).filter(Boolean);
  return list.some((raw) => {
    const normalized = normalizeIdentifier(raw);
    return normalized && normalized.identifier === parsedId.identifier;
  });
}

function hasValidAdminSecret(headers = {}, body = {}, env = process.env) {
  const expected = String(env.FM_ADMIN_SECRET || '').trim();
  if (!expected) return false;
  const provided = String(headers['x-admin-secret'] || headers['X-Admin-Secret'] || body?.adminSecret || '');
  return safeEqualText(provided, expected);
}

async function completePasswordLogin(users, doc, password, env, headers, isProd) {
  if (!doc || !verifyPassword(password, doc.passwordHash)) {
    return { status: 401, headers, json: { error: 'Incorrect phone/email or password.' } };
  }
  const now = Date.now();
  await users.updateOne({ _id: doc._id }, { $set: { lastLoginAt: now } });
  const user = toPublicUser({ ...doc, lastLoginAt: now });
  const token = signSessionToken(user, env);
  headers['Set-Cookie'] = formatCookie(SESSION_COOKIE_NAME, token, { maxAgeSeconds: SESSION_TTL_SECONDS, isProd });
  return { status: 200, headers, json: { ok: true, user, token } };
}

export async function handleAuth(
  { method, origin, headers: reqHeaders = {}, body = {} },
  env = process.env,
  deps = {}
) {
  const { originOk, headers } = buildOriginHeaders({
    origin,
    allowedOriginsFn: deps?.allowedOriginsFn,
    env,
    allowHeaders: 'Content-Type, Authorization, X-Admin-Secret',
  });
  if (method === 'OPTIONS') return { status: originOk ? 204 : 403, headers, json: null };
  if (method !== 'POST') return { status: 405, headers, json: { error: 'POST only' } };
  if (!originOk) return { status: 403, headers, json: { error: 'Origin not allowed' } };

  const mongoReady = Boolean(deps?.db) || isMongoConfigured(env);
  const action = String(body?.action || 'me');
  const isProd = isProdEnv(env);

  if (action === 'logout') {
    headers['Set-Cookie'] = formatCookie(SESSION_COOKIE_NAME, '', { maxAgeSeconds: 0, isProd });
    return { status: 200, headers, json: { ok: true } };
  }

  if (action === 'me') {
    if (!mongoReady) {
      return { status: 200, headers, json: { ok: true, user: null, mongoConfigured: false } };
    }
    try {
      const user = await readAuthUser(reqHeaders, env, deps);
      return { status: 200, headers, json: { ok: true, user, mongoConfigured: true } };
    } catch {
      return { status: 200, headers, json: { ok: true, user: null, mongoConfigured: false } };
    }
  }

  if (!mongoReady) {
    return { status: 503, headers, json: { error: 'Accounts database is not configured (MONGODB_URI missing).' } };
  }

  const db = await getMongoDb(env, deps);
  const users = db.collection('users');

  const automatic = action === 'continue';
  if (action === 'signup' || automatic) {
    const parsedId = normalizeIdentifier(body?.identifier);
    if (!parsedId) {
      return { status: 400, headers, json: { error: 'Enter a valid 10-digit mobile number or email address.' } };
    }
    const password = String(body?.password || '');
    if (password.length < 6 || password.length > 128) {
      return { status: 400, headers, json: { error: 'Password must be at least 6 characters.' } };
    }
    const existing = await users.findOne({ identifier: parsedId.identifier });
    if (existing) {
      if (automatic) return completePasswordLogin(users, existing, password, env, headers, isProd);
      return { status: 409, headers, json: { error: 'An account with this phone or email already exists.' } };
    }
    const name = String(body?.name || '').trim().slice(0, 80);
    const adminRequested = !automatic && Boolean(String(body?.adminSecret || '').trim());
    if (adminRequested && !hasValidAdminSecret(reqHeaders, body, env)) {
      return { status: 403, headers, json: { error: 'Invalid admin secret.' } };
    }
    const role = !automatic && (adminRequested || isSeededAdminIdentifier(parsedId, env)) ? 'admin' : 'user';
    const now = Date.now();
    const doc = {
      _id: `usr-${randomBytes(12).toString('hex')}`,
      identifier: parsedId.identifier,
      email: parsedId.email,
      phone: parsedId.phone,
      name,
      role,
      passwordHash: hashPassword(password),
      createdAt: now,
      lastLoginAt: now,
    };
    try {
      await users.insertOne(doc);
    } catch (error) {
      // The unique identifier index may be claimed by another request after lookup.
      if (!automatic || error?.code !== 11000) throw error;
      const winner = await users.findOne({ identifier: parsedId.identifier });
      return completePasswordLogin(users, winner, password, env, headers, isProd);
    }
    const user = toPublicUser(doc);
    const token = signSessionToken(user, env);
    headers['Set-Cookie'] = formatCookie(SESSION_COOKIE_NAME, token, { maxAgeSeconds: SESSION_TTL_SECONDS, isProd });
    return { status: 200, headers, json: { ok: true, user, token } };
  }

  if (action === 'login') {
    const parsedId = normalizeIdentifier(body?.identifier);
    if (!parsedId) {
      return { status: 400, headers, json: { error: 'Enter a valid 10-digit mobile number or email address.' } };
    }
    const password = String(body?.password || '');
    const doc = await users.findOne({ identifier: parsedId.identifier });
    return completePasswordLogin(users, doc, password, env, headers, isProd);
  }

  if (action === 'list_users' || action === 'set_role') {
    const caller = await readAuthUser(reqHeaders, env, deps);
    const adminAllowed = (caller && caller.role === 'admin') || hasValidAdminSecret(reqHeaders, body, env);
    if (!adminAllowed) {
      return { status: 401, headers, json: { error: 'Admin access required.' } };
    }
    if (action === 'list_users') {
      const list = await users.find({}).sort({ createdAt: -1 }).limit(200).toArray();
      return { status: 200, headers, json: { ok: true, users: list.map(toPublicUser) } };
    }
    const userId = String(body?.userId || '').trim();
    const role = body?.role === 'admin' ? 'admin' : 'user';
    if (!userId) return { status: 400, headers, json: { error: 'User ID required.' } };
    const updated = await users.findOneAndUpdate(
      { _id: userId },
      { $set: { role } },
      { returnDocument: 'after' }
    );
    const rec = updated?.value ?? updated;
    if (!rec) return { status: 404, headers, json: { error: 'User not found.' } };
    return { status: 200, headers, json: { ok: true, user: toPublicUser(rec) } };
  }

  return { status: 400, headers, json: { error: 'Unsupported action.' } };
}
