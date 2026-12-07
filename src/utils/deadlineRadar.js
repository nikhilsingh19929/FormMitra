const DEADLINE_STORAGE_KEY = 'fm_custom_deadlines_v1';

export const BUILTIN_PORTAL_DEADLINES = [
  {
    id: 'builtin-ssc',
    title: 'SSC One-Time Registration & Exam Calendar',
    category: 'Central Govt',
    url: 'https://ssc.gov.in/',
    lastDate: '',
    statusNote: 'OTR open year-round • Check active exam calendar',
    feeNote: 'Gen/OBC ₹100 • SC/ST/Women ₹0',
  },
  {
    id: 'builtin-parivahan',
    title: 'Parivahan Sarathi DL / Learner Renewal',
    category: 'Transport',
    url: 'https://parivahan.gov.in/',
    lastDate: '',
    statusNote: 'Rolling statewise applications',
    feeNote: 'State fee applies',
  },
  {
    id: 'builtin-pan-nsdl',
    title: 'Protean (NSDL) New PAN / Correction',
    category: 'Tax & ID',
    url: 'https://www.onlineservices.nsdl.com/paam/endUserRegisterContact.html',
    lastDate: '',
    statusNote: 'Open daily • Aadhaar e-KYC enabled',
    feeNote: 'Indian resident ₹107',
  },
  {
    id: 'builtin-uidai',
    title: 'myAadhaar Free Online Document Update',
    category: 'UIDAI',
    url: 'https://myaadhaar.uidai.gov.in/',
    lastDate: '',
    statusNote: 'Check myAadhaar portal for current free window',
    feeNote: 'Online update / ₹50 biometric',
  },
  {
    id: 'builtin-voter',
    title: 'ECI Form 6 / 8 New Voter & Correction',
    category: 'Election',
    url: 'https://voters.eci.gov.in/',
    lastDate: '',
    statusNote: 'Continuous electoral roll revision open',
    feeNote: 'Free service',
  },
  {
    id: 'builtin-scholarships',
    title: 'National Scholarship Portal (NSP) OTR & Schemes',
    category: 'Scholarship',
    url: 'https://scholarships.gov.in/',
    lastDate: '',
    statusNote: 'Fresh & Renewal OTR open by state cycle',
    feeNote: 'No portal fee',
  },
];

function safeStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadCustomDeadlines(storage = safeStorage()) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(DEADLINE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomDeadlines(list, storage = safeStorage()) {
  if (!storage) return;
  try {
    storage.setItem(DEADLINE_STORAGE_KEY, JSON.stringify((list || []).slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}

export function daysRemaining(lastDateStr, now = Date.now()) {
  if (!lastDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(lastDateStr)) return null;
  const target = new Date(`${lastDateStr}T00:00:00`);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (!Number.isFinite(target.getTime())) return null;
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

export function combineAndSortDeadlines(customList = [], now = Date.now()) {
  const combined = [
    ...(customList || []).map((item) => ({ ...item, custom: true })),
    ...BUILTIN_PORTAL_DEADLINES.map((item) => ({ ...item, custom: false })),
  ].map((item) => ({
    ...item,
    daysLeft: daysRemaining(item.lastDate, now),
  }));

  return combined.sort((a, b) => {
    const aHas = a.daysLeft != null;
    const bHas = b.daysLeft != null;
    if (aHas && bHas) {
      const aExpired = a.daysLeft < 0;
      const bExpired = b.daysLeft < 0;
      if (aExpired !== bExpired) return aExpired ? 1 : -1;
      return a.daysLeft - b.daysLeft;
    }
    if (aHas) return -1;
    if (bHas) return 1;
    return 0;
  });
}
