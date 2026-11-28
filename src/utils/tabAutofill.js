/**
 * Sends extracted applicant fields or Undo command to the active Chrome tab.
 * Automatically injects content.js via chrome.scripting if tab wasn't refreshed.
 */
function sendMessageWithInject(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (resp) => {
      if (!chrome.runtime.lastError && resp) {
        resolve(resp);
        return;
      }

      if (chrome.scripting) {
        chrome.scripting.executeScript(
          { target: { tabId, allFrames: true }, files: ['content.js'] },
          () => {
            if (chrome.runtime.lastError) {
              resolve({ ok: false, reason: chrome.runtime.lastError.message });
              return;
            }
            chrome.tabs.sendMessage(tabId, message, (resp2) => {
              if (chrome.runtime.lastError || !resp2) {
                resolve({ ok: false, reason: 'no_matching_fields' });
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
}

export function inspectActiveChromeTab() {
  return new Promise(resolve => {
    if (typeof chrome === 'undefined' || !chrome.tabs) { resolve(null); return; }
    const timer = setTimeout(() => resolve(null), 1000);
    chrome.tabs.query({ active: true, currentWindow: true }, async tabs => {
      const tab = tabs?.[0];
      if (!tab?.id || /^(chrome|edge|about):/i.test(tab.url || '')) { clearTimeout(timer); resolve(null); return; }
      const result = await sendMessageWithInject(tab.id, { type: 'FORMMITRA_INSPECT' });
      clearTimeout(timer); resolve(result?.ok ? result : null);
    });
  });
}

export function fillActiveChromeTab(payload, replaceExisting = false) {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      resolve({ ok: false, reason: 'not_extension' });
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tab = tabs?.[0];
      if (!tab?.id || /^(chrome|edge|about):/i.test(tab.url || '')) {
        resolve({ ok: false, reason: 'invalid_tab' });
        return;
      }
      const resp = await sendMessageWithInject(tab.id, {
        type: 'FORMMITRA_FILL',
        payload,
        replaceExisting,
      });
      resolve(resp);
    });
  });
}

export function undoActiveChromeTab() {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      resolve({ ok: false });
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs?.[0];
      if (!tab?.id) {
        resolve({ ok: false });
        return;
      }
      chrome.tabs.sendMessage(tab.id, { type: 'FORMMITRA_UNDO' }, (resp) => {
        if (chrome.runtime.lastError || !resp) resolve({ ok: false });
        else resolve(resp);
      });
    });
  });
}
