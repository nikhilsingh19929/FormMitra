import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveStartupRoute } from '../../src/utils/startupRoute.js';

test('reload opens Notes to Excel while preserving the workspace for file/edit restoration', () => {
  const route = resolveStartupRoute({ tool: 'aadhaar', workspace: 'customer-work', batch: '', layout: '', shared: false }, 'reload');
  assert.equal(route.tool, 'note_excel');
  assert.equal(route.workspace, 'customer-work');
  assert.equal(route.reloaded, true);
});

test('reload exits an old scanner route without consuming its share batch again', () => {
  const route = resolveStartupRoute({ tool: 'scanner', workspace: 'customer-work', batch: 'old-batch', layout: 'fulltab', shared: true }, 'reload');
  assert.equal(route.tool, 'note_excel');
  assert.equal(route.layout, '');
  assert.equal(route.batch, '');
  assert.equal(route.shared, false);
});

test('fresh scanner/share deep links and in-session back navigation keep their requested tool', () => {
  const route = { tool: 'scanner', workspace: '', batch: 'new-batch', layout: 'fulltab', shared: true };
  assert.deepEqual(resolveStartupRoute(route, 'navigate'), route);
  assert.deepEqual(resolveStartupRoute(route, 'back_forward'), route);
  assert.deepEqual(resolveStartupRoute({ tool: '' }, 'navigate'), { tool: '' });
});
