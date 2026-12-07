/**
 * Hindi / Hinglish Voice Command Parser & SpeechRecognition wrapper (Web Speech API, hi-IN).
 * Pure parser runs deterministically in Node tests and browser without network dependencies.
 */

export function parseHindiVoiceCommand(transcript = '') {
  const raw = String(transcript || '').trim();
  const norm = raw.toLowerCase();
  if (!norm) return { kind: 'unknown', raw };

  // Field dictation patterns: "नाम राहुल शर्मा", "पिता का नाम ...", "मोबाइल 9876543210"
  const mobileMatch = raw.match(/(?:मोबाइल|mobile|phone|फोन)\s*(?:नंबर|number)?\s*[:\-]?\s*([0-9\s]{10,13})/i);
  if (mobileMatch) {
    const digits = mobileMatch[1].replace(/\D/g, '').slice(-10);
    if (digits.length === 10) return { kind: 'set_field', field: 'mobile', value: digits, raw };
  }

  const fatherMatch = raw.match(/(?:पिता\s*का\s*नाम|father\s*name)\s*[:\-]?\s*(.+)$/i);
  if (fatherMatch && fatherMatch[1].trim().length >= 2) {
    return { kind: 'set_field', field: 'fatherName', value: fatherMatch[1].trim(), raw };
  }

  const nameMatch = raw.match(/^(?:मेरा\s*)?(?:नाम|name)\s*[:\-]?\s*(.+)$/i);
  if (nameMatch && nameMatch[1].trim().length >= 2) {
    return { kind: 'set_field', field: 'name', value: nameMatch[1].trim(), raw };
  }

  // Action commands
  if (/(?:फॉर्म\s*भर|ऑटो\s*फिल|fill\s*form|confirm\s*and\s*fill|फॉर्म\s*लगा)/i.test(norm)) {
    return { kind: 'action', action: 'fill_form', raw };
  }
  if (/(?:सब\s*कॉपी|सभी\s*कॉपी|कॉपी\s*कर|copy\s*all)/i.test(norm)) {
    return { kind: 'action', action: 'copy_all', raw };
  }
  if (/(?:साफ\s*कर|साफ़\s*कर|नया\s*कस्टमर|clear\s*all|reset)/i.test(norm)) {
    return { kind: 'action', action: 'clear_all', raw };
  }
  if (/(?:कमाई|हिसाब|खाता|पेमेंट|ledger|earnings)/i.test(norm)) {
    return { kind: 'action', action: 'open_ledger', raw };
  }
  if (/(?:डेडलाइन|तारीख|अंतिम\s*तिथि|deadline|last\s*date|परीक्षा\s*तारीख)/i.test(norm)) {
    return { kind: 'action', action: 'open_radar', raw };
  }

  // Tool navigation commands
  if (/(?:आधार|पैन|पासपोर्ट|फॉर्म\s*भरना|id\s*read|aadhaar|pan\b)/i.test(norm)) {
    return { kind: 'tool', tool: 'aadhaar', raw };
  }
  if (/(?:फोटो|साइन|हस्ताक्षर|photo|signature)/i.test(norm)) {
    return { kind: 'tool', tool: 'photo', raw };
  }
  if (/(?:पीवीसी|पvc|प्रिंट|pvc|print\s*sheet)/i.test(norm)) {
    return { kind: 'tool', tool: 'pvc', raw };
  }
  if (/(?:पीडीएफ|pdf\s*छोटा|shrink|compress)/i.test(norm)) {
    return { kind: 'tool', tool: 'pdf', raw };
  }
  if (/(?:स्कैनर|स्कैन|scanner|whatsapp\s*scan)/i.test(norm)) {
    return { kind: 'tool', tool: 'scanner', raw };
  }
  if (/(?:एक्सेल|नोट|वर्ड|बिल|लिस्ट|excel|word|note\b)/i.test(norm)) {
    return { kind: 'tool', tool: 'note_excel', raw };
  }

  return { kind: 'unknown', raw };
}

export function isVoiceSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function startHindiVoiceRecognition({ onResult, onError, onEnd, lang = 'hi-IN' } = {}) {
  if (typeof window === 'undefined') return null;
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) return null;
  const rec = new Rec();
  rec.lang = lang;
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  rec.onresult = (ev) => {
    const transcript = ev?.results?.[0]?.[0]?.transcript || '';
    onResult?.(transcript, parseHindiVoiceCommand(transcript));
  };
  rec.onerror = (ev) => onError?.(ev?.error || 'speech_error');
  rec.onend = () => onEnd?.();
  rec.start();
  return rec;
}
