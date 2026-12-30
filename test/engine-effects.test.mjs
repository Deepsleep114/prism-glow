/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { catalog, checkedMovie, checkWebProject } from '../src/daemon/wallpaper-engine/library.mjs';
import { rainGlass } from '../src/daemon/wallpaper-engine/rain.mjs';

// Execute the injected function against a frame clock and a counting WebGL context.
function runRain(fps, hz, jitter = false) {
  let callback, draws = 0, contexts = 0;
  const noop = () => {};
  const gl = new Proxy({
    isContextLost: () => false, getProgramParameter: () => true, getShaderParameter: () => true,
    getExtension: () => null, getError: () => 0, NO_ERROR: 0,
    drawArraysInstanced() { draws++; },
  }, { get: (target, key) => target[key] ?? noop });
  const events = { addEventListener: noop, removeEventListener: noop };
  const document = {
    ...events, hidden: false,
    createElement: () => ({ ...events, style: {}, setAttribute: noop, remove: noop, getContext() { contexts++; return gl; } }),
  };
  const video = {
    ...events, videoWidth: 1280, videoHeight: 720, readyState: 4, paused: false, after: noop,
    requestVideoFrameCallback(fn) { assert.equal(callback, undefined); callback = fn; return 1; },
    cancelVideoFrameCallback() { callback = undefined; },
  };
  const create = vm.runInNewContext('(' + rainGlass.toString() + ')', { document });
  const stats = {};
  const options = { rain: true, amount: 1, size: 100, refraction: 100, fps };
  const fx = create(video, stats, { ...options, rain: !jitter });
  if (jitter) {
    assert.equal(contexts, 0);
    assert.equal(callback, undefined);
    fx.update(options);
    fx.update({ ...options, rain: false });
    fx.update(options);
  }
  assert.equal(contexts, 1);
  for (let i = 0; i < hz * 2; i++) {
    const draw = callback;
    callback = undefined;
    draw(2000 + 1000 * i / hz + (jitter ? Math.sin(i * 1.71) : 0), { mediaTime: i / hz });
  }
  fx.dispose();
  assert.equal(callback, undefined);
  assert.equal(stats.rainFrames, draws);
  return draws;
}

test('WebGL rain respects all frame limits on high refresh displays and never invents frames', () => {
  for (const fps of [24, 30, 60]) {
    for (const hz of [24, 29.97, 60, 90, 120, 144]) {
      const target = Math.ceil(2 * Math.min(fps, hz));
      const draws = runRain(fps, hz);
      assert.equal(draws, target, hz + ' Hz at ' + fps + ' FPS');
    }
    const jittered = runRain(fps, 144, true);
    assert.ok(Math.abs(jittered - 2 * fps) <= 1);
  }
});

function twoLibraries(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-workshop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }));
  const app = path.join(root, 'steamapps', 'common', 'wallpaper_engine');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'wallpaper64.exe'), '');
  const other = path.join(root, '库 [2] & files');
  fs.writeFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), '"path" "' + other.replaceAll('\\', '\\\\') + '"');
  const add = (library, id, spec = {}) => {
    const dir = path.join(library, 'steamapps', 'workshop', 'content', '431960', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ type: 'web', ...spec }));
    if (spec.preview) fs.writeFileSync(path.join(dir, spec.preview), Buffer.from([255, 216]));
    return dir;
  };
  const background = (library, id) => {
    const dir = add(library, id, { file: 'index.html' });
    fs.writeFileSync(path.join(dir, 'index.html'), '<script>throw Error("never run")</script>');
    const image = path.join(dir, '背景.jpg');
    fs.writeFileSync(image, Buffer.concat([Buffer.from([255, 216]), Buffer.alloc(100000)]));
    return image;
  };
  const scan = (onlyId) => catalog(root, undefined, {
    onlyId, getSteam: async () => root, previews: async () => [],
  });
  return { root, other, add, background, scan };
}

test('Colour presets find a single safe dependency across libraries even without a cover', async t => {
  const { root, other, add, background, scan } = twoLibraries(t);
  const preset = { dependency: '100', preset: { schemecolor: '0 1 1' } };
  add(root, '101', { ...preset, preview: 'cover.jpg' });
  add(root, '102', preset);
  const image = background(other, '100');
  const rows = await scan();
  for (const id of ['101', '102']) {
    const row = rows.find(item => item.id === id);
    assert.equal(row.kind, 'image');
    assert.equal(row.inherited, true);
    assert.equal((await checkedMovie(row)).file, image);
    assert.equal(path.basename(row.preview), id === '101' ? 'cover.jpg' : '背景.jpg');
    await assert.rejects(checkWebProject(row));
  }
  const retry = await scan('102');
  assert.deepEqual(retry.map(row => row.id), ['102']);
  assert.equal((await checkedMovie(retry[0])).file, image);
  fs.appendFileSync(image, 'updated');
  await assert.rejects(checkedMovie(retry[0]));
  fs.writeFileSync(image, Buffer.alloc(124000)); // Valid filename and size, wrong file signature.
  const stale = await scan();
  assert.deepEqual(stale.map(row => row.id), ['101']);
  assert.equal(stale[0].kind, 'web');
  assert.deepEqual(await scan('unavailable'), []);
});

test('Colour presets prefer the same library and reject chains, traversal and non-colour presets', async t => {
  const { root, other, add, background, scan } = twoLibraries(t);
  const preset = { dependency: '100', preset: { schemecolor: '0 1 1' }, preview: 'cover.jpg' };
  background(root, '100');
  const image = background(other, '100');
  add(other, '101', preset);
  add(other, '102', { ...preset, dependency: '101' });
  add(other, '103', { ...preset, dependency: '../100' });
  add(other, '104', { ...preset, preset: { selectvideo: 'files/missing.mp4' } });
  add(other, '105', { ...preset, dependency: '105' });
  const rows = await scan();
  assert.equal(rows.filter(x => x.id === '100').length, 1);
  assert.equal((await checkedMovie(rows.find(x => x.id === '101'))).file, image);
  for (const id of ['102', '103', '104', '105']) {
    const row = rows.find(x => x.id === id);
    assert.equal(row.kind, 'web');
    assert.equal(path.basename((await checkedMovie(row)).file), 'cover.jpg');
  }
});
