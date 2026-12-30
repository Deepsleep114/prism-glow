/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/runtime/optics/bond.js',import.meta.url),'utf8');

function fixture() {
  const timers = new Map();
  let id = 0;
  const core = runInNewContext(source+'\nbondCore', {
    window:{},
    setTimeout(fn,ms) { assert.ok(ms >= 1000); timers.set(++id,fn); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const storage = {
    data:null,
    getItem() {
      if (this.fail==='read') throw Error('unavailable');
      return this.data;
    },
    setItem(key,value) {
      if (this.fail==='write') throw Error('quota');
      assert.equal(key,core.STORAGE_KEY);
      this.data=value;
    },
  };
  const tick=()=>{
    const jobs=[...timers.values()];
    timers.clear();
    jobs.forEach(run=>run());
  };
  return { create:win=>core.createBondStore(win,{storage}), storage, timers, tick,
    snapshot:()=>core.readSnapshot(null,{storage}) };
}

for (const fault of ['read','write']) {
  test('bond retries a failed '+fault+' without overwriting or duplicating progress',()=>{
    const {create,storage,timers}=fixture();
    const store=create();
    store.record('poke','cat',1);
    assert.equal(store.flush(),true);
    const prior=storage.data;
    store.record('pet','cat',5001);
    storage.fail=fault;
    assert.equal(store.flush(),false);
    assert.equal(storage.data,prior);
    assert.equal(store.getSnapshot().pets.cat.xp,10);
    storage.fail=null;
    // A sibling may have written newer progress since the failure.
    const sibling=JSON.parse(prior);
    sibling.pets.whale.xp=8;
    storage.data=JSON.stringify(sibling);
    assert.equal(store.flush(),true);
    assert.equal(store.flush(),false);
    store.record('feed_coffee','cat',10001);
    store.dispose();
    assert.equal(timers.size,0);
    const {pets,codex}=JSON.parse(storage.data);
    assert.equal(pets.cat.xp,22);
    assert.equal(pets.whale.xp,8);
    assert.deepEqual(codex,{poke:{n:1,p:['cat']},pet:{n:1,p:['cat']},feed_coffee:{n:1,p:['cat']}});
  });
}

test('bond retries are bounded and pending progress follows a remounted companion',()=>{
  const {create,storage,timers,tick,snapshot}=fixture();
  const store=create();
  storage.fail='write';
  store.record('pet','whale');
  tick();
  assert.equal(timers.size,1);
  for (let n=0;n<6;n++) tick();
  assert.equal(timers.size,0);
  assert.equal(storage.data,null);
  store.dispose();
  assert.equal(timers.size,0);
  assert.equal(snapshot().pets.whale.xp,6);
  const replacement=create();
  storage.fail=null;
  tick();
  assert.equal(JSON.parse(storage.data).pets.whale.xp,6);
  assert.equal(replacement.flush(),false);
  replacement.dispose();
});

test('bond does not overwrite malformed or newer storage with a blank profile',()=>{
  const {create,storage}=fixture();
  for (const raw of ['{broken','{"v":2,"pets":{},"codex":{}}','{"v":1,"pets":[],"codex":{}}']) {
    storage.data=raw;
    const store=create();
    store.record('poke','cat');
    assert.equal(store.flush(),false);
    store.dispose();
    assert.equal(storage.data,raw);
  }
});

test('bond flushes on hide and keeps increments from multiple companion stages exactly once',()=>{
  const {create,storage,timers,tick}=fixture();
  const win=new EventTarget();
  win.document=new EventTarget();
  const a=create(win), b=create(win);
  a.record('poke','cat');
  b.record('pet','cat');
  storage.fail='read';
  win.document.hidden=true;
  win.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(storage.data,null);
  storage.fail=null;
  win.dispatchEvent(new Event('pagehide'));
  assert.equal(JSON.parse(storage.data).pets.cat.xp,10);
  assert.equal(timers.size,0);
  b.record('feed_coffee','cat');
  storage.fail='write';
  tick();
  storage.fail=null;
  tick();
  assert.equal(JSON.parse(storage.data).pets.cat.xp,22);
  assert.equal(a.flush(),false);
  a.dispose();
  b.dispose();
  assert.equal(timers.size,0);
});
