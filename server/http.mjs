/**
 * Shared HTTP origin/CORS, cookie, and JSON response helpers for Vercel serverless handlers.
 */

export function buildOriginHeaders({
  origin,
  allowedOriginsFn = null,
  env = process.env,
  methods = 'POST, OPTIONS',
  allowHeaders = 'Content-Type, Authorization',
  allowCredentials = true,
  extraHeaders = {},
} = {}) {
  const allowedList = typeof allowedOriginsFn === 'function' ? allowedOriginsFn(env) : [];
  const originOk = allowedList.length === 0 || (Boolean(origin) && allowedList.includes(origin));
  const cors = origin && originOk
    ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': methods,
        'Access-Control-Allow-Headers': allowHeaders,
        ...(allowCredentials ? { 'Access-Control-Allow-Credentials': 'true' } : {}),
        Vary: 'Origin',
      }
    : { Vary: 'Origin' };
  return {
    originOk,
    headers: { 'Cache-Control': 'no-store', ...cors, ...extraHeaders },
  };
}

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function formatCookie(name, value, { maxAgeSeconds = 0, isProd = false } = {}) {
  const attrs = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isProd) attrs.push('Secure');
  return attrs.join('; ');
}
