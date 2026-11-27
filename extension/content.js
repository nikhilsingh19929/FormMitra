/**
 * FormMitra Semantic Form Filler (Runs only when operator clicks "1-Click Fill Open Portal")
 * Strictly scopes labels per-input (prevents cross-column table leakage) and supports radio buttons + selects + Aadhaar UID.
 */
(function () {
  if (window.__formMitraInjected) return;
  window.__formMitraInjected = true;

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

    // Table cell scoping: check own <td> text or immediate previous <td>/<th> label cell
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
      // Div/flex scoping: only inherit parent text if parent wraps a single field
      const group = el.closest('.form-group, .field, .input-group, div');
      if (group) {
        const inputsInGroup = group.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea');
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
    const proto = el.tagName === 'TEXTAREA'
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

  function flashHighlight(el) {
    const target = el.type === 'radio' ? el.closest('label') || el.parentElement || el : el;
    const prevBg = target.style.backgroundColor;
    target.style.backgroundColor = '#ECFDF5';
    target.style.transition = 'background-color 0.4s ease';
    setTimeout(() => {
      target.style.backgroundColor = prevBg;
    }, 1800);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== 'FORMMITRA_FILL' || !msg.payload) return;

    const d = msg.payload;
    const inputs = document.querySelectorAll('input, textarea, select');
    let filledCount = 0;

    inputs.forEach((el) => {
      if (el.disabled || el.readOnly) return;
      const type = (el.type || '').toLowerCase();
      if (['hidden', 'password', 'file', 'submit', 'button', 'reset', 'checkbox'].includes(type)) {
        return;
      }

      const label = getDirectElementLabel(el);

      // Security & anti-spam exclusions
      if (/(captcha|otp|cvv|card|password|security\s*code|verification\s*code)/i.test(label)) {
        return;
      }

      // Handle Radio Buttons (Gender)
      if (type === 'radio') {
        const nameAndGroup = ((el.name || '') + ' ' + label).toLowerCase();
        if (/(gender|sex|ling)/i.test(nameAndGroup) && d.gender) {
          const gTarget = d.gender.toLowerCase(); // 'male' | 'female' | 'transgender'
          const radioVal = (el.value || '').toLowerCase().trim();
          const radioLbl = (el.closest('label')?.innerText || '').toLowerCase().trim();

          const isMatch =
            radioLbl === gTarget ||
            radioVal === gTarget ||
            (gTarget === 'male' && (radioVal === 'm' || /\bmale\b/.test(radioLbl))) ||
            (gTarget === 'female' && (radioVal === 'f' || /\bfemale\b/.test(radioLbl))) ||
            (gTarget === 'transgender' && (radioVal === 't' || radioVal === 'o' || /transgender/.test(radioLbl)));

          if (isMatch) {
            el.checked = true;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('click', { bubbles: true }));
            flashHighlight(el);
            filledCount++;
          }
        }
        return;
      }

      let valueToFill = '';

      if (/(father|pita|guardian)/i.test(label) && d.fatherName) {
        valueToFill = d.fatherName;
      } else if (/(husband|spouse|pati)/i.test(label) && d.husbandName) {
        valueToFill = d.husbandName;
      } else if (/(mother|mata)/i.test(label)) {
        // Do not overwrite mother's name with applicant or father's name
        return;
      } else if (/(aadhaar|aadhar|\buid\b)/i.test(label) && d.aadhaarNumber) {
        valueToFill = d.aadhaarNumber.replace(/\s+/g, '');
      } else if (/(pin\s*code|pincode|postal|zip)/i.test(label) && d.pincode) {
        valueToFill = d.pincode;
      } else if (/(dob|date of birth|birth\s*date|janm)/i.test(label) && d.dob) {
        if (type === 'date' && /^\d{2}-\d{2}-\d{4}$/.test(d.dob)) {
          const [dd, mm, yyyy] = d.dob.split('-');
          valueToFill = `${yyyy}-${mm}-${dd}`;
        } else {
          valueToFill = d.dob;
        }
      } else if (/(gender|sex|ling)/i.test(label) && d.gender) {
        valueToFill = d.gender;
      } else if (/(district|jila|zila)/i.test(label) && d.district) {
        valueToFill = d.district;
      } else if (/(state|rajya)/i.test(label) && d.state) {
        valueToFill = d.state;
      } else if (/(address|pata|street|house|locality)/i.test(label) && d.fullAddress) {
        valueToFill = d.fullAddress;
      } else if (/(candidate|applicant|full\s*name|your\s*name|\bname\b|naam)/i.test(label) && !/(school|college|exam|bank)/i.test(label) && d.name) {
        valueToFill = d.name;
      }

      if (!valueToFill) return;

      let success = false;
      if (el.tagName === 'SELECT') {
        success = matchSelectOption(el, valueToFill);
      } else {
        setNativeValue(el, valueToFill);
        success = true;
      }

      if (success) {
        filledCount++;
        flashHighlight(el);
      }
    });

    sendResponse({ ok: true, filledCount });
  });
})();
