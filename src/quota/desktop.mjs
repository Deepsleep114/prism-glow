/* WCE · Codex quota island · GPL-3.0-only · 2026-12-30.
 * Attach only to a pre-existing, owner-verified WCE desktop. No port creation,
 * startup changes, navigation, monitoring of requests, or console subscription. */
import {randomBytes} from 'node:crypto';
import {CdpSession,listEligiblePages} from '../cdp/transport.mjs';
import {isEligibleCodexTarget} from '../cdp/target-filter.mjs';
import {probeCodexPackage,verifyLoopbackEndpoint} from '../platform/codex-env.mjs';
import {compileIsland,exchangeScript,islandReadiness,triggerWait} from './bundle.mjs';

export function trustedTarget(target,port) {
  if(!isEligibleCodexTarget(target)||!Number.isInteger(port)||port<1||port>65535||
    typeof target.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(target.id))return false;
  const page=new URL(target.url);
  return !page.username&&!page.password&&!page.port &&
    target.webSocketDebuggerUrl==='ws://127.0.0.1:'+port+'/devtools/page/'+target.id;
}

export async function officialDesktop() {
  const pkg=await probeCodexPackage({force:true});
  if(!pkg?.ok||!pkg.installed||!/^OpenAI\.Codex_2p2nqsd0c76g0$/i.test(pkg.packageFamily))throw Error('package');
  return pkg;
}

export async function verifyDesktop(pkg) {
  const port=pkg?.activePort, browser=pkg?.activeBrowserPath;
  if(!Number.isInteger(port)||port<1||port>65535||
      !/^\/devtools\/browser\/[a-fA-F0-9-]{36}$/.test(browser))return false;
  return verifyLoopbackEndpoint(port,browser,{verifyProcessOwner:true});
}

async function run(entry,expression) {
  const reply=await entry.session.send('Runtime.evaluate',{
    expression,contextId:entry.world,returnByValue:true,awaitPromise:false,silent:true,
    userGesture:false,includeCommandLineAPI:false
  },4500);
  if(reply?.exceptionDetails||!reply?.result)throw Error('world');
  return reply.result.value;
}

