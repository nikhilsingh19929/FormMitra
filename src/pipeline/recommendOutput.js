/**
 * Stage S8: Output Format Recommender (`FM_OUTPUT_RECO`).
 * Pure recommendation logic with manual override intact (letters -> Word, tables/estimates/marksheets -> Excel, visual/print -> PDF).
 */

export function recommendOutputFormat({
  docKind = 'unknown',
  rows = [],
  docBlocks = [],
  subjects = [],
  hasTable = false,
  overrideFormat = null,
} = {}) {
  const manualChoices = ['excel', 'word', 'pdf'];
  const validOverride = manualChoices.includes(overrideFormat) ? overrideFormat : null;
  const k = String(docKind || '').toLowerCase();

  let recommended = 'excel';
  let reasonCode = 'default_tabular';

  if (validOverride) {
    return {
      recommended: validOverride,
      autoSuggested: inferAuto(),
      overridden: true,
      reasonCode: 'manual_override',
      manualChoices,
    };
  }

  const auto = inferAuto();
  return {
    recommended: auto.recommended,
    autoSuggested: auto,
    overridden: false,
    reasonCode: auto.reasonCode,
    manualChoices,
  };

  function inferAuto() {
    if (k === 'letter' || k === 'legal_business' || k === 'general_note') {
      if (Array.isArray(rows) && rows.length >= 2 && (!docBlocks || docBlocks.length <= 2)) {
        return { recommended: 'excel', reasonCode: 'table_dominant_in_note' };
      }
      return { recommended: 'word', reasonCode: 'prose_or_letter_layout' };
    }
    if (k === 'marksheet' || k === 'estimate' || k === 'invoice' || k === 'quotation' || k === 'bill') {
      return { recommended: 'excel', reasonCode: 'structured_numeric_table' };
    }
    if (Array.isArray(subjects) && subjects.length > 0) {
      return { recommended: 'excel', reasonCode: 'marksheet_subjects_table' };
    }
    if ((Array.isArray(rows) && rows.length > 0) || hasTable) {
      return { recommended: 'excel', reasonCode: 'tabular_rows_detected' };
    }
    if (Array.isArray(docBlocks) && docBlocks.length > 0) {
      return { recommended: 'word', reasonCode: 'editable_document_blocks' };
    }
    return { recommended: 'pdf', reasonCode: 'unknown_layout_preserve_visual' };
  }
}
