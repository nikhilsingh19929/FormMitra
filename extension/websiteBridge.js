// Bridge injected ONLY on FormMitra web origins (vercel + localhost) so desktop website users
// with the extension installed can trigger 1-click portal autofill directly.
(function () {
  if (typeof window === 'undefined' || window.__formMitraWebBridgeInstalled) return;
  window.__formMitraWebBridgeInstalled = true;

  const notifyReady = () => {
    try {
      window.postMessage(
        { channel: 'FORMMITRA_EXT_BRIDGE', event: 'BRIDGE_READY', version: '1.1.0' },
        window.location.origin
      );
    } catch {
      // Ignore cross-origin frame postMessage failures
    }
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.channel !== 'FORMMITRA_WEB_BRIDGE') return;
    const { id, action, payload } = event.data;
    if (action === 'PING') {
      window.postMessage(
        { channel: 'FORMMITRA_EXT_BRIDGE', id, response: { ok: true, bridge: true } },
        window.location.origin
      );
      return;
    }

    chrome.runtime.sendMessage(
      { type: 'FM_WEB_BRIDGE', action, payload },
      (resp) => {
        const err = chrome.runtime.lastError?.message;
        window.postMessage(
          {
            channel: 'FORMMITRA_EXT_BRIDGE',
            id,
            response: resp || { ok: false, reason: err || 'bridge_no_response' },
          },
          window.location.origin
        );
      }
    );
  });

  notifyReady();
})();
