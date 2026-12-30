/* Wallpaper Codex Engine · GPL-3.0-only · 2026-12-30. */
// Serialized into both the dock and the read-only CLI probe. Keep this function
// self-contained. Query structural markers only, never editor text or values.
export function inspectWindowStructure(doc, detached) {
  const checks = [
    ['appShellFrame', 'shell', '[data-app-shell-frame]'],
    ['appShellSurface', 'shell', '[data-app-shell-page-surface="true"]'],
    ['appMenuBar', 'titlebar', '[data-app-shell-application-menu-bar="true"]'],
    ['appTitlebar', 'titlebar', '[data-app-shell-titlebar="true"]'],
    ['composerVariant', 'composer', '[data-composer-surface-variant]'],
    ['composerEditable', 'composer', '[data-composer-surface-variant] :is(.ProseMirror, [contenteditable="true"], textarea)'],
  ];
  const pending = doc.readyState === 'loading' || !doc.getElementById('root')?.firstElementChild;
  const required = {};
  const missingRequired = [];
  const affected = new Set();
  for (const [key, feature, selector] of checks) {
    required[key] = doc.querySelectorAll(selector).length;
    if (required[key] || (detached && (key === 'appMenuBar' || key === 'appShellSurface'))) continue;
    missingRequired.push(key);
    affected.add(feature);
  }
  return {
    required,
    missingRequired,
    structureStatus: pending ? 'pending' : missingRequired.length ? 'missing' : 'ready',
    affectedFeatures: pending ? [] : [...affected],
  };
}
