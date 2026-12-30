#!/usr/bin/env node
/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/* Prism Glow · GPL-3.0-only · 2026-12-28 · Windows setup */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {probeCodexPackageSync} from '../src/platform/codex-env.mjs';
import {installationPending,inspectShortcut} from '../src/platform/win-launcher.mjs';
import {getPaths,assertNoSymlink,validateExistingConfig} from '../src/config/store.mjs';
import {BASE_VERSION,compileRuntimeBundle} from '../src/runtime/bundle-compiler.mjs';
import {readSpectrumAsset,spectrumVideo,spectrumReading,spectrumPoster} from '../src/config/spectrum.mjs';

const cli=fileURLToPath(new URL('./codex-prism.mjs',import.meta.url));
const cmd=process.argv[2];
const zh=Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh');
const say=(a,b)=>console.log(zh?a:b);
function backup() {
  const {root}=getPaths(os.homedir());
  const files=['config.json','wallpaper-engine.json','LaunchCodexPrism.ps1','LaunchCodexPrism.vbs',
    'StartDaemonSilent.vbs','LaunchOfficialCodex.cmd'].map(f=>assertNoSymlink(path.join(root,f)))
    .filter(f=>fs.existsSync(f));
  if (!files.length) return;
  const backupDir=assertNoSymlink(path.join(root,'glow-backups',new Date().toISOString().replace(/[:.]/g,'-')));
  fs.mkdirSync(backupDir,{recursive:true});
  for (const f of files) {
    if (!fs.statSync(f).isFile() || fs.statSync(f).size>4*1024**2) throw Error('Unexpected settings file.');
    const copy=path.join(backupDir,path.basename(f));
    fs.copyFileSync(f,copy,fs.constants.COPYFILE_EXCL);
    if (!fs.readFileSync(copy).equals(fs.readFileSync(f))) throw Error('Backup verification failed.');
  }
  say('已备份原设置与启动脚本','Settings and launcher scripts backed up');
  console.log(backupDir);
}
async function main() {
  if (process.platform!=='win32' || Number(process.versions.node.split('.')[0])<22)
    throw Error('Requires Windows and Node.js 22+.');
  if (!['install','uninstall','--check'].includes(cmd)) throw Error('Expected install, uninstall or --check');
  console.log('Wallpaper Codex Engine   v'+BASE_VERSION+'   /   Windows');
  if (cmd!=='uninstall') {
    if (installationPending()) {
      const warning=zh ? '上次安装中断，请在完整目录重新运行 Install.cmd。' :
        'Previous setup was interrupted. Run Install.cmd again from the complete package.';
      if (cmd==='--check') throw Error(warning);
      console.warn(warning);
    }
    validateExistingConfig();
    inspectShortcut();
    if (![spectrumPoster,spectrumVideo,spectrumReading].every(a=>readSpectrumAsset(a))) throw Error('Invalid media. Extract the complete ZIP.');
    compileRuntimeBundle();
    const info=probeCodexPackageSync({force:true});
    if (!info?.ok) throw Error('Codex Desktop (Windows MSIX) not found.');
    console.log('Codex Desktop '+info.version+'   /   Node '+process.versions.node);
    if (cmd==='--check') {console.log('Preflight OK. No changes.');return;}
    say('请先把整个文件夹放到长期保留的位置。安装后请勿移动。',
      'Keep the entire extracted folder in a permanent location.');
    say('安装会复用 Prism 的设置、开始菜单入口和登录启动任务。如需切回旧版，请保留其目录。',
      'Setup reuses Prism settings, Start menu shortcut and sign-in task. Keep the previous folder to switch back.');
    say('启动方式会开启本机调试端口。仅在可信电脑上使用。',
      'This launcher enables local debugging. Use only on a trusted computer.');
  } else say('将停用当前 Prism 启动入口，保留设置和壁纸。','Removes the active Prism launcher. Keeps settings and wallpapers.');
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try {
    const confirm=await rl.question(zh?'输入 Y 并回车继续，其他输入取消  ':'Type Y and press Enter to continue  ');
    if (confirm.trim().toLowerCase()!=='y') { say('已取消。','Cancelled.');return; }
  } finally { rl.close(); }
  backup();
  const run=spawnSync(process.execPath,[cli,cmd],{encoding:'utf8',windowsHide:true});
  const res=run.stdout?.trim() ? JSON.parse(run.stdout) : null;
  if (res?.skipped?.length) {
    say('已保留无法确认归属的同名启动项。','Unrecognized startup entries were left untouched.');
    for (const item of res.skipped) console.log(item);
  }
  if (res?.failed?.length) {
    for (const {item,reason} of res.failed) console.error(item+' ('+reason+')');
    throw Error(zh ? '卸载未完成。请检查以上项目和访问权限，重新运行 Uninstall.cmd。' :
      'Uninstall incomplete. Check these entries and their permissions, then retry Uninstall.cmd.');
  }
  if (run.status!==0 || !res?.ok) throw Error(run.stderr?.trim() || 'Setup failed. Keep the backup and retry from the previous folder.');
  if (cmd==='install') {
    say('已安装。保存工作并从托盘完全退出 Codex，再从开始菜单打开 Codex (Prism)。',
      'Installed. Save work, quit Codex from the tray, then start Codex (Prism) from the Start menu.');
    say('按 Alt + Shift + P 打开 Wallpaper Codex Engine。','Press Alt + Shift + P to open Wallpaper Codex Engine.');
    if (res.startup?.task==='foreign' || res.startup?.run==='foreign') {
      say('已保留同名的外部登录启动项。','An unrelated sign-in entry with the same name was preserved.');
    }
    if (!res.autostartRegistered) say('未能确认登录启动项，请使用开始菜单入口。','Sign-in startup was not verified. Use the Start menu shortcut.');
    else if (res.startup?.task==='unknown' || (res.scheduledTaskRegistered && (res.registryRunRegistered || res.startup?.failed?.includes('run')))) {
      say('请检查登录启动项，旧入口可能仍然存在。','Check sign-in startup. A previous entry may still be present.');
    }
  } else say('已卸载。完全退出后再用原始 Codex 快捷方式启动。','Uninstalled. Quit fully and relaunch using the official shortcut.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
