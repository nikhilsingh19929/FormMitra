/**
 * Stage S6: Per-Page & Multi-Page Document Taxonomy (`FM_CLASSIFIER_V2`).
 */

export const DOCUMENT_TYPES_V2 = Object.freeze([
  'estimate',
  'invoice',
  'letter',
  'marksheet',
  'legal_business',
  'id_card',
  'general_note',
  'unknown',
]);

export const LANGUAGES_V2 = Object.freeze(['en', 'hi', 'mixed', 'unknown']);

export const LAYOUT_COMPLEXITIES = Object.freeze([
  'simple_text',
  'single_table',
  'multi_section_table',
  'mixed_blocks',
  'dense_grid',
]);

export function safeFallbackWorkflow(docType) {
  if (docType === 'id_card') return { family: 'id', recommendedFormat: 'id_autofill', safeMode: 'standard' };
  if (docType === 'estimate' || docType === 'invoice') return { family: 'note', recommendedFormat: 'excel', safeMode: 'structured_table' };
  if (docType === 'marksheet') return { family: 'note', recommendedFormat: 'excel', safeMode: 'educational_table' };
  if (docType === 'letter' || docType === 'legal_business') return { family: 'note', recommendedFormat: 'word', safeMode: 'document_blocks' };
  return { family: 'note', recommendedFormat: 'word', safeMode: 'general_safe_inspection' };
}
