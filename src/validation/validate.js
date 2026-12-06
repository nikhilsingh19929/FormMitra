/**
 * Stage S2: Pure Deterministic Cross-Check Validator (`FM_VALIDATOR_V2`).
 * Never uses AI for arithmetic. Never sends/embeds raw customer text in `issues`.
 * Distinguishes:
 *   Verified   — required fields/pages readable and all deterministic checks pass
 *   Warning    — complete enough to check, with arithmetic/duplicate/assignment/total discrepancy
 *   Incomplete — missing pages, missing required fields, or unreadable/blank rows (never blames arithmetic!)
 *   Uncertain  — unknown/conflicting/too blurry to verify reliably
 */

export const VALIDATION_STATUS = Object.freeze({
  VERIFIED: 'Verified',
  WARNING: 'Warning',
  INCOMPLETE: 'Incomplete',
  UNCERTAIN: 'Uncertain',
});

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function toNum(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const cleaned = String(v).replace(/,/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function rowRateValue(row) {
  const direct = toNum(row?.rate);
  if (direct != null) return direct;
  const min = toNum(row?.rateMin);
  const max = toNum(row?.rateMax);
  if (min != null && max != null && min === max) return min;
  if (min != null && max == null) return min;
  return null;
}

function rowWrittenAmount(row) {
  if (row?.writtenAmount !== undefined) return toNum(row.writtenAmount);
  return toNum(row?.amount);
}

function normalizeRowsFromDoc(doc = {}) {
  // Supports v2 schema (`sections[].items[]` + `totals`) as well as legacy `{ rows, sections, subjects, header, footer }`.
  if (Array.isArray(doc.sections) && doc.sections.length && Array.isArray(doc.sections[0]?.items)) {
    const out = [];
    for (const sec of doc.sections) {
      const secName = sec?.name || '';
      for (const item of sec.items || []) {
        out.push({
          ...item,
          section: item.section || secName || '',
          page: item.page ?? sec.page ?? 1,
          item: item.itemNormalized || item.itemOriginal || item.item || '',
          amount: rowWrittenAmount(item),
        });
      }
    }
    return out;
  }
  if (Array.isArray(doc.subjects) && doc.subjects.length) {
    return doc.subjects.map((s, idx) => ({
      page: s.page || 1,
      section: 'Subjects',
      item: s.subject || `Subject ${idx + 1}`,
      maxMarks: toNum(s.maxMarks),
      obtainedMarks: toNum(s.obtainedMarks ?? s.marks),
      grade: s.grade || '',
    }));
  }
  return Array.isArray(doc.rows) ? doc.rows : [];
}

function detectKind(doc = {}) {
  const k = String(doc.kind || doc.docType || doc.header?.docType || '').toLowerCase();
  if (k) return k;
  if (Array.isArray(doc.subjects) && doc.subjects.length) return 'marksheet';
  const rows = normalizeRowsFromDoc(doc);
  if (rows.length > 0) return 'estimate';
  if (Array.isArray(doc.docBlocks) && doc.docBlocks.length) return 'letter';
  if (Array.isArray(doc.blocks) && doc.blocks.length) return 'letter';
  return 'unknown';
}

function isValidIsoOrDmyDate(raw) {
  if (!raw) return true; // optional check unless present
  const s = String(raw).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (!iso && !dmy) return false;
  if (iso) {
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    return m >= 1 && m <= 12 && d >= 1 && d <= 31;
  }
  const d = Number(dmy[1]);
  const m = Number(dmy[2]);
  return m >= 1 && m <= 12 && d >= 1 && d <= 31;
}

export function computeDeterministicMath(rows = [], options = {}) {
  const tolerance = Number.isFinite(options.tolerance) ? options.tolerance : 0.5;
  let computedGrandTotal = 0;
  let computedCount = 0;
  let unreadableRows = 0;
  let struckRows = 0;
  const rowChecks = [];
  const sectionTotalsComputed = new Map();

  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i] || {};
    if (r.struckThrough) {
      struckRows += 1;
      rowChecks.push({ rowIndex: i, page: r.page ?? 1, struckThrough: true, computedAmount: null, writtenAmount: rowWrittenAmount(r), mismatch: false });
      continue;
    }

    const qty = toNum(r.qty);
    const rate = rowRateValue(r);
    const written = rowWrittenAmount(r);
    const computedAmount = qty != null && rate != null ? round2(qty * rate) : null;
    const effective = written ?? computedAmount;

    if (effective == null && !String(r.item || r.itemNormalized || r.itemOriginal || '').trim()) {
      unreadableRows += 1;
    } else if (effective == null && qty == null && rate == null) {
      unreadableRows += 1;
    }

    if (effective != null) {
      computedGrandTotal = round2(computedGrandTotal + effective);
      computedCount += 1;
      const secKey = String(r.section || '').trim();
      if (secKey) {
        sectionTotalsComputed.set(secKey, round2((sectionTotalsComputed.get(secKey) || 0) + effective));
      }
    }

    let mismatch = false;
    if (computedAmount != null && written != null && Math.abs(computedAmount - written) > tolerance) {
      mismatch = true;
    }

    rowChecks.push({
      rowIndex: i,
      page: r.page ?? 1,
      section: String(r.section || '').trim() || null,
      qty,
      rate,
      computedAmount,
      writtenAmount: written,
      mismatch,
    });
  }

  return {
    computedGrandTotal: computedCount > 0 ? computedGrandTotal : null,
    computedCount,
    unreadableRows,
    struckRows,
    rowChecks,
    sectionTotalsComputed,
  };
}

