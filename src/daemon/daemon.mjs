/* Prism Glow · GPL-3.0-only · Modified 2026-12-28. */
/* Codex Prism · GPL-3.0-only · Modified 2026-12-23 by XiGuaOhh. */
/* Codex Prism · GPL-3.0-only · Modified 2026-12-21 by XiGuaOhh for Wallpaper Engine support. */
/* Codex Prism · GPL-3.0-only · Modified 2026-12-20. Windows update recovery by Ghost1827 (#14). */
/**
 * Codex Prism — Background Daemon
 * Watches Codex DevToolsActivePort, attaches to main/detached windows, handles live config/wallpaper sync,
 * and cleans up cleanly on stop/uninstall.
 * Licensed under GPL-3.0-only
 */
import { createEngine } from './wallpaper-engine/service.mjs';
import { recovery } from './update-recovery.mjs';
import { configSync } from './config-sync.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CdpSession, HOST_BINDING_NAME, listEligiblePages } from '../cdp/transport.mjs';
import { wallpaperUploads } from './wallpaper-uploads.mjs';
import {
  appendLog,
  atomicWriteFileSync,
  ensureDataDirs,
  getPaths,
  writeRuntimeState,
} from '../config/store.mjs';
import { discoverActiveCodexEndpoint, probeCodexPackage } from '../platform/codex-env.mjs';
import { repairShortcutIcon } from '../platform/win-launcher.mjs';
import { BASE_VERSION, compileRuntimeBundle, UPDATE_ACCESS, UI_INSTANCE } from '../runtime/bundle-compiler.mjs';
import { scanInWorker } from './local-usage.mjs';

const POLL_MS = 2500;

// Use one read per poll. Excluded windows can share the main page URL.
export const WINDOW_STATUS = `(() => {
  if (location.protocol!=='app:' || location.host!=='-' ||
      !['/index.html','/detached-window.html'].includes(location.pathname) ||
      new URLSearchParams(location.search).get('initialRoute')?.startsWith('/avatar-overlay') ||
      ['extension','avatar','pet'].includes(document.documentElement?.dataset.codexWindowType)) return 'skip';
  if(document.readyState==='loading' || !document.getElementById('root'))return 'pending';
  return typeof window[${JSON.stringify(HOST_BINDING_NAME)}]==='function' &&
    window.__codexPrismInstance===${JSON.stringify(UI_INSTANCE)} &&
    typeof window.__codexPrismUpdateState==='function' &&
    typeof window.__codexPrismApplyHostState==='function' &&
    document.getElementById('codex-prism-dock-host') && window.__codexPrismVersion || '';
})()`;

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

export function readExistingDaemonPid(homeDir = os.homedir()) {
  const { pidFile } = getPaths(homeDir);
  try {
    if (!fs.existsSync(pidFile)) return 0;
    const pid = Number.parseInt(fs.readFileSync(pidFile, 'utf8').trim(), 10);
    return isPidAlive(pid) ? pid : 0;
  } catch {
    return 0;
  }
}

// A stale PID can belong to another process. Only request cooperative shutdown.
export async function stopDaemonAndWait(timeoutMs=15000, homeDir=os.homedir()) {
  const paths=ensureDataDirs(homeDir);
  const pid=readExistingDaemonPid(homeDir);
  if(!pid) return {stopped:true,wasRunning:false};
  atomicWriteFileSync(paths.stopFlagFile,String(Date.now())+'\n');
  const deadline=Date.now()+timeoutMs;
  while(Date.now()<deadline){
    if(!readExistingDaemonPid(homeDir)) return {stopped:true,wasRunning:true,pid};
    await new Promise(r=>setTimeout(r,200));
  }
  throw Error('Prism shutdown timed out. Installation and removal stopped. No process was killed.');
}

