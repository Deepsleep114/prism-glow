/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-31. */
/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {getPaths, readConfig, saveWallpaperBuffer, updateConfigPatch} from '../src/config/store.mjs';
import {configSync} from '../src/daemon/config-sync.mjs';
import {wallpaperUploads} from '../src/daemon/wallpaper-uploads.mjs';

async function fixture(t) {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'prism-sync-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const {fileName,target}=saveWallpaperBuffer({name:'A.jpg',mime:'image/jpeg',buffer:Buffer.alloc(151000,3)},home);
  updateConfigPatch({language:'zh-CN',wallpaper:{enabled:true,scene:'moon'}},home);
  const sessions=new Map();
  const sync=configSync(home,sessions,()=>false);
  sync.refresh();
  const receive=wallpaperUploads(home,sync,()=>false);
  async function windowFor(id) {
    const events=[],errors=[],imports=[];
    const window={
      __codexPrismApplyHostState(cfg,media){events.push({cfg,media});return true;},
      __codexPrismSaveError(...args){errors.push(args);},
      __codexPrismImportDone(...args){imports.push(args);},
    };
    const entry={ready:true,window,session:{async evaluate(source){
      if(entry.inspect) await entry.inspect(source);
      return vm.runInNewContext(source,{window});
    }},events,errors,imports};
    sessions.set(id,entry);
    await sync.push(entry,true);
    events.length=0;
    return entry;
  }
  const a=await windowFor('a'), b=await windowFor('b');
  const state=()=>readConfig(home);
  const pick=()=>({type:'patchConfig',patch:{wallpaper:{file:fileName,enabled:true,scene:''}}});
  return {sync,receive,state,pick,a,b,home,target,fileName};
}

test('Smart power saving starts off, preserves existing choices and resets in both windows',async t=>{
  const {sync,state,a,b,fileName}=await fixture(t);
  const keys=['onDemand','smartVideo','freezeOnScroll','blurSaver','inputPriority'];
  const values=cfg=>keys.map(key=>cfg[key]);
  assert.deepEqual(values(state()),keys.map(()=>false));
  const optIn=Object.fromEntries(keys.map(key=>[key,true]));
  await sync.save(a,{type:'patchConfig',patch:optIn});
  await sync.save(b,{type:'patchConfig',patch:{accent:'amber'}});
  assert.deepEqual(values(state()),keys.map(()=>true));
  await sync.save(b,{type:'resetConfig'});
  for(const cfg of [state(),a.events.at(-1).cfg,b.events.at(-1).cfg]){
    assert.deepEqual(values(cfg),keys.map(()=>false));
    assert.equal(cfg.wallpaper.pauseOnBlur,true);
    assert.equal(cfg.wallpaper.library[0].file,fileName);
    assert.equal(cfg.deepSleep,true);
  }
});

test('failed patch, reset and delete report the matching request and restore the saved state',async t=>{
  const {sync,state,a,b,home,fileName,target}=await fixture(t);
  const file=getPaths(home).configFile;
  const original=fs.readFileSync(file);
  const rename=fs.renameSync;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===file) throw Object.assign(Error('full'),{code:'ENOSPC'});
    return rename(from,to);
  });
  let requestId=0;
  for(const request of [{type:'patchConfig',patch:{language:'en'}},{type:'resetConfig'},{type:'wallpaperClear',file:fileName}]){
    await sync.save(a,{...request,requestId:++requestId});
    await a.sync;
    assert.deepEqual(a.errors.at(-1),[requestId,false]);
    const restored=a.events.at(-1).cfg;
    assert.equal(restored._ack,requestId);
    assert.equal(restored.language,'zh-CN');
    assert.equal(restored.wallpaper.library[0].file,fileName);
    assert.ok(fs.existsSync(target));
    assert.deepEqual(fs.readFileSync(file),original);
  }
  assert.equal(b.events.length,0);
  t.mock.restoreAll();
  await sync.save(a,{type:'patchConfig',patch:{intensity:35},requestId:4});
  assert.equal(b.events.at(-1).cfg.intensity,35);
  assert.equal(state().intensity,35);
});

test('read failure during a poll keeps the last known state and a recovered read clears the warning',async t=>{
  const {sync,a,home}=await fixture(t);
  const file=getPaths(home).configFile;
  const bytes=fs.readFileSync(file);
  fs.writeFileSync(file,'{');
  assert.equal(sync.refresh().unavailable,true);
  await sync.push(a);
  assert.equal(a.events.at(-1).cfg.language,'zh-CN');
  assert.equal(a.events.at(-1).cfg._readError,true);
  fs.writeFileSync(file,bytes);
  sync.refresh();
  assert.ok(sync.needsPush(a));
  await sync.push(a);
  assert.equal(a.events.at(-1).cfg._readError,false);
});

