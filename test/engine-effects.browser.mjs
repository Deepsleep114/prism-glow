/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-31. */
/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
// SPDX-License-Identifier: GPL-3.0-only
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { controls, movie } from '../src/daemon/wallpaper-engine/renderer.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const launch = process.env.PRISM_BROWSER_PATH
  ? { executablePath: process.env.PRISM_BROWSER_PATH } : { channel: process.platform === 'linux' ? 'chrome' : 'msedge' };
const browser = await chromium.launch({ ...launch, headless: true });
after(() => browser.close());
const clip = fileURLToPath(new URL('../assets/spectrum/Prism-Spectrum-30.mp4', import.meta.url));

async function panel(t, item) {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route('**/*', route => route.request().url().endsWith('/sample.mp4')
    ? route.fulfill({ path: clip, contentType: 'video/mp4' })
    : route.fulfill({ contentType: 'text/html', body:
      '<div id="codex-prism-wallpaper-layer" style="position:fixed;inset:0;z-index:-1;overflow:hidden">' +
      '<img class="cp-wp-media"></div><div id="codex-prism-dock-host"></div>' }));
  await page.goto('https://prism.invalid/');
  await page.evaluate(() => {
    const root = document.getElementById('codex-prism-dock-host').attachShadow({ mode: 'open' });
    root.innerHTML = '<div id="prism-panel" data-active-tab="wallpaper"><div class="themes"><button class="switch" aria-label="Wallpaper"></button></div></div>';
    window.saved = [];
    window.__codexPrismHostCall = value => window.saved.push(JSON.parse(value));
  });
  const cards = [{ id: '1', title: 'Fixture', audio: true, ...item }];
  const initial = { uid: '1', mode: 'live', on: true, audible: false };
  assert.equal(await page.evaluate('(' + controls.toString() + ')(' + JSON.stringify(initial) + ',' + JSON.stringify(cards) + ')'), true);
  return page;
}

test('first wide layout paints the paused Workshop frame without resuming or waiting for another frame', async t => {
  const page = await panel(t, { kind: 'video' });
  await page.evaluate(async source => {
    const start = Function('return (' + source + ')')();
    const {revision} = window.__codexPrismEnginePanel.read(-1, '');
    const url = URL.createObjectURL(await (await fetch('/sample.mp4')).blob());
    if (!start(revision, 'video/mp4', false, url)) throw Error('mount');
  }, movie.toString());
  await page.waitForFunction(() => document.querySelector('video.we-gallery-video')?.currentTime > .1);
  const pausedAt = await page.evaluate(() => {
    document.querySelector('img.cp-wp-media').__cpPresentationPaused = true;
    window.__codexPrismEngineMedia.tick(false);
    const v = document.querySelector('video');
    if (!v.paused || v.readyState < 2) throw Error('missing paused frame');
    // A paused player need not present another frame.
    window.playCalls = 0;
    v.addEventListener('play', () => window.playCalls++);
    v.requestVideoFrameCallback = () => { window.waitedForVideo = true; return 1; };
    return v.currentTime;
  });
  const canvas = page.locator('.we-video-backdrop');
  for (let i = 0; i < 2; i++) {
    assert.equal(await canvas.count(), 0);
    await page.setViewportSize({width: 1600, height: 540});
    await canvas.waitFor({state: 'attached'});
    const sample = await canvas.evaluate(c => {
      const v = document.querySelector('video');
      const alpha = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[3];
      return [alpha, v.paused, v.currentTime, document.querySelectorAll('video').length,
        window.playCalls, !!window.waitedForVideo, getComputedStyle(v).objectFit];
    });
    assert.deepEqual(sample, [255, true, pausedAt, 1, 0, false, 'contain']);
    if (!i) {
      await page.setViewportSize({width: 1280, height: 720});
      await canvas.waitFor({state: 'detached'});
    }
  }
  await page.evaluate(() => window.__codexPrismEngineMedia.clean());
  assert.equal(await page.locator('video,.we-video-backdrop').count(), 0);
});

