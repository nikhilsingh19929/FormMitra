/**
 * FormMitra Semantic Form Filler (Strict Matching, Preserve Existing Values, & Undo Support)
 * Never overwrites already-filled boxes unless replaceExisting is true.
 * Never touches passwords, OTPs, CAPTCHAs, billing/mother/school fields.
 */
(function () {
  function isTrustedFrame() {
    try {
      if (!window.top || window === window.top) return true;
      return window.origin !== 'null' && /^https?:\/\//.test(window.location.origin) &&
        window.location.origin === window.top.location.origin;
    } catch { return false; }
  }
  if (!isTrustedFrame()) return;
  if (window.__formMitraInjected) return;
  window.__formMitraInjected = true;
  window.__formMitraUndoStack = [];

  function isElementVisible(el) {
    if (!el || el.hidden) return false;
    if (el.closest?.('[aria-hidden="true"], [hidden], .hidden')) return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function' && typeof Element !== 'undefined' && el instanceof Element) {
      const style = window.getComputedStyle(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
    }
    return true;
  }

  function splitIdentifiers(str) {
    return (str || '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_\-]+/g, ' ');
  }

  function getDirectElementLabel(el) {
    const parts = [];
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) parts.push(lbl.innerText || lbl.textContent);
    }
    const ariaLabelledBy = el.getAttribute?.('aria-labelledby');
    if (ariaLabelledBy) {
      ariaLabelledBy.split(/\s+/).forEach((id) => {
        const ref = document.getElementById(id);
        if (ref) parts.push(ref.innerText || ref.textContent || '');
      });
    }
    const parentLabel = el.closest('label');
    if (parentLabel) parts.push(parentLabel.innerText || parentLabel.textContent);

    // Walk preceding siblings up to the previous form control (skipping hidden helper labels like Protean's .newlabel.hidden)
    let sib = el.previousElementSibling;
    for (let s = 0; sib && s < 4; s++, sib = sib.previousElementSibling) {
      if (/^(INPUT|SELECT|TEXTAREA)$/i.test(sib.tagName) || sib.querySelectorAll?.('input, select, textarea').length > 0) break;
      if (!isElementVisible(sib)) continue;
      if (/^(LABEL|SPAN|STRONG|B|P|DIV)$/i.test(sib.tagName)) {
        const st = (sib.innerText || '').trim();
        if (st.length > 0 && st.length < 180) parts.push(st);
      }
    }

    const td = el.closest('td');
    if (td) {
      const inputsInTd = td.querySelectorAll('input:not([type="hidden"]), select, textarea');
      if (inputsInTd.length === 1) {
        if (td.innerText.trim().length > 0 && td.innerText.trim().length < 180) {
          parts.push(td.innerText);
        }
        const prevCell = td.previousElementSibling;
        if (prevCell && prevCell.querySelectorAll('input, select, textarea').length === 0) {
          if (prevCell.innerText.trim().length < 120) parts.push(prevCell.innerText);
        }
      }
    } else {
      // Check direct visible <label> / mat-label children on immediate single-field wrapper even when nested divs overlap
      const directParent = el.parentElement;
      if (
        directParent &&
        !/^(FORM|BODY|HTML|TABLE|TBODY)$/i.test(directParent.tagName) &&
        directParent.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea').length === 1
      ) {
        directParent.querySelectorAll(':scope > label, :scope > mat-label, :scope > span.mat-form-field-label-wrapper').forEach((lbl) => {
          if (isElementVisible(lbl)) {
            const lt = (lbl.innerText || '').trim();
            if (lt.length > 0 && lt.length < 180) parts.push(lt);
          }
        });
      }

      // Walk up nested Angular/Bootstrap/Material field wrappers while only 1 input sits inside
      let cur = el.parentElement;
      for (let depth = 0; cur && depth < 4 && !/^(FORM|BODY|HTML|TABLE|TBODY)$/i.test(cur.tagName); depth++, cur = cur.parentElement) {
        const inputsInGroup = cur.querySelectorAll(
          'input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea'
        );
        if (inputsInGroup.length !== 1) break;
        const txt = cur.innerText.trim();
        if (txt.length > 0 && txt.length < 180) {
          parts.push(txt);
        }
        const prevSib = cur.previousElementSibling;
        if (prevSib && prevSib.querySelectorAll('input, select, textarea').length === 0) {
          const prevTxt = prevSib.innerText.trim();
          if (prevTxt.length > 0 && prevTxt.length < 120) parts.push(prevTxt);
        }
      }
    }

    parts.push(el.getAttribute('aria-label') || '');
    parts.push(el.getAttribute('placeholder') || '');
    parts.push(splitIdentifiers(el.name));
    parts.push(splitIdentifiers(el.id));
    return parts.join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function setNativeValue(el, value) {
    const prevValue = el.value;
    const proto =
      el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : el.tagName === 'SELECT'
          ? window.HTMLSelectElement.prototype
          : window.HTMLInputElement.prototype;

    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
    } else {
      el.value = value;
    }
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
      el._valueTracker.setValue(prevValue);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  const INDIAN_STATE_ABBREVS = {
    'andhra pradesh': ['ap'],
    'arunachal pradesh': ['ar'],
    assam: ['as'],
    bihar: ['br'],
    chhattisgarh: ['cg', 'ct'],
    delhi: ['dl', 'new delhi', 'nct of delhi'],
    'new delhi': ['dl', 'delhi', 'nct of delhi'],
    goa: ['ga'],
    gujarat: ['gj'],
    haryana: ['hr'],
    'himachal pradesh': ['hp'],
    'jammu and kashmir': ['jk', 'j&k'],
    jharkhand: ['jh'],
    karnataka: ['ka'],
    kerala: ['kl'],
    ladakh: ['la'],
    'madhya pradesh': ['mp'],
    maharashtra: ['mh'],
    manipur: ['mn'],
    meghalaya: ['ml'],
    mizoram: ['mz'],
    nagaland: ['nl'],
    odisha: ['od', 'or', 'orissa'],
    punjab: ['pb'],
    rajasthan: ['rj'],
    sikkim: ['sk'],
    'tamil nadu': ['tn'],
    telangana: ['ts', 'tg'],
    tripura: ['tr'],
    'uttar pradesh': ['up'],
    uttarakhand: ['uk', 'ua'],
    'west bengal': ['wb'],
  };

  function collectAccessibleElements(rootNode, selector = 'input, textarea, select, [role="combobox"]') {
    if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return [];
    const out = [];
    const seen = new Set();
    const visit = (node) => {
      if (!node || typeof node.querySelectorAll !== 'function') return;
      node.querySelectorAll(selector).forEach((el) => {
        if (!seen.has(el)) {
          seen.add(el);
          out.push(el);
        }
      });
      // Walk open Shadow DOM roots where browsers expose custom web components
      node.querySelectorAll('*').forEach((host) => {
        if (host && host.shadowRoot) visit(host.shadowRoot);
      });
    };
    visit(rootNode);
    return out;
  }

  function dataUrlToFile(dataUrl, fileName, mimeType) {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.includes(',')) return null;
    try {
      const [header, b64] = dataUrl.split(',');
      const detectedMime = mimeType || header.match(/:(.*?);/)?.[1] || 'application/octet-stream';
      const bin = atob(b64);
      const len = bin.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
      return new File([bytes], fileName || 'document.jpg', { type: detectedMime });
    } catch {
      return null;
    }
  }

  function attachPreparedFileToInput(el, fileSpec) {
    if (!el || !fileSpec?.dataUrl || typeof DataTransfer === 'undefined') return false;
    const file = dataUrlToFile(fileSpec.dataUrl, fileSpec.name, fileSpec.mimeType);
    if (!file) return false;
    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      el.files = dt.files;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return Boolean(el.files && el.files.length > 0 && el.files[0]?.name === file.name);
    } catch {
      return false;
    }
  }

  function matchSelectOption(selectEl, targetValue) {
    if (!targetValue) return false;
    const normTarget = targetValue.toLowerCase().trim();
    const aliases = INDIAN_STATE_ABBREVS[normTarget] || [];
    for (const opt of selectEl.options) {
      const txt = (opt.text || '').toLowerCase().trim();
      const val = (opt.value || '').toLowerCase().trim();
      if (!val && !txt) continue;
      if (
        txt === normTarget ||
        val === normTarget ||
        aliases.includes(val) ||
        aliases.includes(txt) ||
        (normTarget.length > 2 && txt.includes(normTarget))
      ) {
        setNativeValue(selectEl, opt.value);
        return true;
      }
    }
    return false;
  }

  function clickAndSelectCombobox(el, targetValue) {
    if (!targetValue || typeof el.click !== 'function' || typeof document?.querySelectorAll !== 'function') return false;
    const norm = targetValue.toLowerCase().trim();
    const aliases = INDIAN_STATE_ABBREVS[norm] || [];
    try {
      el.click();
      const options = document.querySelectorAll('[role="option"], mat-option, li.select2-results__option');
      for (const opt of options) {
        const txt = (opt.innerText || opt.textContent || '').toLowerCase().trim();
        if (!txt || /select|choose/i.test(txt)) continue;
        if (txt === norm || aliases.includes(txt) || (norm.length > 2 && txt.includes(norm))) {
          opt.click();
          return true;
        }
      }
    } catch {
      return false;
    }
    return false;
  }

  function flashHighlight(el, color = '#ECFDF5') {
    const target = el.type === 'radio' ? el.closest('label') || el.parentElement || el : el;
    if (!target || !target.style) return;
    const prevBg = target.style.backgroundColor;
    target.style.backgroundColor = color;
    target.style.transition = 'background-color 0.4s ease';
    setTimeout(() => {
      target.style.backgroundColor = prevBg;
    }, 1800);
  }

  function handleFormMitraMessage(msg) {
    if (!isTrustedFrame()) return null;
    if (msg?.type === 'FORMMITRA_UNDO') {
      const lastBatch = window.__formMitraUndoStack.pop();
      if (!lastBatch || !lastBatch.length) {
        return { ok: false, undoneCount: 0 };
      }
      let undoneCount = 0;
      lastBatch.forEach((item) => {
        if (!item.el || !document.contains(item.el)) return;
        if (item.type === 'radio') {
          item.el.checked = item.prevChecked;
          item.el.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          setNativeValue(item.el, item.prevValue);
        }
        flashHighlight(item.el, '#FEF3C7');
        undoneCount++;
      });
      return { ok: true, undoneCount };
    }

    if (msg?.type === 'FORMMITRA_INSPECT') {
      const rules = [
        ['fatherName', /\b(father|pita|guardian)\b|पिता|वडील/i],
        ['husbandName', /\b(husband|spouse|pati)\b|पति/i],
        ['motherName', /\b(mother|mata)\b|माता|आईचे/i],
        ['dob', /\b(dob|birth|janm)\b|जन्म/i],
        ['gender', /\b(gender|sex|ling)\b|लिंग/i],
        ['mobile', /\b(mobile|phone|mob\s*no|contact\s*no)\b|मोबाइल/i],
        ['email', /\b(e-?mail)\b|ईमेल/i],
        ['category', /\b(caste|category|social\s*category)\b|जाति|वर्ग/i],
        ['qualification', /\b(qualification|education)\b|शैक्षणिक/i],
        ['income', /\b(annual\s*income|family\s*income|income)\b|आय/i],
        ['pincode', /\b(pincode|pin\s*code|postal|zip)\b|पिन\s*कोड/i],
        ['fullAddress', /\b(address|pata|residence)\b|पता|पत्ता/i],
        ['district', /\bdistrict\b|जिला|जिल्हा/i],
        ['state', /\bstate\b|राज्य/i],
        ['name', /\b(name|naam|surname|first\s*name|middle\s*name|last\s*name)\b|नाम|नाव/i],
        ['panNumber', /\bpan\b|permanent\s*account/i],
        ['passportNumber', /\bpassport\b/i],
      ];
      const fields = [];
      const unmatched = [];
      const unsupported = [];
      collectAccessibleElements(document).forEach((el) => {
        const elType = (el.type || '').toLowerCase();
        if (el.disabled || el.readOnly || ['hidden', 'password', 'submit', 'button', 'reset'].includes(elType)) return;
        if (!isElementVisible(el)) return;
        const label = getDirectElementLabel(el);
        if (elType === 'file') {
          let attachmentHint = 'documentPdf';
          if (/\b(sign|signature|hastakshar)\b|हस्ताक्षर/i.test(label)) attachmentHint = 'signature';
          else if (/\b(photo|photograph|image|passport\s*size)\b|फोटो/i.test(label)) attachmentHint = 'photo';
          fields.push({
            key: 'attachment',
            attachmentHint,
            label: label.slice(0, 60),
            required: Boolean(el.required || el.getAttribute?.('aria-required') === 'true' || label.includes('*')),
          });
          return;
        }
        if (/\b(captcha|otp|cvv|password|billing|company|firm|school|college|bank|nominee|emergency|login\s*id|hint\s*question|hint\s*answer|passport\s*office|rpo)\b/i.test(label)) return;
        const match = rules.find(([, pattern]) => pattern.test(label));
        if (match) {
          const item = { key: match[0], required: Boolean(el.required || el.getAttribute?.('aria-required') === 'true' || label.includes('*')) };
          if (match[0] === 'name') {
            if (/\b(middle\s*name)\b/i.test(label)) item.subKey = 'middleName';
            else if (/\b(surname|last\s*name)\b/i.test(label)) item.subKey = 'surname';
            else if (/\b(given\s*name|first\s*name)\b/i.test(label)) item.subKey = 'givenName';
          }
          fields.push(item);
        } else if (el.getAttribute?.('role') === 'combobox' && !el.options) {
          unsupported.push({ label: label.slice(0, 80), tag: 'combobox' });
        } else if (label.length >= 2 && label.length <= 120) {
          unmatched.push({ label: label.slice(0, 80), tag: (el.tagName || 'input').toLowerCase() });
        }
      });
      const pageKey = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : '';
      return { ok: true, fields, unmatched, unsupported, pageKey };
    }

    if (msg?.type === 'FORMMITRA_TEACH_PICK') {
      return { ok: true, armed: true };
    }

    if (msg?.type !== 'FORMMITRA_FILL' || !msg.payload) return null;

    const d = msg.payload;
    const learnedMap = d.learnedMap || {};
    const replaceExisting = Boolean(msg.replaceExisting);
    const inputs = collectAccessibleElements(document);

    let filledCount = 0;
    let attachedCount = 0;
    let preservedCount = 0;
    let failedCount = 0;
    let unsupportedCount = 0;
    let cascadeTriggered = false;
    const batchUndo = [];
    const appliedCheckQueue = [];
    const filledRadioGroups = new Set();

    inputs.forEach((el) => {
      if (el.disabled || el.readOnly) return;
      const type = (el.type || '').toLowerCase();
      if (['hidden', 'password', 'submit', 'button', 'reset', 'checkbox'].includes(type)) {
        return;
      }
      if (!isElementVisible(el)) return;

      const label = getDirectElementLabel(el);

      if (type === 'file') {
        const prepared = d.preparedFiles || {};
        let fileSpec = null;
        if (/\b(sign|signature|hastakshar)\b|हस्ताक्षर/i.test(label)) fileSpec = prepared.signature;
        else if (/\b(photo|photograph|image|passport\s*size)\b|फोटो/i.test(label)) fileSpec = prepared.photo;
        else if (/\b(aadhaar|pan|id|document|certificate|pdf)\b/i.test(label)) fileSpec = prepared.documentPdf;
        if (fileSpec && attachPreparedFileToInput(el, fileSpec)) {
          attachedCount++;
          flashHighlight(el, '#DBEAFE');
        }
        return;
      }

      // Security & non-applicant exclusions (must stop early, never fall through!)
      if (/\b(captcha|otp|cvv|credit\s*card|debit\s*card|atm\s*card|password|security\s*code|verification\s*code|billing|company|firm|organization|school|college|exam|bank|nominee|emergency|login\s*id|hint\s*question|hint\s*answer|passport\s*office|rpo)\b/i.test(label)) {
        return;
      }

      // Radio Buttons (Gender — strict word boundary on \bling\b!)
      if (type === 'radio') {
        const nameAndGroup = ((el.name || '') + ' ' + label).toLowerCase();
        if (/\b(gender|sex|ling)\b/i.test(nameAndGroup) && d.gender) {
          const groupKey = el.name || nameAndGroup;
          if (filledRadioGroups.has(groupKey)) return;

          if (!replaceExisting && el.name) {
            const existingChecked = document.querySelector(
              `input[type="radio"][name="${CSS.escape(el.name)}"]:checked`
            );
            if (existingChecked) {
              preservedCount++;
              filledRadioGroups.add(groupKey);
              return;
            }
          }

          const gTarget = d.gender.toLowerCase();
          const radioVal = (el.value || '').toLowerCase().trim();
          const radioLbl = (el.closest('label')?.innerText || '').toLowerCase().trim();

          const isMatch =
            radioLbl === gTarget ||
            radioVal === gTarget ||
            (gTarget === 'male' && (radioVal === 'm' || /\bmale\b/.test(radioLbl))) ||
            (gTarget === 'female' && (radioVal === 'f' || /\bfemale\b/.test(radioLbl))) ||
            (gTarget === 'transgender' && (radioVal === 't' || radioVal === 'o' || /\btransgender\b/.test(radioLbl)));

          if (isMatch) {
            batchUndo.push({ el, type: 'radio', prevChecked: el.checked });
            el.checked = true;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('click', { bubbles: true }));
            flashHighlight(el);
            filledCount++;
            filledRadioGroups.add(groupKey);
          }
        }
        return;
      }

      // Preserve non-empty fields unless operator explicitly chose replaceExisting
      const currentVal = (el.value || '').trim();
      const isUnselectedSelect = el.tagName === 'SELECT' && (!currentVal || el.selectedIndex === 0 && !currentVal);
      if (!replaceExisting && currentVal.length > 0 && !isUnselectedSelect) {
        preservedCount++;
        return;
      }

      let valueToFill = '';

      // Relation & document ID fields MUST match & terminate cleanly even when value is missing (prevents falling back to Applicant Name!)
      // Guard: "Name as per PAN / Passport" has "name" in label -> never insert ID number into a Name field!
      const isNamePrompt = /\b(name|naam)\b/i.test(label) && !/\b(number|no)\b/i.test(label);

      if (/\b(father|pita|guardian|parent)\b/i.test(label)) {
        if (!d.fatherName) return;
        valueToFill = d.fatherName;
      } else if (/\b(husband|spouse|pati|wife)\b/i.test(label)) {
        if (!d.husbandName) return;
        valueToFill = d.husbandName;
      } else if (/\b(mother|mata)\b/i.test(label)) {
        if (!d.motherName) return;
        valueToFill = d.motherName;
      } else if (!isNamePrompt && /\b(pan\s*number|pan\s*no|permanent\s*account|\bpan\b)\b/i.test(label)) {
        if (!d.panNumber) return;
        valueToFill = d.panNumber;
      } else if (!isNamePrompt && /\b(passport\s*number|passport\s*no)\b/i.test(label)) {
        if (!d.passportNumber) return;
        valueToFill = d.passportNumber;
      } else if (/\b(expiry|valid\s*till|date\s*of\s*expiry)\b/i.test(label)) {
        if (!d.passportExpiry) return;
        if (type === 'date' && /^\d{2}-\d{2}-\d{4}$/.test(d.passportExpiry)) {
          const [dd, mm, yyyy] = d.passportExpiry.split('-');
          valueToFill = `${yyyy}-${mm}-${dd}`;
        } else if (/\/|\bdd\s*\/\s*mm\b/i.test(label)) {
          valueToFill = d.passportExpiry.replace(/-/g, '/');
        } else {
          valueToFill = d.passportExpiry;
        }
      } else if (/\b(middle\s*name)\b/i.test(label)) {
        if (!d.middleName) return;
        valueToFill = d.middleName;
      } else if (/\b(surname|last\s*name)\b/i.test(label)) {
        if (!d.surname) return;
        valueToFill = d.surname;
      } else if (/\b(given\s*name|first\s*name)\b/i.test(label)) {
        if (!d.givenName) return;
        valueToFill = d.givenName;
      } else if (!isNamePrompt && /\b(aadhaar|aadhar|uid)\b/i.test(label)) {
        if (!d.aadhaarNumber) return;
        valueToFill = d.aadhaarNumber.replace(/\s+/g, '');
      } else if (/\b(pincode|pin\s*code|postal|zip)\b/i.test(label)) {
        if (!d.pincode) return;
        valueToFill = d.pincode;
      } else if (el.tagName === 'SELECT' && /\b(birth\s*day|dob\s*day|\bday\b)\b/i.test(label) && !/month|year/i.test(label)) {
        if (!d.dob || !/^\d{2}-\d{2}-\d{4}$/.test(d.dob)) return;
        const ddNum = String(Number(d.dob.split('-')[0]));
        const ddPad = d.dob.split('-')[0];
        if (matchSelectOption(el, ddPad) || matchSelectOption(el, ddNum)) {
          batchUndo.push({ el, type: 'select', prevValue: el.value });
          filledCount++;
          flashHighlight(el);
        }
        return;
      } else if (el.tagName === 'SELECT' && /\b(birth\s*month|dob\s*month|\bmonth\b)\b/i.test(label) && !/day|year/i.test(label)) {
        if (!d.dob || !/^\d{2}-\d{2}-\d{4}$/.test(d.dob)) return;
        const mmNum = Number(d.dob.split('-')[1]);
        const mmPad = d.dob.split('-')[1];
        const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
        const mFull = months[mmNum - 1] || '';
        const mShort = mFull.slice(0, 3);
        if (matchSelectOption(el, mmPad) || matchSelectOption(el, String(mmNum)) || (mFull && matchSelectOption(el, mFull)) || (mShort && matchSelectOption(el, mShort))) {
          batchUndo.push({ el, type: 'select', prevValue: el.value });
          filledCount++;
          flashHighlight(el);
        }
        return;
      } else if (el.tagName === 'SELECT' && /\b(birth\s*year|dob\s*year|\byear\b)\b/i.test(label) && !/day|month/i.test(label)) {
        if (!d.dob || !/^\d{2}-\d{2}-\d{4}$/.test(d.dob)) return;
        const yyyy = d.dob.split('-')[2];
        if (matchSelectOption(el, yyyy)) {
          batchUndo.push({ el, type: 'select', prevValue: el.value });
          filledCount++;
          flashHighlight(el);
        }
        return;
      } else if (/\b(dob|date\s*of\s*birth|birth\s*date|janm)\b/i.test(label)) {
        if (!d.dob) return;
        if (/^\d{2}-\d{2}-\d{4}$/.test(d.dob)) {
          const [dd, mm, yyyy] = d.dob.split('-');
          if (type === 'date' || /\byyyy[\s\-]+mm[\s\-]+dd\b/i.test(label)) {
            valueToFill = `${yyyy}-${mm}-${dd}`;
          } else if (/\byyyy\s*\/\s*mm\s*\/\s*dd\b/i.test(label)) {
            valueToFill = `${yyyy}/${mm}/${dd}`;
          } else if (/\bdd[\s\-]+mm[\s\-]+yyyy\b/i.test(label) && !/\bdd\s*\/\s*mm\b/i.test(label)) {
            valueToFill = d.dob;
          } else {
            valueToFill = d.dob.replace(/-/g, '/');
          }
        } else {
          valueToFill = d.dob;
        }
      } else if (/\b(gender|sex|ling)\b/i.test(label)) {
        if (!d.gender) return;
        valueToFill = d.gender;
      } else if (/\b(mobile|phone|mob\s*no|contact\s*no)\b|मोबाइल/i.test(label)) {
        if (!d.mobile) return;
        valueToFill = d.mobile;
      } else if (/\b(e-?mail)\b|ईमेल/i.test(label)) {
        if (!d.email) return;
        valueToFill = d.email;
      } else if (/\b(caste|category|social\s*category)\b|जाति|वर्ग/i.test(label)) {
        if (!d.category) return;
        valueToFill = d.category;
      } else if (/\b(qualification|education)\b|शैक्षणिक/i.test(label)) {
        if (!d.qualification) return;
        valueToFill = d.qualification;
      } else if (/\b(annual\s*income|family\s*income|income)\b|आय/i.test(label)) {
        if (!d.income) return;
        valueToFill = d.income;
      } else if (/\b(district|jila|zila)\b/i.test(label)) {
        if (!d.district) return;
        valueToFill = d.district;
      } else if (/\b(state|rajya)\b/i.test(label)) {
        if (!d.state) return;
        valueToFill = d.state;
      } else if (/\b(address\s*line\s*2|addr\s*2|address2|landmark)\b/i.test(label)) {
        // Line 2 gets landmark/locality only, never duplicate fullAddress from Line 1!
        valueToFill = d.landmark || d.locality || '';
        if (!valueToFill) return;
      } else if (/\b(address\s*line\s*3|addr\s*3|address3)\b/i.test(label)) {
        return;
      } else if (/\b(address|address\s*line\s*1|addr\s*1|address1|pata|street|house)\b/i.test(label)) {
        if (!d.fullAddress) return;
        valueToFill = d.fullAddress;
      } else if (/\b(candidate|applicant|full\s*name|your\s*name|name|naam)\b/i.test(label)) {
        if (!d.name) return;
        valueToFill = d.name;
      } else {
        const mappedKey = learnedMap[label.slice(0, 80)] || learnedMap[label];
        if (mappedKey && d[mappedKey]) {
          valueToFill = mappedKey === 'dob' && type !== 'date' ? String(d[mappedKey]).replace(/-/g, '/') : String(d[mappedKey]);
        }
      }

      if (!valueToFill) return;

      const prevValue = el.value;
      let success = false;
      if (el.tagName === 'SELECT') {
        success = matchSelectOption(el, valueToFill);
        if (success && /\b(state|rajya|country|district|jila|zila)\b/i.test(label)) {
          cascadeTriggered = true;
        }
      } else if (el.getAttribute?.('role') === 'combobox') {
        success = clickAndSelectCombobox(el, valueToFill);
        if (success) cascadeTriggered = true;
        else unsupportedCount++;
      } else {
        setNativeValue(el, valueToFill);
        success = true;
      }

      if (success) {
        batchUndo.push({ el, type: (el.tagName || 'input').toLowerCase(), prevValue });
        appliedCheckQueue.push({ el, isCombobox: el.getAttribute?.('role') === 'combobox', intended: String(valueToFill) });
        filledCount++;
        flashHighlight(el);
      }
    });

    // Synchronous Read-Back verification: confirm controls did not immediately clear/reject applied values
    for (const item of appliedCheckQueue) {
      if (item.isCombobox) continue;
      const retained = String(item.el.value || '').trim();
      if (!retained) {
        filledCount = Math.max(0, filledCount - 1);
        failedCount++;
      }
    }

    if (batchUndo.length > 0) {
      window.__formMitraUndoStack.push(batchUndo);
    }

    return {
      ok: filledCount > 0 || attachedCount > 0,
      filledCount,
      attachedCount,
      preservedCount,
      failedCount,
      unsupportedCount,
      cascadeTriggered,
      canUndo: window.__formMitraUndoStack.length > 0,
      reason: filledCount === 0 && attachedCount === 0 ? 'no_matching_fields' : undefined,
    };
  }

  function waitForDomSettle(timeoutMs = 750) {
    return new Promise((resolve) => {
      if (typeof MutationObserver !== 'function' || !document?.body) {
        setTimeout(resolve, 120);
        return;
      }
      let idleTimer = setTimeout(done, Math.min(250, timeoutMs));
      const maxTimer = setTimeout(done, timeoutMs);
      const observer = new MutationObserver(() => {
        clearTimeout(idleTimer);
        idleTimer = setTimeout(done, 180);
      });
      function done() {
        observer.disconnect();
        clearTimeout(idleTimer);
        clearTimeout(maxTimer);
        resolve();
      }
      observer.observe(document.body, { childList: true, subtree: true });
    });
  }

  async function handleFormMitraMessageAsync(msg) {
    if (!isTrustedFrame()) return null;
    if (msg?.type === 'FORMMITRA_TEACH_PICK') {
      if (typeof document?.addEventListener !== 'function') return { ok: false };
      return new Promise((resolve) => {
        const cleanup = () => {
          document.removeEventListener('click', onClick, true);
        };
        const timer = setTimeout(() => { cleanup(); resolve({ ok: false, reason: 'timeout' }); }, 15000);
        const onClick = (ev) => {
          const el = ev.target?.closest?.('input, select, textarea, [role="combobox"]');
          if (!el) return;
          ev.preventDefault();
          ev.stopPropagation();
          clearTimeout(timer);
          cleanup();
          const label = getDirectElementLabel(el);
          flashHighlight(el, '#FEF3C7');
          resolve({
            ok: Boolean(label),
            label: label.slice(0, 80),
            tag: (el.tagName || 'input').toLowerCase(),
            pageKey: typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : '',
          });
        };
        document.addEventListener('click', onClick, true);
      });
    }

    const res1 = handleFormMitraMessage(msg);
    if (msg?.type !== 'FORMMITRA_FILL' || !res1?.cascadeTriggered) {
      return res1;
    }

    // Pass 2 after dependent State -> District / Block AJAX options populate
    await waitForDomSettle(850);
    const res2 = handleFormMitraMessage({ ...msg, replaceExisting: false });
    if (!res2) return res1;
    return {
      ok: Boolean(res1.ok || res2.ok),
      filledCount: (res1.filledCount || 0) + (res2.filledCount || 0),
      attachedCount: (res1.attachedCount || 0) + (res2.attachedCount || 0),
      preservedCount: res2.preservedCount || res1.preservedCount || 0,
      failedCount: (res1.failedCount || 0) + (res2.failedCount || 0),
      unsupportedCount: Math.max(res1.unsupportedCount || 0, res2.unsupportedCount || 0),
      canUndo: Boolean(res1.canUndo || res2.canUndo),
      reason: (res1.filledCount || 0) + (res2.filledCount || 0) + (res1.attachedCount || 0) + (res2.attachedCount || 0) === 0 ? 'no_matching_fields' : undefined,
    };
  }

  window.__formMitraHandle = handleFormMitraMessage;
  window.__formMitraHandleAsync = handleFormMitraMessageAsync;

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      const isSubFrame = typeof window !== 'undefined' && Boolean(window.top) && window !== window.top;
      if (msg?.async) {
        handleFormMitraMessageAsync(msg).then((res) => {
          if (!res) return;
          if (isSubFrame) {
            const hasFill = (res.filledCount || 0) > 0 || (res.attachedCount || 0) > 0 || (res.preservedCount || 0) > 0;
            if (!hasFill && msg?.type === 'FORMMITRA_FILL') return;
          }
          sendResponse(res);
        });
        return true;
      }

      const res = handleFormMitraMessage(msg);
      if (!res) return;
      if (isSubFrame) {
        const hasInspect = msg?.type === 'FORMMITRA_INSPECT' && ((res.fields?.length || 0) > 0 || (res.unmatched?.length || 0) > 0);
        const hasFill = msg?.type === 'FORMMITRA_FILL' && ((res.filledCount || 0) > 0 || (res.attachedCount || 0) > 0 || (res.preservedCount || 0) > 0);
        const hasUndo = msg?.type === 'FORMMITRA_UNDO' && (res.undoneCount || 0) > 0;
        if (!hasInspect && !hasFill && !hasUndo) return;
      }
      sendResponse(res);
    });
  }
})();