// The isolated world's tiny heartbeat carries only UI intent up, and a
// projected numeric result down when its revision or time range changed.
export class DesktopBridge {
  constructor({hub,report=()=>{},list=listEligiblePages,verify=verifyDesktop,popup=null,wake=()=>{},
    connect=(url,port)=>new CdpSession(url,port),clock=Date.now}) {
    this.hub=hub;this.report=report;this.list=list;this.verify=verify;this.connect=connect;this.clock=clock;
    this.stamp=randomBytes(16).toString('hex');
    this.popup=popup;this.wake=wake;this.active=null;this.lastAnchor='';
    this.script=compileIsland(this.stamp,!!popup);
    this.entries=new Map();
    this.closing=false;
    this.nextList=0;
    this.lastState='';
    this.key='';
    this.clearResult=undefined;
    this.cleaned=0;
    this.status='waiting';
  }
  signal(state,n=0) {
    const details=this.hub.entries.map(e=>e.error || (e.snapshot?'ok':e.running?'reading':'pending'));
    const data={state,count:n,profiles:details,keep:this.hub.journal.keep,warning:this.hub.journal.warning};
    const key=JSON.stringify(data);
    if(key!==this.lastState){this.lastState=key;this.report(data)}
  }
  clear() {
    this.clearResult=this.hub.clear();
    this.cleaned++;
    return this.clearResult;
  }
  dismiss(fromNative=false){
    if(this.active&&fromNative)this.active.dismiss=true;
    this.active=null;
    if(this.lastAnchor)this.popup.place(null);
    this.lastAnchor='';
  }
  // A pending promise on our verified isolated world wakes the normal
  // heartbeat immediately on a click, without a tight poll or page binding.
  listen(entry){
    if(entry.listening||this.closing)return;
    entry.listening=true;
    entry.session.send('Runtime.evaluate',{expression:triggerWait(this.stamp),
      contextId:entry.world,returnByValue:true,awaitPromise:true,silent:true,
      userGesture:false,includeCommandLineAPI:false},7000).then(r=>{
        if(r.result?.value===true&&!this.closing)this.wake();
      },()=>{}).finally(()=>{entry.listening=false});
  }
  position(entry,response){
    if(!response.visible||!response.open){
      if(this.active===entry)this.dismiss();
      return;
    }
    const a=response.anchor;
    if(!a||![a.x,a.y].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<131072))return;
    if(response.edge&&this.active!==entry){
      if(this.active)this.active.dismiss=true;
      this.active=entry;this.lastAnchor='';
    }
    if(this.active!==entry)return;
    const value=a.x+','+a.y;
    if(this.lastAnchor!==value){this.lastAnchor=value;this.popup.place(a)}
  }
  async drop(id) {
    const entry=this.entries.get(id);
    if(!entry)return;
    if(this.active===entry)this.dismiss();
    this.entries.delete(id);
    try{if(!entry.session.closed&&entry.world&&entry.installing)await run(entry,exchangeScript(this.stamp,null,true))}catch{}
    entry.session.close();
  }
  async detach(){
    await Promise.all([...this.entries.keys()].map(id=>this.drop(id)));
    this.nextList=0;
    this.key='';
  }
  async attach(target,port) {
    const session=this.connect(target.webSocketDebuggerUrl,port);
    const entry={session,world:0,revision:0,hours:3,sent:0,cleaned:this.cleaned,ready:false};
    this.entries.set(target.id,entry);
    try{
      await session.connect();
      if(this.closing || this.entries.get(target.id)!==entry)throw Error('closed');
      entry.world=await session.openQuotaWorld();
      await this.mount(target.id,entry);
    }catch{this.status='reconnect';await this.drop(target.id)}
  }
  async mount(id,entry) {
    try{
      let state=await run(entry,islandReadiness);
      if(this.closing||this.entries.get(id)!==entry)return;
      if(state==='ready'){
        entry.installing=true;
        state=await run(entry,this.script);
        if(state==='ok'){entry.ready=true;return}
        entry.installing=false;
      }
      if(state==='busy')this.status='occupied';
      if(!['waiting','busy','skip'].includes(state))await this.drop(id);
    }catch{this.status='reconnect';await this.drop(id)}
  }
  async scan(pkg) {
    const port=pkg.activePort;
    const targets=(await this.list(port)).filter(t=>trustedTarget(t,port));
    const ids=new Set(targets.map(t=>t.id));
    for(const [id,e] of this.entries)if(!ids.has(id)||e.session.closed)await this.drop(id);
    if(this.closing)return;
    const fresh=targets.filter(t=>!this.entries.has(t.id));
    // Waiting pages keep their existing owner-verified socket. A reload
    // invalidates the context and forces the usual fresh verification.
    await Promise.all([...this.entries].filter(([,e])=>!e.ready).map(([id,e])=>this.mount(id,e)));
    if(fresh.length) {
      if(!await this.verify(pkg)){this.status='unverified';return;}
      if(!this.closing)await Promise.all(fresh.map(t=>this.attach(t,port)));
    }
    this.nextList=this.clock()+(this.entries.size?3300:4500);
  }
  async update(pkg) {
    if(this.closing)return;
    const key=String(pkg?.activePort||'')+(pkg?.activeBrowserPath||'');
    if(key!==this.key) {
      await this.detach();this.key=key;
      this.status='waiting';
    }
    if(!pkg?.activePort){this.signal('no-port');return;}
    const now=this.clock();
    if(now>=this.nextList) {
      try {
        this.status='waiting';
        await this.scan(pkg);
      }catch{
        this.nextList=this.clock()+4000;this.status='reconnect';
        await this.detach();this.signal('reconnect');return;
      }
    }
    if(this.closing)return;
    if(![...this.entries.values()].some(e=>e.ready)){this.signal(this.status);return;}
    let visible=false,working=false,live=0;
    const opened=[],refresh=new Set(),views=new Map();
    let invalid=false,hint=false,clear=false;
    const rev=this.hub.revision;
    await Promise.all([...this.entries].map(async ([id,e])=>{
      if(!e.ready)return;
      try {
        let data=null;
        if(this.popup){
          if(e.revision!==rev||e.dismiss){
            const s=this.hub.entries[0];
            data={day:s.error?null:s.snapshot?.day??null,at:s.snapshot?.usageAt||s.snapshot?.at||0,
              delayed:!!s.snapshot?.usageIssue,...this.popup.panel.title(),dismiss:!!e.dismiss};
            e.dismiss=false;
          }
        }else if(e.revision!==rev || e.sent!==e.hours || e.cleaned!==this.cleaned) {
          if(!views.has(e.hours))views.set(e.hours,this.hub.project(e.hours));
          data=views.get(e.hours);
          if(e.cleaned!==this.cleaned)data={...data,cleared:this.clearResult};
        }
        const response=await run(e,exchangeScript(this.stamp,data));
        if(!response||this.closing||this.entries.get(id)!==e)throw Error('stale');
        live++;
        e.revision=rev;e.sent=e.hours;e.cleaned=this.cleaned;
        if(this.popup){
          this.position(e,response);this.listen(e);
          if(response.changed===true)invalid=true;
          if(response.visible===true){visible=true;working||=response.working===true;}
          return;
        }
        e.hours=[3,24,168].includes(response.hours)?response.hours:3;
        if(response.changed===true)invalid=true;
        if(response.hint===true)hint=true;
        if(response.visible===true) {
          visible=true;
          working||=response.working===true;
          if(response.open===true&&[0,1].includes(response.slot))opened.push(response.slot);
          if([0,1].includes(response.refresh))refresh.add(response.refresh);
          if(response.clear===true)clear=true;
        }
      }catch{await this.drop(id);this.nextList=0;}
    }));
    if(this.closing)return;
    if(this.popup&&visible)this.popup.panel.readLocal(0);
    if(this.popup&&this.active)opened.push(this.popup.panel.slot);
    if(clear)this.clear();
    if(invalid)this.hub.invalidate(0);
    else if(hint)this.hub.hint(0);
    for(const index of refresh) this.hub.refresh(index);
    this.hub.tick({visible,working,opened});
    if(this.popup&&this.active)this.popup.panel.update(true);
    this.signal(live?'ready':'reconnect',live);
    return {visible,open:!!opened.length};
  }
  async close() {
    this.closing=true;
    this.popup?.panel.stopLocal();
    this.hub.dispose();
    await this.detach();
  }
}