test('a pending wallpaper frame is cancelled on leaving wide mode and on disposal', async t => {
  const page = await panel(t, { kind: 'video' });
  await page.evaluate(source => {
    const {revision} = window.__codexPrismEnginePanel.read(-1, '');
    const create = document.createElement.bind(document);
    window.callbacks = new Map();
    let next = 0;
    document.createElement = (name, ...args) => {
      const el = create(name, ...args);
      if (name === 'video') {
        Object.defineProperties(el, {videoWidth:{value:1920}, videoHeight:{value:1080}});
        el.requestVideoFrameCallback = fn => { callbacks.set(++next, fn); return next; };
        el.cancelVideoFrameCallback = id => callbacks.delete(id);
        window.player = el;
      }
      return el;
    };
    Function('return (' + source + ')')()(revision);
    // Simulate a buffering player after it has supplied its dimensions.
    player.onloadeddata();
  }, movie.toString());
  const canvas = page.locator('.we-video-backdrop');
  for (let i = 0; i < 2; i++) {
    await page.setViewportSize({width: 1600, height: 540});
    await canvas.waitFor({state: 'attached'});
    assert.equal(await page.evaluate(() => callbacks.size), 1);
    if (!i) await page.setViewportSize({width: 1152, height: 648});
    else await page.evaluate(() => window.__codexPrismEngineMedia.clean());
    await canvas.waitFor({state: 'detached'});
    assert.equal(await page.evaluate(() => callbacks.size), 0);
  }
});

for (const direct of [false, true]) {
  test('Rain follows changes before mount and decoding over ' + (direct ? 'a direct URL' : 'chunks'), async t => {
    const page = await panel(t, { kind: 'video', web: true, rain: true });
    await page.evaluate(async ({ source, direct }) => {
      const clip = await (await fetch('/sample.mp4')).blob();
      const startMovie = Function('return (' + source + ')')();
      const state = window.__codexPrismEnginePanel.read(-1, '');
      const card = document.getElementById('codex-prism-dock-host').shadowRoot;
      const act = (group, value) => card.querySelector('[data-group=' + group + '] [data-value="' + value + '"]').click();
      act('fps', 24); // The service options are stale by the time the movie mounts.
      window.effects = [];
      const probe = (video, stats, cfg) => {
        window.effects.push({ ...cfg });
        return { update: next => window.effects.push({ ...next }), dispose() {} };
      };
      const tune = () => {
        const slider = card.querySelector('input[name=amount]');
        slider.value = '77';
        slider.dispatchEvent(new Event('input'));
        act('glass', false);
      };
      if (direct) tune(); // No media instance yet to receive a tune() notification.
      const url = direct ? URL.createObjectURL(clip) : null;
      if (!startMovie(state.revision, 'video/mp4', false, url, null, 0, state.hq, probe)) throw Error('mount');
      const media = window.__codexPrismEngineMedia;
      if (!direct) {
        const bytes = new Uint8Array(await clip.arrayBuffer());
        for (let i = 0; i < bytes.length; i += 150000) media.append(0, bytes.subarray(i, i + 150000).toBase64());
        tune(); // Media exists, but decoding has not started.
        media.append(0, '');
      }
    }, { source: movie.toString(), direct });
    await page.waitForFunction(() => window.effects.length > 0);
    const initial = await page.evaluate(() => window.effects);
    assert.equal(initial.length, 1);
    assert.equal(initial[0].amount, 77);
    assert.equal(initial[0].fps, 24);
    assert.equal(initial[0].rain, false);
    await page.locator('[data-group=glass] [data-value=true]').click();
    assert.deepEqual(await page.evaluate(() => window.effects.map(x => x.rain)), [false, true]);
  });
}

test('Audio faults follow only the current playback and retries stay muted', async t => {
  const page = await panel(t, { kind: 'scene' });
  const switches = page.locator('#prism-wallpaper-engine [role=switch]');
  const audio = switches.last();
  await audio.click();
  await page.evaluate(() => window.__codexPrismEnginePanel.read(0, 'play', true));
  assert.equal(await audio.isDisabled(), true);
  await switches.first().click();
  await switches.first().click();
  await page.evaluate(() => window.__codexPrismEnginePanel.read(0, 'play', true));
  assert.equal(await audio.isEnabled(), true);
  assert.equal(await audio.getAttribute('aria-checked'), 'false');
  await page.evaluate(() => window.__codexPrismEnginePanel.read(2, 'play', true));
  assert.equal(await audio.isDisabled(), true);
  await page.locator('[data-mode=eco]').click();
  assert.equal(await audio.isEnabled(), true);
  assert.equal(await audio.getAttribute('aria-checked'), 'false');
});

