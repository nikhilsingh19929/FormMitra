import test from 'node:test';
import assert from 'node:assert/strict';
import { isAnyToolBusy, isWorkspaceBusy, getClearNextAction } from '../../src/utils/workspaceGuards.js';

test('busy registry detects any active tool', () => {
  assert.equal(isAnyToolBusy({ note: false, photo: true }), true);
  assert.equal(isAnyToolBusy({ note: false, photo: false }), false);
});

test('workspace busy includes the main job and tool jobs', () => {
  assert.equal(isWorkspaceBusy(true, {}), true);
  assert.equal(isWorkspaceBusy(false, { note: true }), true);
  assert.equal(isWorkspaceBusy(false, { note: false }), false);
});

test('Clear & Next requires confirmation only when work exists', () => {
  assert.equal(getClearNextAction({ hasWork: false }), 'clear');
  assert.equal(getClearNextAction({ hasWork: true, armed: false }), 'confirm');
  assert.equal(getClearNextAction({ hasWork: true, armed: true }), 'clear');
  assert.equal(getClearNextAction({ hasWork: true, isBusy: true }), 'stop-and-erase');
});