test('neither a delayed poll nor a chunk in flight can restore an earlier selection',async t=>{
  const {sync,a,b,pick,state}=await fixture(t);
  sync.refresh();
  const delayed=sync.push(a);
  const save=sync.save(b,{type:'patchConfig',patch:{intensity:35}});
  await Promise.all([delayed,save]);
  assert.ok(a.events.length);
  assert.ok(a.events.every(({cfg})=>cfg.intensity===35));
  a.events.length=0;
  let newer;
  a.inspect=source=>{
    if(source.includes('IncomingMedia.push') && !newer) {
      newer=sync.save(b,{type:'patchConfig',patch:{wallpaper:{scene:'aurora'}}});
    }
  };
  await sync.save(a,pick());
  assert.ok(newer);
  await newer;
  assert.equal(state().wallpaper.scene,'aurora');
  assert.equal(a.window.__codexPrismIncomingMedia,undefined);
  for(const {events} of [a,b]){
    assert.ok(events.length);
    assert.ok(events.every(({cfg})=>cfg.wallpaper.scene==='aurora'));
  }
});

test('an unrelated edit during transfer updates the payload without retransmitting media',async t=>{
  const {sync,a,b,pick,state}=await fixture(t);
  let newer, starts=0;
  a.inspect=source=>{
    if (source.includes('IncomingMedia = []')) starts++;
    if(source.includes('IncomingMedia.push') && !newer) {
      newer=sync.save(b,{type:'patchConfig',patch:{intensity:36}});
    }
  };
  await sync.save(a,pick());
  await newer;
  assert.equal(starts,1);
  assert.equal(state().intensity,36);
  assert.ok(a.events.every(({cfg})=>cfg.intensity===36));
  assert.ok(a.events.some(({media})=>media));
});

test('a missing file before selection or during transfer reports failure and retains the prior scene',async t=>{
  for(const stage of ['before','during']){
    const {sync,a,b,pick,state,target}=await fixture(t);
    if(stage==='before') fs.unlinkSync(target);
    else a.inspect=source=>{
      if(source.includes('IncomingMedia.push') && fs.existsSync(target)) fs.unlinkSync(target);
    };
    await sync.save(a,{...pick(),requestId:1});
    await a.sync;
    await b.sync;
    assert.deepEqual(a.errors.at(-1),[1,true]);
    assert.equal(state().wallpaper.scene,'moon');
    assert.equal(a.events.at(-1).cfg.wallpaper.scene,'moon');
    assert.ok(b.events.every(({cfg})=>cfg.wallpaper.scene==='moon'));
  }
});

test('denied gallery access never causes logging to mask the original error',async t=>{
  const {sync,home}=await fixture(t);
  const {wallpapersDir}=getPaths(home);
  const stat=fs.lstatSync;
  t.mock.method(fs,'lstatSync',(file,...args)=>{
    if(file===wallpapersDir) throw Object.assign(Error('denied'),{code:'EACCES'});
    return stat(file,...args);
  });
  assert.equal(sync.refresh().unavailable,true);
  assert.equal(sync.config.language,'zh-CN');
  t.mock.restoreAll();
  assert.equal(sync.refresh().unavailable,false);
});

test('an earlier deleted image is not re-added when a new selection goes missing',async t=>{
  const {sync,a,b,home,fileName,state}=await fixture(t);
  const added=saveWallpaperBuffer({name:'B.jpg',mime:'image/jpeg',buffer:Buffer.from('next'),activate:false},home);
  updateConfigPatch({wallpaper:{scene:''}},home);
  sync.refresh();
  await sync.push(a,true);
  let removal;
  a.inspect=source=>{
    if (!removal && source.includes('IncomingMedia.push')) {
      fs.unlinkSync(added.target);
      removal=sync.save(b,{type:'wallpaperClear',file:fileName});
    }
  };
  await sync.save(a,{type:'patchConfig',patch:{wallpaper:{enabled:true,file:added.fileName,scene:''}}});
  await removal;
  await a.sync;
  const wp=state().wallpaper;
  assert.equal(wp.file,'');
  assert.equal(wp.enabled,false);
  assert.ok(!wp.library.some(item=>item.file===fileName));
});

test('only a still-current upload may become active, including across windows and Workshop changes',async t=>{
  for(const later of ['none','scene','disable','workshop']){
    const {sync,receive,state,a,b}=await fixture(t);
    const id='wp-1';
    receive(a,{type:'wallpaperIntent',id});
    if(later==='workshop') sync.nextChoice();
    if(later==='scene') await sync.save(b,{type:'patchConfig',patch:{wallpaper:{scene:'aurora'}}});
    if(later==='disable') await sync.save(a,{type:'patchConfig',patch:{wallpaper:{enabled:false}}});
    receive(a,{type:'wallpaperStart',id,name:'B.jpg',mime:'image/jpeg',totalChunks:1});
    receive(a,{type:'wallpaperChunk',id,index:0,data:'AQID'});
    await receive(a,{type:'wallpaperCommit',id});
    assert.deepEqual(a.imports,[[id,later==='none']]);
    const wp=state().wallpaper;
    assert.equal(wp.library.length,2);
    assert.equal(wp.name,later==='none'?'B.jpg':'A.jpg');
    assert.equal(wp.enabled,later!=='disable');
    assert.equal(wp.scene,later==='none'?'':later==='scene'?'aurora':'moon');
  }
});
