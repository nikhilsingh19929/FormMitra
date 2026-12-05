/**
 * Pure helpers for a note's heading, date, phone and rates (no browser or OCR dependencies).
 */

const text = (v) => String(v ?? '').trim();

/** Labels the app itself creates. Anything written on the note is never translated. */
export const LABELS = {
  en: { sr: '#', item: 'Item', unit: 'Unit', qty: 'Qty', rate: 'Rate', rateFrom: 'Rate From', rateTo: 'Rate To', amount: 'Amount', date: 'Date', phone: 'Phone', grandTotal: 'Grand Total', rateTotal: 'Total of rates', sheet: 'Quotation' },
  hi: { sr: 'क्र.', item: 'विवरण', unit: 'इकाई', qty: 'मात्रा', rate: 'दर', rateFrom: 'दर (से)', rateTo: 'दर (तक)', amount: 'राशि', date: 'दिनांक', phone: 'फ़ोन', grandTotal: 'कुल योग', rateTotal: 'दरों का योग', sheet: 'कोटेशन' },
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
export function noteHeadingLines(header = {}) {
  return [
    { kind: 'invocation', text: text(header.invocation) },
    { kind: 'title', text: text(header.title) },
    { kind: 'subtitle', text: text(header.subtitle) },
  ].filter((l) => l.text);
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
  return [header.date ? `${L.date}: ${header.date}` : '', footer.phone ? `${L.phone}: ${footer.phone}` : ''].filter(Boolean).join('    ');
}

/** Download name from the note's title and date; falls back to a timestamp when both are empty. */
export function noteFileName(header = {}, ext, kind = 'Table', now = Date.now()) {
  const clean = (v) => text(v).replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  const title = Array.from(clean(header.title)).slice(0, 60).join('').replace(/-+$/, '');
  const base = [title, clean(header.date)].filter(Boolean).join('-');
  if (!base) return `FormMitra-${kind}-${now}.${ext}`;
  return `${title ? base : `FormMitra-${kind}-${base}`}.${ext}`;
}

const HEADING_KEYS = ['invocation', 'title', 'subtitle'];
const UNIT_EN = { 'नग': 'NOS', 'फुट': 'FT', 'मीटर': 'MTR' };

/** The AI's English versions (`titleEn`, ...), only where it gave one. */
export function englishFields(source = {}) {
  return Object.fromEntries(HEADING_KEYS.map((k) => [`${k}En`, text(source[`${k}En`])]).filter(([, v]) => v));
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
  if (lang !== 'en') return { header, rows, docBlocks };
  const pick = (record, key) => text(record[fieldFor(record, key, lang)]) || text(record[key]);
  const outHeader = { ...header };
  for (const key of HEADING_KEYS) outHeader[key] = pick(header, key);
  const outRows = rows.map((r) => ({ ...r, item: pick(r, 'item'), unit: UNIT_EN[text(r.unit)] || r.unit }));
  const outBlocks = docBlocks.map((b) => {
    if (!String(b.id || '').endsWith('-ai-table')) return b;
    const body = outRows
      .filter((r) => (r.pageNum || 1) === (b.pageNum || 1))
      .map((r) => [String(r.sr ?? ''), r.item || '', r.unit || '', r.qty ?? '', [r.rateMin, rangeUpper(r.rateMin, r.rateMax)].filter((v) => v != null && v !== '').join(' TO '), r.amount ?? '']);
    return { ...b, rows: [b.rows[0], ...body] };
  });
  return { header: outHeader, rows: outRows, docBlocks: outBlocks };
}

/** True when an English download would still contain Hindi text. */
export function hasUntranslated({ header = {}, rows = [], docBlocks = [] }) {
  const values = [...HEADING_KEYS.map((k) => header[k]), ...rows.flatMap((r) => [r.item, r.unit]), ...docBlocks.map((b) => b.text)];
  return values.some((v) => /[ऀ-ॿ]/.test(String(v ?? '')));
}

/** Keeps a date only if it really looks like one; the AI sometimes puts other words in the date field. */
export function cleanDate(value) {
  const v = text(value);
  return /\d{1,2}\s*[\/.-]\s*\d{1,2}\s*[\/.-]\s*\d{2,4}/.test(v) ? v : '';
}
