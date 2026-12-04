import { normalizeDate } from '../utils/documentReader.js';

export const HOUSEHOLD_ROLES = [
  { id: 'applicant', en: 'Applicant', hi: 'आवेदक' },
  { id: 'father', en: 'Father', hi: 'पिता' },
  { id: 'mother', en: 'Mother', hi: 'माता' },
  { id: 'spouse', en: 'Spouse', hi: 'पति / पत्नी' },
  { id: 'guardian', en: 'Guardian', hi: 'अभिभावक' },
];

export const PORTAL_WORKFLOWS = [
  {
    id: 'protean_pan',
    label: 'Protean PAN',
    match: /proteantech\.in|tin-nsdl/i,
    url: 'https://www.onlineservices.nsdl.com/paam/endUserRegisterContact.html',
    photoPresetId: 'pan_nsdl',
  },
  {
    id: 'utiitsl_pan',
    label: 'UTIITSL PAN',
    match: /utiitsl\.com/i,
    url: 'https://www.pan.utiitsl.com/PAN/',
    photoPresetId: 'pan_uti',
  },
  {
    id: 'ayushman_pmjay',
    label: 'Ayushman (PM-JAY)',
    match: /beneficiary\.nha\.gov\.in|pmjay\.gov\.in/i,
    url: 'https://beneficiary.nha.gov.in/',
    photoPresetId: 'ssc',
  },
  {
    id: 'voter_eci',
    label: 'Voter ID (ECI)',
    match: /voters\.eci\.gov\.in/i,
    url: 'https://voters.eci.gov.in/',
    photoPresetId: 'ssc',
  },
  {
    id: 'passport_seva',
    label: 'Passport Seva',
    match: /passportindia\.gov\.in/i,
    url: 'https://www.passportindia.gov.in/',
    photoPresetId: 'passport',
  },
  {
    id: 'ssc_portal',
    label: 'SSC Portal',
    match: /ssc\.gov\.in|ssc\.nic\.in/i,
    url: 'https://ssc.gov.in/',
    photoPresetId: 'ssc',
  },
  {
    id: 'parivahan',
    label: 'Parivahan (DL/RC)',
    match: /parivahan\.gov\.in/i,
    url: 'https://parivahan.gov.in/',
    photoPresetId: 'ssc',
  },
];

export function detectPortalWorkflow(pageKey = '') {
  const s = String(pageKey || '');
  const hit = PORTAL_WORKFLOWS.find((p) => p.match.test(s));
  if (hit) return hit;
  try {
    const host = s ? new URL(s).hostname.replace(/^www\./, '') : '';
    return {
      id: 'generic',
      label: host || 'Active Form Page',
      url: s,
      photoPresetId: null,
    };
  } catch {
    return { id: 'generic', label: 'Active Form Page', url: s, photoPresetId: null };
  }
}