export async function runDaemon({ homeDir = os.homedir() } = {}) {
  const paths = ensureDataDirs(homeDir);
  const existingPid = readExistingDaemonPid(homeDir);
  if (existingPid && existingPid !== process.pid) {
    return { ok: true, alreadyRunning: true, pid: existingPid };
  }
  if (fs.existsSync(paths.stopFlagFile)) fs.unlinkSync(paths.stopFlagFile);
  atomicWriteFileSync(paths.pidFile, `${process.pid}\n`);

  let stopping = false;
  const sessions = new Map(); // targetId -> { session, snapshot, pushedMediaKey }
  const engine = createEngine(paths.root);
  let lastEndpoint = '', lastBundle, lastState = '', stateTime = 0;
  function report(state) {
    const value=JSON.stringify(state);
    if(value===lastState && Date.now()-stateTime<60000)return;
    writeRuntimeState(state,homeDir);
    lastState=value;stateTime=Date.now();
  }
  // A missing capability on old services selects the portable tool in the same UI.
  let iconRepair=process.platform === 'linux' ? 'unsupported' : 'ready';
  function showUpdate(entry,state,restore=false){
    return entry.session.evaluate('window.__codexPrismUpdateState?.('+JSON.stringify({...state,iconRepair})+','+restore+')')
      .catch(()=>{});
  }
  function notify(state,restore){
    for(const entry of sessions.values()) if(entry.ready && !entry.session.closed) {
      showUpdate(entry,state,entry===restore && !!entry.reopen);
    }
  }
  // This distribution ships complete releases. Upstream hot updates would
  // overwrite the fork. Do not fetch, read or apply the upstream UI cache.
  const localState=()=>({phase:'idle',current:BASE_VERSION,bytes:0});
  const usageRoot=process.env.CODEX_HOME && path.isAbsolute(process.env.CODEX_HOME) ?
    process.env.CODEX_HOME : path.join(homeDir,'.codex');
  let usageJob;
  async function usageSnapshot(entry,id) {
    if (!usageJob) usageJob=scanInWorker(usageRoot).finally(()=>{usageJob=null;});
    const data=await usageJob.catch(()=>({error:'read'}));
    if (stopping || entry.session.closed || !entry.ready || entry.attaching || entry.readingUsage!==id) return;
    await entry.session.evaluate('window.__codexPrismGlowUsage?.('+JSON.stringify(id)+','+JSON.stringify(data)+')')
      .catch(()=>{});
  }
  async function repairIcon(){
    if(iconRepair==='busy' || iconRepair==='unsupported')return;
    iconRepair='busy';
    notify(localState());
    try {
      const result=await repairShortcutIcon(homeDir);
      iconRepair=['repaired','current','custom','missing','foreign','unavailable'].includes(result)?result:'failed';
    } catch { iconRepair='failed'; }
    if(!stopping)notify(localState());
  }
  const recover = recovery(msg => appendLog(msg, homeDir));
  let lastBareCheckAt = 0;
  let bareCodexRunning = false;
  const sync = configSync(homeDir,sessions,()=>stopping);
  const upload = wallpaperUploads(homeDir,sync,()=>stopping);

  function handleBindingPayload(entry, rawPayload) {
    let msg;
    try {
      msg = JSON.parse(rawPayload);
    } catch {
      return;
    }
    const type = String(msg?.type || '');
    if (!entry.ready || entry.session.closed || stopping) return;
    if(type==='engineGallery' && entry.mainWindow) return void engine.open(entry);
    if (type==='enginePreferences' && entry.mainWindow) {
      sync.nextChoice();
      return engine.save(entry,msg);
    }
    if (type==='glowUsage' || type==='repairShortcutIcon') {
      if(!stopping && !entry.attaching && !entry.session.closed && msg.access===UPDATE_ACCESS) {
        if(type==='repairShortcutIcon')void repairIcon();
        else if (typeof msg.id==='string' && /^[a-f0-9-]{36}$/i.test(msg.id) &&
            entry.readingUsage!==msg.id) {
          entry.readingUsage=msg.id;
          usageSnapshot(entry,msg.id).catch(()=>{}).finally(()=>{
            if (entry.readingUsage===msg.id) entry.readingUsage=null;
          });
        }
      }
      return;
    }
    if (type === 'requestSync') {
      if (entry.attaching) return;
      sync.refresh();
      showUpdate(entry,localState());
      sync.push(entry,true).catch((err) => {
        appendLog(`Initial sync warning: ${err?.message || err}`, homeDir);
      });
      return;
    }
    if (['patchConfig','resetConfig','wallpaperClear'].includes(type)) return sync.save(entry,msg);
    return upload(entry,msg);
  }

  // Serialize UI replacement with wallpaper transfers. A new renderer must
  // report a usable dock, state bridge and the exact expected build.
  async function mount(entry,bundle) {
    entry.attaching=true;
    try {
      await entry.sync;
      if(stopping || entry.session.closed) throw Error('Window closed');
      await entry.session.installOnNewDocument(bundle.script);
      await entry.session.evaluate(bundle.script,{timeoutMs:10000});
      const live=await entry.session.evaluate(WINDOW_STATUS);
      if(live!==bundle.version || stopping)throw Error('UI health check failed');
      entry.requestId = 0;
      await sync.push(entry,true);
      if(stopping || entry.session.closed)throw Error('Interrupted');
      entry.bundleVersion=bundle.version;
      await showUpdate(entry,localState());
    } finally { entry.attaching=false; }
  }

  async function cleanupAndExit(reason) {
    if (stopping) return;
    stopping = true;
    await engine.stop();
    appendLog(`Daemon stopping (${reason})`, homeDir);
    for (const entry of sessions.values()) {
      try {
        await entry.session.removeOnNewDocument();
        await entry.session.evaluate('typeof window.__codexPrismDispose === "function" && window.__codexPrismDispose(); true;', { timeoutMs: 2500 });
      } catch {}
      entry.session.close();
    }
    sessions.clear();
    writeRuntimeState({
      status: 'stopped',
      daemonPid: null,
      attachedWindows: 0,
      bareCodexRunning: false,
      reason,
    }, homeDir);
    try {
      if (fs.existsSync(paths.pidFile)) {
        const owner = Number.parseInt(fs.readFileSync(paths.pidFile, 'utf8').trim(), 10);
        if (owner === process.pid) fs.unlinkSync(paths.pidFile);
      }
    } catch {}
    process.exit(0);
  }

  process.on('SIGINT', () => cleanupAndExit('SIGINT'));
  process.on('SIGTERM', () => cleanupAndExit('SIGTERM'));

  appendLog(`Codex Prism daemon started (pid=${process.pid})`, homeDir);

  while (!stopping) {
    if (fs.existsSync(paths.stopFlagFile)) {
      try { fs.unlinkSync(paths.stopFlagFile); } catch {}
      await cleanupAndExit('stop-flag');
      break;
    }

    const {cfg} = sync.refresh();
    try {
      lastBundle = compileRuntimeBundle(cfg);
    } catch {
      // Incomplete local upgrade. Leave already mounted windows alone.
      if(!lastBundle){
        report({status:'ui-unavailable',daemonPid:process.pid,attachedWindows:0});
        await new Promise(r=>setTimeout(r,POLL_MS));
        continue;
      }
    }
    let bundleVersion=lastBundle.version;
    // Linux can check /proc directly before contacting even a stale port.
    const verifyProcessOwner = process.platform === 'linux';
    let endpoint = await discoverActiveCodexEndpoint({verifyProcessOwner});
    if(!verifyProcessOwner && endpoint.reachable && (endpoint.port+endpoint.wsPath!==lastEndpoint || !sessions.size)) {
      endpoint = await discoverActiveCodexEndpoint({verifyProcessOwner:true});
    }
    const identity=endpoint.reachable?endpoint.port+endpoint.wsPath:'';
    if(identity!==lastEndpoint) {
      for (const entry of sessions.values()) entry.session.close();
      sessions.clear();
      lastEndpoint=identity;
    }
    if (!endpoint.reachable) {

      for (const entry of sessions.values()) entry.session.close();
      sessions.clear();

      // Check once every 15s whether Codex is running bare without CDP port
      if (Date.now() - lastBareCheckAt > 15000) {
        lastBareCheckAt = Date.now();
        try {
          // Windows discovery already refreshes its package probe on this interval.
          const info = await probeCodexPackage({ force: process.platform !== 'win32' });
          bareCodexRunning = Boolean(info?.bareCodexRunning);
          recover(info);
        } catch {
          bareCodexRunning = false;
        }
      }

      report({
        status: bareCodexRunning ? 'bare-codex-running' : 'waiting-for-codex',
        daemonPid: process.pid,
        attachedWindows: 0,
        port: 0,
        bundleVersion,
        bareCodexRunning,
      });
    } else {
      recover({ ok: true });
      bareCodexRunning = false;
      try {
        const pages = await listEligiblePages(endpoint.port);
        const activeIds = new Set(), ready=[];
        let complete=true;
        for (const page of pages) {
          activeIds.add(page.id);
          let entry=sessions.get(page.id);
          try {
            if(!entry || entry.session.closed){
              const session=new CdpSession(page.webSocketDebuggerUrl,endpoint.port);
              entry={session,attaching:false,ready:false,snapshot:null,pushedMediaKey:'',bundleVersion:''};
              await session.connect();
              session.onBinding(payload=>handleBindingPayload(entry,payload));
              sessions.set(page.id,entry);
            }
            entry.mainWindow=new URL(page.url).pathname==='/index.html';
            const live=await entry.session.evaluate(WINDOW_STATUS,{timeoutMs:3000});
            if(live==='skip' || live==='pending'){
              entry.ready=false;
              if(live==='pending')complete=false;
              continue;
            }
            if(!entry.ready || live!==bundleVersion || entry.bundleVersion!==bundleVersion){
              await mount(entry,lastBundle);
            } else if(sync.needsPush(entry)){
              await sync.push(entry);
            }
            entry.ready=true;
            ready.push(entry);
            if (entry.mainWindow && sync.config.enabled && sync.config.wallpaper.enabled) engine.attach(entry);
          } catch(err){
            complete=false;
            entry?.session.close();
            sessions.delete(page.id);
            appendLog('UI mount failed: '+(err?.name || 'Error'),homeDir);
          }
        }

        for (const [id, entry] of sessions.entries()) {
          if (!activeIds.has(id)) {
            entry.session.close();
            sessions.delete(id);
          }
        }

        report({
          status: ready.length ? 'ready' : complete ? 'waiting-for-window' : 'ui-unavailable',
          daemonPid: process.pid,
          attachedWindows: ready.length,
          port: endpoint.port,
          packageFamily: endpoint.packageFamily,
          bundleVersion,
          bareCodexRunning: false,
          uiVersion:localState().current,
        });
      } catch (err) {

        appendLog(`Target poll error: ${err?.message || err}`, homeDir);
      }
    }

    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}
