/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
// SPDX-License-Identifier: GPL-3.0-only
// Only temporary preference files and synthetic streams. No application or GPU required.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { createEngine } from '../src/daemon/wallpaper-engine/service.mjs';
import { catalog } from '../src/daemon/wallpaper-engine/library.mjs';
import { preferenceStore, restoreRequested } from '../src/daemon/wallpaper-engine/preferences.mjs';

const base = { uid: '1', revision: 0, on: true, mode: 'live', audible: false, available: true, hidden: false };
const scene = id => ({ id, title: id, kind: 'scene', project: 'mock/' + id, exe: 'mock', resolution: [160, 90] });
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-recovery-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const items = [scene('1'), scene('2'), scene('3')];
  const db = preferenceStore(root, items);
  db.save(base);
  const state = { ...base };
  const logs = { captures: [], statuses: [], calls: [], closed: [], cleaned: [], scans: 0, frames: 0 };
  const session = {
    closed: false,
    async evaluate(code) {
      logs.calls.push(code);
      if (code === 'document.hidden') return state.hidden;
      if (code.startsWith('window.__codexPrismEnginePanel?.read(') && !code.includes('&&(')) {
        if (!code.includes('read(-1,')) logs.statuses.push(code.split(',')[1]);
        return { ...state };
      }
      if (code.includes('Media?.tick(')) return { frames: logs.frames, focus: true, hidden: state.hidden, ...logs.tick };
      if (code.startsWith('(function controls')) return !logs.occupied;
      if (code.startsWith('!window.__codexPrismEnginePanel')) return !logs.occupied;
      return true;
    },
  };
  const entry = { session, ready: true };
  let now = 10000;
  t.mock.method(Date, 'now', () => now);
  const advance = ms => { now += ms; };
  const options = {
    platform: 'win32',
    scan: async () => { logs.scans++; return [...items]; },
    isRunning: async () => true,
    accelerator: async () => undefined,
    prepare: async item => ({ project: item.project, cleanup: async () => { logs.cleaned.push(item.id); } }),
    captureScene(exe, project, format) {
      const child = new EventEmitter();
      child.stdin = new PassThrough();
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.exitCode = null;
      child.stdin.on('data', data => {
        if (data.toString().trim() !== 'stop') return;
        logs.closed.push(project);
        child.exitCode = 0;
        queueMicrotask(() => child.emit('close', 0));
      });
      logs.captures.push({ project, format });
      logs.pushFrame = () => child.stdout.write(Buffer.from([2, 0, 0, 0, 1, 2]));
      return child;
    },
    async sleep(ms) {
      advance(ms);
      if (++logs.round > 100) entry.ready = false;
      else await logs.onSleep?.(logs.round);
    },
  };
  logs.round = 0;
  return { root, items, entry, state, logs, options, advance };
}

test('Pending scene preparation cannot outlive a selection, visibility or connection change', async t => {
  for (const change of ['off', 'hidden', 'unavailable', 'different', 'handoff', 'closed']) {
    const { root, state, entry, logs, options, items } = fixture(t);
    items[0].webEngine = true;
    state.handoff = change === 'handoff';
    const original = options.prepare;
    options.prepare = async item => {
      const tmp = await original(item);
      if (change === 'off') state.on = false;
      if (change === 'hidden') state.hidden = true;
      if (change === 'unavailable') state.available = false;
      if (change === 'different') state.uid = '2';
      if (change === 'handoff') state.handoff = false;
      if (change === 'closed') entry.session.closed = true;
      return tmp;
    };
    logs.onSleep = () => { entry.ready = false; };
    await createEngine(root, options).open(entry);
    assert.deepEqual(logs.cleaned, ['1'], change);
    assert.equal(logs.captures.length, 0, change);
  }
});

