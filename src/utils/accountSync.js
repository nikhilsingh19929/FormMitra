/**
 * Client helpers for optional User/Admin accounts and BizMitra cloud sync.
 * Guests stay 100% local; signed-in users merge and sync BizMitra workspaces across devices.
 */
import { getApiEndpoint } from '../config/domains.js';

const AUTH_TOKEN_KEY = 'fm_auth_token';

export function getSavedAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function saveAuthToken(token) {
  try {
    const clean = String(token || '').trim();
    if (clean) localStorage.setItem(AUTH_TOKEN_KEY, clean);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // Ignore storage unavailable
  }
}

async function postJson(path, body = {}, { isExtension = false } = {}) {
  const token = getSavedAuthToken();
  const endpoint = getApiEndpoint(path, { isExtension });
  const resp = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(data.error || `Request failed (${resp.status})`);
    err.status = resp.status;
    throw err;
  }
  return data;
}

export async function fetchMe(opts = {}) {
  const data = await postJson('/api/auth', { action: 'me' }, opts);
  if (!data?.user && getSavedAuthToken()) saveAuthToken('');
  return { user: data?.user || null, mongoConfigured: data?.mongoConfigured !== false };
}

export async function continueAccount({ identifier, password, name = '' }, opts = {}) {
  const data = await postJson('/api/auth', { action: 'continue', identifier, password, name }, opts);
  if (data?.token) saveAuthToken(data.token);
  return data.user;
}

export async function loginAccount({ identifier, password }, opts = {}) {
  const data = await postJson('/api/auth', { action: 'login', identifier, password }, opts);
  if (data?.token) saveAuthToken(data.token);
  return data.user;
}

export async function signupAccount({ identifier, password, name = '', adminSecret = '' }, opts = {}) {
  const data = await postJson('/api/auth', { action: 'signup', identifier, password, name, adminSecret }, opts);
  if (data?.token) saveAuthToken(data.token);
  return data.user;
}

export async function logoutAccount(opts = {}) {
  try {
    await postJson('/api/auth', { action: 'logout' }, opts);
  } finally {
    saveAuthToken('');
  }
}

export async function loadBizStateFromCloud(opts = {}) {
  return postJson('/api/bizmitra', { action: 'load' }, opts);
}

export async function syncBizStateToCloud(state, opts = {}) {
  return postJson('/api/bizmitra', { action: 'sync', state }, opts);
}
