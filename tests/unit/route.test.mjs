import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRoute, sanitizeId } from '../../src/app/route.js';
import {
  TOOL_REGISTRY, TOOL_IDS, DEFAULT_TOOL, isKnownTool, resolveTool, toolsSurfacedIn, orderForMode, isKnownMode,
} from '../../src/app/toolRegistry.js';
import { resolveStartupRoute } from '../../src/utils/startupRoute.js';

test('the exact production deep link parses unchanged', () => {
  const r = parseRoute('?tool=note_excel&workspace=ws-mxdq15vb');
  assert.deepEqual(r, { tool: 'note_excel', workspace: 'ws-mxdq15vb', batch: '', layout: '', shared: false });
});

test('every registered tool round-trips through the URL', () => {
  for (const id of TOOL_IDS) assert.equal(parseRoute(`?tool=${id}`).tool, id);
});

test('unknown / hostile tool values fall back to "no tool" (default tool + auto-route), never a dead screen', () => {
  for (const bad of ['foo', 'NOTE_EXCEL', '__proto__', 'constructor', 'toString', '<script>', 'note_excel ', '']) {
    assert.equal(parseRoute(`?tool=${encodeURIComponent(bad)}`).tool, '', `tool=${bad}`);
  }
  assert.equal(resolveTool('constructor'), DEFAULT_TOOL);
  assert.equal(isKnownTool('hasOwnProperty'), false);
});

test('workspace and batch IDs: accepts generated/legacy IDs, rejects junk and oversize', () => {
  assert.equal(parseRoute(`?workspace=ws-${Date.now().toString(36)}`).workspace.startsWith('ws-'), true);
  assert.equal(sanitizeId('customer-work'), 'customer-work');
  assert.equal(sanitizeId('local-1700000000000-0-ab12'), 'local-1700000000000-0-ab12');
  for (const bad of ['a b', '../x', 'ws-1;drop', '<img>', 'x'.repeat(65), '']) {
    assert.equal(sanitizeId(bad), '', JSON.stringify(bad));
  }
  assert.equal(parseRoute('?workspace=../../etc&batch=%00').workspace, '');
  assert.equal(parseRoute('?workspace=../../etc&batch=%00').batch, '');
});

test('legacy ?view=scanner and layout handling are preserved', () => {
  assert.deepEqual(parseRoute('?view=scanner'), { tool: 'scanner', workspace: '', batch: '', layout: 'fulltab', shared: false });
  assert.equal(parseRoute('?tool=scanner&layout=fulltab').layout, 'fulltab');
  assert.equal(parseRoute('?layout=weird').layout, '');
  assert.equal(parseRoute('?shared=1').shared, true);
});

test('startup-route reload behaviour still works on validated routes', () => {
  const r = resolveStartupRoute(parseRoute('?tool=aadhaar&workspace=ws-mxdq15vb'), 'reload');
  assert.equal(r.tool, 'note_excel');
  assert.equal(r.workspace, 'ws-mxdq15vb');
});

test('modes only change what is surfaced, never what exists: every tool is surfaced somewhere', () => {
  const union = new Set([...toolsSurfacedIn('cafe'), ...toolsSurfacedIn('business')]);
  assert.deepEqual([...union].sort(), [...TOOL_IDS].sort());
  assert.equal(TOOL_IDS.length, 6);
  assert.throws(() => { TOOL_REGISTRY.pdf.surfacedIn.push('x'); });
});

test('drift guard: every tool ID used by the UI exists in the registry (and vice versa for HomeHub)', () => {
  const app = readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  const hub = readFileSync(new URL('../../src/components/HomeHub.jsx', import.meta.url), 'utf8');
  const used = new Set([...app.matchAll(/(?:activeTool\s*===\s*|setActiveTool\(\s*)'([a-z_]+)'/g)].map((m) => m[1]));
  for (const id of used) assert.ok(isKnownTool(id), `App.jsx uses unregistered tool "${id}"`);
  const hubIds = [...hub.matchAll(/^\s*id:\s*'([a-z_]+)'/gm)].map((m) => m[1]);
  assert.deepEqual([...hubIds].sort(), [...TOOL_IDS].sort(), 'HomeHub tools must match registry exactly');
});

test('modes reorder the home screen but never remove a tool', () => {
  for (const mode of ['cafe', 'business', 'both', '', 'junk', undefined]) {
    const { primary, more, hidden = [] } = orderForMode(mode);
    assert.deepEqual([...primary, ...more, ...hidden].sort(), [...TOOL_IDS].sort(), `mode=${mode}`);
  }
  for (const mode of ['cafe', 'business', 'both']) assert.deepEqual(orderForMode(mode).primary.slice(0,3), ['note_excel','scanner','aadhaar']);
  assert.equal(orderForMode('business').primary[0], 'note_excel');
  assert.deepEqual(orderForMode('business').hidden.sort(), ['pdf', 'photo', 'pvc']);
  assert.equal(orderForMode('business').more.length, 0);
  assert.equal(orderForMode('both').primary[0], 'note_excel');
  assert.equal(orderForMode('').more.length, 0, 'no mode chosen keeps the original screen');
  assert.equal(isKnownMode('cafe'), true);
  assert.equal(isKnownMode('constructor'), false);
});