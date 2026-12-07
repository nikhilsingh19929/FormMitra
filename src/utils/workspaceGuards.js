export function isAnyToolBusy(toolBusy = {}) {
  return Object.values(toolBusy).some(Boolean);
}

export function isWorkspaceBusy(jobActive = false, toolBusy = {}) {
  return Boolean(jobActive || isAnyToolBusy(toolBusy));
}

export function getClearNextAction({ hasWork = false, isBusy = false, armed = false } = {}) {
  if (isBusy) return 'stop-and-erase';
  if (hasWork && !armed) return 'confirm';
  return 'clear';
}
