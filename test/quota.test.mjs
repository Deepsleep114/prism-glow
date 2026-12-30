/* WCE · GPL-3.0-only · Strictly synthetic quota tests. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import {normalize,applyUpdate,rate,cut,usable,windowLabel,reduceForPlot,MINUTE,STALE,RETAIN} from '../src/quota/model.mjs';
import {Journal,clearSaved} from '../src/quota/journal.mjs';
import {QuotaHub} from '../src/quota/hub.mjs';
import {readProfile,childEnvironment,latestTokenDay} from '../src/quota/reader.mjs';

const {synthetic,samples,edgeCases}=JSON.parse(fs.readFileSync(new URL('quota/samples.json',import.meta.url)));
assert.equal(synthetic,true);
const t0=Date.parse(samples[12].sampledAt);
const make=(sample=12,at=t0)=>normalize(samples[sample].response,at);
const values=q=>q.groups.map(g=>g.windows.map(w=>w.left));
const identity={id:'synthetic-owner',stable:true,known:true};
function temp(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wce-probe-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function hub(read,journal=new Journal()) {
  let clock=t0;
  const h=new QuotaHub({profiles:[{slot:0},{slot:1}],journal,now:()=>clock,read});
  h.step=ms=>clock+=ms;return h;
}
test('both sets of thirteen handoff samples produce reported remaining values',()=>{
  assert.equal(samples.length,26);
  for(const s of samples)assert.deepEqual(values(normalize(s.response,Date.parse(s.sampledAt))),
    [[s.expectedRemaining['5h'],s.expectedRemaining['7d']]]);
});
for(const [index,edge] of edgeCases.entries())test('handoff · '+edge.name,async()=>{
  const s=edge.response?normalize(edge.response,edge.sampledAt?Date.parse(edge.sampledAt):t0):null;
  switch(index) {
    case 0:assert.deepEqual(values(s),[[62,8],[90]]);break;
    case 1:assert.deepEqual(values(s),[[62,8]]);break;
    case 2:assert.deepEqual(values(s),[[8]]);assert.equal(windowLabel(s.groups[0].windows[0].mins),'周');break;
    case 3:assert.deepEqual(values(s),[[0,8]]);break;
    case 4:assert.deepEqual(values(s),[[]]);break;
    case 5:assert.deepEqual(values(s),[[45]]);assert.equal(windowLabel(s.groups[0].windows[0].mins),'未知');break;
    case 6:{
      const previous=make(), b=make(25);
      const updated=applyUpdate(previous,edge.notification,t0+MINUTE);
      assert.deepEqual(values(updated),[[58,8]]);
      assert.equal(updated.groups[0].windows[1].at,t0);
      assert.deepEqual(values(previous),[[62,8]]);
      assert.deepEqual(values(b),[[36,71]]);
      break;
    }
    case 7:assert.deepEqual(values(s),[[99,8]]);
      assert.ok(cut([t0,62,make().groups[0].windows[0].reset,0],[s.at,99,s.groups[0].windows[0].reset,0]));break;
    case 8:assert.equal(s.allowed,false);assert.equal(usable(s.groups[0].windows[0],s.at),false);break;
    case 9:{
      let good=true;
      const h=hub(async()=>{if(!good)throw Error('offline');return {identity,snapshot:make(12,h.now())}});
      await h.refresh(0);h.step(MINUTE);good=false;await h.refresh(0);
      let p=h.project().profiles[0];assert.equal(p.error,'offline');assert.equal(p.groups[0].windows[0].left,null);
      good=true;h.step(MINUTE);await h.refresh(0);
      p=h.project().profiles[0];assert.equal(p.error,'');assert.equal(p.groups[0].windows[0].points.at(-1)[3],1);
      break;
    }
    default:assert.fail('new fixture needs a test');
  }
});
test('percentages reject coercion, invalid values and fractions, including false and null',()=>{
  for(const invalid of [NaN,undefined,Infinity,null,{},-1,101,99.9,'42',false]){
    assert.deepEqual(values(normalize({rateLimits:{primary:{usedPercent:invalid}}})),[[null]]);
  }
  assert.deepEqual(values(normalize({rateLimits:{primary:{usedPercent:0}}})),[[100]]);
  assert.throws(()=>normalize({}));
  assert.throws(()=>normalize({rateLimitsByLimitId:{bad:null}}));
});
test('duration is authoritative; untrusted epochs and group names cannot become UX content',()=>{
  const p=normalize({rateLimits:{limitName:'private@example.test',primary:{usedPercent:77,resetsAt:t0,windowDurationMins:-1}}});
  assert.equal(p.groups[0].windows[0].reset,null);
  assert.equal(p.groups[0].windows[0].mins,null);
  assert.ok(!JSON.stringify(p).includes('example.test'));
  assert.equal(windowLabel(45),'45m');assert.equal(windowLabel(1440),'1d');assert.equal(windowLabel(300),'5h');
  assert.equal(usable(make().groups[0].windows[0],t0+STALE),false);
});
test('partial notifications never promote missing periods or expired baselines',()=>{
  const base=make();
  for(const partial of [{},{limitId:'extra',primary:{usedPercent:77}},{limitId:'codex',primary:null},
    {limitId:'codex',primary:{usedPercent:null,windowDurationMins:300}},
    {limitId:'codex',primary:{usedPercent:55,windowDurationMins:99}}])
    assert.equal(applyUpdate(base,{rateLimits:partial},t0+1),null);
  assert.equal(applyUpdate(base,edgeCases[6].notification,t0-1),null);
  assert.equal(applyUpdate(base,edgeCases[6].notification,t0+100*MINUTE),null);
});
test('rate uses percentage points and actual time. Cautious estimate stops at reset',()=>{
  const pts=Array.from({length:13},(_,i)=>[t0+(i-12)*5*MINUTE,40-i*2,t0+70*MINUTE,0]);
  assert.equal(rate(pts,t0).perHour,24); assert.equal(rate(pts,t0).eta,t0+40*MINUTE);
  assert.equal(rate(pts,t0,true).eta,null);
  const early=pts.map(p=>[p[0],p[1],t0+10*MINUTE,0]);
  assert.equal(rate(early,t0).eta,null);
  assert.equal(rate(pts.slice(-2),t0),null);
  assert.equal(rate(pts,t0+STALE),null);
  pts.at(-2)[3]=1;assert.equal(rate(pts,t0),null);
  pts.at(-2)[3]=0;pts.at(-1)[1]=80;assert.equal(rate(pts,t0),null);
});
test('no fictitious depletion forecast after a single large drop, a gap or unknown reset',()=>{
  const pts=Array.from({length:31},(_,i)=>[t0+(i-30)*MINUTE,i<30?40:5,t0+70*MINUTE,0]);
  assert.equal(rate(pts,t0).eta,null);
  assert.equal(rate(pts.map(p=>[p[0],p[1],0,0]),t0),null);
  assert.equal(rate([...pts.slice(0,8),pts.at(-1)],t0),null);
  assert.equal(cut([t0,60,t0+1000,0],[t0+100,59,t0+5000,0]),true);
  assert.equal(cut([t0,60,t0+1000,0],[t0+100,59,t0+1000,0]),false);
});
test('drawing reduction retains segment endpoints, breaks and order',()=>{
  const points=Array.from({length:9000},(_,i)=>[t0+i*MINUTE,90-Math.floor(i/100),0,+(i===3007)]);
  const r=reduceForPlot(points,360);
  assert.ok(r.length<1000);
  assert.equal(r[0],points[0]);assert.equal(r.at(-1),points.at(-1));
  assert.ok(r.includes(points[3006])&&r.includes(points[3007]));
  assert.ok(r.every((p,i)=>!i||p[0]>r[i-1][0]));
});
test('RAM mode writes nothing and keeps profile, group, owner and period independent',t=>{
  const dir=temp(t), j=new Journal({dir});
  const s=normalize(edgeCases[0].response,t0);
  j.record(0,identity,s);j.record(0,identity,s);j.flush();
  assert.equal(j.rows.size,3);assert.deepEqual(fs.readdirSync(dir),[]);
  const g=s.groups[0],w=g.windows[0];
  assert.equal(j.view(0,identity,g,w,t0).length,1);
  assert.deepEqual(j.view(1,identity,g,w,t0),[]);
  assert.deepEqual(j.view(0,{id:'new'},g,w,t0),[]);
  assert.deepEqual(j.view(0,identity,g,w,t0+RETAIN+1),[]);
});
test('opt-in history contains anonymous numeric samples only, ages out and clears',t=>{
  const dir=temp(t);let j=new Journal({dir,keep:true,now:t0});
  const s=make(), g=s.groups[0],w=g.windows[0];
  j.record(0,identity,s);j.flush();
  const raw=fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0]),'utf8');
  assert.doesNotMatch(raw,/synthetic-owner|codex|account|thread|email|profile|User/i);
  j=new Journal({dir,keep:true,now:t0});
  assert.equal(j.view(0,identity,g,w,t0).length,1);
  assert.deepEqual(new Journal({dir,keep:true,now:t0+RETAIN+1}).view(0,identity,g,w,t0+RETAIN+1),[]);
  assert.equal(j.clear(),true);assert.deepEqual(fs.readdirSync(dir),[]);
  clearSaved(dir);
});
test('missing stable workspace never persists; bad files cannot be overwritten on read failure',t=>{
  const dir=temp(t), file=path.join(dir,'observations-v1.json');
  let j=new Journal({dir,keep:true});
  j.record(0,{...identity,stable:false},make());j.flush();
  assert.deepEqual(fs.readdirSync(dir),[]);
  fs.writeFileSync(file,'invalid previous file');
  j=new Journal({dir,keep:true});j.record(0,identity,make());j.flush();
  assert.equal(j.warning,'read');assert.equal(fs.readFileSync(file,'utf8'),'invalid previous file');
});
test('same-profile concurrent reads coalesce; out-of-order profile results stay separate',async()=>{
  const done=[];const h=hub(({slot})=>new Promise(resolve=>done.push(()=>resolve({
    identity:{...identity,id:'owner'+slot},snapshot:make(slot?25:12)}))));
  const a=h.refresh(0),b=h.refresh(1);
  assert.equal(a,h.refresh(0));await Promise.resolve();assert.equal(done.length,2);
  done[1]();await b;
  assert.equal(h.project().profiles[1].groups[0].windows[0].left,36);
  assert.equal(h.project().profiles[0].groups.length,0);
  done[0]();await a;assert.equal(h.project().profiles[0].groups[0].windows[0].left,62);
  assert.equal(h.project().profiles[1].groups[0].windows[0].left,36);
  assert.doesNotMatch(JSON.stringify(h.project()),/owner0|owner1/);
  h.dispose();
});
test('late reads after clear, account invalidation, and shutdown cannot restore history',async()=>{
  for(const action of ['clear','invalidate','dispose']){
    let finish;const h=hub(()=>new Promise(r=>finish=r));
    const work=h.refresh(0);await Promise.resolve();h[action](0);
    finish({identity,snapshot:make()});await work;
    assert.equal(h.journal.rows.size,0);
    assert.equal(h.project().profiles[0].groups.length,0);
  }
});
test('hidden windows never poll; actual quota requests are throttled separately from UI ticks',async()=>{
  let reads=0;const h=hub(async()=>{reads++;return {identity,snapshot:make(12,h.now())}});
  h.tick({});assert.equal(reads,0);h.tick({visible:true});await Promise.all(h.entries.map(s=>s.running));
  assert.equal(reads,2);assert.equal(h.project().profiles[1].error,'duplicate');
  for(let i=0;i<14;i++){h.step(1000);h.tick({visible:true});h.refresh(0);}
  assert.equal(reads,2);h.step(1100);h.tick({visible:true});await h.entries[0].running;
  assert.equal(reads,3);h.dispose();
});

const account={account:{type:'chatgpt',email:'synthetic@example.test',workspaceName:'demo'},
  userId:'private-user'};
function fake(t,answer,extra={}) {
  const dir=temp(t), sent=[];
  const launch=(exe,args,opts)=>{
    assert.equal(opts.windowsHide,true);assert.equal(opts.shell,false);assert.equal(opts.env.CODEX_HOME,dir);
    assert.ok(args.includes('--stdio')&&!args.includes('--startup-sign-out'));
    const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),exitCode:null});
    child.kill=()=>child.emit('close',0);
    child.stdin.on('finish',()=>child.emit('close',0));
    child.stdin.on('data',buf=>{
      const req=JSON.parse(buf.toString());
      sent.push(req);
      const messages=answer(req);
      if(!messages)return;
      queueMicrotask(()=>{
        for(const msg of messages){
          const text=JSON.stringify(msg)+'\n';
          child.stdout.write(text.slice(0,8));child.stdout.write(text.slice(8));
        }
      });
    });
    return child;
  };
  const run=()=>readProfile({launch,home:dir,exe:process.execPath,tmpRoot:dir,timeoutMs:2000,
    clock:()=>t0,...extra});
  return {sent,run,dir};
}
test('stdio enforces read-only method set, refuses requests, drops private fields, cleans temp dir',async t=>{
  assert.deepEqual(Object.keys(childEnvironment('home',{API_SECRET:'FAKE',EXAMPLE:'no',NODE_OPTIONS:'no'})).sort(),
    ['CODEX_HOME','RUST_LOG']);
  const {sent,run,dir}=fake(t,req=>{
    if(req.id===undefined)return;
    const r=req.id===0?{}:req.id===2?{...samples[12].response,accountId:'private-id',secret:'fake-secret'}:account;
    return [{method:'unknown/approval',id:123},{id:req.id,result:r}];
  });
  const result=await run();
  assert.deepEqual(sent.map(x=>x.method),['initialize','initialized','account/read','account/rateLimits/read','account/read']);
  assert.equal(sent[2].params.refreshToken,false);
  assert.deepEqual(sent[3].params,{excludeResetCreditDetails:true});
  assert.equal(result.identity.stable,true);
  assert.doesNotMatch(JSON.stringify(result),/private-|synthetic|example\.test|fake-secret/);
  assert.deepEqual(fs.readdirSync(dir),[]);
});
test('stdio refuses switched and unsupported accounts, invalid responses and stalled readers',async t=>{
  for(const [mode,expect] of [['change','owner'],['api','unsupported'],['none','login'],['bad','format'],['stall','timeout']]){
    const {run}=fake(t,req=>{
      if(req.id===undefined||mode==='stall')return;
      const result=req.id===0?{}:req.id===2?(mode==='bad'?{}:samples[12].response):
        req.id===3?{...account,userId:'different'}:mode==='api'?{account:{type:'apiKey'}}:mode==='none'?{}:account;
      return [{id:req.id,result}];
    },{timeoutMs:mode==='stall'?30:2000});
    await assert.rejects(run(),e=>e.message===expect);
  }
});
test('same-source sparse notification updates only the stated duration',async t=>{
  const {run}=fake(t,req=>{
    if(req.id===undefined)return;
    const result=req.id===0?{}:req.id===2?samples[12].response:account;
    const lines=[{id:req.id,result}];
    if(req.id===2)lines.push({method:'account/rateLimits/updated',params:edgeCases[6].notification});
    return lines;
  });
  assert.deepEqual(values((await run()).snapshot),[[58,8]]);
});
test('the token button uses the latest valid daily bucket and never passes a thread ID',async t=>{
  const usage={dailyUsageBuckets:[
    {startDate:'2026-06-15',tokens:12345678},{startDate:'2026-06-14',tokens:99999999},
    {startDate:'2026-06-31',tokens:40},{startDate:'2026-06-16',tokens:-1}]};
  assert.deepEqual(latestTokenDay(usage),{date:'2026-06-15',count:12345678});
  assert.equal(latestTokenDay({...usage,threadUsage:{}}),null);
  assert.equal(latestTokenDay({summary:{lifetimeTokens:3000}}),null);
  assert.equal(latestTokenDay({dailyUsageBuckets:[{startDate:'2026-01-02',tokens:0}]}).count,0);
  for(const ok of [false,true]){
    const {run,sent}=fake(t,req=>{
      if(req.id===undefined)return;
      if(req.id===5&&!ok)return [{id:5,error:{code:-32601}}];
      const result=req.id===0?{}:req.id===2?samples[12].response:req.id===5?usage:account;
      return [{id:req.id,result}];
    },{usage:true});
    const {snapshot}=await run();
    assert.deepEqual(snapshot.day,ok?{date:'2026-06-15',count:12345678}:null);
    assert.deepEqual(values(snapshot),[[62,8]]);
    assert.deepEqual(sent.at(-2),{method:'account/usage/read',id:5,params:{}});
    assert.equal(sent.at(-1).method,'account/read');
  }
});