test('A newer choice made during a slow engine probe wins; a late reply cannot launch A or B', async t => {
  const { root, entry, state, logs, options } = fixture(t);
  let probes = 0;
  options.isRunning = async () => {
    if (!probes++) {
      for (const uid of ['2', '3']) {
        state.uid = uid;
        state.revision++;
        engine.save(entry, state);
      }
    }
    return true;
  };
  const engine = createEngine(root, options);
  logs.onSleep = n => { if (n >= 4) entry.ready = false; };
  await engine.open(entry);
  assert.deepEqual(logs.captures.map(c => c.project), ['mock/3']);
  assert.deepEqual(logs.closed, ['mock/3']);
});

test('A newer binding invalidates the pending launch even if its final UI read arrives late', async t => {
  const { root, entry, logs, options, state } = fixture(t);
  const engine = createEngine(root, options);
  const evaluate = entry.session.evaluate;
  entry.session.evaluate = async code => {
    const result = await evaluate(code);
    if (code === 'window.__codexPrismEnginePanel?.read(-1,"")') {
      state.on = false;
      state.revision++;
      engine.save(entry, state);
    }
    return result;
  };
  logs.onSleep = () => { entry.ready = false; };
  await engine.open(entry);
  assert.ok(!restoreRequested(root));
  assert.equal(logs.captures.length, 0);
  assert.deepEqual(logs.cleaned, ['1']);
});

test('A reconnect waits out an old panel without rescanning every poll, then attaches once', async t => {
  const { root, entry, logs, options, advance } = fixture(t);
  logs.occupied = true;
  const engine = createEngine(root, options);
  await engine.attach(entry);
  for (let i = 0; i < 6; i++) {
    advance(2500);
    await engine.attach(entry);
  }
  assert.equal(logs.scans, 1);
  assert.equal(logs.captures.length, 0);
  logs.occupied = false;
  logs.onSleep = () => { entry.ready = false; };
  advance(2500);
  await engine.attach(entry);
  assert.equal(logs.scans, 2);
  assert.deepEqual(logs.closed, ['mock/1']);
});

test('Off on a surviving panel is saved even while the disconnected owner is winding down', async t => {
  const { root, entry, logs, options, advance } = fixture(t);
  entry.session.wsUrl = 'mock/main';
  const next = { ready: true, session: { ...entry.session } };
  const foreign = { ready: true, session: { ...entry.session, wsUrl: 'mock/other' } };
  const engine = createEngine(root, options);
  const off = { ...base, revision: 1, on: false, saveId: 'a'.repeat(32) };
  let release, signal;
  const held = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { signal = resolve; });
  logs.onSleep = () => { signal(); return held; };
  const task = engine.attach(entry);
  try {
    await waiting;
    assert.equal(engine.save(next, off), false); // Original socket still owns playback.
    entry.session.closed = true;
    engine.attach(next);
    assert.equal(engine.save(entry, off), false);
    assert.equal(engine.save(foreign, off), false);
    assert.equal(engine.save(next, off), true);
    assert.ok(logs.calls.some(code => code.includes('saveResult') && code.includes(off.saveId + '",true')));
    assert.equal(restoreRequested(root), false);
  } finally {
    release();
    await task;
  }
  advance(20000);
  assert.equal(engine.save(next, base), false); // Older revision cannot undo Off.
  await engine.attach(next);
  assert.equal(logs.scans, 1);
  assert.equal(logs.captures.length, 1);
  assert.deepEqual(logs.closed, ['mock/1']);
});

