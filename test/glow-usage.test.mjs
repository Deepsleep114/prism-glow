/* Prism Glow · Modified 2026-12-30 · GPL-3.0-only */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {readLocalUsage,scanInWorker} from '../src/daemon/local-usage.mjs';
import {normalizeConfig} from '../src/config/schema.mjs';
const base=new Date(2026,10,2,12);
function sample(days,id,model,input,output,cached=0,reasoning=0,now=base) {
  const day=new Date(now);
  day.setDate(now.getDate()-days);
  return JSON.stringify({timestamp:day.toISOString(),ordinal:100,type:'token_usage_record',
    payload:{response_id:id,model,thread_id:'sample-private-thread',usage:{
      input_tokens:input, cached_input_tokens:cached, output_tokens:output,
      reasoning_output_tokens:reasoning,total_tokens:input+output},
      turn_token_usage:{input_tokens:999999},thread_token_usage:{input_tokens:9999999}}});
}
function store(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'glow-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  let index=0;
  const file=(data,folder='sessions/2026/11/02')=>{
    const top=path.join(dir,folder);
    fs.mkdirSync(top,{recursive:true});
    const full=path.join(top,'rollout-'+(++index)+'.jsonl');
    fs.writeFileSync(full,data.join('\r\n'));
    fs.utimesSync(full,new Date(),new Date(Math.max(+new Date(),+base)));
    return full;
  };
  return {dir,file};
}
test('Glow partitions local calendar days, deduplicates archives, counts cached input and reasoning once',async t=>{
  const {dir,file}=store(t);
  const today=sample(0,'r-private-1','model-A',900,100,680,64);
  file([today,today,sample(6,'r-private-2','model-B',140,60,90,4),sample(7,'r-private-3',null,199,1)]);
  file([today,sample(29,'r-private-4','model-A',240,60),sample(30,'r-private-5','model-Z',80,40),
    sample(-1,'future','model-Z',100,10)],'archived_sessions');
  const out=await readLocalUsage(dir,base);
  assert.equal(out.partial,false);
  assert.doesNotMatch(JSON.stringify(out),/r-private|sample-private|model-Z|999999|rollout/);
  const [a,b,c]=out.spans;
  assert.deepEqual(a.totals,{input:900,output:100,cached:680,reasoning:64,requests:1});
  assert.deepEqual(b.trend,[200,0,0,0,0,0,1000]);
  assert.deepEqual(c.models.map(m=>[m.name,m.input+m.output]),[['model-A',1300],['model-B',200],['',200]]);
  for (const span of out.spans) assert.equal(span.trend.reduce((x,y)=>x+y),span.totals.input+span.totals.output);
});
test('opt-in quota worker returns daily totals only and leaves the existing 30-day view intact',async t=>{
  const {dir,file}=store(t);
  const recent=sample(0,'private-id','private-model',800,200,600,120);
  const older=sample(42,'old-id','private-model',5,6);
  file([recent,recent,older,JSON.stringify({type:'event_msg',payload:JSON.parse(recent)})]);
  file([recent],'archived_sessions');
  const result=await readLocalUsage(dir,base,true);
  assert.equal(result.partial,false);
  assert.deepEqual(result.days,[{date:'2026-09-21',count:11},{date:'2026-11-02',count:1000}]);
  assert.doesNotMatch(JSON.stringify(result),/private|thread|model|sessions|response/);
  const legacy=await readLocalUsage(dir,base);
  assert.equal(legacy.spans[2].totals.requests,1);assert.equal(legacy.days,undefined);
  file([sample(0,'worker-id','private-model',10,20,0,0,new Date())]);
  const live=await scanInWorker(dir,{daysOnly:true});
  assert.ok(live.days.length);assert.equal(live.spans,undefined);
  const ctl=new AbortController();ctl.abort();
  assert.equal((await scanInWorker(dir,{daysOnly:true,signal:ctl.signal})).error,'aborted');
});
test('Glow ignores non-usage lines, huge embeds, symlinks, non-rollout files and forged model names',async t=>{
  const {dir,file}=store(t);
  const row=sample(0,'r1','<img src="file:///sensitive">',23,5);
  const big='A'.repeat(1024*1024-63);
  file([big,row,JSON.stringify({type:'event_msg',payload:{type:'token_count',info:{total_token_usage:{input_tokens:999999}}}})]);
  const out=file([sample(0,'secret','hidden',1,1)],'other');
  fs.writeFileSync(path.join(dir,'sessions','notes.jsonl'),sample(0,'raw','hidden',1,1));
  fs.symlinkSync(path.dirname(out),path.join(dir,'sessions','2000'),process.platform==='win32'?'junction':'dir');
  const res=await readLocalUsage(dir,base);
  assert.equal(res.partial,true);
  assert.equal(res.spans[0].totals.input,23);
  assert.equal(res.spans[0].models[0].name,'');
  assert.doesNotMatch(JSON.stringify(res),/sensitive|secret|hidden|r1/);
});
test('Glow rejects negative, inflated and malformed entries and supports an empty profile',async t=>{
  const {dir,file}=store(t);
  assert.equal((await readLocalUsage(dir,base)).spans[0].models.length,0);
  file([sample(0,'A','x',-1,1),sample(0,'B','y',1,2,2),sample(0,'C','z',1,1,0,2),
    sample(0,'D','x',Number.MAX_SAFE_INTEGER,1),sample(0,null,'x',20,13),
    sample(0,'E','x',4,1),sample(0,'bad','x',200,300).slice(0,-3)]);
  const out=await readLocalUsage(dir,base);
  assert.equal(out.partial,true);
  assert.equal(out.spans[0].totals.requests,1);
  assert.equal(out.spans[2].totals.input,4);
});
test('Glow worker returns only aggregate numbers and model labels',async t=>{
  const {dir,file}=store(t);
  file([sample(0,'no-response-id-in-output','example',1234,16,60,1,new Date())]);
  const out=await scanInWorker(dir);
  assert.doesNotMatch(JSON.stringify(out),/no-response-id-in-output|sample-private|rollout/);
  assert.equal(out.spans[2].models[0].input,1234);
});
test('Glow controls survive normalization without enabling effects implicitly',()=>{
  assert.equal(normalizeConfig({}).wallpaper.pointerLight,false);
  const cfg=normalizeConfig({wallpaper:{scene:'aurora',enabled:true,pointerLight:true},hiddenTabs:['usage','system']});
  assert.equal(cfg.wallpaper.pointerLight,true);
  assert.deepEqual(cfg.hiddenTabs,['usage']);
});

