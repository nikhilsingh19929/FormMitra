/**
 * Sends extracted applicant fields, Inspect, or Undo commands to ALL frames of the active Chrome tab.
 * Aggregates results across frames so empty/analytics iframes never hijack sendResponse.
 */
export function aggregateFrameResults(msgType, frameResults = []) {
  const valid = frameResults.filter(Boolean);
  if (!valid.length) return null;

  if (msgType === 'FORMMITRA_INSPECT') {
    const fields = [];
    const unmatched = [];
    const unsupported = [];
    let pageKey = '';
    valid.forEach((r) => {
      if (!r.ok) return;
      if (!pageKey && r.pageKey) pageKey = r.pageKey;
      if (Array.isArray(r.fields)) fields.push(...r.fields);
      if (Array.isArray(r.unmatched)) unmatched.push(...r.unmatched);
      if (Array.isArray(r.unsupported)) unsupported.push(...r.unsupported);
    });
    return { ok: valid.some((r) => r.ok), fields, unmatched, unsupported, pageKey };
  }

  if (msgType === 'FORMMITRA_FILL') {
    let filledCount = 0;
    let attachedCount = 0;
    let preservedCount = 0;
    let failedCount = 0;
    let unsupportedCount = 0;
    let canUndo = false;
    valid.forEach((r) => {
      filledCount += Number(r.filledCount || 0);
      attachedCount += Number(r.attachedCount || 0);
      preservedCount += Number(r.preservedCount || 0);
      failedCount += Number(r.failedCount || 0);
      unsupportedCount += Number(r.unsupportedCount || 0);
      if (r.canUndo) canUndo = true;
    });
    return {
      ok: filledCount > 0 || attachedCount > 0,
      filledCount,
      attachedCount,
      preservedCount,
      failedCount,
      unsupportedCount,
      canUndo,
      reason: filledCount === 0 && attachedCount === 0 ? 'no_matching_fields' : undefined,
    };
  }

  if (msgType === 'FORMMITRA_UNDO') {
    let undoneCount = 0;
    valid.forEach((r) => {
      undoneCount += Number(r.undoneCount || 0);
    });
    return { ok: undoneCount > 0, undoneCount };
  }

  return valid[0];
}

function sendViaTabMessage(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (resp) => {
      if (!chrome.runtime.lastError && resp) {
        resolve(resp);
      } else {
        resolve({ ok: false, reason: 'reload_tab' });
      }
    });
  });
}

function sendMessageWithInject(tabId, message) {
  return new Promise((resolve) => {
    if (chrome.scripting?.executeScript) {
      chrome.scripting.executeScript(
        { target: { tabId, allFrames: true }, files: ['content.js'] },
        () => {
          if (chrome.runtime.lastError) {
            // Side panel lacks activeTab grant on switched tabs, but content_scripts may already be injected
            sendViaTabMessage(tabId, message).then(resolve);
            return;
          }
          chrome.scripting.executeScript(
            {
              target: { tabId, allFrames: true },
              func: (m) => {
                if (m?.async && typeof window.__formMitraHandleAsync === 'function') {
                  return window.__formMitraHandleAsync(m);
                }
                return typeof window.__formMitraHandle === 'function' ? window.__formMitraHandle(m) : null;
              },
              args: [message],
            },
            (injectResults) => {
              if (chrome.runtime.lastError || !Array.isArray(injectResults)) {
                sendViaTabMessage(tabId, message).then(resolve);
                return;
              }
              const merged = aggregateFrameResults(
                message.type,
                injectResults.map((entry) => entry?.result)
              );
              resolve(merged || { ok: false, reason: 'no_matching_fields' });
            }
          );
        }
      );
      return;
    }

    sendViaTabMessage(tabId, message).then(resolve);
  });
}

export function inspectActiveChromeTab() {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => resolve(null), 1500);
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tab = tabs?.[0];
      if (!tab?.id || /^(chrome|edge|about):/i.test(tab.url || '')) {
        clearTimeout(timer);
        resolve(null);
        return;
      }
      const result = await sendMessageWithInject(tab.id, { type: 'FORMMITRA_INSPECT' });
      clearTimeout(timer);
      resolve(result?.ok ? result : null);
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
        async: true,
        payload,
        replaceExisting,
      });
      resolve(resp);
    });
  });
}

export function pickFieldToTeachActiveTab() {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      resolve({ ok: false });
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tab = tabs?.[0];
      if (!tab?.id || /^(chrome|edge|about):/i.test(tab.url || '')) {
        resolve({ ok: false });
        return;
      }
      const resp = await sendViaTabMessage(tab.id, { type: 'FORMMITRA_TEACH_PICK', async: true });
      resolve(resp || { ok: false });
    });
  });
}

export function undoActiveChromeTab() {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.tabs) {
      resolve({ ok: false });
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tab = tabs?.[0];
      if (!tab?.id) {
        resolve({ ok: false });
        return;
      }
      const resp = await sendMessageWithInject(tab.id, { type: 'FORMMITRA_UNDO' });
      resolve(resp?.ok ? resp : { ok: false });
    });
  });
}