test('A panel awaiting takeover accepts Off, reports failed saves, and can opt back in', async t => {
  const { root, entry, logs, options, advance } = fixture(t);
  entry.session.wsUrl = 'mock/main';
  const engine = createEngine(root, options);
  logs.occupied = true;
  await engine.attach(entry);
  advance(2500);
  await engine.attach(entry);
  const off = { ...base, revision: 2, on: false, saveId: 'b'.repeat(32) };
  const rename = fs.renameSync;
  fs.renameSync = () => { throw Error('busy'); };
  try { assert.equal(engine.save(entry, off), false); }
  finally { fs.renameSync = rename; }
  assert.ok(logs.calls.some(code => code.includes('saveResult') && code.includes(off.saveId + '",false')));
  assert.equal(restoreRequested(root), true);
  advance(2500);
  await engine.attach(entry);
  assert.equal(logs.scans, 1);
  assert.equal(engine.save(entry, { ...off, saveId: 'c'.repeat(32) }), true);
  assert.equal(restoreRequested(root), false);
  assert.equal(engine.save(entry, base), false);
  assert.equal(engine.save({ ready: true, session: { ...entry.session, wsUrl: 'mock/other' } }, { ...base, revision: 3 }), false);
  logs.occupied = false;
  advance(2500);
  logs.onSleep = () => { entry.ready = false; };
  await engine.attach(entry);
  assert.equal(logs.captures.length, 0);
  assert.equal(engine.save(entry, { ...base, revision: 3 }), true);
  await engine.attach(entry);
  assert.equal(logs.scans, 2);
  assert.equal(logs.captures.length, 1);
});

test('An occupied panel cannot cause an endless chain of discovery calls', async t => {
  const { root, entry, logs, options, advance } = fixture(t);
  const engine = createEngine(root, options);
  logs.occupied = true;
  for (let i = 0; i < 200; i++) {
    advance(2500);
    await engine.attach(entry);
  }
  assert.equal(logs.scans, 1);
  assert.ok(logs.calls.length > 1 && logs.calls.length <= 13);
  assert.equal(logs.captures.length, 0);
  logs.occupied = false;
  logs.onSleep = () => { entry.ready = false; };
  await engine.open(entry);
  assert.equal(logs.scans, 2);
  assert.equal(logs.captures.length, 1);
});

test('No first frame, a frozen capture and a frozen decoder all stop; slow and paused scenes do not', async t => {
  for (const mode of ['no-first', 'frozen', 'decoder', 'paused', 'hidden', 'slow', 'cached']) {
    const { root, entry, logs, options, advance } = fixture(t);
    logs.onSleep = n => {
      if (n >= 8) { entry.ready = false; return; }
      if (mode === 'no-first') { advance(4000); return; }
      if (n === 1) logs.frames = 1;
      if (n === 1 || mode === 'slow' || mode === 'decoder') logs.pushFrame();
      if (mode === 'slow') logs.frames++;
      if (mode === 'cached') logs.tick = { cached: 5 };
      if (mode === 'paused') logs.tick = { paused: true };
      if (mode === 'hidden') logs.tick = { hidden: true };
      advance(4000);
    };
    await createEngine(root, options).open(entry);
    assert.equal(logs.statuses.includes('"error"'), ['no-first', 'frozen', 'decoder'].includes(mode), mode);
    assert.deepEqual(logs.closed, ['mock/1'], mode);
  }
});

test('One web confirmation never restarts an external page after the capture was stopped', async t => {
  const { root, entry, logs, items, state, options } = fixture(t);
  items[0].webEngine = true;
  state.handoff = true;
  logs.onSleep = n => {
    state.hidden = n <= 6;
    if (n === 10) entry.ready = false;
  };
  await createEngine(root, options).open(entry);
  assert.equal(logs.captures.length, 1);
  assert.equal(logs.captures[0].format.web, true);
  assert.ok(logs.calls.some(call => call.includes('endHandoff')));
});

test('Hide immediately stops the fixed-rate hardware relay, even before its window handshake', async t => {
  const { root, entry, logs, options, state } = fixture(t);
  logs.tick = { canDecode: true };
  options.accelerator = async () => 'unused';
  let released;
  logs.onSleep = n => {
    if (n === 1) state.hidden = true;
    if (n === 2) {
      released = logs.closed.length;
      entry.ready = false;
    }
  };
  await createEngine(root, options).open(entry);
  assert.equal(logs.captures[0].format.hardware, true);
  assert.equal(released, 1);
});

