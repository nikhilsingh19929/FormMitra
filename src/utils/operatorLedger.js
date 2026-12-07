const LEDGER_STORAGE_KEY = 'fm_operator_ledger_v1';

export const DEFAULT_SERVICE_PRESETS = [
  { id: 'form_fill', en: 'Form Fill', hi: 'फॉर्म भरना', defaultFee: 100 },
  { id: 'photo_sign', en: 'Photo & Sign', hi: 'फोटो व साइन', defaultFee: 30 },
  { id: 'pvc_print', en: 'PVC / ID Print', hi: 'PVC कार्ड प्रिंट', defaultFee: 50 },
  { id: 'pdf_scan', en: 'PDF / Scan', hi: 'PDF / स्कैन', defaultFee: 20 },
  { id: 'note_excel', en: 'Note → Excel/Word', hi: 'नोट → Excel/Word', defaultFee: 80 },
  { id: 'other', en: 'Other Job', hi: 'अन्य काम', defaultFee: 50 },
];

function safeStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadLedgerEntries(storage = safeStorage()) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(LEDGER_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLedgerEntries(entries, storage = safeStorage()) {
  if (!storage) return;
  try {
    storage.setItem(LEDGER_STORAGE_KEY, JSON.stringify((entries || []).slice(0, 500)));
  } catch {
    // Ignore storage quota errors
  }
}

export function addLedgerEntry(entries = [], { service = 'Form Fill', amount = 0, mode = 'cash', note = '', timestamp = Date.now() } = {}) {
  const numericAmount = Math.max(0, Math.round(Number(amount) || 0));
  const next = {
    id: `led-${timestamp}-${Math.random().toString(36).slice(2, 6)}`,
    service: String(service || 'Form Fill').trim().slice(0, 60),
    amount: numericAmount,
    mode: mode === 'upi' ? 'upi' : 'cash',
    note: String(note || '').trim().slice(0, 80),
    timestamp,
  };
  return [next, ...(entries || [])];
}

export function removeLedgerEntry(entries = [], id) {
  return (entries || []).filter((e) => e.id !== id);
}

export function summarizeLedger(entries = [], now = Date.now()) {
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const dayMs = startOfDay.getTime();
  const monthPrefix = new Date(now).toISOString().slice(0, 7);

  let todayTotal = 0;
  let todayCash = 0;
  let todayUpi = 0;
  let todayCount = 0;
  let monthTotal = 0;

  for (const e of entries || []) {
    const amt = Math.max(0, Number(e.amount) || 0);
    const ts = Number(e.timestamp) || 0;
    const ym = new Date(ts).toISOString().slice(0, 7);
    if (ym === monthPrefix) monthTotal += amt;
    if (ts >= dayMs) {
      todayTotal += amt;
      todayCount += 1;
      if (e.mode === 'upi') todayUpi += amt;
      else todayCash += amt;
    }
  }

  return { todayTotal, todayCash, todayUpi, todayCount, monthTotal };
}

export function exportLedgerCsv(entries = []) {
  const header = 'Date,Time,Service,Mode,Amount(INR),Note';
  const lines = (entries || []).map((e) => {
    const d = new Date(Number(e.timestamp) || Date.now());
    const date = d.toISOString().slice(0, 10);
    const time = d.toTimeString().slice(0, 5);
    const esc = (s) => `"${String(s || '').replace(/"/g, '""')}"`;
    return [date, time, esc(e.service), e.mode === 'upi' ? 'UPI' : 'Cash', Number(e.amount) || 0, esc(e.note)].join(',');
  });
  return [header, ...lines].join('\n');
}