export function computeFormSchemaHash(pageKey = '', fields = []) {
  const base = String(pageKey || '').toLowerCase().replace(/[?#].*$/, '');
  const sig = (fields || [])
    .map((f) => `${f.key || ''}:${f.subKey || ''}:${f.attachmentHint || ''}`)
    .sort()
    .join('|');
  let h = 2166136261;
  const input = `${base}#${sig}`;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Extracts structured citizen contact / demographic details from pasted Hinglish/English WhatsApp messages.
 * Strictly validates formats and never overwrites verified document identity facts.
 */
export function parseWhatsAppTextPacket(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return {};
  const out = {};

  const mobileMatch = text.match(/(?:\+91[\s-]*)?([6-9]\d{9})\b/);
  if (mobileMatch) out.mobile = mobileMatch[1];

  const emailMatch = text.match(/\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/);
  if (emailMatch) out.email = emailMatch[1].toLowerCase();

  const fatherMatch = text.match(/(?:father(?:'s)?\s*name|pita(?:\s*ka\s*naam)?|s\/o|पिता(?:\s*का\s*नाम)?)\s*[:\-–=]\s*([^\r\n,]{2,60})/i);
  if (fatherMatch) out.fatherName = fatherMatch[1].trim();

  const motherMatch = text.match(/(?:mother(?:'s)?\s*name|mata(?:\s*ka\s*naam)?|माता(?:\s*का\s*नाम)?)\s*[:\-–=]\s*([^\r\n,]{2,60})/i);
  if (motherMatch) out.motherName = motherMatch[1].trim();

  const catMatch = text.match(/\b(GENERAL|GEN|OBC|SC|ST|EWS|NT|VJNT|SBC)\b/i);
  if (catMatch) {
    const norm = catMatch[1].toUpperCase();
    out.category = norm === 'GEN' ? 'General' : norm;
  }

  const qualMatch = text.match(/(?:(?:qualification|edu(?:cation)?|passed|class|degree)\s*[:\-–=]?\s*)?\b(10th|12th|SSC|HSC|B\.?A\.?|B\.?Sc\.?|B\.?Com\.?|B\.?Tech\.?|M\.?Tech\.?|M\.?A\.?|Graduate|Post\s*Graduate|Diploma|ITI)\b/i);
  if (qualMatch) out.qualification = qualMatch[1].trim();

  const incomeMatch = text.match(/(?:income|salary|aay|आय)\s*[:\-–=]?\s*(?:rs\.?|₹)?\s*([\d,]{4,9})/i);
  if (incomeMatch) out.income = incomeMatch[1].replace(/,/g, '');

  const dobMatch = text.match(/(?:dob|birth)\s*[:\-–=]?\s*(\d{2}[\/.-]\d{2}[\/.-]\d{4}|\d{4}-\d{2}-\d{2})/i);
  if (dobMatch) {
    const n = normalizeDate(dobMatch[1]);
    if (n) out.dob = n;
  }

  const pinMatch = text.match(/\b([1-8]\d{5})\b/);
  if (pinMatch) out.pincode = pinMatch[1];

  return out;
}

/**
 * Partitions per-entry documents by assigned Household Role.
 * Returns primary Applicant docs, secondary family docs (Father/Mother/Spouse), and role-derived facts
 * so legitimate family packets resolve without false identityConflict blocking.
 */
export function partitionHouseholdDocs(docs = [], roleAssignments = {}) {
  const applicantDocs = [];
  const familyFacts = {};

  for (const d of docs || []) {
    if (!d) continue;
    const assigned = roleAssignments[d.entryId] || d.role || 'applicant';
    if (assigned === 'applicant') {
      applicantDocs.push(d);
    } else if (assigned === 'father' && d.name && !familyFacts.fatherName) {
      familyFacts.fatherName = d.name;
      if (d.fieldStatus?.name) familyFacts.fatherNameStatus = d.fieldStatus.name;
    } else if (assigned === 'mother' && d.name && !familyFacts.motherName) {
      familyFacts.motherName = d.name;
      if (d.fieldStatus?.name) familyFacts.motherNameStatus = d.fieldStatus.name;
    } else if (assigned === 'spouse' && d.name && !familyFacts.careOf) {
      familyFacts.careOf = d.name;
      familyFacts.careOfRaw = 'W/O';
    }
  }

  return { applicantDocs, familyFacts };
}

/**
 * Builds an isolated per-portal application snapshot separate from reusable Customer Facts.
 */
export function createApplicationJob({ portal, facts, preparedFiles = {}, roleAssignments = {} }) {
  return {
    id: `${portal?.id || 'generic'}-${Date.now()}`,
    portalId: portal?.id || 'generic',
    portalLabel: portal?.label || 'Active Form Page',
    factsSnapshot: facts ? { ...facts } : null,
    roleAssignments: { ...roleAssignments },
    attachments: { ...preparedFiles },
    updatedAt: Date.now(),
  };
}

/**
 * Generates a concise copyable WhatsApp message listing any missing customer fields/documents.
 */
export function buildMissingDocsWhatsAppReply({ portalTitle = '', missingLabels = [], facts = {}, lang = 'en' }) {
  const namePrefix = facts?.name ? (lang === 'hi' ? `${facts.name} जी, ` : `Hi ${facts.name}, `) : '';
  const cleanMissing = (missingLabels || []).filter(Boolean);
  if (lang === 'hi') {
    if (!cleanMissing.length) {
      return `${namePrefix}${portalTitle || 'आपके फॉर्म'} की मुख्य जानकारी मिल गई है। कृपया OTP / कन्फर्मेशन के लिए तैयार रहें।`;
    }
    return `${namePrefix}${portalTitle || 'फॉर्म'} पूरा करने के लिए कृपया ये विवरण / दस्तावेज़ WhatsApp पर भेजें:\n• ${cleanMissing.join('\n• ')}`;
  }
  if (!cleanMissing.length) {
    return `${namePrefix}we have your details ready for ${portalTitle || 'your application'}. Please share the OTP when requested.`;
  }
  return `${namePrefix}to complete your ${portalTitle || 'application'}, please send on WhatsApp:\n• ${cleanMissing.join('\n• ')}`;
}
