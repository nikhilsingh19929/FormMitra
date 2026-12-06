/** Preserve fresh scanner/share links, but reopen the converter on reload. */
export function resolveStartupRoute(route, navigationType = 'navigate') {
  if (navigationType !== 'reload') return route;
  return { ...route, tool: 'note_excel', layout: '', batch: '', shared: false, reloaded: true };
}
