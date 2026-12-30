/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/**
 * Codex Prism — Windows Silent Entrypoints, Start Menu Shortcut & Scheduled Task Manager
 * Licensed under GPL-3.0-only
 */
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoSymlink, atomicWriteFileSync, ensureDataDirs, getPaths } from '../config/store.mjs';
import { launchCodexViaHelperSync, probeCodexPackageSync } from './codex-env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const BIN_CLI = path.join(REPO_ROOT, 'bin', 'codex-prism.mjs');
const HELPER_PS1 = path.join(__dirname, 'win-codex-helper.ps1');
const TASK_NAME = 'CodexPrismDaemon';

function getStartMenuShortcutPath() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Codex (Prism).lnk');
}

const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const shortcutScript = path.join(__dirname, 'win-shortcut.ps1');
const runAsync = promisify(execFile);
const shortcutOptions = { encoding:'utf8', timeout:20000, windowsHide:true };

function shortcutArgs(homeDir, mode) {
  return ['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',shortcutScript,'-Mode',mode,
    '-DataRoot',getPaths(homeDir).root,'-ShortcutPath',getStartMenuShortcutPath()];
}

// No file names, paths or command strings from the renderer.
export async function repairShortcutIcon(homeDir = os.homedir()) {
  const {stdout} = await runAsync(psExe, shortcutArgs(homeDir,'Repair'), shortcutOptions);
  return stdout.trim();
}

const pendingName = '.prism-install-pending';
const startupNames = { task: 'ScheduledTask:' + TASK_NAME, run: 'HKCU_Run:' + TASK_NAME };

function manageAutostart(homeDir, mode) {
  const output = execFileSync(psExe, [
    '-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',
    path.join(__dirname, 'win-autostart.ps1'), '-Mode', mode, '-DaemonVbs', getPaths(homeDir).daemonVbs,
  ], shortcutOptions);
  const status = JSON.parse(output);
  if (!Array.isArray(status.removed) || !Array.isArray(status.failed)) throw Error('Invalid startup status');
  return status;
}

export function inspectShortcut(homeDir = os.homedir()) {
  const status = execFileSync(psExe, shortcutArgs(homeDir,'Inspect'), shortcutOptions).trim();
  if (!['owned','missing'].includes(status)) {
    const zh = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh');
    throw Error(zh ? '开始菜单已有同名快捷方式或目录被重定向，安装已停止。请先检查 Codex (Prism).lnk。' :
      'Setup stopped. Check the existing Codex (Prism).lnk shortcut or redirected Start menu folder.');
  }
}

export function installationPending(homeDir = os.homedir()) {
  return fs.existsSync(path.join(getPaths(homeDir).root, pendingName));
}

export function buildLaunchPs1Content(nodeExe, cliPath) {
  return `param([switch]$NoWait)
$ErrorActionPreference = 'Stop'
$nodeExe = '${nodeExe.replace(/'/g, "''")}'
$cliPath = '${cliPath.replace(/'/g, "''")}'
$result = & $nodeExe $cliPath launch | Out-String
if ($NoWait -or $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$launch = $result | ConvertFrom-Json
if ($launch.ok -eq $true -and $launch.action -ceq 'focused_bare') {
  # Only the interactive Prism shortcut offers a retry. Never wait for a process to exit.
  $message = 'Prism cannot connect yet. If Codex is starting, give it a moment. If Prism is still missing, finish your work, quit Codex from the system tray, then choose Retry to open it with local debugging. Cancel to keep using Codex as is.'
  if ((Get-UICulture).TwoLetterISOLanguageName -eq 'zh') {
    $message = 'Prism 暂时无法连接。如果 Codex 正在启动，请稍候。若仍未恢复，请先完成工作，从系统托盘退出 Codex，再选“重试”以启用本地调试并重开。选“取消”可保持现状。'
  }
  # Retry/Cancel, information icon, default Cancel, above normal windows.
  $buttons = 0x05 -bor 0x40 -bor 0x100 -bor 0x1000
  $retry = 4
  $choice = (New-Object -ComObject WScript.Shell).Popup($message, 120, 'Codex Prism', $buttons)
  if ($choice -eq $retry) {
    & $nodeExe $cliPath launch | Out-Null
    exit $LASTEXITCODE
  }
}
`;
}