export function validateExtractionV2(doc = {}, options = {}) {
  const kind = detectKind(doc);
  const tolerance = Number.isFinite(options.tolerance) ? options.tolerance : 0.5;
  const issues = [];

  if (kind === 'unknown' || doc.unreadable === true || doc.identityConflict === true) {
    if (doc.identityConflict === true) {
      issues.push({ code: 'identity_conflict', severity: 'uncertain', scope: 'document', page: 1 });
    } else {
      issues.push({ code: 'unknown_or_unreadable_document', severity: 'uncertain', scope: 'document', page: 1 });
    }
    return {
      status: VALIDATION_STATUS.UNCERTAIN,
      ok: false,
      kind,
      issues,
      summary: {
        totalChecks: 1,
        warningCount: 0,
        incompleteCount: 0,
        uncertainCount: issues.length,
        completenessGap: true,
        computedGrandTotal: null,
        statedGrandTotal: null,
        grandTotalDiff: null,
        duplicateCount: 0,
        rowMismatches: 0,
        sectionMismatches: 0,
      },
      rowChecks: [],
    };
  }

  // 1. Multi-page completeness check
  const pageReports = Array.isArray(doc.pageReports) ? doc.pageReports : [];
  const rejectedPages = pageReports.filter((p) => p?.unreadable || p?.quality === 'rejected').map((p) => p.pageNum ?? p.page ?? 0);
  const expectedPages = toNum(options.expectedPages ?? doc.pageCount);
  const seenPages = new Set(
    pageReports.map((p) => Number(p?.pageNum ?? p?.page)).filter((n) => Number.isFinite(n) && n > 0)
  );
  const missingPages = [];
  if (expectedPages && expectedPages > 1) {
    for (let p = 1; p <= expectedPages; p += 1) {
      if (seenPages.size > 0 && !seenPages.has(p)) missingPages.push(p);
    }
  }
  for (const p of rejectedPages) {
    issues.push({ code: 'page_unreadable', severity: 'incomplete', scope: 'page', page: p });
  }
  for (const p of missingPages) {
    issues.push({ code: 'page_missing', severity: 'incomplete', scope: 'page', page: p });
  }

  // 2. Marksheet branch
  if (kind === 'marksheet' || kind === 'educational') {
    const subjects = normalizeRowsFromDoc(doc);
    let sumObtained = 0;
    let sumMax = 0;
    let missingMarks = 0;
    for (let i = 0; i < subjects.length; i += 1) {
      const s = subjects[i];
      if (s.obtainedMarks == null) {
        missingMarks += 1;
        issues.push({ code: 'missing_subject_marks', severity: 'incomplete', scope: 'row', page: s.page || 1, rowIndex: i });
      } else {
        sumObtained = round2(sumObtained + s.obtainedMarks);
      }
      if (s.maxMarks != null) {
        sumMax = round2(sumMax + s.maxMarks);
        if (s.obtainedMarks != null && s.obtainedMarks > s.maxMarks) {
          issues.push({
            code: 'marks_exceed_max',
            severity: 'warning',
            scope: 'row',
            page: s.page || 1,
            rowIndex: i,
            expected: s.maxMarks,
            actual: s.obtainedMarks,
          });
        }
      }
    }
    if (!doc.studentName && !doc.header?.customerName && !doc.party?.name) {
      issues.push({ code: 'missing_student_name', severity: 'incomplete', scope: 'header', page: 1, field: 'studentName' });
    }
    if (!doc.rollNo && !doc.header?.rollNo) {
      issues.push({ code: 'missing_roll_no', severity: 'incomplete', scope: 'header', page: 1, field: 'rollNo' });
    }
    const statedTotal = toNum(doc.totalObtainedMarks ?? doc.totals?.statedGrandTotal ?? doc.grandTotal);
    const hasGap = missingMarks > 0 || rejectedPages.length > 0 || missingPages.length > 0 || subjects.length === 0;
    if (!hasGap && statedTotal != null && Math.abs(sumObtained - statedTotal) > tolerance) {
      issues.push({
        code: 'grand_total_mismatch',
        severity: 'warning',
        scope: 'total',
        page: 1,
        expected: sumObtained,
        actual: statedTotal,
      });
    }
    return finalizeValidation(kind, issues, {
      completenessGap: hasGap,
      computedGrandTotal: subjects.length ? sumObtained : null,
      statedGrandTotal: statedTotal,
      rowChecks: [],
    });
  }

  // 3. Letter / Legal prose branch
  if (kind === 'letter' || kind === 'legal_business' || kind === 'note') {
    const blocks = Array.isArray(doc.docBlocks) ? doc.docBlocks : Array.isArray(doc.blocks) ? doc.blocks : [];
    const nonEmptyBlocks = blocks.filter((b) => String(b?.textNormalized || b?.textOriginal || b?.text || '').trim().length > 0);
    if (nonEmptyBlocks.length === 0 && normalizeRowsFromDoc(doc).length === 0) {
      issues.push({ code: 'empty_document_body', severity: 'incomplete', scope: 'document', page: 1 });
    }
    const dateVal = doc.date || doc.header?.date || null;
    if (dateVal && !isValidIsoOrDmyDate(dateVal)) {
      issues.push({ code: 'invalid_date_format', severity: 'warning', scope: 'header', page: 1, field: 'date' });
    }
    // Check if there happen to be tabular rows inside letter/legal doc too
    const rows = normalizeRowsFromDoc(doc);
    if (rows.length === 0) {
      return finalizeValidation(kind, issues, {
        completenessGap: rejectedPages.length > 0 || missingPages.length > 0 || nonEmptyBlocks.length === 0,
        computedGrandTotal: null,
        statedGrandTotal: null,
        rowChecks: [],
      });
    }
  }

  // 4. ID branch
  if (kind === 'aadhaar' || kind === 'pan' || kind === 'passport' || kind === 'voter_id' || kind === 'driving_license' || kind === 'id_other' || kind === 'id') {
    const d = doc.document || doc;
    if (!d?.name) issues.push({ code: 'missing_holder_name', severity: 'incomplete', scope: 'header', page: 1, field: 'name' });
    if (kind === 'aadhaar' && d?.aadhaarNumber && !/^\d{12}$/.test(String(d.aadhaarNumber).replace(/\s+/g, ''))) {
      issues.push({ code: 'invalid_aadhaar_length', severity: 'warning', scope: 'field', page: 1, field: 'aadhaarNumber' });
    }
    if (kind === 'pan' && d?.panNumber && !/^[A-Z]{5}\d{4}[A-Z]$/.test(String(d.panNumber).trim().toUpperCase())) {
      issues.push({ code: 'invalid_pan_format', severity: 'warning', scope: 'field', page: 1, field: 'panNumber' });
    }
    return finalizeValidation(kind, issues, {
      completenessGap: !d?.name || rejectedPages.length > 0,
      computedGrandTotal: null,
      statedGrandTotal: null,
      rowChecks: [],
    });
  }

  // 5. Estimate / Bill / Invoice / Tabular branch
  const rows = normalizeRowsFromDoc(doc);
  const math = computeDeterministicMath(rows, { tolerance });
  let totalChecks = 1;

  // Date & GSTIN field assignment checks
  const dateVal = doc.date || doc.header?.date || null;
  if (dateVal && !isValidIsoOrDmyDate(dateVal)) {
    issues.push({ code: 'invalid_date_format', severity: 'warning', scope: 'header', page: 1, field: 'date' });
  }
  const taxVal = toNum(doc.tax ?? doc.totals?.tax ?? doc.footer?.tax);
  const discountVal = toNum(doc.discount ?? doc.totals?.discount ?? doc.footer?.discount);
  const statedSubtotal = toNum(doc.subtotal ?? doc.totals?.statedSubtotal ?? doc.footer?.subtotal);
  const statedGrandTotal = toNum(doc.grandTotal ?? doc.totals?.statedGrandTotal ?? doc.footer?.total ?? doc.header?.grandTotal);

  if (rows.length === 0) {
    issues.push({ code: 'missing_line_items', severity: 'incomplete', scope: 'table', page: 1 });
  }

  // Row checks (arithmetic + plausible assignment + missing fields + duplicates)
  const seenRowKeys = new Set();
  for (let i = 0; i < math.rowChecks.length; i += 1) {
    const rc = math.rowChecks[i];
    const orig = rows[i] || {};
    if (rc.struckThrough) continue;
    totalChecks += 1;

    if (!String(orig.item || orig.itemNormalized || orig.itemOriginal || '').trim()) {
      issues.push({ code: 'missing_item_label', severity: 'incomplete', scope: 'row', page: rc.page, rowIndex: i, field: 'item' });
    }
    if (rc.qty != null && rc.qty < 0) {
      issues.push({ code: 'negative_qty', severity: 'warning', scope: 'row', page: rc.page, rowIndex: i, field: 'qty', actual: rc.qty });
    }
    if (rc.rate != null && rc.rate < 0) {
      issues.push({ code: 'negative_rate', severity: 'warning', scope: 'row', page: rc.page, rowIndex: i, field: 'rate', actual: rc.rate });
    }
    if (rc.rate != null && rc.rate >= 1e8 && !orig.item?.toLowerCase().includes('land') && !orig.item?.toLowerCase().includes('property')) {
      issues.push({ code: 'suspicious_large_rate_possible_phone_misassignment', severity: 'warning', scope: 'row', page: rc.page, rowIndex: i, field: 'rate' });
    }
    if (rc.qty != null && rc.rate != null && rc.writtenAmount == null) {
      // Not fatal, deterministic computedAmount fills it, but note completeness if amount column existed elsewhere
    } else if (rc.writtenAmount == null && rc.computedAmount == null) {
      issues.push({ code: 'unreadable_row_amount', severity: 'incomplete', scope: 'row', page: rc.page, rowIndex: i, field: 'amount' });
    }

    if (rc.mismatch) {
      issues.push({
        code: 'row_arithmetic_mismatch',
        severity: 'warning',
        scope: 'row',
        page: rc.page,
        rowIndex: i,
        expected: rc.computedAmount,
        actual: rc.writtenAmount,
      });
    }

    const dupKey = `${rc.section || ''}|${String(orig.item || orig.itemNormalized || '').trim().toLowerCase()}|${rc.qty ?? ''}|${rc.rate ?? ''}|${rc.writtenAmount ?? rc.computedAmount ?? ''}`;
    if (String(orig.item || orig.itemNormalized || '').trim() && (rc.writtenAmount != null || rc.computedAmount != null)) {
      if (seenRowKeys.has(dupKey)) {
        issues.push({ code: 'duplicate_line_item', severity: 'warning', scope: 'row', page: rc.page, rowIndex: i });
      }
      seenRowKeys.add(dupKey);
    }
  }

  const completenessGap =
    rejectedPages.length > 0 ||
    missingPages.length > 0 ||
    math.unreadableRows > 0 ||
    rows.length === 0 ||
    issues.some((it) => it.code === 'unreadable_row_amount');

  // Section totals check — CRITICAL: skipped when completenessGap affects that section!
  const statedSections = Array.isArray(doc.sectionTotals)
    ? doc.sectionTotals
    : Array.isArray(doc.sections)
      ? doc.sections.filter((s) => toNum(s?.statedSubtotal) != null).map((s) => ({ section: s.name, total: toNum(s.statedSubtotal) }))
      : [];

  for (const st of statedSections) {
    const secName = String(st?.section || st?.label || '').trim();
    const secExpected = toNum(st?.total ?? st?.statedTotal);
    if (!secName || secExpected == null) continue;
    const secIncomplete = issues.some((it) => {
      if (it.severity !== 'incomplete') return false;
      if (it.scope === 'page') return true;
      if (it.rowIndex != null) return String(rows[it.rowIndex]?.section || '').trim() === secName;
      return false;
    });
    if (secIncomplete) continue;
    totalChecks += 1;
    const computedSec = math.sectionTotalsComputed.get(secName);
    if (computedSec != null && Math.abs(computedSec - secExpected) > tolerance) {
      issues.push({
        code: 'section_total_mismatch',
        severity: 'warning',
        scope: 'section',
        page: 1,
        expected: computedSec,
        actual: secExpected,
      });
    }
  }

  // Grand total check — NEVER blame arithmetic when a row/page is missing or unreadable!
  const expectedGrandWithAdjustments =
    math.computedGrandTotal != null
      ? round2(
          (statedSubtotal != null && math.computedGrandTotal === statedSubtotal ? statedSubtotal : math.computedGrandTotal) +
          (taxVal || 0) -
          (discountVal || 0)
        )
      : null;

  if (!completenessGap && statedGrandTotal != null && expectedGrandWithAdjustments != null) {
    totalChecks += 1;
    const diff = round2(expectedGrandWithAdjustments - statedGrandTotal);
    if (Math.abs(diff) > tolerance) {
      issues.push({
        code: 'grand_total_mismatch',
        severity: 'warning',
        scope: 'total',
        page: 1,
        expected: expectedGrandWithAdjustments,
        actual: statedGrandTotal,
      });
    }
  }

  return finalizeValidation(kind, issues, {
    totalChecks,
    completenessGap,
    computedGrandTotal: expectedGrandWithAdjustments ?? math.computedGrandTotal,
    statedGrandTotal,
    rowChecks: math.rowChecks,
  });
}

