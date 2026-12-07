/**
 * FormMitra WhatsApp Web Document Capture Content Script
 * Runs strictly on https://web.whatsapp.com/* (100% local, zero external uploads).
 *
 * Uses structural/attribute selectors (img[src^="blob:"] + MutationObserver) rather than
 * WhatsApp's obfuscated CSS class names so UI markup churn stays resilient.
 */
(function () {
  if (window.__formMitraWhatsAppInjected) return;
  window.__formMitraWhatsAppInjected = true;

  const STYLE_ID = 'fm-wa-scanner-styles';
  const TRAY_ID = 'fm-wa-batch-tray';
  const MIN_RENDERED_PX = 88;
  const MIN_NATURAL_PX = 140;

  // Ordered map of selected blob URLs -> { src, label }
  const selectedImages = new Map();
  let scanTimer = null;
  let lastFailedTransfer = null; // { batchId, blobUrls, error }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .fm-wa-controls {
        position: absolute;
        top: 8px;
        left: 8px;
        z-index: 90;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 6px 8px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 16px;
        background: rgba(15, 23, 42, 0.92);
        backdrop-filter: blur(12px);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        pointer-events: auto;
      }
      .fm-wa-scan-btn {
        min-height: 44px;
        border: 0;
        border-radius: 12px;
        padding: 0 14px;
        background: #2563EB;
        color: #FFFFFF;
        font-size: 13px;
        font-weight: 800;
        line-height: 1.2;
        cursor: pointer;
        letter-spacing: 0.01em;
        white-space: nowrap;
      }
      .fm-wa-scan-btn:hover {
        background: #1D4ED8;
      }
      .fm-wa-scan-btn:disabled {
        opacity: 0.65;
        cursor: wait;
      }
      .fm-wa-check-wrap {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: #F8FAFC;
        min-height: 44px;
        gap: 8px;
        color: #F8FAFC;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        user-select: none;
        padding: 0 8px;
      }
      .fm-wa-check {
        width: 20px;
        height: 20px;
        accent-color: #10B981;
        cursor: pointer;
        margin: 0;
      }
      #${TRAY_ID} {
        position: fixed;
        right: 18px;
        bottom: max(18px, env(safe-area-inset-bottom));
        z-index: 9999;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
        max-width: min(560px, calc(100vw - 36px));
        padding: 12px 14px;
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 18px;
        background: #0F172A;
        color: #FFFFFF;
        border: 1px solid rgba(255, 255, 255, 0.14);
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.38);
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 13px;
        line-height: 1.4;
      }
      #${TRAY_ID} .fm-wa-tray-btn {
        border: 0;
        border-radius: 999px;
        min-height: 44px;
        padding: 0 16px;
        background: #10B981;
        color: #052E16;
        font-weight: 800;
        font-size: 12px;
        cursor: pointer;
      }
      #${TRAY_ID} .fm-wa-tray-btn:hover {
        background: #34D399;
      }
      #${TRAY_ID} .fm-wa-tray-btn:disabled {
        opacity: 0.65;
        cursor: wait;
      }
      #${TRAY_ID} .fm-wa-tray-clear {
        border: 0;
        border-radius: 999px;
        min-height: 44px;
        padding: 0 14px;
        background: rgba(255, 255, 255, 0.12);
        color: #E2E8F0;
        font-weight: 700;
        font-size: 13px;
        cursor: pointer;
      }
      #${TRAY_ID} button:focus-visible,
      .fm-wa-controls button:focus-visible,
      .fm-wa-check:focus-visible {
        outline: 3px solid #93C5FD;
        outline-offset: 2px;
      }
      @media (max-width: 600px) {
        .fm-wa-controls {
          top: 6px;
          left: 6px;
          gap: 4px;
          padding: 4px 6px;
          border-radius: 14px;
        }
        .fm-wa-scan-btn {
          min-height: 44px;
          padding: 0 10px;
          font-size: 12px;
        }
        .fm-wa-check-wrap {
          min-height: 44px;
          font-size: 12px;
          gap: 5px;
        }
        #${TRAY_ID} {
          left: max(10px, env(safe-area-inset-left));
          right: max(10px, env(safe-area-inset-right));
          bottom: max(10px, env(safe-area-inset-bottom));
          max-width: none;
          justify-content: space-between;
          gap: 8px;
          padding: 10px;
          border-radius: 16px;
        }
        #${TRAY_ID} > span {
          flex: 1 1 100%;
        }
        #${TRAY_ID} .fm-wa-tray-btn,
        #${TRAY_ID} .fm-wa-tray-clear {
          flex: 1 1 auto;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .fm-wa-controls *,
        #${TRAY_ID} * {
          transition-duration: 0.01ms !important;
          animation-duration: 0.01ms !important;
        }
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function isEligibleDocumentImage(img) {
    if (!img || !img.isConnected) return false;
    const src = img.getAttribute('src') || img.src || '';
    if (!src.startsWith('blob:')) return false;

    // Skip profile avatars, stickers, emoji sprites, and tiny UI thumbnails
    if (img.closest('[data-testid*="avatar"], [data-testid*="sticker"], [data-testid*="emoji"]')) {
      return false;
    }
    const alt = (img.getAttribute('alt') || '').trim();
    if (alt && /^[\p{Emoji}\s]+$/u.test(alt)) return false;

    if (img.complete && Math.max(img.naturalWidth || 0, img.naturalHeight || 0) > 0) {
      if (Math.max(img.naturalWidth, img.naturalHeight) < MIN_NATURAL_PX) return false;
    }

    const rect = img.getBoundingClientRect();
    if (rect.width < MIN_RENDERED_PX || rect.height < MIN_RENDERED_PX) return false;

    // Exclude circular avatars (border-radius 50% on square small container)
    const style = window.getComputedStyle(img);
    if (style.borderRadius === '50%' && Math.abs(rect.width - rect.height) < 8 && rect.width < 160) {
      return false;
    }

    return true;
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    const parts = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      parts.push(String.fromCharCode.apply(null, slice));
    }
    return btoa(parts.join(''));
  }

  async function readWhatsAppBlobImage(blobUrl, index) {
    const res = await fetch(blobUrl);
    if (!res.ok) throw new Error('Could not read WhatsApp image blob');
    const blob = await res.blob();
    const mimeType = blob.type || 'image/jpeg';

    // Validate pixel readability & EXIF orientation support in browser before handoff
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      bmp.close?.();
    }

    const buf = await blob.arrayBuffer();
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
    return {
      name: `whatsapp-page-${index + 1}.${ext}`,
      mimeType,
      base64: arrayBufferToBase64(buf),
      byteLength: buf.byteLength,
    };
  }

  function sendRuntimeMessage(msg) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(msg, (resp) => {
          const err = chrome.runtime.lastError;
          if (err) reject(new Error(err.message));
          else resolve(resp);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function sendBatchToFormMitra(blobUrls, triggerBtn, resumeBatchId = null) {
    if (!blobUrls.length) return;
    // Open side panel synchronously on user gesture
    try {
      chrome.runtime.sendMessage({ type: 'FM_OPEN_SIDE_PANEL' });
    } catch {
      // Ignore if runtime unavailable
    }

    if (triggerBtn) triggerBtn.disabled = true;
    const batchId = resumeBatchId || `wa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let customerEpoch = resumeBatchId ? lastFailedTransfer?.customerEpoch : undefined;

    try {
      if (customerEpoch === undefined) {
        const begin = await sendRuntimeMessage({ type: 'FM_WA_BEGIN_BATCH' });
        if (!begin?.ok) throw new Error(begin?.error || 'Could not start scan');
        customerEpoch = begin.customerEpoch;
      }
      let alreadyReceived = new Set();
      if (resumeBatchId) {
        const q = await sendRuntimeMessage({ type: 'FM_WA_QUERY_PENDING', batchId }).catch(() => null);
        if (q?.ok && Array.isArray(q.receivedIndices)) {
          alreadyReceived = new Set(q.receivedIndices);
        }
      }

      for (let i = 0; i < blobUrls.length; i++) {
        if (alreadyReceived.has(i)) continue;
        const page = await readWhatsAppBlobImage(blobUrls[i], i);
        const ack = await sendRuntimeMessage({
          type: 'FM_WA_ADD_PAGE',
          customerEpoch,
          batchId,
          index: i,
          total: blobUrls.length,
          name: page.name,
          mimeType: page.mimeType,
          base64: page.base64,
        });
        if (!ack?.ok) {
          throw new Error(ack?.error || `Failed to save page ${i + 1}`);
        }
      }

      const commitResp = await sendRuntimeMessage({
        type: 'FM_WA_COMMIT_BATCH',
        customerEpoch,
        batchId,
        total: blobUrls.length,
        source: 'whatsapp',
      });
      if (!commitResp?.ok) {
        throw new Error(commitResp?.error || 'Could not finalize WhatsApp scan batch');
      }

      lastFailedTransfer = null;
      selectedImages.clear();
      syncAllCheckboxes();
      renderTray();
    } catch (err) {
      lastFailedTransfer = {
        batchId,
        customerEpoch,
        blobUrls: [...blobUrls],
        error: err?.message || 'WhatsApp transfer interrupted',
      };
      renderTray();
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  function syncAllCheckboxes() {
    document.querySelectorAll('.fm-wa-check').forEach((cb) => {
      const src = cb.getAttribute('data-fm-src') || '';
      cb.checked = Boolean(src && selectedImages.has(src));
    });
  }

  function renderTray() {
    let tray = document.getElementById(TRAY_ID);
    const count = selectedImages.size;
    if (count === 0 && !lastFailedTransfer) {
      tray?.remove();
      return;
    }
    ensureStyles();
    if (!tray) {
      tray = document.createElement('div');
      tray.id = TRAY_ID;
      document.body.appendChild(tray);
    }
    tray.innerHTML = '';

    if (lastFailedTransfer) {
      const errSpan = document.createElement('span');
      errSpan.style.fontWeight = '700';
      errSpan.style.color = '#FCA5A5';
      errSpan.textContent = lastFailedTransfer.error;

      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'fm-wa-tray-btn';
      retryBtn.textContent = 'Retry Transfer';
      retryBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pending = lastFailedTransfer;
        if (pending) sendBatchToFormMitra(pending.blobUrls, retryBtn, pending.batchId);
      });

      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'fm-wa-tray-clear';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        lastFailedTransfer = null;
        renderTray();
      });

      tray.append(errSpan, retryBtn, dismissBtn);
      return;
    }

    const label = document.createElement('span');
    label.style.fontWeight = '700';
    label.textContent = `${count} photo${count > 1 ? 's' : ''} selected`;

    const goBtn = document.createElement('button');
    goBtn.type = 'button';
    goBtn.className = 'fm-wa-tray-btn';
    goBtn.textContent = count > 1 ? `Scan ${count} Pages in FormMitra` : 'Scan in FormMitra';
    goBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      sendBatchToFormMitra(Array.from(selectedImages.keys()), goBtn);
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'fm-wa-tray-clear';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      selectedImages.clear();
      syncAllCheckboxes();
      renderTray();
    });

    tray.append(label, goBtn, clearBtn);
  }

  function attachOverlayToImage(img) {
    if (!isEligibleDocumentImage(img)) return;
    const host = img.parentElement;
    if (!host) return;

    const src = img.getAttribute('src') || img.src || '';
    const existing = host.querySelector(':scope > .fm-wa-controls');
    if (existing) {
      const existingSrc = existing.getAttribute('data-fm-src');
      if (existingSrc === src) return;
      existing.remove();
    }

    ensureStyles();
    const hostStyle = window.getComputedStyle(host);
    if (hostStyle.position === 'static') {
      host.style.position = 'relative';
    }

    const bar = document.createElement('div');
    bar.className = 'fm-wa-controls';
    bar.setAttribute('data-fm-src', src);

    const stopBubble = (e) => {
      e.stopPropagation();
    };
    bar.addEventListener('pointerdown', stopBubble);
    bar.addEventListener('mousedown', stopBubble);

    const scanBtn = document.createElement('button');
    scanBtn.type = 'button';
    scanBtn.className = 'fm-wa-scan-btn';
    scanBtn.textContent = 'Scan';
    scanBtn.title = 'Scan locally in FormMitra';
    scanBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      sendBatchToFormMitra([src], scanBtn);
    });

    const checkWrap = document.createElement('label');
    checkWrap.className = 'fm-wa-check-wrap';
    checkWrap.title = 'Select multiple pages for one PDF';
    checkWrap.addEventListener('click', (e) => e.stopPropagation());

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'fm-wa-check';
    cb.setAttribute('data-fm-src', src);
    cb.checked = selectedImages.has(src);
    cb.addEventListener('change', (e) => {
      e.stopPropagation();
      if (cb.checked) selectedImages.set(src, { src });
      else selectedImages.delete(src);
      syncAllCheckboxes();
      renderTray();
    });

    const tickLabel = document.createElement('span');
    tickLabel.textContent = 'PDF';

    checkWrap.append(cb, tickLabel);
    bar.append(scanBtn, checkWrap);
    host.appendChild(bar);
  }

  function scanVisibleImages() {
    const imgs = document.querySelectorAll('img[src^="blob:"]');
    for (const img of imgs) {
      if (img.complete) {
        attachOverlayToImage(img);
      } else if (!img.dataset.fmLoadHooked) {
        img.dataset.fmLoadHooked = '1';
        img.addEventListener('load', () => attachOverlayToImage(img), { once: true });
      }
    }
  }

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = window.requestAnimationFrame(() => {
      scanTimer = null;
      scanVisibleImages();
    });
  }

  const observer = new MutationObserver(() => scheduleScan());
  if (document.body) {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src'],
    });
    scheduleScan();
  } else {
    window.addEventListener('DOMContentLoaded', () => {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src'],
      });
      scheduleScan();
    });
  }
})();