test('Cooperative shutdown reaches the scene helper while the UI is still blocked', async t => {
  const { root, entry, logs, options } = fixture(t);
  let release, started;
  const blocked = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { started = resolve; });
  logs.onSleep = () => { started(); return blocked; };
  const engine = createEngine(root, options);
  const task = engine.open(entry);
  await waiting;
  const stopping = engine.stop();
  try {
    assert.deepEqual(logs.closed, ['mock/1']);
  } finally {
    release();
    await Promise.all([task, stopping]);
  }
  assert.deepEqual(logs.closed, ['mock/1']);
  assert.deepEqual(logs.cleaned, ['1']);
});

test('Retry obtains a new verified movie, rejects missing or invalid replacements, and respects selection changes', async t => {
  for (const change of ['timestamp', 'replacement', 'invalid', 'missing', 'changed-selection']) {
    const { root, entry, logs, options, state } = fixture(t);
    const steam = path.join(root, 'steamapps');
    const dir = path.join(steam, 'workshop', 'content', '431960', '1');
    const app = path.join(steam, 'common', 'wallpaper_engine');
    fs.mkdirSync(app, { recursive: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(app, 'wallpaper64.exe'), '');
    const clip = path.join(dir, 'clip.mp4');
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ type: 'video', file: 'clip.mp4' }));
    fs.writeFileSync(clip, Buffer.from('0000000c6d6f6f7661766343', 'hex'));
    const scans = [], movies = [];
    options.scan = async (folder, signal, extra) => {
      scans.push(extra?.onlyId);
      const result = await catalog(folder, signal, { getSteam: async () => root, previews: async () => [], ...extra });
      if (scans.length === 1) {
        if (change === 'timestamp') fs.utimesSync(clip, 1000, 1000);
        else {
          fs.unlinkSync(clip);
          if (change !== 'missing') fs.writeFileSync(clip, change === 'invalid' ? 'invalid' :
            Buffer.from('0000000c6d6f6f7668766343', 'hex'));
        }
      } else if (change === 'changed-selection') {
        state.on = false;
        state.revision++;
      }
      return result;
    };
    entry.session.wallpaperURL = async item => { movies.push(item.codec); return 'blob:verified'; };
    logs.onSleep = n => {
      if (n === 1) state.revision++;
      if (n > 4) entry.ready = false;
    };
    await createEngine(root, options).open(entry);
    assert.deepEqual(scans, [undefined, '1'], change);
    assert.ok(logs.statuses.includes('"error"'), change);
    assert.deepEqual(movies, change === 'timestamp' ? ['avcC'] : change === 'replacement' ? ['hvcC'] : [], change);
    assert.equal(logs.captures.length, 0);
  }
});

test('A failed preference save reports its ID, stays off after reconnect and can be retried', async t => {
  const { root, entry, logs, options } = fixture(t);
  const engine = createEngine(root, options);
  const rename = fs.renameSync;
  const saveId = '0123456789abcdef0123456789abcdef';
  let saved;
  logs.onSleep = () => {
    fs.renameSync = () => { throw Error('write denied'); };
    try { saved = engine.save(entry, { ...base, on: false, saveId }); }
    finally { fs.renameSync = rename; }
    entry.ready = false;
  };
  await engine.open(entry);
  assert.equal(saved, false);
  assert.ok(restoreRequested(root));
  assert.ok(logs.calls.some(code => code.includes('saveResult') && code.includes(saveId) && code.includes('false')));
  const next = { ...entry, ready: true };
  await engine.attach(next);
  assert.equal(logs.scans, 1);
  logs.onSleep = () => {
    saved = engine.save(next, { ...base, on: false, saveId });
    next.ready = false;
  };
  await engine.open(next);
  assert.equal(saved, true);
  assert.ok(!restoreRequested(root));
  assert.ok(logs.calls.some(code => code.includes('saveResult') && code.includes(saveId) && code.includes('true')));
});
