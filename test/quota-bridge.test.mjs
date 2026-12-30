/* WCE · GPL-3.0-only · Local fixture processes, no installed app or live account. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readProfile,sessionReader} from '../src/quota/reader.mjs';
import {Journal} from '../src/quota/journal.mjs';
import {QuotaHub} from '../src/quota/hub.mjs';
import {DesktopBridge,trustedTarget,verifyDesktop} from '../src/quota/desktop.mjs';
import {FloatingBridge} from '../src/quota/floating.mjs';
import {normalize,MINUTE} from '../src/quota/model.mjs';
import {pathsForUser,profilesFor} from '../bin/quota-island.mjs';

const now=1800000000000;
const target={type:'page',url:'app://-/index.html',id:'main',webSocketDebuggerUrl:'ws://127.0.0.1:4242/devtools/page/main'};
const fakePkg={activePort:4242,activeBrowserPath:'in-process-test'};
const identity={stable:true,known:true,id:'synthetic'};
const raw={rateLimits:{limitId:'codex',primary:{usedPercent:9,windowDurationMins:300,resetsAt:now/1000+1000}}};
function isolated(t) {
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'wce-quota-test-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  return base;
}
test('target ID, port, path, origin and top-frame type must match',async()=>{
  assert.equal(trustedTarget(target,4242),true);
  assert.equal(trustedTarget(target,4243),false);
  for(const patch of [
    {type:'iframe'},{url:'app://-/new-window.html'},{url:'app://-/index.html?initialRoute=/avatar-overlay'},
    {url:'http://-/index.html'},{url:'app://example@-/index.html'},{id:'other'},
    {webSocketDebuggerUrl:'ws://localhost:4242/devtools/page/main'},
    {webSocketDebuggerUrl:target.webSocketDebuggerUrl+'?wrong=true'}
  ])assert.equal(trustedTarget({...target,...patch},4242),false);
  assert.equal(await verifyDesktop({...fakePkg,activePort:0}),false);
  assert.equal(await verifyDesktop(fakePkg),false);
});
test('ignored renderer, invalid owner and no WCE never initiate account reads',async()=>{
  for (const mode of ['foreign','owner','missing','busy','no-port']){
    let calls=0,connections=0;
    const hub=new QuotaHub({profiles:[{}],journal:new Journal(),read:async()=>{calls++}});
    const bridge=new DesktopBridge({hub,
      verify:async()=>mode!=='owner',
      list:async()=>[mode==='foreign'?{...target,type:'iframe'}:target],
      connect:()=>{connections++;return {connect:async()=>{},openQuotaWorld:async()=>1,
        send:async()=>({result:{value:mode==='busy'?'busy':'waiting'}}),close(){}}}
    });
    await bridge.update(mode==='no-port'?{}:fakePkg);await bridge.close();
    assert.equal(calls,0);assert.equal(connections,['missing','busy'].includes(mode)?1:0);
  }
});
test('actual stdio child receives only four allowed methods and a sanitized environment',async t=>{
  const home=isolated(t);
  const fixture=`
    const rl=require('readline').createInterface({input:process.stdin});
    let permitted=['initialize','initialized','account/read','account/rateLimits/read','account/read'];
    rl.on('line',line=>{
      const obj=JSON.parse(line);
      if (process.env.TEST_UNSAFE || process.env.NODE_OPTIONS || obj.method!==permitted.shift())process.exit(12);
      if(obj.id===undefined)return;
      const account={account:{type:'chatgpt',email:'sample@example.test',workspaceName:obj.id===3?'synthetic':null},userId:'userA'};
      const result=obj.id===0?{}:obj.id===2?{...${JSON.stringify(raw)},accountId:'workspace'}:account;
      process.stdout.write(JSON.stringify({id:obj.id,result})+'\\n');
    });
  `;
  const launches=[];
  const read=()=>readProfile({home,exe:process.execPath,tmpRoot:home,clock:()=>now,
    launch:(exe,args,opts)=>{
      launches.push(opts.cwd);
      return spawn(exe,['-e',fixture],opts);
    }});
  const one=await read(),two=await read();
  assert.equal(one.identity.stable,true);assert.equal(one.identity.id,two.identity.id);
  assert.equal(one.snapshot.groups[0].windows[0].left,91);
  assert.notEqual(launches[0],launches[1]);assert.deepEqual(fs.readdirSync(home),[]);
});
test('a pending detached window reuses its verified connection and only mounts once ready',async()=>{
  let t=now, checks=0,connections=0,installs=0,ready=false,reads=0;
  const hub=new QuotaHub({profiles:[{}],journal:new Journal(),now:()=>t,read:async()=>{
    reads++;return {identity,snapshot:normalize(raw,t)};
  }});
  const bridge=new DesktopBridge({hub,clock:()=>t,verify:async()=>{checks++;return true},
    list:async()=>[{...target,url:'app://-/detached-window.html'}],
    connect:()=>{
      connections++;
      return {connect:async()=>{},openQuotaWorld:async()=>1,close(){},
        send:async(_method,{expression})=>{
          if(expression.length>10000){installs++;return {result:{value:ready?'ok':'waiting'}}}
          if(expression.includes('controller.exchange'))return {result:{value:{visible:true,slot:0}}};
          return {result:{value:ready?'ready':'waiting'}};
        }};
    }});
  for(let i=0;i<5;i++){await bridge.update(fakePkg);t+=5000}
  assert.equal(checks,1);assert.equal(connections,1);assert.equal(reads,0);
  assert.ok(installs<=1);
  ready=true;
  await bridge.update(fakePkg);await hub.entries[0].running;
  assert.equal(reads,1);assert.equal(connections,1);assert.equal(checks,1);
  await bridge.close();assert.equal(bridge.entries.size,0);
});
test('only temporary CLI state is shared within a profile, then retired on close',async t=>{
  const base=isolated(t),tmp=path.join(base,'temp');
  fs.mkdirSync(tmp);
  const homes=['one','two'].map(name=>path.join(base,name));
  for(const d of homes)fs.mkdirSync(d);
  const reader=sessionReader(tmp),db=[],dirs=[];
  const script=`
    const rl=require('readline').createInterface({input:process.stdin});
    rl.on('line',line=>{
      const {id}=JSON.parse(line);if(id===undefined)return;
      const result=id===0?{}:id===2?{...${JSON.stringify(raw)},accountId:'example'}:
        {account:{type:'chatgpt'},userId:'synthetic'};
      process.stdout.write(JSON.stringify({id,result})+'\\n');
    });
  `;
  const query=home=>reader.read({home,exe:process.execPath,launch:(exe,args,opts)=>{
    const state=JSON.parse(args.find(a=>a.startsWith('sqlite_home=')).slice('sqlite_home='.length));
    assert.equal(opts.env.CODEX_HOME,home);
    assert.equal(path.dirname(state),tmp);
    assert.notEqual(state,opts.cwd);
    fs.writeFileSync(path.join(state,'fixture.db'),'test');
    db.push(state);dirs.push(opts.cwd);
    return spawn(exe,['-e',script],opts);
  }});
  await query(homes[0]);await query(homes[1]);
  const last=query(homes[0]),closing=reader.close();
  assert.equal((await last).identity.stable,true);
  assert.equal(await closing,true);
  assert.equal(new Set(dirs).size,3);
  assert.equal(db[0],db[2]);assert.notEqual(db[1],db[0]);
  assert.deepEqual(fs.readdirSync(tmp),[]);
  await assert.rejects(query(homes[0]),/aborted/);
  for(const d of homes)assert.deepEqual(fs.readdirSync(d),[]);
});
test('B opt-in is independent of inherited CODEX_HOME; wrong CLI roots fail closed',t=>{
  const base=isolated(t), paths=pathsForUser(base,base);
  assert.equal(paths.primary,path.join(base,'.codex'));
  assert.equal(paths.secondary,path.join(base,'CodexProfiles','B','home'));
  const pkg={installLocation:base,executable:path.join('app','Codex.exe')};
  fs.mkdirSync(path.join(base,'app','resources'),{recursive:true});
  fs.writeFileSync(path.join(base,'app','resources','codex.exe'),'fixture-only');
  assert.equal(profilesFor(pkg,paths,false).length,1);
  assert.equal(profilesFor(pkg,paths,true).length,2);
  assert.throws(()=>profilesFor({...pkg,executable:path.join('..','other','Codex.exe')},paths,true));
});
test('one valid read after a profile switch cannot expose old points; hidden gaps cut pace',async()=>{
  let i=0,t=now;
  const hub=new QuotaHub({profiles:[{}],journal:new Journal(),now:()=>t,
    read:async()=>({identity:{...identity,id:String(i)},snapshot:normalize(raw,t)})});
  await hub.refresh(0);
  t+=MINUTE;await hub.refresh(0);assert.equal(hub.project().profiles[0].groups[0].windows[0].points.length,2);
  i++;t+=MINUTE;await hub.refresh(0);assert.equal(hub.project().profiles[0].groups[0].windows[0].points.length,1);
  t+=6*MINUTE;hub.tick({visible:false});assert.equal(hub.project().profiles[0].groups.length,0);
  hub.tick({visible:true});await hub.entries[0].running;
  const w=hub.project().profiles[0].groups[0].windows[0];
  assert.equal(w.points.at(-1)[3],1);assert.equal(w.rate,null);
});
test('rate-limit errors hold a five-minute cooldown even for repeated manual requests',async()=>{
  let n=0,t=now;
  const hub=new QuotaHub({profiles:[{}],journal:new Journal(),now:()=>t,read:async()=>{n++;throw Error('limited')}});
  await hub.refresh(0);
  await hub.refresh(0); // Tray refresh immediately after the server limits the request.
  t+=2*MINUTE;await hub.refresh(0);hub.hint(0);hub.tick({visible:true});
  assert.equal(n,1);t+=3*MINUTE;await hub.refresh(0);assert.equal(n,2);
});
test('a slow successful read gets a full active interval before the next automatic refresh',async()=>{
  let n=0,t=now;
  const hub=new QuotaHub({profiles:[{}],journal:new Journal(),now:()=>t,read:async()=>{
    n++;t+=70_000;return {identity,snapshot:normalize(raw,t)};
  }});
  await hub.refresh(0);hub.tick({visible:true,working:true});await Promise.resolve();
  assert.equal(n,1);
  t+=MINUTE;hub.tick({visible:true,working:true});await hub.entries[0].running;
  assert.equal(n,2);hub.dispose();
});
test('two disjoint roles with identical display labels never share a bucket',async()=>{
  const snap=normalize({...raw,rateLimitsByLimitId:{'codex-speed':raw.rateLimits,
    'codex_speed':{primary:{usedPercent:50,windowDurationMins:300,resetsAt:now/1000+600}}}},now);
  const hub=new QuotaHub({profiles:[{}],journal:new Journal(),now:()=>now,read:async()=>({identity,snapshot:snap})});
  await hub.refresh(0);
  const [a,b]=hub.project().profiles[0].groups;
  assert.notEqual(a.name,b.name);assert.deepEqual([a.windows[0].left,b.windows[0].left],[91,50]);
  assert.equal(hub.journal.rows.size,2);
});
test('floating reads use a constrained pipe, omit identities and pause when hidden',async()=>{
  let t=now,n=0;
  const frames=[],status=[];
  const hub=new QuotaHub({profiles:[{slot:0},{slot:1}],journal:new Journal(),now:()=>t,
    read:async({slot})=>{
      n++;
      const period={usedPercent:slot?34:17,windowDurationMins:10080,resetsAt:now/1000+86400};
      return {identity:{...identity,id:'hidden-workspace-'+slot},
        snapshot:normalize({rateLimits:{secondary:period},planType:'secret-plan'},t)};
    }});
  const f=new FloatingBridge({hub,report:s=>status.push(s),write:p=>frames.push(p)});
  for(const line of ['view 2 3 0 0','view 1 0 0 0','view 1 24 1 24','buy','start','view 1 3 1 0 extra'])
    assert.equal(f.command(line),false);
  f.command('hide');f.update();assert.equal(n,0);assert.equal(frames.length,0);
  f.command('show');f.update();await Promise.all(hub.entries.map(e=>e.running));f.update();
  assert.deepEqual(status.at(-1).profiles,['ok','ok']);
  assert.deepEqual(frames.at(-1).profiles.map(p=>p.windows.map(w=>w.left)),[[83],[66]]);
  assert.ok(frames.at(-1).profiles.every(p=>p.windows[0].points.length===0));
  assert.ok(f.command('view 1 24 1 0'));f.update();
  assert.equal(frames.at(-1).slot,1);assert.equal(frames.at(-1).hours,24);
  assert.deepEqual(frames.at(-1).profiles.map(p=>p.windows[0].points.length),[0,1]);
  t+=MINUTE;f.update();await hub.entries[1].running;f.update();assert.equal(n,3);
  assert.equal(frames.at(-1).profiles[1].windows[0].points.length,2);
  f.command('hide');t+=4*MINUTE;f.update();assert.equal(n,3);
  assert.doesNotMatch(JSON.stringify(frames),/hidden-workspace|secret-plan|identity|accountId|email|userId/);
  f.clear();assert.equal(hub.journal.rows.size,0);f.close();assert.equal(hub.closed,true);
});
test('floating role errors do not copy the other account or retain a live number',async()=>{
  let view, t=now;
  const hub=new QuotaHub({profiles:[{slot:0},{slot:1}],journal:new Journal(),now:()=>t,
    read:async({slot})=>{
      if(slot===1&&t>now)throw Error('offline');
      return {identity:{...identity,id:String(slot)},snapshot:normalize(raw,t)};
    }});
  const f=new FloatingBridge({hub,report:()=>{},write:p=>view=p});
  f.command('view 1 168 1 0');f.update();
  await Promise.all(hub.entries.map(e=>e.running));f.update();
  assert.equal(view.profiles[1].windows[0].left,91);
  t+=MINUTE;f.command('refresh-current');await hub.entries[1].running;f.update();
  assert.equal(view.profiles[0].windows[0].left,91);
  assert.equal(view.profiles[1].error,'offline');assert.equal(view.profiles[1].windows[0].left,null);
  assert.equal(view.profiles[1].windows[0].points.length,1);f.close();
});
test('native backdrop and MIT attribution match the pinned Token Monitor sources',()=>{
  const files={
    'DockBackdrop.cs':'05178a771f88e225f11d878fd7bd3c5a8addcca84f8d41ae1d4c05f07166aad8',
    'NativeCurve.cs':'af7d8f0b848a4279db233603c15cb00355bda32aa9adea035ff6038a5ed3ad0a',
    LICENSE:'250136de456c31d659e54c1804c43a27dadad175336b67226e9509d6310f923c'
  };
  for(const [name,hash] of Object.entries(files)){
    const raw=fs.readFileSync(new URL('../src/quota/windows/token-monitor/'+name,import.meta.url));
    assert.equal(createHash('sha256').update(raw).digest('hex'),hash,name);
  }
});
test('Qyin runtime matches verified release and portable runtime cannot reach fixtures',()=>{
  const base=new URL('../src/quota/',import.meta.url);
  const manifest=JSON.parse(fs.readFileSync(new URL('glass/qyin-runtime.json',base)));
  assert.equal(manifest.version,'3.0.0');
  for(const [name,digest] of Object.entries(manifest.sha256)) {
    const data=fs.readFileSync(new URL('glass/'+name,base));
    assert.equal(createHash('sha256').update(data).digest('hex'),digest,name);
  }
  for(const name of fs.readdirSync(base,{recursive:true})) {
    if(!/\.(?:m?js|css|html|cs)$/.test(name))continue;
    const text=fs.readFileSync(new URL(name.replaceAll('\\','/'),base),'utf8');
    assert.doesNotMatch(text,/test\/quota|samples\.json|模拟额度用例|auth\.json|account\/login\/start|thread\/start|turn\/start['"]|rateLimitResetCredit\/consume/);
  }
});
