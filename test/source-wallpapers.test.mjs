/* Prism Glow · GPL-3.0-only · Modified 2026-12-28. */
// SPDX-License-Identifier: GPL-3.0-only
// Source Wallpapers 1.0.1 · 2026-12-27. Synthetic fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { quality, sceneSize, preferenceStore } from '../src/daemon/wallpaper-engine/preferences.mjs';
import { accessUnits, captureArgs } from '../src/daemon/wallpaper-engine/hardware.mjs';
import { catalog, checkedMovie, checkWebProject, isolate } from '../src/daemon/wallpaper-engine/library.mjs';
import { frameReader, scenePacing } from '../src/daemon/wallpaper-engine/service.mjs';
import { rainGlass } from '../src/daemon/wallpaper-engine/rain.mjs';

function mock(t,id='123',alternate=false) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'source-wp-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}));
  const app=path.join(root,'steamapps','common','wallpaper_engine');
  fs.mkdirSync(app,{recursive:true});
  fs.writeFileSync(path.join(app,'wallpaper64.exe'),'');
  const library=alternate?path.join(root,'library'):root;
  if(alternate)fs.writeFileSync(path.join(root,'steamapps','libraryfolders.vdf'),'"path" "'+library.replaceAll('\\','\\\\')+'"');
  const dir=path.join(library,'steamapps','workshop','content','431960',id);
  fs.mkdirSync(dir,{recursive:true});
  const put=(key,data)=>{
    const p=path.join(dir,key);
    fs.mkdirSync(path.dirname(p),{recursive:true});
    fs.writeFileSync(p,data);
    return p;
  };
  put('preview.jpg',Buffer.from([255,216,255,225]));
  put('index.html','<script>throw Error("never executed")</script>');
  const scan=async (extra={})=>{
    put('project.json',JSON.stringify({type:'web',file:'index.html',title:'A',preview:'preview.jpg',...extra}));
    return catalog(root,undefined,{getSteam:async()=>root,previews:async()=>[]});
  };
  return {root,dir,put,scan};
}
const mockWebM=()=>Buffer.concat([Buffer.from('1a45dfa3','hex'),Buffer.from('webmV_VP9'),Buffer.alloc(105000)]);
const uint=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;};
function pkg(version,items) {
  const header=[uint(8),Buffer.from('PKGV'+version),uint(items.length)],body=[];
  let offset=0;
  for(const [name,data] of items){
    header.push(uint(Buffer.byteLength(name)),Buffer.from(name),uint(offset),uint(data.length));
    body.push(data);offset+=data.length;
  }
  return Buffer.concat([...header,...body]);
}