test('Usage recognizes the top-level type in any position without decoding other rows',async t=>{
  const {dir,file}=store(t);
  const record=id=>JSON.parse(sample(0,id,'model-A',100,20,60,5));
  const {timestamp,ordinal,type,payload}=record('first');
  const embed={type:'response_item',payload:[record('nested')],other:'not-a-usage-row'};
  const quoted='braces ["}"], "type": "token_usage_record", slash \\';
  const rows=[
    {ordinal,timestamp,type,payload},
    {extra:'x'.repeat(300),...record('second')},
    {...record('third'),padding:'x'.repeat(17000)},
    {payload:record('fourth').payload,metadata:[quoted,{type:'wrong'}],timestamp,type},
    embed,
    {nested:embed,quoted,type:'event_msg',other:'not-a-usage-row'},
    {type:'event_msg',nested:embed,big:'x'.repeat(600000)},
    {big:'x'.repeat(600000),nested:embed,type:'response_item'}
  ].map(x=>JSON.stringify(x));
  // Put the type value across two 512 KiB reads, with no trailing newline.
  const row=JSON.stringify(record('boundary'));
  const align=(512*1024)-((Buffer.byteLength(rows.join('\r\n'))+4+row.indexOf('token_usage_record')+6)%(512*1024));
  file([...rows,'x'.repeat(align),row]);
  const parse=JSON.parse;
  let otherDecoded=false;
  t.mock.method(JSON,'parse',(s,...args)=>{
    if (typeof s==='string' && s.includes('not-a-usage-row')) otherDecoded=true;
    return parse(s,...args);
  });
  const out=await readLocalUsage(dir,base);
  assert.equal(otherDecoded,false);
  assert.equal(out.partial,false);
  assert.deepEqual(out.spans[0].totals,{input:500,output:100,cached:300,reasoning:25,requests:5});
});

test('Oversized usage lines flag an incomplete result without dropping the next valid row',async t=>{
  for (const first of [true,false]) {
    const {dir,file}=store(t);
    const row=JSON.parse(sample(0,'big','model-A',50,1));
    const padding='x'.repeat(600000);
    const huge=first?{...row,padding}:{padding,...row};
    file([JSON.stringify(huge),sample(0,'ok','model-B',2,3)]);
    const out=await readLocalUsage(dir,base);
    assert.equal(out.partial,true);
    assert.equal(out.spans[0].totals.input,2);
  }
});

test('The usage byte limit is independent of LF vs CRLF and works at a chunk boundary',async t=>{
  const {dir,file}=store(t);
  const sizes=[16383,16384,16385,65535,65536];
  const rows=sizes.map(n=>sample(0,'id'+n,'model',1,0).padEnd(n));
  file([rows.join('\n')+'\n']);
  // The final CR occupies byte 512 KiB, and the LF starts the next buffer.
  file(['x'.repeat(512*1024-65536-3),sample(0,'split','model',1,0).padEnd(65536),'']);
  const out=await readLocalUsage(dir,base);
  assert.equal(out.partial,false);
  assert.equal(out.spans[0].totals.requests,6);
  file([sample(0,'oversized','model',1,0).padEnd(65537)]);
  const partial=await readLocalUsage(dir,base);
  assert.equal(partial.partial,true);
  assert.equal(partial.spans[0].totals.requests,6);
});

