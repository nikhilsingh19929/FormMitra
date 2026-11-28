/**
 * FormMitra Semantic Form Filler (Strict Matching, Preserve Existing Values, & Undo Support)
 * Never overwrites already-filled boxes unless replaceExisting is true.
 * Never touches passwords, OTPs, CAPTCHAs, billing/mother/school fields.
 */
(function () {
  if (window.__formMitraInjected) return;
  window.__formMitraInjected = true;
  window.__formMitraUndoStack = [];

  function getDirectElementLabel(el) {
    const parts = [];
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) parts.push(lbl.innerText);
    }
    const parentLabel = el.closest('label');
    if (parentLabel) parts.push(parentLabel.innerText);

    if (el.previousElementSibling && /^(LABEL|SPAN|STRONG|B|P)$/i.test(el.previousElementSibling.tagName)) {
      parts.push(el.previousElementSibling.innerText);
    }

    const td = el.closest('td');
    if (td) {
      const inputsInTd = td.querySelectorAll('input:not([type="hidden"]), select, textarea');
      if (inputsInTd.length === 1) {
        if (td.innerText.trim().length > 0 && td.innerText.trim().length < 90) {
          parts.push(td.innerText);
        }
        const prevCell = td.previousElementSibling;
        if (prevCell && prevCell.querySelectorAll('input, select, textarea').length === 0) {
          if (prevCell.innerText.trim().length < 90) parts.push(prevCell.innerText);
        }
      }
    } else {
      const group = el.closest('.form-group, .field, .input-group, div');
      if (group) {
        const inputsInGroup = group.querySelectorAll(
          'input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea'
        );
        if (inputsInGroup.length === 1 && group.innerText.trim().length < 90) {
          parts.push(group.innerText);
        }
      }
    }

    parts.push(el.getAttribute('aria-label') || '');
    parts.push(el.getAttribute('placeholder') || '');
    parts.push(el.name || '');
    parts.push(el.id || '');
    return parts.join(' ').replace(/\s+/g, ' ').toLowerCase();
  }

  function setNativeValue(el, value) {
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
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function matchSelectOption(selectEl, targetValue) {
    if (!targetValue) return false;
    const normTarget = targetValue.toLowerCase().trim();
    for (const opt of selectEl.options) {
      const txt = (opt.text || '').toLowerCase().trim();
      const val = (opt.value || '').toLowerCase().trim();
      if (!val && !txt) continue;
      if (txt === normTarget || val === normTarget || (normTarget.length > 2 && txt.includes(normTarget))) {
        setNativeValue(selectEl, opt.value);
        return true;
      }
    }
    return false;
  }

  function flashHighlight(el, color = '#ECFDF5') {
    const target = el.type === 'radio' ? el.closest('label') || el.parentElement || el : el;
    const prevBg = target.style.backgroundColor;
    target.style.backgroundColor = color;
    target.style.transition = 'background-color 0.4s ease';
    setTimeout(() => {
      target.style.backgroundColor = prevBg;
    }, 1800);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'FORMMITRA_UNDO') {
      const lastBatch = window.__formMitraUndoStack.pop();
      if (!lastBatch || !lastBatch.length) {
        sendResponse({ ok: false, undoneCount: 0 });
        return;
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
      sendResponse({ ok: true, undoneCount });
      return;
    }

    if (msg?.type === 'FORMMITRA_INSPECT') {
      const rules = [
        ['fatherName', /\b(father|pita|guardian)\b|पिता|वडील/i],
        ['husbandName', /\b(husband|spouse|pati)\b|पति/i],
        ['motherName', /\b(mother|mata)\b|माता|आईचे/i],
        ['dob', /\b(dob|birth|janm)\b|जन्म/i],
        ['gender', /\b(gender|sex|ling)\b|लिंग/i],
        ['pincode', /\b(pincode|pin\s*code|postal|zip)\b|पिन\s*कोड/i],
        ['fullAddress', /\b(address|pata|residence)\b|पता|पत्ता/i],
        ['district', /\bdistrict\b|जिला|जिल्हा/i],
        ['state', /\bstate\b|राज्य/i],
        ['name', /\b(name|naam|surname)\b|नाम|नाव/i],
        ['panNumber', /\bpan\b|permanent\s*account/i],
        ['passportNumber', /\bpassport\b/i],
      ];
      const fields = [];
      document.querySelectorAll('input, textarea, select').forEach(el => {
        if (el.disabled || el.readOnly || ['hidden', 'password', 'file', 'submit', 'button', 'reset'].includes((el.type || '').toLowerCase())) return;
        const label = getDirectElementLabel(el);
        if (/\b(captcha|otp|cvv|password|billing|company|firm|school|college|bank|nominee|emergency)\b/i.test(label)) return;
        const match = rules.find(([, pattern]) => pattern.test(label));
        if (match) fields.push({ key: match[0], required: Boolean(el.required || el.getAttribute('aria-required') === 'true' || label.includes('*')) });
      });
      sendResponse({ ok: true, fields });
      return;
    }

    if (msg?.type !== 'FORMMITRA_FILL' || !msg.payload) return;

    const d = msg.payload;
    const replaceExisting = Boolean(msg.replaceExisting);
    const inputs = document.querySelectorAll('input, textarea, select');

    let filledCount = 0;
    let preservedCount = 0;
    const batchUndo = [];
    const filledRadioGroups = new Set();

    inputs.forEach((el) => {
      if (el.disabled || el.readOnly) return;
      const type = (el.type || '').toLowerCase();
      if (['hidden', 'password', 'file', 'submit', 'button', 'reset', 'checkbox'].includes(type)) {
        return;
      }

      const label = getDirectElementLabel(el);

      // Security & non-applicant exclusions (must stop early, never fall through!)
      if (/\b(captcha|otp|cvv|credit\s*card|debit\s*card|atm\s*card|password|security\s*code|verification\s*code|billing|company|firm|organization|school|college|exam|bank|nominee|emergency)\b/i.test(label)) {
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
        if (type === 'date' && /^\d{2}-\d{2}-\d{4}$/.test(d.dob)) {
          const [dd, mm, yyyy] = d.dob.split('-');
          valueToFill = `${yyyy}-${mm}-${dd}`;
        } else if (/\/|\bdd\s*\/\s*mm\b/i.test(label)) {
          valueToFill = d.dob.replace(/-/g, '/');
        } else {
          valueToFill = d.dob;
        }
      } else if (/\b(gender|sex|ling)\b/i.test(label)) {
        if (!d.gender) return;
        valueToFill = d.gender;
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
      }

      if (!valueToFill) return;

      const prevValue = el.value;
      let success = false;
      if (el.tagName === 'SELECT') {
        success = matchSelectOption(el, valueToFill);
      } else {
        setNativeValue(el, valueToFill);
        success = true;
      }

      if (success) {
        batchUndo.push({ el, type: el.tagName.toLowerCase(), prevValue });
        filledCount++;
        flashHighlight(el);
      }
    });

    if (batchUndo.length > 0) {
      window.__formMitraUndoStack.push(batchUndo);
    }

    sendResponse({
      ok: filledCount > 0,
      filledCount,
      preservedCount,
      canUndo: window.__formMitraUndoStack.length > 0,
      reason: filledCount === 0 ? 'no_matching_fields' : undefined,
    });
  });
})();
