#!/usr/bin/env node
/* WCE · Codex quota island · GPL-3.0-only · 2026-12-30.
 * Dedicated companion launcher. Does not invoke any WCE installation actions. */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';
import {Journal,clearSaved} from '../src/quota/journal.mjs';
import {QuotaHub} from '../src/quota/hub.mjs';
import {readProfile,sessionReader,issues} from '../src/quota/reader.mjs';
import {DesktopBridge,officialDesktop} from '../src/quota/desktop.mjs';
import {FloatingBridge} from '../src/quota/floating.mjs';
import {compileIsland} from '../src/quota/bundle.mjs';

const usage='node bin/quota-island.mjs (start [--dual] [--keep] | verify [--dual] [--values] | clear | self-check)';
export function pathsForUser(user=os.homedir(),local=process.env.LOCALAPPDATA) {
  if (!path.isAbsolute(user)||!local||!path.isAbsolute(local))throw Error('profile');
  return {primary:path.join(user,'.codex'),secondary:path.join(user,'CodexProfiles','B','home'),
    storage:path.join(local,'WCE-Quota-Qyin')};
}
export function profilesFor(pkg,paths,dual) {
  const install=pkg.installLocation;
  if(!path.isAbsolute(install)||!pkg.executable)throw Error('package');
  const exe=path.resolve(install,path.dirname(pkg.executable),'resources','codex.exe');
  if(!/^app[\\/]resources[\\/]codex\.exe$/i.test(path.relative(install,exe))||
      !fs.statSync(exe).isFile())throw Error('cli');
  const profiles=[{exe,home:paths.primary}];
  if(dual) {
    let same=false;
    try {
      same=fs.realpathSync.native(paths.primary).toLowerCase()===fs.realpathSync.native(paths.secondary).toLowerCase();
    }catch{}
    if(!same)profiles.push({exe,home:paths.secondary});
  }
  return profiles;
}