export function buildVbsRunner(commandLine) {
  const escaped = commandLine.replace(/"/g, '""');
  return Buffer.from(`\uFEFF' Codex Prism silent launcher (zero console window)
Set files = CreateObject("Scripting.FileSystemObject")
If files.FileExists(files.BuildPath(files.GetParentFolderName(WScript.ScriptFullName), "${pendingName}")) Then WScript.Quit 1
Set shell = CreateObject("WScript.Shell")
shell.Run "${escaped}", 0, False
`, 'utf16le');
}

function buildOfficialFallbackCmd(appId) {
  return `@echo off\r\nrem Launch unmodified official OpenAI Codex without Codex Prism\r\nstart "" explorer.exe "shell:AppsFolder\\${appId}"\r\n`;
}

// Gate both launchers during replacement. Write the silent runner first so a
// crash while upgrading legacy scripts cannot start the new login daemon early.
function writeLaunchers(paths, appId) {
  const launchPs1 = path.join(paths.root, 'LaunchCodexPrism.ps1');
  const launchCmd = `"${psExe}" -NoLogo -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${launchPs1}"`;
  const files = [
    [paths.daemonVbs, buildVbsRunner(`"${process.execPath}" "${BIN_CLI}" daemon`)],
    [paths.launcherVbs, buildVbsRunner(launchCmd)],
    [launchPs1, Buffer.from('\uFEFF'+buildLaunchPs1Content(process.execPath, BIN_CLI))],
    [paths.officialCmd, Buffer.from(buildOfficialFallbackCmd(appId))],
  ];
  const pending = path.join(paths.root, pendingName);
  const interrupted = fs.existsSync(pending);
  const previous = files.map(([file]) => {
    assertNoSymlink(file);
    try {
      if (fs.statSync(file).size > 4 * 1024 ** 2) throw Error('Unexpected launcher size');
      return fs.readFileSync(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }
  });
  atomicWriteFileSync(pending, 'Run Install.cmd again to finish setup.\n');
  let written = 0;
  try {
    for (const [file, bytes] of files) {
      atomicWriteFileSync(file, bytes);
      written++;
    }
    for (const [file, bytes] of files) {
      if (!fs.readFileSync(file).equals(bytes)) throw Error('Launcher verification failed');
    }
    fs.unlinkSync(pending);
  } catch (error) {
    // If rollback itself fails, leave the marker intact for a manual retry.
    while (written) {
      const [file, bytes] = files[--written];
      if (!fs.readFileSync(file).equals(bytes)) throw Error('Launcher changed during setup. Retry Install.cmd.');
      if (previous[written]) atomicWriteFileSync(file, previous[written]);
      else fs.unlinkSync(file);
    }
    if (!interrupted) fs.unlinkSync(pending);
    throw error;
  }
}

// Check ownership before stopping an older installation. The shortcut helper
// rechecks immediately before saving in case its target changed during setup.
export function prepareInstallation(homeDir = os.homedir()) {
  inspectShortcut(homeDir);
  const pkg = probeCodexPackageSync({ force: true });
  if (!pkg?.ok) throw Error(`OpenAI.Codex package unavailable: ${pkg?.error || 'unknown'}`);
  return () => {
    const paths = ensureDataDirs(homeDir);
    writeLaunchers(paths, pkg.appId);
    const iconStatus = execFileSync(psExe, [...shortcutArgs(homeDir,'Install'),
      '-PackageRoot',pkg.installLocation], shortcutOptions).trim();
    if (!['repaired','current','custom','unavailable'].includes(iconStatus)) {
      throw Error('Could not install the Codex (Prism) shortcut. Check the existing entry and retry.');
    }
    const startup = manageAutostart(homeDir, 'Install');
    const scheduledTaskRegistered = startup.task === 'owned';
    const registryRunRegistered = startup.run === 'owned';
    return {
      shortcutPath: getStartMenuShortcutPath(),
      iconStatus,
      launcherVbs: paths.launcherVbs,
      daemonVbs: paths.daemonVbs,
      officialCmd: paths.officialCmd,
      scheduledTask: TASK_NAME,
      scheduledTaskRegistered,
      registryRunRegistered,
      autostartRegistered: scheduledTaskRegistered || registryRunRegistered,
      startup,
      packageFamily: pkg.packageFamily,
      codexVersion: pkg.version,
    };
  };
}

export function installEntrypoints(homeDir = os.homedir()) {
  return prepareInstallation(homeDir)();
}

export function uninstallEntrypoints({ purge = false } = {}, homeDir = os.homedir()) {
  const paths = getPaths(homeDir);
  const shortcutPath = getStartMenuShortcutPath();
  const removed = [], failed = [], skipped = [];
  const fail = (item,error) => failed.push({item, reason: error?.code || error?.message || 'failed'});
  try {
    const result = manageAutostart(homeDir, 'Remove');
    for (const [key, item] of Object.entries(startupNames)) {
      if (result[key] === 'foreign') skipped.push(item);
      else if (result.failed.includes(key) || result[key] !== 'missing') fail(item, Error(result[key+'Error'] || 'still registered'));
      else if (result.removed.includes(key)) removed.push(item);
    }
  } catch (error) { fail('Autostart',error); }

  try {
    const status = execFileSync(psExe, shortcutArgs(homeDir,'Remove'), shortcutOptions).trim();
    if (status === 'removed') removed.push(shortcutPath);
    else if (status === 'foreign') skipped.push(shortcutPath);
    else if (status !== 'missing') fail(shortcutPath, Error(status));
  } catch (error) { fail(shortcutPath,error); }

  const runtimeFiles = [
    path.join(paths.root, 'LaunchCodexPrism.ps1'),
    paths.launcherVbs,
    paths.daemonVbs,
    paths.officialCmd,
    paths.stateFile,
    paths.pidFile,
    paths.stopFlagFile,
    paths.logFile,
    path.join(paths.root,'ui-update.json'),
    path.join(paths.root,'CodexPrism.ico'),
    path.join(paths.root,pendingName),
  ];
  for (const file of runtimeFiles) {
    try {
      fs.unlinkSync(assertNoSymlink(file));
      if (fs.existsSync(file)) throw Error('File still present');
      removed.push(file);
    } catch (error) {
      if (error.code !== 'ENOENT') fail(file,error);
    }
  }

  if (purge && !failed.length) {
    try {
      const root = assertNoSymlink(paths.root);
      if (fs.existsSync(root)) {
        fs.rmSync(root, { recursive: true });
        removed.push(root);
      }
    } catch (error) { fail(paths.root,error); }
  }

  return { ok: !failed.length, removed, failed, skipped, purged: Boolean(purge && !failed.length), taskName: TASK_NAME, shortcutPath };
}

export function startDaemonDetached(homeDir = os.homedir(), { requireInstalled = false } = {}) {
  if (installationPending(homeDir)) throw Error('Incomplete installation. Run Install.cmd again.');
  const paths = getPaths(homeDir);
  const wscriptExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
  if (!fs.existsSync(paths.daemonVbs)) {
    if (requireInstalled) return false;
    ensureDataDirs(homeDir);
    const daemonCmd = `"${process.execPath}" "${BIN_CLI}" daemon`;
    atomicWriteFileSync(paths.daemonVbs, buildVbsRunner(daemonCmd));
  }
  execFileSync(wscriptExe, ['//B', '//NoLogo', assertNoSymlink(paths.daemonVbs)], {
    stdio: 'ignore',
    windowsHide: true,
    timeout: 5000,
  });
}

export function launchCodexAndEnsureDaemon(homeDir = os.homedir()) {
  if (installationPending(homeDir)) throw Error('Incomplete installation. Run Install.cmd again.');
  // Launching Codex can take seconds. Do not recreate a runner removed by a
  // concurrent uninstall while the helper was waiting for the app.
  const requireInstalled = fs.existsSync(getPaths(homeDir).daemonVbs);
  const launchRes = launchCodexViaHelperSync();
  startDaemonDetached(homeDir, { requireInstalled });
  return launchRes;
}

export function getScheduledTaskStatus(homeDir = os.homedir()) {
  try {
    const status = manageAutostart(homeDir, 'Status');
    const registryRun = status.run === 'owned';
    return {
      exists: status.task === 'owned' || status.task === 'disabled',
      state: status.state, registryRun,
      autostartEnabled: status.task === 'owned' || registryRun,
      failed: status.failed, installationPending: installationPending(homeDir),
    };
  } catch {
    return { exists: false, registryRun: false, autostartEnabled: false, failed: ['task','run'] };
  }
}

export { TASK_NAME, HELPER_PS1, getStartMenuShortcutPath };