function finalizeValidation(kind, issues, ctx) {
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const incompleteCount = issues.filter((i) => i.severity === 'incomplete').length;
  const uncertainCount = issues.filter((i) => i.severity === 'uncertain').length;

  let status = VALIDATION_STATUS.VERIFIED;
  if (uncertainCount > 0) status = VALIDATION_STATUS.UNCERTAIN;
  else if (incompleteCount > 0 || ctx.completenessGap) status = VALIDATION_STATUS.INCOMPLETE;
  else if (warningCount > 0) status = VALIDATION_STATUS.WARNING;

  const diff =
    ctx.computedGrandTotal != null && ctx.statedGrandTotal != null && !ctx.completenessGap
      ? round2(ctx.computedGrandTotal - ctx.statedGrandTotal)
      : null;

  return {
    status,
    ok: status === VALIDATION_STATUS.VERIFIED,
    kind,
    issues,
    summary: {
      totalChecks: ctx.totalChecks || Math.max(1, issues.length),
      warningCount,
      incompleteCount,
      uncertainCount,
      completenessGap: Boolean(ctx.completenessGap),
      computedGrandTotal: ctx.computedGrandTotal ?? null,
      statedGrandTotal: ctx.statedGrandTotal ?? null,
      grandTotalDiff: diff,
      duplicateCount: issues.filter((i) => i.code === 'duplicate_line_item').length,
      rowMismatches: issues.filter((i) => i.code === 'row_arithmetic_mismatch').length,
      sectionMismatches: issues.filter((i) => i.code === 'section_total_mismatch').length,
    },
    rowChecks: ctx.rowChecks || [],
  };
}
