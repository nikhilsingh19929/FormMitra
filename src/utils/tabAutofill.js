/**
 * Delivers only to the top document and verified same-origin frame documents.
 * Frame discovery contains no applicant data. Document IDs prevent navigation races.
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

function executeScript(options) {
  return new Promise((resolve) => {
    chrome.scripting.executeScript(options, (results) => {
      resolve(chrome.runtime.lastError ? null : results);
    });
  });
}

async function sendMessageWithInject(tabId, message) {
  if (!chrome.scripting?.executeScript) return { ok: false, reason: 'permission_required' };
  const probe = () => {
    try {
      const origin = window.location.origin;
      return { allowed: /^https?:\/\//.test(origin) && window.origin !== 'null' && window.top.location.origin === origin, origin };
    } catch { return { allowed: false }; }
  };
  let frames = await executeScript({ target: { tabId, allFrames: true }, func: probe });
  // Chrome can reject an all-frame probe when a child is inaccessible. Still allow the top document.
  if (!frames) frames = await executeScript({ target: { tabId, frameIds: [0] }, func: probe });
  const top = frames?.find(entry => entry.frameId === 0 && entry.result?.allowed);
  if (!top?.documentId) return { ok: false, reason: 'permission_required' };
  const documentIds = frames.filter(entry => entry.result?.allowed && entry.result.origin === top.result.origin && entry.documentId)
    .map(entry => entry.documentId);
  const target = { tabId, documentIds };
  if (!await executeScript({ target, files: ['content.js'] })) return { ok: false, reason: 'reload_tab' };
  const results = await executeScript({ target, func: (m) => {
    try {
      if (window.origin === 'null' || window.location.origin !== window.top.location.origin) return null;
      const handler = m.async ? window.__formMitraHandleAsync : window.__formMitraHandle;
      return typeof handler === 'function' ? handler(m) : null;
    } catch { return null; }
  }, args: [message] });
  return aggregateFrameResults(message.type, results?.map(entry => entry.result) || []) || { ok: false, reason: 'reload_tab' };
}

// Called by an explicit side-panel button, never by automatic tab inspection.
export async function requestActiveTabAccess() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return false;
  if (chrome.permissions?.addHostAccessRequest) {
    await chrome.permissions.addHostAccessRequest({ tabId: tab.id });
    return true;
  }
  if (tab.url && /^https?:\/\//.test(tab.url)) {
    return chrome.permissions.request({ origins: [new URL(tab.url).origin + '/*'] });
  }
  return false; // Older Chrome: use the extension toolbar action to grant activeTab.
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
      const resp = await sendMessageWithInject(tab.id, { type: 'FORMMITRA_TEACH_PICK', async: true });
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