test('Failed preference saves can be retried without restoring playback or accepting a stale reply', async t => {
  const page = await panel(t, { kind: 'scene' });
  const power = page.locator('#prism-wallpaper-engine [role=switch]').first();
  const warning = page.getByRole('alert');
  await power.click();
  const first = await page.evaluate(() => window.saved.at(-1));
  assert.ok(first.saveId);
  assert.equal(first.revision, 1);
  await page.evaluate(id => window.__codexPrismEnginePanel.saveResult(id, false), first.saveId);
  assert.match(await warning.textContent(), /not saved/i);
  assert.equal(await power.getAttribute('aria-checked'), 'false');
  await warning.getByRole('button').click();
  const retry = await page.evaluate(() => window.saved.at(-1));
  assert.notEqual(first.saveId, retry.saveId);
  assert.equal(retry.on, false);
  await page.evaluate(([a, b]) => {
    const panel = window.__codexPrismEnginePanel;
    panel.saveResult(b, true);
    panel.saveResult(a, false);
  }, [first.saveId, retry.saveId]);
  assert.equal(await warning.isVisible(), false);
  assert.equal(await power.getAttribute('aria-checked'), 'false');
});

test('Web execution requires a fresh confirmation after restart or capture termination', async t => {
  const page = await panel(t, { kind: 'web', web: true, webEngine: true });
  const read = () => page.evaluate(() => window.__codexPrismEnginePanel.read(-1, ''));
  const start = async () => {
    await page.locator('[data-group=source] [data-value=true]').click();
    await page.locator('[data-group=confirm] [data-value=true]').click();
    assert.equal((await read()).handoff, true);
  };
  await start();
  await page.locator('[data-group=resolution] [data-value="1080"]').click();
  assert.equal((await read()).handoff, false);
  await page.locator('[data-group=confirm] [data-value=true]').click();
  const revision = (await read()).revision;
  await page.evaluate(rev => window.__codexPrismEnginePanel.endHandoff(rev), revision - 1);
  assert.equal((await read()).handoff, true);
  await page.evaluate(rev => window.__codexPrismEnginePanel.endHandoff(rev), revision);
  assert.equal((await read()).handoff, false);
  assert.equal(await page.evaluate(() => window.saved.some(msg => 'handoff' in msg)), false);
});

test('A missing save acknowledgement warns the user and a matching late receipt clears the warning', async t => {
  const page = await panel(t, { kind: 'scene' });
  const warning = page.getByRole('alert');
  await page.clock.install();
  await page.locator('[data-mode=eco]').click();
  await page.clock.fastForward(6500);
  assert.equal(await warning.isVisible(), true);
  await page.evaluate(() => window.__codexPrismEnginePanel.saveResult(window.saved.at(-1).saveId, true));
  assert.equal(await warning.isVisible(), false);
  await page.evaluate(() => { delete window.__codexPrismHostCall; });
  await page.locator('[data-mode=live]').click();
  assert.equal(await warning.isVisible(), true);
});

test('A replacement bridge replays an unacknowledged Off but never an old On or a saved Off', async t => {
  const page = await panel(t, { kind: 'scene' });
  const power = page.locator('#prism-wallpaper-engine [role=switch]').first();
  const reconnect = () => page.evaluate('(' + controls.toString() + ')({},[])');
  await page.clock.install();
  await page.locator('[data-mode=eco]').click();
  assert.equal(await reconnect(), false);
  assert.equal(await page.evaluate(() => window.saved.length), 1);
  await power.click(); // No listener acknowledges this first Off.
  await page.clock.fastForward(6500);
  assert.equal(await reconnect(), false);
  const records = await page.evaluate(() => window.saved);
  assert.deepEqual(records.map(record => record.on), [true, false, false]);
  assert.equal(records[2].revision, records[1].revision);
  assert.notEqual(records[2].saveId, records[1].saveId);
  await page.evaluate(id => window.__codexPrismEnginePanel.saveResult(id, true), records[2].saveId);
  assert.equal(await reconnect(), false);
  assert.equal(await page.evaluate(() => window.saved.length), 3);
  assert.equal(await power.getAttribute('aria-checked'), 'false');
  assert.equal(await page.getByRole('alert').isVisible(), false);
});

test('A refreshed card replaces obsolete fields only for the current selection', async t => {
  const page = await panel(t, { kind: 'video', web: true, webEngine: true, rain: true });
  const fresh = { id: '1', kind: 'image', title: 'Updated', audio: false };
  const replace = (rev, card) => page.evaluate(([r, c]) => window.__codexPrismEnginePanel.refreshItem(r, c), [rev, card]);
  assert.equal(await replace(17, fresh), false);
  assert.equal(await replace(0, { ...fresh, id: '2' }), false);
  assert.equal(await replace(0, fresh), true);
  assert.equal(await page.locator('.we-pick[aria-label=Updated]').innerText(), 'Updated');
  assert.equal(await page.locator('[data-group=glass]').isVisible(), false);
  assert.equal(await page.locator('[data-group=source]').isVisible(), false);
  assert.equal(await page.locator('#prism-wallpaper-engine [role=switch]').last().isDisabled(), true);
});