async function check(profiles,values) {
  let previous;
  for(const [index,profile] of profiles.entries()) {
    try {
      const {identity,snapshot}=await readProfile(profile);
      const duplicate=index===1&&identity.known&&identity.id===previous;
      previous=identity.id;
      const result={profile:index?'B':'A',status:duplicate?'duplicate':'ok',
        stableIdentity:identity.stable,groupCount:snapshot.groups.length,groups:snapshot.groups.map((g,i)=>({
          group:g.key==='codex'?'codex':i+1,
          blocked:g.blocked||snapshot.allowed===false,
          windows:g.windows.map(w=>({duration:w.mins,hasRemaining:w.left!=null,hasReset:!!w.reset,
            ...(values?{remaining:w.left,resetLocal:w.reset?new Date(w.reset).toLocaleString('zh-CN'):null}:{})}))
        }))};
      console.log(JSON.stringify(result));
      if(duplicate||!snapshot.groups.some(g=>g.windows.some(w=>w.left!=null)))process.exitCode=2;
    }catch(e){
      console.log(JSON.stringify({profile:index?'B':'A',status:issues.includes(e.message)?e.message:'unavailable'}));
      process.exitCode=2;
    }
  }
}
export async function main(args) {
  const [cmd,...flags]=args;
  const valid={start:['--keep','--dual','--tray','--floating','--button','--local'],verify:['--values','--dual'],'self-check':[],clear:[]};
  const floating=flags.includes('--floating'),button=flags.includes('--button');
  const local=flags.includes('--local');
  if(!Object.hasOwn(valid,cmd)||flags.some(f=>!valid[cmd].includes(f))||
      (local&&!floating&&!button)||(floating&&button)||((floating||button)&&(!flags.includes('--tray')||process.stdout.isTTY))){
    console.log(usage);process.exitCode=1;return;
  }
  if(process.platform!=='win32'||+process.versions.node.split('.')[0]<22 || !globalThis.WebSocket)throw Error('runtime');
  if(cmd==='self-check'){
    compileIsland('0'.repeat(32));
    compileIsland('0'.repeat(32),true);
    console.log('OK|WCE Quota Island|Qyin 3.0.0|Node '+process.versions.node);return;
  }
  const paths=pathsForUser();
  if(cmd==='clear'){clearSaved(paths.storage);console.log('cleared');return;}
  const tray=flags.includes('--tray');
  let shown=true;
  let stopping=false,bridge,wake,rl,pkg,reader,queued=false,panel;
  const notify=()=>{queued=true;wake?.()};
  const quit=()=>{stopping=true;wake?.()};
  const report=({state,count,profiles,keep,warning})=>{
    const line=[state,count,...[profiles[0],profiles[1]||'none'],keep?'kept':'ram',warning||'-'].join('|');
    if(!stopping)console.log(line);
  };
  if(tray) {
    rl=createInterface({input:process.stdin,terminal:false});
    rl.on('line',line=>{
      if(line==='stop')quit();
      if(line==='hide'||line==='show')shown=line==='show';
      if(line==='clear'&&bridge)console.log(bridge.clear()?'cleared':'clear-failed');
      if(line==='refresh'&&bridge)for(const s of bridge.hub.entries)bridge.hub.refresh(s.index);
      if(button&&line==='hide'&&bridge)bridge.dismiss(true);
      if(panel&&panel.command(line))notify();
    });
    rl.on('close',quit);process.stdout.on('error',quit);
  }
  process.once('SIGINT',quit);process.once('SIGTERM',quit);
  try {
    pkg=await officialDesktop();
    const profiles=profilesFor(pkg,paths,flags.includes('--dual'));
    if(button||floating)for(const p of profiles)p.usage=!local;
    if(stopping)return;
    if(cmd==='verify')return await check(profiles,flags.includes('--values'));
    const journal=new Journal({dir:paths.storage,keep:flags.includes('--keep')});
    reader=sessionReader();
    const hub=new QuotaHub({profiles,journal,read:reader.read});
    if(floating||button){
      panel=new FloatingBridge({hub,report,local,wake:notify,write:data=>{
        if(!stopping)console.log('view|'+JSON.stringify(data));
      }});
    }
    if(floating){
      bridge=panel;
      if(!shown)bridge.command('hide');
      while(!stopping){
        bridge.update();
        if(!stopping)await new Promise(resolve=>{
          const timer=setTimeout(resolve,shown?800:3000);
          wake=()=>{clearTimeout(timer);resolve()};
        });
      }
      return;
    }
    const popup=button?{panel,place:point=>{
      if(!stopping)console.log(point?'anchor|'+point.x+'|'+point.y:'dismiss');
      panel.command(point?'show':'hide');
    }}:null;
    bridge=new DesktopBridge({hub,report,popup,wake:notify});
    let probeAt=Date.now()+20000;
    while(!stopping) {
      queued=false;wake=null;
      let interval=1400;
      try {
        const t=Date.now();
        if(t>=probeAt) {
          // No periodic PowerShell process while a healthy existing socket
          // is alive. Every newly discovered page still needs owner validation.
          if(!bridge.entries.size) {
            pkg=await officialDesktop();
            for(const [i,p] of profilesFor(pkg,paths,flags.includes('--dual')).entries())if(profiles[i])profiles[i].exe=p.exe;
          }
          probeAt=Date.now()+20000;
        }
        if(stopping)break;
        const view=await bridge.update(pkg);
        interval=view?.open?(button?170:420):view?.visible?1250:2400;
      }catch{
        bridge.signal('reconnect');
        await bridge.detach();
        probeAt=0;interval=8000;
      }
      if(!stopping&&!queued)await new Promise(resolve=>{
        const timer=setTimeout(resolve,interval);wake=()=>{clearTimeout(timer);resolve()};
      });
    }
  }finally{
    rl?.close();process.stdin.pause();
    try{await bridge?.close()}finally{
      if(reader && !await reader.close())process.exitCode=1;
    }
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(e=>{
    const message=['runtime','cli','package','profile'].includes(e?.message)?e.message:'unavailable';
    console.log('fatal|'+message);
    process.exitCode=1;
  });
}
