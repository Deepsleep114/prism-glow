/* Wallpaper Codex Engine · GPL-3.0-only */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readConfig, updateConfigPatch, saveWallpaperBuffer, ensureDataDirs, clearWallpaper } from '../src/config/store.mjs';

const photo = { name: 'sky.jpg', mime: 'image/jpeg', buffer: Buffer.from('sky'), thumb: '/9j/QQ==' };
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