test('HQ quality and target dimensions are bounded and preserve the aspect ratio',()=>{
  assert.deepEqual(quality(),{resolution:0,fps:60,rain:true,amount:50,size:100,refraction:100});
  assert.deepEqual(quality({resolution:'4k',fps:144,size:-8,amount:999,refraction:Infinity,rain:false,exe:'x'}),
    {resolution:0,fps:60,rain:false,amount:200,size:50,refraction:100});
  assert.deepEqual(sceneSize({resolution:[3840,2160]}),[3840,2160]);
  assert.deepEqual(sceneSize({resolution:[4096,2304]}),[3840,2160]);
  assert.deepEqual(sceneSize({resolution:[2560,1440]}),[2560,1440]);
  assert.deepEqual(sceneSize({resolution:[1366,768]},{resolution:2160}),[3840,2160]);
  assert.deepEqual(sceneSize({resolution:[5120,1440]}),[3840,1080]);
  assert.deepEqual(sceneSize({resolution:[1080,1920]}),[1080,1920]);
  assert.deepEqual(sceneSize({resolution:[1080,1920]},{resolution:1080}),[606,1080]);
});
test('HQ custom settings survive restarts, web hand-off and paths never do',t=>{
  const {root}=mock(t);const db=preferenceStore(root,[{id:'123'}]);
  assert.ok(db.save({uid:'123',on:true,audible:false,mode:'live',handoff:true,hq:{fps:30,amount:65,foo:'x'}}));
  const back=db.read();
  assert.equal(back.hq.fps,30); assert.equal(back.hq.amount,65);
  assert.equal('handoff' in back,false);assert.equal('foo' in back.hq,false);
});
test('HQ recognizes the authorized local video in a secondary Steam library',async t=>{
  const {put,scan}=mock(t,'3787104937',true);
  const video=put('img/city-loop.webm',mockWebM());
  const [item]=await scan();
  assert.equal(item.rain,true);
  assert.equal(item.webEngine,true);
  assert.equal(item.kind,'video');assert.equal((await checkedMovie(item)).file,video);
  assert.deepEqual(item.resolution,[2560,1440]);
  assert.ok((await checkWebProject(item)).project.endsWith('project.json'));
  await assert.rejects(checkWebProject({...item}));
  put('index.html','changed');await assert.rejects(checkWebProject(item));
  fs.appendFileSync(video,'more');await assert.rejects(checkedMovie(item));
});
test('HQ avoids screenshot, unrelated video, bad signatures and traversal',async t=>{
  const {put,scan}=mock(t);
  put('assets/screenshot.png',Buffer.alloc(120000));
  put('assets/white_noise.webm',mockWebM());
  put('assets/first.webm',mockWebM());put('assets/other.webm',mockWebM());
  const [item]=await scan({file:'../index.html'});
  assert.equal(item.kind,'web');assert(!item.webEngine);
  put('img/background.png',Buffer.alloc(130000));
  const [second]=await scan();
  assert.equal(second.kind,'web');
});
test('HQ ordinary pictures use an original local asset and recheck identity',async t=>{
  const {put,scan}=mock(t);
  const image=put('assets/background.png',Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(123456)]));
  const [item]=await scan();
  assert.equal(item.kind,'image');assert.equal((await checkedMovie(item)).file,image);
  fs.appendFileSync(image,'!');await assert.rejects(checkedMovie(item));
});
test('HQ HEVC and AV1 MP4 headers remain eligible for native playback',async t=>{
  const {put,scan}=mock(t);
  for(const codec of ['hvcC','av1C','avcC','vpcC']) {
    put('original.mp4',Buffer.concat([Buffer.from([0,0,0,12]),Buffer.from('moov'+codec)]));
    const [item]=await scan({type:'video',file:'original.mp4'});
    assert.equal(item.codec,codec);assert.equal(item.kind,'video');
  }
  put('original.mp4',Buffer.from([0,0,0,4,1,2,3,4]));
  assert.deepEqual(await scan({type:'video',file:'original.mp4'}),[]);
});
test('HQ recognizes old and new supported packages, rejects invalid records',async t=>{
  const {put,scan}=mock(t);
  const doc=Buffer.from(JSON.stringify({general:{orthogonalprojection:{width:3840,height:2160}},objects:[{}]}));
  const settings={type:'scene',file:'scene.json'};
  for(const ver of ['0002','0003','0018','0022','0023','0025']){
    put('scene.pkg',pkg(ver,[['scene.json',doc]]));
    const [item]=await scan(settings);
    assert.deepEqual(item.resolution,[3840,2160]);
  }
  put('scene.pkg',pkg('9999',[['scene.json',doc]]));assert.deepEqual(await scan(settings),[]);
  put('scene.pkg',pkg('0025',[['scene.json',doc]]).subarray(0,29));assert.deepEqual(await scan(settings),[]);
});
test('HQ multitrack staging preserves the original and scrubs only the copy',async t=>{
  const {put,scan}=mock(t);
  const cfg={objects:[{image:'background'},{sound:['one.ogg']},{sound:['two.flac']}]};
  const a=Buffer.from('test-audio-one'),b=Buffer.from('test-audio-two');
  const data=pkg('0024',[['scene.json',Buffer.from(JSON.stringify(cfg))],['one.ogg',a],['two.flac',b]]);
  const p=put('scene.pkg',data);
  const [item]=await scan({type:'scene',file:'scene.json'});assert.equal(item.audio,false);
  const copy=await isolate(item);assert.notEqual(copy.project,item.project);
  try{
    const file=fs.readFileSync(path.join(path.dirname(copy.project),'scene.pkg'));
    assert(!file.includes(a)&&!file.includes(b));assert(!file.includes('"sound"'));
    assert(file.includes('background'));assert.deepEqual(fs.readFileSync(p),data);
  }finally{await copy.cleanup();}
  assert(!fs.existsSync(copy.project));
});
test('HQ Annex B parser resynchronizes at IDR across every pipe boundary',()=>{
  const aud=Buffer.from([0,0,0,1,9,16]);
  const key=Buffer.concat([aud,Buffer.from([0,0,1,103,15,0,0,0,1,101,13,9,0])]);
  const delta=Buffer.concat([aud,Buffer.from([0,0,1,65,20,3,4])]);
  const stream=Buffer.concat([key,delta,aud]);
  for(let n=1;n<stream.length;n++) {
    const result=[],parse=accessUnits((buf,idr)=>result.push([buf,idr]));
    for(let i=0;i<stream.length;i+=n)parse(stream.subarray(i,i+n));
    assert.deepEqual(result,[[key,true],[delta,false]]);
  }
  assert.throws(()=>accessUnits(()=>{})(Buffer.alloc(8)),/delimiter/);
  assert.throws(()=>accessUnits(()=>{})(Buffer.alloc(16777217)),/Oversize/);
});
test('HQ capture has one positive HWND only, no monitor, audio or cursor',()=>{
  const fmt={width:3840,height:2160,fps:60};
  for(const id of ['0','-1','12:monitor_idx=0','abc','']) assert.throws(()=>captureArgs(id,fmt));
  assert.throws(()=>captureArgs('7',{...fmt,width:7680}));
  const args=captureArgs('12345',fmt);
  assert(args.includes('-an'));assert.equal(args.at(-1),'pipe:1');
  assert(args.some(a=>a.includes('gfxcapture=hwnd=12345:capture_cursor=0:max_framerate=60')));
  assert(!args.some(a=>a.includes('monitor_idx')||a.includes('window_title')));
});
test('HQ enlarged JPEG protocol retains a strict upper bound',()=>{
  const read=frameReader(16*1024**2);let emitted=0;
  read(uint(4000001),()=>{});read(Buffer.alloc(4000001),b=>emitted=b.length);
  assert.equal(emitted,4000001);assert.throws(()=>read(uint(16*1024**2+1),()=>{}));
});
test('HQ WebGL unavailability leaves the original video alone',()=>{
  const previous=globalThis.document;
  try{
    globalThis.document={createElement:()=>({style:{},setAttribute(){},getContext(){return null;}})};
    const stats={};const video={videoWidth:2560,videoHeight:1440};
    assert.equal(rainGlass(video,stats,quality()),undefined);
    assert.equal(stats.effect,'unavailable');
    assert.deepEqual(video,{videoWidth:2560,videoHeight:1440});
  } finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});
test('HQ startup on a visible unfocused window presents one still, idles and resumes',()=>{
  const state={paused:true,frames:0,hidden:false,focus:false};
  assert.deepEqual(scenePacing(state,false,60),{idle:false,rate:8});
  assert.deepEqual(scenePacing({...state,hidden:true},false,60),{idle:true,rate:0});
  assert.deepEqual(scenePacing({...state,frames:1},false,60),{idle:true,rate:0});
  assert.deepEqual(scenePacing({...state,focus:true,paused:false,frames:1},false,60),{idle:false,rate:60});
  assert.deepEqual(scenePacing({...state,focus:true,paused:false,frames:1},true,60),{idle:false,rate:24});
});
