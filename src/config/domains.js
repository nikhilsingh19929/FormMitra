/**
 * Canonical origin and API endpoint resolution for FormMitra / Mitra Platform.
 * Keeps web, Chrome extension, and Android WebView aligned on trusted origins.
 */

export const CANONICAL_APP_URL = 'https://docmitra1.vercel.app';

export const TRUSTED_APP_ORIGINS = Object.freeze([
  'https://docmitra1.vercel.app',
  'https://form-mitra-three.vercel.app',
]);

export function getCanonicalBaseUrl(envUrl = '') {
  const raw = String(envUrl || '').trim().replace(/\/+$/, '');
  if (!raw) return CANONICAL_APP_URL;
  return raw;
}

export function isTrustedAppOrigin(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol !== 'https:') return false;
    return TRUSTED_APP_ORIGINS.includes(parsed.origin);
  } catch {
    return false;
  }
}

export function getApiEndpoint(path, { overrideUrl = '', isExtension = false, protocol = '' } = {}) {
  const override = String(overrideUrl || '').trim();
  if (override) return override;
  const normalizedPath = String(path || '').startsWith('/') ? path : `/${path}`;
  const extProto = protocol || (typeof location !== 'undefined' ? location.protocol : '');
  if (isExtension || extProto === 'chrome-extension:') {
    return `${CANONICAL_APP_URL}${normalizedPath}`;
  }
  return normalizedPath;
}
