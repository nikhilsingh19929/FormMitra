/**
 * Sends extracted applicant fields to the active Chrome tab.
 * If the tab was already open before installing/reloading the extension,
 * automatically injects content.js via chrome.scripting (no page refresh needed!).
 */
export function fillActiveChromeTab(payload) {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      resolve({ ok: false, reason: 'not_extension' });
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs?.[0];
      if (!tab?.id || /^(chrome|edge|about):/i.test(tab.url || '')) {
        resolve({ ok: false, reason: 'invalid_tab' });
        return;
      }

      chrome.tabs.sendMessage(tab.id, { type: 'FORMMITRA_FILL', payload }, (resp) => {
        if (!chrome.runtime.lastError && resp?.ok) {
          resolve(resp);
          return;
        }

        // Tab wasn't refreshed after extension install/reload — inject on-demand!
        if (chrome.scripting) {
          chrome.scripting.executeScript(
            { target: { tabId: tab.id, allFrames: true }, files: ['content.js'] },
            () => {
              if (chrome.runtime.lastError) {
                resolve({ ok: false, reason: chrome.runtime.lastError.message });
                return;
              }
              chrome.tabs.sendMessage(tab.id, { type: 'FORMMITRA_FILL', payload }, (resp2) => {
                if (chrome.runtime.lastError || !resp2?.ok) {
                  resolve({ ok: false, reason: 'no_fields' });
                } else {
                  resolve(resp2);
                }
              });
            }
          );
        } else {
          resolve({ ok: false, reason: 'no_scripting' });
        }
      });
    });
  });
}
