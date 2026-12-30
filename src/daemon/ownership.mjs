/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/* Codex Prism · GPL-3.0-only · One daemon per profile, including concurrent launches. */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { assertNoSymlink, atomicWriteFileSync, ensureDataDirs, getPaths, readRuntimeState } from '../config/store.mjs';

// Windows named pipes and Linux abstract sockets disappear even after a crash.
// No command protocol, TCP port, profile path or stale lock file is exposed.
function lockName(root) {
  const real = fs.realpathSync.native(root);
  const key = createHash('sha256').update(process.platform === 'win32' ? real.toLowerCase() : real).digest('hex');
  return (process.platform === 'win32' ? '\\\\.\\pipe\\' : '\0') + 'codex-prism-' + key;
}

function tryLock(root) {
  return new Promise((resolve, reject) => {
    const server = net.createServer(socket => socket.destroy());
    server.once('error', err => err.code === 'EADDRINUSE' ? resolve(null) : reject(err));
    server.listen({ path: lockName(root), exclusive: true }, () => resolve(() => server.close()));
  });
}

function record(paths) {
  let raw;
  try {
    raw = fs.readFileSync(assertNoSymlink(paths.pidFile), 'utf8').trim();
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  // Keep the PID first for older launchers that use parseInt.
  const match = /^([1-9]\d{0,9})(?:\r?\n(pipe:[a-f0-9-]{36}))?$/.exec(raw);
  return match ? { pid: Number(match[1]), token: match[2] } : null;
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

// Diagnostic for the CLI. Acquisition and shutdown never rely on this number alone.
export function readExistingDaemonPid(homeDir = os.homedir()) {
  try {
    const paths = getPaths(homeDir);
    const owner = record(paths);
    if (!owner || !alive(owner.pid)) return 0;
    if (!owner.token && readRuntimeState(homeDir)?.daemonPid !== owner.pid) return 0;
    if (owner.token && process.platform === 'win32') {
      // A busy named pipe still has an owner. existsSync reports false in that case.
      try { fs.statSync(lockName(paths.root)); } catch (err) { if (err.code !== 'EBUSY') return 0; }
    }
    return owner.pid;
  } catch {
    return 0;
  }
}

// Only a pre-lock installation can own the profile while our pipe is free.
// Check the old CLI invocation locally. Never log a process's command line.
async function isLegacyDaemon(paths, owner) {
  if (!owner || owner.token || owner.pid === process.pid || !alive(owner.pid)) return false;
  const { pid } = owner;
  if (process.platform === 'linux') {
    try {
      const args = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0');
      return args.some((arg, i) => path.basename(arg) === 'codex-prism.mjs' && args[i + 1] === 'daemon');
    } catch (err) {
      if (err.code === 'ENOENT') return false;
      throw err;
    }
  }
  const { execFileSync } = await import('node:child_process');
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const st = fs.statSync(paths.pidFile, { throwIfNoEntry: false });
  if (!st) return false;
  const published = Math.ceil(st.mtimeMs);
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$p = Get-CimInstance Win32_Process -Filter 'ProcessId=" + pid + "' -Property CommandLine,CreationDate",
    "if (!$p -or ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds() -gt " + published + ") { 'other' }",
    "elseif (!$p.CommandLine) { 'unknown' }",
    String.raw`elseif ($p.CommandLine -match '(?:^|[\\/\s"])codex-prism\.mjs"?\s+"?daemon"?(?:\s|$)') { 'prism' }`,
    "else { 'other' }",
  ].join('\n');
  const result = execFileSync(ps, ['-NoProfile', '-NonInteractive', '-Command', script],
    { windowsHide: true, encoding: 'utf8', timeout: 5000 }).trim();
  if (result === 'other') return false;
  if (result === 'prism') return true;
  throw Error('Cannot verify the previous Prism daemon. No process was killed.');
}

function removeIfPresent(file) {
  try { fs.unlinkSync(file); } catch (err) { if (err.code !== 'ENOENT') throw err; }
}

// Another launcher may briefly have the old file open during a Windows rename.
// Retain the lock while retrying; persistent errors still reach the caller.
async function publish(file, value) {
  for (let attempt = 0; ; attempt++) {
    try { return atomicWriteFileSync(file, value); } catch (err) {
      if (process.platform !== 'win32' || attempt >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await delay(5 * 2 ** attempt);
    }
  }
}

export async function acquireDaemon(homeDir = os.homedir()) {
  const paths = ensureDataDirs(homeDir);
  const unlock = await tryLock(paths.root);
  if (!unlock) {
    // An owner may still be publishing its PID. Wait for that diagnostic only.
    // Re-contesting the lock here could revive an obsolete sign-in command
    // immediately after an uninstall or an upgrade has released the profile.
    for (let retry = 0; ; retry++) {
      const pid = readExistingDaemonPid(homeDir);
      if (pid || retry >= 10) return { pid };
      await delay(25);
    }
  }
  try {
    const owner = record(paths);
    if (await isLegacyDaemon(paths, owner)) {
      unlock();
      return { pid: owner.pid };
    }
    removeIfPresent(paths.stopFlagFile);
    const token = 'pipe:' + randomUUID();
    await publish(paths.pidFile, process.pid + '\n' + token + '\n');
    let released = false;
    return {
      paths, pid: process.pid,
      shouldStop() {
        if (!fs.existsSync(paths.stopFlagFile)) return false;
        try {
          const request = fs.readFileSync(assertNoSymlink(paths.stopFlagFile), 'utf8').trim();
          // Older versions send plain timestamps. New requests target one incarnation.
          if (request.startsWith('pipe:') && request !== token) return false;
          removeIfPresent(paths.stopFlagFile);
          return true;
        } catch { return false; }
      },
      release() {
        if (released) return;
        released = true;
        try {
          if (record(paths)?.token === token) removeIfPresent(paths.pidFile);
        } finally { unlock(); }
      },
    };
  } catch (err) {
    unlock();
    throw err;
  }
}

export function stopDaemonAndWait(timeoutMs = 15000, homeDir = os.homedir()) {
  return withStoppedDaemon(status => status, homeDir, timeoutMs);
}

// Do not release the owner lock between observing shutdown and changing the
// profile. A sign-in task can still fire while its entry is being removed.
export async function withStoppedDaemon(operation, homeDir = os.homedir(), timeoutMs = 15000) {
  const paths = ensureDataDirs(homeDir);
  const deadline = Date.now() + timeoutMs;
  let target;
  for (;;) {
    const unlock = await tryLock(paths.root);
    try {
      const owner = record(paths);
      const same = owner && target && owner.pid === target.pid && owner.token === target.token;
      const legacy = unlock && (same && !owner.token ? alive(owner.pid) : await isLegacyDaemon(paths, owner));
      if (unlock && !legacy) {
        // We acquired the lock. A leftover modern PID is stale, even if its number is live.
        removeIfPresent(paths.pidFile);
        removeIfPresent(paths.stopFlagFile);
        const status = target ? { stopped: true, wasRunning: true, pid: target.pid } : { stopped: true, wasRunning: false };
        return await operation(status);
      }
      // A holder may still be between acquiring the lock and publishing its token.
      // If it replaces a stale record, the old request cannot affect that new token.
      if (!same && (legacy || owner?.token)) {
        target = owner;
        await publish(paths.stopFlagFile, (owner.token || Date.now()) + '\n');
      }
    } finally { unlock?.(); }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw Error('Prism shutdown timed out. Installation and removal stopped. No process was killed.');
    await delay(Math.min(100, remaining));
  }
}
