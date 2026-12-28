/* Prism Glow · 2026-12-28 · GPL-3.0-only */
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
