/**
 * Pure helpers for a note's heading, date, phone and rates (no browser or OCR dependencies).
 */

const text = (v) => String(v ?? '').trim();

/** Combines per-page `{ header, footer }`: first non-empty title, date and phone; last grand total. */
export function mergePageMeta(pages = []) {
  const first = (pick) => pages.map((p) => text(pick(p))).find(Boolean) || '';
  const totals = pages.map((p) => p?.footer?.grandTotal).filter((v) => v != null && v !== '' && Number.isFinite(Number(v)));
  return {
    header: { title: first((p) => p?.header?.title), date: first((p) => p?.header?.date) },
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
export function noteDetailsLine(header = {}, footer = {}) {
  return [header.date ? `Date: ${header.date}` : '', footer.phone ? `Phone: ${footer.phone}` : ''].filter(Boolean).join('    ');
}

/** Download name from the note's title and date; falls back to a timestamp when both are empty. */
export function noteFileName(header = {}, ext, kind = 'Table', now = Date.now()) {
  const clean = (v) => text(v).replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  const title = Array.from(clean(header.title)).slice(0, 60).join('').replace(/-+$/, '');
  const base = [title, clean(header.date)].filter(Boolean).join('-');
  if (!base) return `FormMitra-${kind}-${now}.${ext}`;
  return `${title ? base : `FormMitra-${kind}-${base}`}.${ext}`;
}
