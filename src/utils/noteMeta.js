/**
 * Pure helpers for a note's heading, date, phone and rates (no browser or OCR dependencies).
 */

const text = (v) => String(v ?? '').trim();
const normCompare = (v) => text(v).toLowerCase().replace(/[‘’′`´]/g, "'").replace(/[“”″]/g, '"').replace(/\s+/g, ' ');

const DEV_DIGITS = '०१२३४५६७८९';
const DEV_INDEP = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', अं: 'am', अः: 'ah',
  ऑ: 'o', ऑं: 'on',
};
const DEV_CONS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'ny',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h',
  ळ: 'l', क़: 'q', ख़: 'kh', ग़: 'gh', ज़: 'z', ड़: 'r', ढ: 'dh', फ़: 'f', य़: 'y',
};
const DEV_MATRA = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};
const DEV_WORDS = {
  'श्री': 'Shree', 'गणेशाय': 'Ganeshaya', 'नमः': 'Namah', 'नम:': 'Namah', 'साईट': 'Site', 'साइट': 'Site',
  'वेस्ट': 'West', 'ईस्ट': 'East', 'नॉर्थ': 'North', 'साउथ': 'South', 'रोड': 'Road', 'नगर': 'Nagar',
  'फ्लोर': 'Floor', 'टेम्पो': 'Tempo', 'एन्ड': 'and', 'एंड': 'and', 'विथ': 'with', 'टोटल': 'Total',
  'टाईल्स': 'Tiles', 'टायल्स': 'Tiles', 'नग': 'NOS', 'नगं': 'NOS', 'नगों': 'NOS', 'फुट': 'FT', 'मीटर': 'MTR',
};

/** Transliterates Devanagari names/addresses into readable Latin text when an English field was omitted. */
export function devanagariToLatin(input = '') {
  const src = String(input ?? '');
  if (!/[ऀ-ॿ]/.test(src)) return src;
  return src.replace(/[\u0900-\u097F]+/g, (word) => {
    if (DEV_WORDS[word]) return DEV_WORDS[word];
    const chars = Array.from(word);
    let out = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const next = chars[i + 1];
      const pair = next === '़' ? ch + next : '';
      if (pair && DEV_CONS[pair]) {
        i += 1;
        const after = chars[i + 1];
        out += DEV_CONS[pair];
        if (after === '्') i += 1;
        else if (DEV_MATRA[after]) { out += DEV_MATRA[after]; i += 1; }
        else if (i < chars.length - 1 && !['ं', 'ँ', 'ः', '।', '॥'].includes(after)) out += 'a';
        continue;
      }
      const dIdx = DEV_DIGITS.indexOf(ch);
      if (dIdx >= 0) { out += String(dIdx); continue; }
      if (DEV_INDEP[ch]) { out += DEV_INDEP[ch]; continue; }
      if (DEV_CONS[ch]) {
        out += DEV_CONS[ch];
        if (next === '्') i += 1;
        else if (DEV_MATRA[next]) { out += DEV_MATRA[next]; i += 1; }
        else if (i < chars.length - 1 && !['ं', 'ँ', 'ः', '।', '॥'].includes(next)) out += 'a';
        continue;
      }
      if (ch === 'ं' || ch === 'ँ') out += 'n';
      else if (ch === 'ः') out += 'h';
    }
    if (!out) return '';
    return /^[a-z]/.test(out) ? out[0].toUpperCase() + out.slice(1) : out;
  }).replace(/[।॥]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const DIM_EXPR = /(?<=^|[\s,(])(\d+(?:\.\d+)?\s*(?:'(?:\s*-?\s*\d+(?:\.\d+)?\s*")?|"|ft|rft|sft|mtr|cm|mm)\s*[x×*]\s*\d+(?:\.\d+)?\s*(?:'(?:\s*-?\s*\d+(?:\.\d+)?\s*")?|"|ft|rft|sft|mtr|cm|mm)?)(?=$|[\s),.\-–])/i;

/** Extracts embedded dimensions like 7'-0"x6'-0" into `measure` when `measure` is empty. */
export function splitItemMeasure(item = '', measure = '') {
  const cleanItem = text(item);
  const cleanMeasure = text(measure);
  if (cleanMeasure || !cleanItem) return { item: cleanItem, measure: cleanMeasure };
  const m = cleanItem.match(DIM_EXPR);
  if (!m) return { item: cleanItem, measure: '' };
  const extracted = m[1].replace(/\s+/g, ' ').trim();
  const stripped = (cleanItem.slice(0, m.index) + ' ' + cleanItem.slice(m.index + m[0].length))
    .replace(/\(\s*\)/g, '')
    .replace(/\s*[-–—]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { item: stripped || cleanItem, measure: extracted };
}

/** Ensures English `*En` header keys contain no untranslated Devanagari script. */
export function ensureHeaderEnglish(header = {}) {
  const next = { ...header };
  for (const key of ['invocation', 'title', 'subtitle', 'customerName', 'customerAddress']) {
    const enKey = `${key}En`;
    const curEn = text(next[enKey]);
    const orig = text(next[key]);
    if (curEn && !/[ऀ-ॿ]/.test(curEn)) continue;
    const candidate = curEn || orig;
    if (/[ऀ-ॿ]/.test(candidate)) {
      const latin = devanagariToLatin(candidate);
      if (latin) next[enKey] = latin;
    }
  }
  return next;
}

export function itemWithMeasure(item, measure) {
  const cleanItem = text(item);
  const cleanMeasure = text(measure);
  if (!cleanMeasure) return cleanItem;
  if (normCompare(cleanItem).includes(normCompare(cleanMeasure))) return cleanItem;
  return [cleanItem, cleanMeasure].filter(Boolean).join('\n');
}

/** Labels the app itself creates. Anything written on the note is never translated. */
export const LABELS = {
  en: { sr: '#', item: 'Item', unit: 'Unit', qty: 'Qty', rate: 'Rate', rateFrom: 'Rate From', rateTo: 'Rate To', amount: 'Amount', date: 'Date', phone: 'Phone', customer: 'Customer', address: 'Address', grandTotal: 'Grand Total', rateTotal: 'Total of rates', sheet: 'Quotation', section: 'Section', size: 'Size', subtotal: 'Sub-total' },
  hi: { sr: 'क्र.', item: 'विवरण', unit: 'इकाई', qty: 'मात्रा', rate: 'दर', rateFrom: 'दर (से)', rateTo: 'दर (तक)', amount: 'राशि', date: 'दिनांक', phone: 'फ़ोन', customer: 'ग्राहक', address: 'पता', grandTotal: 'कुल योग', rateTotal: 'दरों का योग', sheet: 'कोटेशन', section: 'खंड', size: 'माप', subtotal: 'उप-योग' },
};
export const labelsFor = (lang) => LABELS[lang] || LABELS.en;

// Blessing lines such as "श्री गणेशाय नमः", "ॐ साईं नमः", "श्री अंबा माता प्रसन्न". The AI prompt covers other wordings.
const INVOCATION = /^[\s|॥।]*(?:श्री|ॐ|जय)[^|॥।\n]{0,40}?(?:नमः|नम:|नमह|प्रसन्न)[ः:\s|॥।]*/;

/** Moves blessing lines from the front of the title into `invocation`; a line repeated twice is kept once. */
export function splitInvocation(header = {}) {
  let title = text(header.title);
  const found = text(header.invocation) ? [text(header.invocation)] : [];
  for (let m = title.match(INVOCATION); m; m = title.match(INVOCATION)) {
    found.push(m[0].replace(/^[\s|॥।]+|[\s|॥।]+$/g, ''));
    title = title.slice(m[0].length).trim();
  }
  const key = (v) => v.replace(/[\s|॥।:ः]/g, '');
  const unique = found.filter((v, i) => found.findIndex((o) => key(o) === key(v)) === i);
  return { ...header, invocation: unique.join('  '), title, subtitle: text(header.subtitle) };
}

const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const round = (v) => Number(v.toFixed(2));


/** Amount of one row: the written amount, else qty x rate, else null. */
export function rowAmount(r = {}) {
  const a = num(r.amount);
  if (a != null) return a;
  return num(r.qty) != null && num(r.rateMin) != null ? round(num(r.qty) * num(r.rateMin)) : null;
}

/**
 * Splits rows into runs that share a section heading (room / area written on the note, e.g. "किचन").
 * Rows without a heading form a run with title "". `subtotal` is the sum of the run's amounts, or null
 * when any row has no amount (a partial sum would be misleading).
 */
export function groupRowsBySection(rows = [], lang = 'hi') {
  const groups = [];
  const list = rows || [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const title = text(lang === 'en' ? r.sectionEn || r.section : r.section);
    const itemText = text(lang === 'en' ? r.itemEn || r.item : r.item);
    const isEmptyHeadingRow = (r.pricingMode === 'description' || (r.qty == null && r.rateMin == null && r.amount == null))
      && !title && itemText && list.slice(i + 1).some((next) => {
        const nextTitle = text(lang === 'en' ? next.sectionEn || next.section : next.section);
        return nextTitle && normCompare(nextTitle) === normCompare(itemText);
      });
    if (isEmptyHeadingRow) continue;
    const last = groups[groups.length - 1];
    if (last && last.title === title) last.rows.push(r);
    else groups.push({ title, rows: [r] });
  }
  for (const g of groups) {
    const amounts = g.rows.map(rowAmount);
    g.subtotal = g.title && amounts.length && amounts.every((a) => a != null) ? round(amounts.reduce((s, a) => s + a, 0)) : null;
  }
  return groups;
}

/** Rows of the Word table the AI reader builds: heading row, then each section's title, rows and sub-total. */
export function aiTableRows(rows = [], lang = 'en') {
  return sectionedMatrixForNote(rows, lang);
}

/** Unified sectioned table builder used by Word, PDF, and Business documents. */
export function sectionedMatrixForNote(rows = [], lang = 'en', { formatRate = null, formatAmount = null } = {}) {
  const L = labelsFor(lang);
  const out = [[L.sr, L.item, L.unit, L.qty, L.rate, L.amount]];
  let n = 0;
  for (const g of groupRowsBySection(rows, lang)) {
    if (g.title) out.push(['', g.title, '', '', '', '']);
    for (const r of g.rows) {
      n += 1;
      const rateCell = formatRate
        ? formatRate(r)
        : [r.rateMin, rangeUpper(r.rateMin, r.rateMax)].filter((v) => v != null && v !== '').join(' TO ');
      const amtCell = formatAmount ? formatAmount(r) : (r.amount ?? '');
      out.push([String(r.sr ?? n), itemWithMeasure(r.item, r.measure), r.unit || '', r.qty ?? '', rateCell, amtCell]);
    }
    if (g.title && g.subtotal != null) {
      const subCell = formatAmount ? formatAmount({ amount: g.subtotal }) : g.subtotal;
      out.push(['', L.subtotal, '', '', '', subCell]);
    }
  }
  return out;
}

/**
 * The total to print. A written (or typed) grand total wins. Otherwise, if every row has an amount
 * (or qty x rate), those are added. Otherwise the rate columns are added and labelled as such.
 */
export function computeTotals(rows = [], footer = {}) {
  const written = num(footer.grandTotal);
  if (written != null) return { kind: 'written', amount: written };
  const priced = rows.filter((r) => num(r.rateMin) != null || num(r.amount) != null);
  if (!priced.length) return null;
  const amounts = priced.map((r) => num(r.amount) ?? (num(r.qty) != null && num(r.rateMin) != null ? num(r.qty) * num(r.rateMin) : null));
  if (amounts.every((a) => a != null)) return { kind: 'amount', amount: round(amounts.reduce((s, a) => s + a, 0)) };
  const rated = priced.filter((r) => num(r.rateMin) != null);
  const low = round(rated.reduce((s, r) => s + num(r.rateMin), 0));
  const high = round(rated.reduce((s, r) => s + (num(r.rateMax) ?? num(r.rateMin)), 0));
  return { kind: 'rates', low, high };
}

/** One-line total for Word and PDF, e.g. "Total of rates: 100 - 150". */
export function totalLine(rows, footer, lang) {
  const t = computeTotals(rows, footer);
  if (!t) return '';
  const L = labelsFor(lang);
  if (t.kind !== 'rates') return `${L.grandTotal}: ${t.amount}`;
  return `${L.rateTotal}: ${t.low}${t.high !== t.low ? ` - ${t.high}` : ''}`;
}

/** Heading lines in the order written on the note. */
export function noteHeadingLines(header = {}, lang = 'en') {
  const L = labelsFor(lang);
  const addr = normCompare(header.customerAddress);
  const nameTxt = text(header.customerName);
  const addrTxt = text(header.customerAddress);
  const rawEntries = [
    { kind: 'invocation', text: text(header.invocation), raw: normCompare(header.invocation) },
    { kind: 'seller', text: text(header.sellerLine), raw: normCompare(header.sellerLine) },
    { kind: 'title', text: text(header.title), raw: normCompare(header.title) },
    { kind: 'subtitle', text: text(header.subtitle), raw: normCompare(header.subtitle) },
    { kind: 'customer', text: nameTxt ? `${L.customer}: ${nameTxt}` : '', raw: normCompare(nameTxt) },
    { kind: 'customer', text: addrTxt ? `${L.address}: ${addrTxt}` : '', raw: normCompare(addrTxt) },
    { kind: 'customer', text: text(header.customerGstin) ? `GSTIN: ${text(header.customerGstin)}` : '', raw: normCompare(header.customerGstin) },
  ];
  return rawEntries
    .filter((l, idx) => l.text && !(l.kind === 'subtitle' && addr && l.raw === addr)
      && rawEntries.findIndex((other) => other.raw && other.raw === l.raw) === idx)
    .map(({ kind, text: lineText }) => ({ kind, text: lineText }));
}

/** Combines per-page `{ header, footer }`: first non-empty title, date and phone; last grand total. */
export function mergePageMeta(pages = []) {
  const first = (pick) => pages.map((p) => text(pick(p))).find(Boolean) || '';
  const totals = pages.map((p) => p?.footer?.grandTotal).filter((v) => v != null && v !== '' && Number.isFinite(Number(v)));
  // Keep invocation, title and sub-heading from the same page, so pages are not mixed up.
  const split = pages.map((p) => splitInvocation(p?.header || {}));
  const head = split.find((h) => h.title) || {};
  return {
    header: {
      invocation: head.invocation || split.map((h) => h.invocation).find(Boolean) || '',
      title: head.title || '',
      subtitle: head.subtitle || '',
      ...englishFields(head),
      date: first((p) => p?.header?.date),
      ...Object.fromEntries(['customerName', 'customerPhone', 'customerAddress', 'customerGstin'].map(key => [key, first(p => p?.header?.[key])]).filter(([, value]) => value)),
    },
    footer: { phone: first((p) => p?.footer?.phone), grandTotal: totals.length ? Number(totals[totals.length - 1]) : null },
  };
}

/** Upper rate only when it is a real range; a single rate returns null. */
export function rangeUpper(rateMin, rateMax) {
  if (rateMax == null || rateMax === '') return null;
  if (rateMin != null && rateMin !== '' && Number(rateMax) === Number(rateMin)) return null;
  return Number(rateMax);
}

/** "Date: 08/04/2026    Phone: 9619229020", leaving out whatever is missing. */
export function noteDetailsLine(header = {}, footer = {}, lang = 'en') {
  const L = labelsFor(lang);
  const phone = text(footer.phone || header.customerPhone);
  return [header.date ? `${L.date}: ${header.date}` : '', phone ? `${L.phone}: ${phone}` : ''].filter(Boolean).join('    ');
}

/** Download name from the note's title, customer, and date; falls back to a timestamp when empty. */
export function noteFileName(header = {}, ext, kind = 'Table', now = Date.now(), lang = '') {
  const clean = (v) => text(v).replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  const rawTitle = lang === 'en' ? (text(header.titleEn) || text(header.title)) : text(header.title);
  const rawCustomer = lang === 'en' ? (text(header.customerNameEn) || text(header.customerName)) : text(header.customerName);
  const safeTitle = lang === 'en' && /[ऀ-ॿ]/.test(rawTitle) && !/[A-Za-z]/.test(rawTitle) ? '' : rawTitle;
  const safeCustomer = lang === 'en' && /[ऀ-ॿ]/.test(rawCustomer) && !/[A-Za-z]/.test(rawCustomer)
    ? devanagariToLatin(rawCustomer)
    : rawCustomer;
  const primary = safeTitle || safeCustomer;
  const title = Array.from(clean(primary)).slice(0, 60).join('').replace(/-+$/, '');
  const base = [title, clean(header.date)].filter(Boolean).join('-');
  if (!base) return `FormMitra-${kind}-${now}.${ext}`;
  return `${title ? base : `FormMitra-${kind}-${base}`}.${ext}`;
}

const HEADING_KEYS = ['invocation', 'title', 'subtitle'];
const CUSTOMER_KEYS = ['customerName', 'customerAddress'];
const UNIT_EN = { 'नग': 'NOS', 'नग.': 'NOS', 'नगं': 'NOS', 'नगों': 'NOS', 'नंग': 'NOS', 'पीस': 'PCS', 'फुट': 'FT', 'मीटर': 'MTR' };

/** Keeps unit strictly a unit code (never a bare quantity number like "4"). */
export function cleanUnit(val) {
  const u = text(val);
  if (!u || /^\d+(?:\.\d+)?$/.test(u)) return '';
  return u;
}

/** The AI's English versions (`titleEn`, ...), only where it gave one. */
export function englishFields(source = {}) {
  return Object.fromEntries([...HEADING_KEYS, ...CUSTOMER_KEYS].map((k) => [`${k}En`, text(source[`${k}En`])]).filter(([, v]) => v));
}

/** The key to show and edit for a field in the chosen language. */
export function fieldFor(record, key, lang) {
  return lang === 'en' && record?.[`${key}En`] !== undefined ? `${key}En` : key;
}

/**
 * The note as it should be downloaded. "hi" keeps everything as written. "en" swaps in the English
 * headings and item names (falling back to the written text) and rebuilds the AI reader's table.
 */
export function localizeNote({ header = {}, rows = [], docBlocks = [] }, lang) {
  const en = lang === 'en';
  const pick = (record, key) => (en ? text(record[fieldFor(record, key, lang)]) || text(record[key]) : text(record[key]));
  const outHeader = { ...header };
  if (en) for (const key of [...HEADING_KEYS, ...CUSTOMER_KEYS]) outHeader[key] = pick(header, key);
  const outRows = en
    ? rows.map((r) => {
        const u = cleanUnit(pick(r, 'unit'));
        return { ...r, item: pick(r, 'item'), section: pick(r, 'section'), unit: UNIT_EN[u] || u };
      })
    : rows;
  // The AI reader's Word table is rebuilt from the rows so edits, sections and sub-totals always show.
  const outBlocks = docBlocks.map((b) => {
    if (b.sourceRows) {
      const L = labelsFor(lang);
      return { ...b, rows: [b.columns.map(key => key === 'sr' ? L.sr : L[key === 'measure' ? 'size' : key === 'rateMin' ? 'rate' : key === 'rateMax' ? 'rateTo' : key]),
        ...b.sourceRows.map((id, i) => { const row = outRows.find(r => r.id === id) || {}; return b.columns.map(key => String((key === 'sr' ? row.sr ?? i + 1 : row[key]) ?? '')); })] };
    }
    if (String(b.id || '').endsWith('-ai-table')) {
      return { ...b, rows: aiTableRows(outRows.filter((r) => (r.pageNum || 1) === (b.pageNum || 1)), lang) };
    }
    if (en && b.type !== 'table' && text(b.textEn)) {
      return { ...b, text: text(b.textEn) };
    }
    return b;
  });
  return { header: outHeader, rows: outRows, docBlocks: outBlocks };
}

/** True when an English download would still contain Hindi text. */
export function hasUntranslated({ header = {}, rows = [], docBlocks = [] }) {
  const values = [
    ...HEADING_KEYS.map((k) => header[k]),
    ...CUSTOMER_KEYS.map((k) => header[k]),
    ...rows.flatMap((r) => [r.item, r.unit, r.section]),
    ...docBlocks.map((b) => b.text),
  ];
  return values.some((v) => /[ऀ-ॿ]/.test(String(v ?? '')));
}

/** Keeps a date only if it really looks like one; the AI sometimes puts other words in the date field. */
export function cleanDate(value) {
  const v = text(value).replace(/[.\s]+$/, '');
  return /\d{1,2}\s*[\/.-]\s*\d{1,2}\s*[\/.-]\s*\d{2,4}/.test(v) ? v : '';
}

/**
 * Repairs sections after the AI reader. Rows are in document order and carry `pageNum`.
 * - A row with no section under a row that has one (same page) joins that section.
 * - A later page that starts with section-less rows continues the last section of the page before it,
 *   because a continuation page has no heading of its own.
 */
export function stitchSections(rows = []) {
  let current = '';
  let currentEn = '';
  let page = null;
  let sawHeadingOnPage = false;
  return rows.map((r) => {
    const rowPage = r.pageNum ?? 1;
    if (rowPage !== page) {
      page = rowPage;
      sawHeadingOnPage = false; // `current` carries over: a new page continues the last section
    }
    const own = text(r.section);
    if (own) {
      current = own;
      currentEn = text(r.sectionEn);
      sawHeadingOnPage = true;
      return r;
    }
    if (!current) return r;
    return { ...r, section: current, ...(currentEn ? { sectionEn: currentEn } : {}) };
  });
}

/** Sections whose written sub-total differs from the sum of their rows: [{ section, written, computed }]. */
export function sectionTotalMismatches(rows = [], sectionTotals = []) {
  const key = (v) => text(v).replace(/\s+/g, '');
  const groups = new Map();
  for (const g of groupRowsBySection(rows)) {
    if (g.title && g.subtotal != null) groups.set(key(g.title), { title: g.title, computed: (groups.get(key(g.title))?.computed || 0) + g.subtotal });
  }
  const out = [];
  for (const t of sectionTotals || []) {
    const written = num(t?.total);
    const hit = groups.get(key(t?.section));
    if (written != null && hit && Math.abs(hit.computed - written) > 1.5) out.push({ section: hit.title, written, computed: round(hit.computed) });
  }
  return out;
}
