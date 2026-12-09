/** Tiny tap feedback. Android Chrome/WebView only; silently no-ops elsewhere. */
export function haptic(ms = 8) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(ms);
  } catch {
    /* ignore */
  }
}
