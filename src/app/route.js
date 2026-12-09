/**
 * Validated parsing of the app's deep-link query string.
 *
 *   /?tool=note_excel&workspace=ws-mxdq15vb
 *
 * - tool: must be a registered tool, otherwise '' (the app then behaves exactly as with
 *   no ?tool= at all: default tool + auto-routing). Previously an unknown value left
 *   every panel unrendered and silently disabled auto-routing.
 * - workspace / batch: opaque IDs. Only a conservative charset and length are allowed.
 *   The `ws-<base36>` shape is deliberately NOT required, because parked customers and
 *   older builds use other IDs and rejecting them would break restoration.
 * - layout: only 'fulltab' is meaningful.
 * Legacy `?view=scanner` keeps working.
 */
import { isKnownTool } from './toolRegistry.js';

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function sanitizeId(value) {
  return typeof value === 'string' && ID_RE.test(value) ? value : '';
}

export function parseRoute(search = '') {
  const sp = new URLSearchParams(typeof search === 'string' ? search : '');
  const view = sp.get('view') || '';
  const rawTool = sp.get('tool') || (view === 'scanner' ? 'scanner' : '');
  const rawLayout = sp.get('layout') || (view === 'scanner' ? 'fulltab' : '');
  return {
    tool: isKnownTool(rawTool) ? rawTool : '',
    workspace: sanitizeId(sp.get('workspace') || ''),
    batch: sanitizeId(sp.get('batch') || ''),
    layout: rawLayout === 'fulltab' ? 'fulltab' : '',
    shared: sp.get('shared') === '1',
  };
}