test('Usage distinguishes missing profiles from errors inspecting the profile root',async t=>{
  const {dir,file}=store(t);
  assert.equal((await readLocalUsage(path.join(dir,'new'),base)).partial,false);
  file([sample(0,'one','model',1,1)]);
  const real=fsp.lstat;
  for (const code of ['EACCES','EIO']) {
    t.mock.method(fsp,'lstat',async (file,...options)=>{
      if (file===dir) throw Object.assign(Error('read failed'),{code});
      return real(file,...options);
    });
    const out=await readLocalUsage(dir,base);
    assert.equal(out.partial,true);
    assert.equal(out.spans[0].totals.requests,0);
    assert.ok(!JSON.stringify(out).includes(dir));
    t.mock.restoreAll();
  }
  assert.equal((await readLocalUsage(dir,base)).spans[0].totals.requests,1);
});

test('Named overflow never counts as unlabeled, and all model totals still add up',async t=>{
  for (const count of [127,128,129,130]) {
    const {dir,file}=store(t);
    const rows=Array.from({length:count},(_,i)=>sample(0,'r'+i,'m'+i,100,20,60,5));
    rows.splice(3,0,sample(0,'unknown',null,4,1));
    file(rows);
    const result=await readLocalUsage(dir,base);
    assert.equal(result.partial,false);
    for (const {models,totals} of result.spans) {
      assert.equal(models.find(m=>!m.name)?.requests,1);
      assert.equal(models.find(m=>m.overflow)?.requests??0,Math.max(0,count-128));
      assert.equal(models.filter(m=>/^m\d+$/.test(m.name)).length,Math.min(128,count));
      for (const key of Object.keys(totals)) {
        assert.equal(models.reduce((sum,m)=>sum+m[key],0),totals[key]);
      }
    }
  }
});

test('Response date rather than the file modification time controls the rolling windows',async t=>{
  const {dir,file}=store(t);
  for (const age of [1,29,100,-2]) {
    const full=file([sample(0,'id'+age,'example',5,8),sample(31,'past'+age,'old',10,8)]);
    const mtime=new Date(base);
    mtime.setDate(mtime.getDate()-age);
    fs.utimesSync(full,mtime,mtime);
  }
  const out=await readLocalUsage(dir,base);
  assert.equal(out.partial,false);
  for (const span of out.spans) assert.equal(span.totals.requests,4);
});

test('Usage skips files that would exceed the byte budget without starving smaller files',async t=>{
  const {dir,file}=store(t);
  file([sample(0,'small','model',10,2)]);
  const huge=file([sample(0,'huge','model',100,2)]);
  const real=fsp.lstat;
  t.mock.method(fsp,'lstat',async (p,...args)=>{
    const stat=await real(p,...args);
    if (p===huge) stat.size=16*1024**3+1;
    // Some Windows runtimes return a volume ID only on the opened file.
    if (process.platform==='win32') stat.dev=0;
    return stat;
  });
  const out=await readLocalUsage(dir,base);
  assert.equal(out.partial,true);
  assert.equal(out.spans[0].totals.input,10);
});

test('Slow old files cannot erase recent archive counts at the scan deadline',async t=>{
  const {dir,file}=store(t);
  const old=file([sample(0,'old','model',100,2)]);
  fs.utimesSync(old,new Date(0),new Date(0));
  file([sample(0,'fresh','model',10,2)],'archived_sessions');
  const real=fsp.open;
  let elapsed=0;
  t.mock.method(performance,'now',()=>elapsed);
  t.mock.method(fsp,'open',(p,...args)=>{
    if (p===old) elapsed=60000;
    return real(p,...args);
  });
  const out=await readLocalUsage(dir,base);
  assert.equal(out.partial,true);
  assert.equal(out.spans[0].totals.input,10);
});

test('Usage rejects impossible calendar dates and blank IDs before aggregating valid neighbors',async t=>{
  for (const year of [2024,2026]) {
    const {dir,file}=store(t);
    const now=new Date(year,2,2,12);
    const row=(id,date)=>JSON.stringify({...JSON.parse(sample(0,id,'model',1,1)),timestamp:date});
    file([
      row('blank-date',year+'-02-30T12:00:00'),
      row(' \t ',year+'-03-01T12:00:00'),
      row('leap',year+'-02-29T12:00:00'),
      row('not-blank',year+'-03-01T00:30:00.123456789+08:00'),
      row(' offset ',year+'-02-28T21:00:00-04:00'),
      row('offset',year+'-03-01T12:00:00Z')
    ]);
    const out=await readLocalUsage(dir,now);
    assert.equal(out.partial,true);
    assert.equal(out.spans[1].totals.requests,year===2024?4:3);
  }
});
