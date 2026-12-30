/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/**
 * Codex Prism — Read-Only Live DOM & CSS Contract Probe for OpenAI Codex Desktop
 * Performs zero DOM mutations and collects zero user chat/credential text.
 * Licensed under GPL-3.0-only · Modified 2026-12-20 for Linux sidebar backdrops.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CdpSession, listEligiblePages } from '../cdp/transport.mjs';
import { discoverActiveCodexEndpoint } from '../platform/codex-env.mjs';
import { inspectWindowStructure } from '../runtime/window-check.mjs';

const OPTIONAL_SELECTORS = Object.freeze({
  userBubble: '.bg-user-message, [class*="_compactMessageBubble_"], [class*="_accentedBubble_"]',
  prismStyles: '#codex-prism-styles',
  prismDockHost: '#codex-prism-dock-host',
  prismMascotHost: '#codex-prism-mascot-host',
});

// Run in the renderer without collecting content. A collapsed sidebar and
// an unpinned dock are both valid, including in detached chat windows.
export function inspectPrismLayout() {
  const flags = document.documentElement.dataset;
  const visible = selector => [...document.querySelectorAll(selector)].filter(node =>
    !node.closest('[hidden],[data-app-shell-active-page="false"]') &&
    node.checkVisibility({ visibilityProperty:true, opacityProperty:true }) && node.offsetWidth && node.offsetHeight);
  const [legacy] = visible('#root [data-app-shell-left-panel-appearance]');
  const [aside] = visible('#root [data-app-shell-workspace-row] > aside:has([data-sidebar-navigation-root])');
  const side = legacy || aside;
  const layer = side && getComputedStyle(side,'::before');
  const paint = side && ((!legacy || flags.codexOs==='linux') && layer.content==='""' ? layer : getComputedStyle(side));
  const sidebarBlur = paint ? Array.from(paint.backdropFilter.matchAll(/blur\(([\d.]+)px\)/g)).some(m=>Number(m[1])>0) : null;
  const bars = visible('#root header[data-app-shell-titlebar="true"]');
  const issues = [];
  if (flags.codexPrismEnabled === '1' && flags.codexPrismWallpaper === '1') {
    if (!side && visible('#root [data-app-shell-sidebar-open="true"] [data-app-shell-workspace-row] > :is(aside,:has([data-sidebar-navigation-root])):not([data-app-shell-main-surface])').length)
      issues.push('sidebarSurface');
    if (sidebarBlur === false && flags.codexPrismPerfMode !== 'performance') issues.push('sidebarBlur');
    if (paint && Number(paint.getPropertyValue('--codex-prism-panel-alpha'))>0 &&
        /^(?:rgba\(.+,\s*0|.+\/\s*0)\)$/.test(paint.backgroundColor)) issues.push('sidebarTint');
  }
  if (flags.codexPrismDocked === '1' && bars.some(bar => {
    const row = bar.closest('[data-app-shell-workspace-row]');
    const r = bar.getBoundingClientRect();
    return row && r.top >= 20 && r.right > row.getBoundingClientRect().right + 1;
  })) issues.push('titlebarOverlap');
  return { sidebar: legacy ? 'legacy' : aside ? 'workspace' : null, sidebarBlur, visibleTitlebars: bars.length, issues };
}

export async function probeCodexCompat({ port = null } = {}) {
  let targetPort = port;
  if (!targetPort) {
    const ep = await discoverActiveCodexEndpoint({ verifyProcessOwner: true });
    if (!ep.reachable) {
      return { ok: false, error: 'codex_cdp_unreachable', message: 'Codex is not running with --remote-debugging-port' };
    }
    targetPort = ep.port;
  }

  const pages = await listEligiblePages(targetPort);
  if (pages.length === 0) {
    return { ok: false, error: 'no_eligible_codex_page', port: targetPort };
  }

  const windows = await Promise.all(pages.map(async page => {
    const detached = new URL(page.url).pathname === '/detached-window.html';
    const windowRole = detached ? 'detached' : 'main';
    try {
      return { windowRole, ...await inspectPage(page, targetPort, detached) };
    } catch {
      return { ok: false, pageId: page.id, windowRole, state: 'unavailable', error: 'window_unavailable' };
    }
  }));
  // Keep the primary fields for CLI clients, but fail if any window fails.
  const primary = windows.find(w => w.windowRole === 'main') || windows[0];
  return { ...primary, port: targetPort, primaryOk: primary.ok, ok: windows.every(w => w.ok), windows };
}

async function inspectPage(page,targetPort,detached) {
  const session = new CdpSession(page.webSocketDebuggerUrl, targetPort);
  try {
    await session.connect();
    const expr = `(() => {
      const check = (map) => {
        const out = {};
        for (const [k, sel] of Object.entries(map)) {
          out[k] = document.querySelectorAll(sel).length;
        }
        return out;
      };
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        windowType: document.documentElement.getAttribute('data-codex-window-type'),
        prismVersion: window.__codexPrismVersion || null,
        layout: (${inspectPrismLayout.toString()})(),
        ...(${inspectWindowStructure.toString()})(document, ${detached}),
        optional: check(${JSON.stringify(OPTIONAL_SELECTORS)}),
      };
    })()`;
    const res = await session.evaluate(expr);
    const state = res.structureStatus === 'ready' && res.layout.issues.length
      ? 'layout' : res.structureStatus;
    return {
      ok: state === 'ready',
      state,
      affectedFeatures: res.affectedFeatures,
      port: targetPort,
      pageId: page.id,
      theme: res.theme,
      windowType: res.windowType,
      prismVersion: res.prismVersion,
      layout: res.layout,
      required: res.required,
      optional: res.optional,
      missingRequired: res.missingRequired,
    };
  } finally {
    session.close();
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) &&
    import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const res = await probeCodexCompat();
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}
