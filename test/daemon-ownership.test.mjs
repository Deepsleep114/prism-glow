/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/* Codex Prism · GPL-3.0-only · Isolated processes, no live client or installation. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ensureDataDirs } from '../src/config/store.mjs';
import { acquireDaemon, withStoppedDaemon } from '../src/daemon/ownership.mjs';
import { readExistingDaemonPid, stopDaemonAndWait } from '../src/daemon/daemon.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'prism lock 测试-'));
  const paths = ensureDataDirs(home);
  const children = [];
  t.after(async () => {
    for (const child of children) {
      if (child.connected) child.disconnect();
      await child.done;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  function start(name, code) {
    const file = path.join(home, name);
    fs.writeFileSync(file, [
      "import fs from 'node:fs';",
      'const paths = ' + JSON.stringify(paths) + ';',
      "process.on('disconnect', () => process.exit());",
      code,
    ].join('\n'));
    const child = fork(file, ['daemon'], {
      execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true,
    });
    child.done = once(child, 'exit');
    children.push(child);
    return child;
  }
  return { home, paths, start };
}

const result = async child => (await once(child, 'message', { signal: AbortSignal.timeout(10000) }))[0];

test('concurrent login and shortcut start have one owner, even after abrupt exit', async t => {
  const { home, paths, start } = fixture(t);
  const url = new URL('../src/daemon/ownership.mjs', import.meta.url);
  const jobs = [1, 2].map(i => {
    const child = start('candidate' + i + '.mjs', [
      'import {acquireDaemon} from ' + JSON.stringify(url) + ';',
      "process.on('message', async cmd => {",
      "  if (cmd === 'crash') process.exit(17);",
      '  const instance = await acquireDaemon(' + JSON.stringify(home) + ');',
      '  process.send({entered:Boolean(instance.release), pid:instance.pid});',
      '});',
      "process.send('ready');",
    ].join('\n'));
    return { child, ready: result(child) };
  });
  await Promise.all(jobs.map(job => job.ready));
  const results = await Promise.all(jobs.map(({ child }) => {
    const response = result(child);
    child.send('start');
    return response;
  }));
  assert.equal(results.filter(info => info.entered).length, 1);
  const winner = jobs[results.findIndex(info => info.entered)].child;
  assert.ok(results.every(info => info.pid === winner.pid));
  assert.equal(readExistingDaemonPid(home), winner.pid);
  assert.equal((await acquireDaemon(home)).pid, winner.pid);
  winner.send('crash');
  assert.equal((await winner.done)[0], 17);
  assert.equal(fs.existsSync(paths.pidFile), true);
  const next = await acquireDaemon(home);
  assert.equal(next.pid, process.pid);
  next.release();
  assert.equal(fs.existsSync(paths.pidFile), false);
});

test('a live unrelated process in a stale old PID file blocks neither stop nor start', async t => {
  const { home, paths, start } = fixture(t);
  const child = start('unrelated.mjs', "process.send('ready');");
  await result(child);
  const check = process.kill, signals = [];
  t.mock.method(process, 'kill', (pid, signal) => {
    signals.push(signal);
    assert.equal(signal, 0);
    return check(pid, signal);
  });
  fs.writeFileSync(paths.pidFile, child.pid + '\n');
  assert.equal(readExistingDaemonPid(home), 0);
  assert.deepEqual(await stopDaemonAndWait(100, home), { stopped: true, wasRunning: false });
  assert.equal(fs.existsSync(paths.stopFlagFile), false);
  fs.writeFileSync(paths.pidFile, child.pid + '\n');
  fs.writeFileSync(paths.stateFile, JSON.stringify({ daemonPid: child.pid, status: 'ready' }));
  const replacement = await acquireDaemon(home);
  try {
    assert.equal(replacement.pid, process.pid);
    assert.ok(signals.length >= 2 && signals.every(signal => signal === 0));
    assert.equal(child.exitCode, null);
  } finally { replacement.release(); }
});

test('pre-lock daemon remains exclusive and exits on its original cooperative flag', async t => {
  const { home, paths, start } = fixture(t);
  const child = start('codex-prism.mjs', [
    'fs.writeFileSync(paths.pidFile, String(process.pid));',
    'setInterval(() => {',
    '  if (fs.existsSync(paths.stopFlagFile)) {',
    "    if (!/^\\d+\\s*$/.test(fs.readFileSync(paths.stopFlagFile, 'utf8'))) process.exit(9);",
    '    fs.unlinkSync(paths.stopFlagFile); fs.unlinkSync(paths.pidFile); process.exit(0);',
    '  }',
    '}, 20);',
    "process.send('ready');",
  ].join('\n'));
  await result(child);
  const old = await acquireDaemon(home);
  try { assert.deepEqual(old, { pid: child.pid }); } finally { old.release?.(); }
  assert.equal((await stopDaemonAndWait(10000, home)).pid, child.pid);
  assert.equal((await child.done)[0], 0);
  assert.equal(fs.existsSync(paths.stopFlagFile), false);
});

test('shutdown waits for actual release, ignores old stop tokens and isolates profiles', async t => {
  const { home, paths } = fixture(t);
  const first = await acquireDaemon(home);
  const oldToken = fs.readFileSync(paths.pidFile, 'utf8').trim().split('\n')[1];
  first.release();
  const current = await acquireDaemon(home);
  const other = await acquireDaemon(fixture(t).home);
  try {
    fs.writeFileSync(paths.stopFlagFile, oldToken);
    assert.equal(current.shouldStop(), false);
    const stopped = stopDaemonAndWait(2000, home);
    await delay(100);
    assert.equal(current.shouldStop(), true);
    assert.equal(other.shouldStop(), false);
    assert.equal((await acquireDaemon(home)).release, undefined);
    current.release();
    assert.deepEqual(await stopped, { stopped: true, wasRunning: true, pid: process.pid });
    fs.writeFileSync(other.paths.stopFlagFile, '12345\n');
    assert.equal(other.shouldStop(), true);
  } finally {
    current.release();
    other.release();
  }
});

test('PID publication failure releases the lock and release preserves foreign markers', async t => {
  const { home, paths } = fixture(t);
  const rename = fs.renameSync;
  let error = 'ENOSPC';
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === paths.pidFile && error) {
      const code = error;
      error = null;
      throw Object.assign(Error('synthetic PID write failure'), { code });
    }
    return rename(from, to);
  });
  await assert.rejects(acquireDaemon(home), { code: 'ENOSPC' });
  if (process.platform === 'win32') error = 'EPERM';
  const owner = await acquireDaemon(home);
  assert.equal(owner.pid, process.pid);
  assert.equal(error, null);
  fs.writeFileSync(paths.pidFile, '54321\n');
  owner.release();
  assert.equal(fs.readFileSync(paths.pidFile, 'utf8'), '54321\n');
});

test('a launch pending during setup cannot take over after release, and failed setup unlocks', async t => {
  const { home, paths } = fixture(t);
  let pending;
  const stopped = await withStoppedDaemon(async status => {
    // Finish setup exactly when the contender has observed the held lock and
    // reached its first PID check. Its diagnostic retry must not start a daemon.
    const read = fs.readFileSync;
    const observed = Promise.withResolvers();
    const probe = t.mock.method(fs, 'readFileSync', (file, ...args) => {
      if (file === paths.pidFile) observed.resolve();
      return read(file, ...args);
    });
    try {
      pending = acquireDaemon(home);
      await Promise.race([observed.promise, pending]);
    } finally { probe.mock.restore(); }
    return status;
  }, home);
  assert.deepEqual(stopped, { stopped: true, wasRunning: false });
  const late = await pending;
  try { assert.equal(late.release, undefined); } finally { late.release?.(); }
  await assert.rejects(withStoppedDaemon(() => { throw Error('setup failed'); }, home), /setup failed/);
  const fresh = await acquireDaemon(home);
  assert.equal(fresh.pid, process.pid);
  fresh.release();
});
