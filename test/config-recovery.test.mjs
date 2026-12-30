/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readConfig, updateConfigPatch, saveWallpaperBuffer, ensureDataDirs, clearWallpaper, validateExistingConfig } from '../src/config/store.mjs';

const photo = { name: 'sky.jpg', mime: 'image/jpeg', buffer: Buffer.from('sky'), thumb: '/9j/QQ==' };
test('first-run preflight is read-only and partial writes never become the live config',t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'prism-new-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  assert.equal(validateExistingConfig(home),null);
  assert.deepEqual(fs.readdirSync(home),[]);
  const {configFile}=ensureDataDirs(home);
  const write=fs.writeFileSync;
  t.mock.method(fs,'writeFileSync',(name,bytes,options)=>{
    if (String(name).includes('config.json')) {
      write(name,bytes.slice(0,24),options);
      throw Object.assign(Error('full'),{code:'ENOSPC'});
    }
    return write(name,bytes,options);
  });
  assert.throws(()=>readConfig(home),{code:'ENOSPC'});
  assert.equal(fs.existsSync(configFile),false);
  t.mock.restoreAll();
  assert.equal(readConfig(home).language,'auto');
  assert.deepEqual(validateExistingConfig(home),readConfig(home));
  fs.writeFileSync(configFile,'{');
  assert.throws(()=>validateExistingConfig(home),/glow-backups/);
  assert.equal(fs.readFileSync(configFile,'utf8'),'{');
});

test('a competing first-run writer wins without losing any settings', t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'prism-first-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const {configFile}=ensureDataDirs(home);
  const fn=process.platform==='win32'?'copyFileSync':'linkSync';
  const real=fs[fn];
  t.mock.method(fs,fn,(from,to,...args)=>{
    if (to===configFile) fs.writeFileSync(to,'{"language":"zh-CN","intensity":31}',{flag:'wx'});
    return real(from,to,...args);
  });
  const cfg=readConfig(home);
  t.mock.restoreAll();
  assert.equal(cfg.language,'zh-CN');
  assert.equal(cfg.intensity,31);
  assert.equal(updateConfigPatch({intensity:43},home).language,'zh-CN');
});

test('re-importing a damaged original repairs it, and an incomplete delete is reported', t=>{
  const {home}=setup(t);
  const {target,fileName}=saveWallpaperBuffer(photo,home);
  for(const bytes of [Buffer.alloc(0),Buffer.from('sea')]){
    fs.writeFileSync(target,bytes);
    saveWallpaperBuffer(photo,home);
    assert.deepEqual(fs.readFileSync(target),photo.buffer);
  }
  const unlink=fs.unlinkSync;
  let failures=0;
  t.mock.method(fs,'unlinkSync',f=>{
    if(f===target) throw Object.assign(Error('denied'),{code:'EACCES'});
    return unlink(f);
  });
  const cleared=clearWallpaper(home,fileName,()=>failures++);
  t.mock.restoreAll();
  assert.equal(failures,1);
  assert.equal(cleared.wallpaper.library.length,0);
  assert.ok(fs.existsSync(target));
});
function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-store-'));
  t.after(() => fs.rmSync(home, {recursive:true, force:true}));
  const {configFile,wallpapersDir} = ensureDataDirs(home);
  const {fileName} = saveWallpaperBuffer(photo,home);
  const cfg = updateConfigPatch({ language:'zh-CN',darkPalette:'warm',mascot:{species:'whale'},
    wallpaper:{favorites:[fileName]} },home);
  const files = () => fs.readdirSync(wallpapersDir).sort().map(f=>[f,fs.readFileSync(path.join(wallpapersDir,f))]);
  return {home, configFile, cfg, fileName, files};
}

test('a failed configuration read cannot replace the original settings or gallery', t => {
  const {home,configFile,cfg,fileName} = setup(t);
  const good = fs.readFileSync(configFile);
  const read = fs.readFileSync;
  for (const code of ['EIO','EACCES']) {
    let failed = false;
    fs.readFileSync = function(file,...args) {
      if (file === configFile && !failed) { failed = true; throw Object.assign(Error(code),{code}); }
      return read(file,...args);
    };
    try { assert.throws(()=>updateConfigPatch({intensity:40},home),{code}); }
    finally { fs.readFileSync=read; }
    assert.deepEqual(read(configFile),good);
  }
  for (const text of ['{"language":"zh-CN"', 'null', '[]', '"broken"']) {
    fs.writeFileSync(configFile,text);
    assert.throws(()=>updateConfigPatch({intensity:40},home));
    assert.throws(()=>clearWallpaper(home,fileName));
    assert.equal(read(configFile,'utf8'),text);
  }
  fs.writeFileSync(configFile, '\uFEFF'+good);
  assert.deepEqual(updateConfigPatch({intensity:40},home),{...cfg,intensity:40});
});

test('Windows retries transient replacement conflicts but never deletes a locked destination',
  {skip:process.platform!=='win32'},t=>{
  const {home,configFile}=setup(t);
  const rename=fs.renameSync;
  let blocked=2, attempts=0;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if (to===configFile && ++attempts<=blocked) {
      throw Object.assign(Error('sharing violation'),{code:'EPERM',syscall:'rename'});
    }
    return rename(from,to);
  });
  updateConfigPatch({intensity:42},home);
  assert.equal(readConfig(home).intensity,42);
  assert.equal(attempts,3);
  const before=fs.readFileSync(configFile);
  blocked=Infinity;
  attempts=0;
  assert.throws(()=>updateConfigPatch({intensity:8},home),{code:'EPERM'});
  assert.ok(attempts>1 && attempts<=5);
  assert.deepEqual(fs.readFileSync(configFile),before);
  assert.ok(!fs.readdirSync(path.dirname(configFile)).some(x=>x.endsWith('.tmp')));
});

test('import rollback cleans only new files and never overwrites an existing thumbnail',t=>{
  const {home,configFile,files} = setup(t);
  const before=files(), original=fs.readFileSync(configFile);
  const rename=fs.renameSync;
  for(const [stage,buffer] of [['preview',Buffer.from('other')],['config',Buffer.from('other')],['config',photo.buffer]]){
    fs.renameSync=function(from,to){
      if(stage==='preview' ? to.endsWith('.preview') : to===configFile)
        throw Object.assign(Error('full'),{code:'ENOSPC'});
      return rename(from,to);
    };
    try { assert.throws(()=>saveWallpaperBuffer({...photo,buffer,thumb:'/9j/Qg=='},home),{code:'ENOSPC'}); }
    finally { fs.renameSync=rename; }
    assert.deepEqual(fs.readFileSync(configFile),original);
    assert.deepEqual(files(),before);
  }
});

test('finishing an older upload adds to the library without changing the newer selection',t=>{
  const {home}=setup(t);
  const {wallpaper:prior}=updateConfigPatch({wallpaper:{scene:'moon',enabled:true}},home);
  const added=saveWallpaperBuffer({...photo,name:'late.jpg',buffer:Buffer.from('late'),activate:false},home);
  const {wallpaper:after}=readConfig(home);
  assert.deepEqual({...after,library:prior.library},prior);
  assert.equal(after.library.length,2);
  assert.ok(after.library.some(x=>x.file===added.fileName));
});
