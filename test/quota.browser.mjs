/* WCE · GPL-3.0-only · Run with node --test test/quota.browser.mjs.
 * Private Playwright contexts only. No desktop, account files or profile calls. */
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mockWindow,scene,paintPaper,at,fixtureBody,setTask} from './quota/scene.mjs';
import {compileIsland,exchangeScript,triggerWait} from '../src/quota/bundle.mjs';
import {compileRuntimeBundle} from '../src/runtime/bundle-compiler.mjs';

const {chromium}=createRequire(import.meta.url)('playwright-core');
const launch=process.env.PRISM_BROWSER_PATH?{executablePath:process.env.PRISM_BROWSER_PATH}:{channel:'msedge'};
const browser=await chromium.launch({...launch,headless:true});
const dir=process.env.QUOTA_SHOTS;
if(dir)fs.mkdirSync(dir,{recursive:true});
const save=async(page,filename)=>{
  if(!dir)return;
  await page.screenshot({path:path.join(dir,filename+'.png')});
};
const body=fixtureBody(),main=scene(),key='3'.repeat(32);
const pause=(p,n)=>p.waitForTimeout(n);
const idle=p=>p.waitForFunction(()=>document.querySelector('#wce-quota-island')?.shadowRoot?.getElementById('shell')?.dataset.open==='false');
const ready=p=>p.waitForFunction(()=>window.QyinGlass.get(document.getElementById('wce-quota-island').shadowRoot.getElementById('shell')).expansion>.999);
const toggle=async p=>{await p.locator('#peek').click();await ready(p)};
const update=(p,state)=>p.evaluate(value=>window.testIsland.exchange(value),state);
after(async()=>{await browser.close()});
async function pageFor(t,options={}) {
  const {width=1152,height=740,light=false,deviceScaleFactor=1,state=main,
    still=false,lease=0,install=true,hasTouch=false}=options;
  const page=await (options.browser||browser).newPage({viewport:{width,height},deviceScaleFactor,hasTouch,
    timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:still?'reduce':'no-preference'});
  const errors=[],requests=[];
  page.setDefaultTimeout(4700);
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  await page.route('**/*',route=>route.abort());
  t.after(async()=>{await page.close();assert.deepEqual(errors,[]);assert.deepEqual(requests,[])});
  await page.setContent(mockWindow);await page.evaluate(paintPaper,light);
  if(install){
    await page.evaluate('('+ (lease?fixtureBody({lease}):body)+')('+JSON.stringify(state)+','+at+')');
    await pause(page,100);
  }
  return page;
}
async function metrics(p) {
  return p.evaluate(()=>{
    const el=document.getElementById('wce-quota-island');
    const root=el.shadowRoot;
    const $=id=>root.getElementById(id);
    const box=$('shell').getBoundingClientRect();
    const overlap=n=>{const r=n.getBoundingClientRect();
      return r.width>0&&r.height>0&&box.bottom>r.top&&box.top<r.bottom&&box.left<r.right&&box.right>r.left};
    const test=['peek','panel','controls','head','reading','cycles','foot','task','numbers','tools'];
    return {error:Math.abs((box.left+box.right-innerWidth)/2),x:box.left,y:box.top,w:box.width,h:box.height,
      hit:[...document.querySelectorAll('header button,[data-composer-surface-variant]')].some(overlap),
      hidden:el.hidden,off:box.left<-.1||box.right>innerWidth+.1||box.bottom>innerHeight+.1,
      clips:test.map(k=>$(k)||root.querySelector('.'+k)).filter(n=>n&&n.offsetWidth&&n.scrollWidth-n.clientWidth>1).map(n=>n.id||n.className),
      disabled:$('panel').inert,open:$('shell').dataset.open,locked:$('pin').ariaPressed,
      density:$('shell').dataset.density,applied:getComputedStyle($('peek')).webkitAppRegion};
  });
}
function healthy(m) {
  assert.ok(m.error<=.55&&!m.off&&!m.hit&&!m.hidden&&m.clips.length===0,JSON.stringify(m));
}
test('live island sizing, timed hover, pass-through and input isolation',async t=>{
  const p=await pageFor(t);
  const m=await metrics(p);healthy(m);assert.equal(m.w,311);assert.equal(m.h,35);
  assert.ok(m.disabled);assert.equal(m.applied,'no-drag');
  await save(p,'01-常驻');
  const editor=p.locator('.ProseMirror');await editor.focus();await p.keyboard.insertText('输入不中断');
  await p.mouse.move(576,23);await pause(p,62);await p.mouse.move(45,250);await pause(p,240);
  assert.equal((await metrics(p)).open,'false');
  await p.mouse.move(576,23);await pause(p,90);assert.equal((await metrics(p)).open,'false');
  await ready(p);
  assert.ok(await p.evaluate(()=>document.activeElement.classList.contains('ProseMirror')));
  await p.keyboard.insertText('，继续');
  assert.equal(await editor.textContent(),'输入不中断，继续');
  healthy(await metrics(p));
  await p.mouse.move(548,205,{steps:18});await pause(p,360);
  assert.equal((await metrics(p)).open,'true');
  const value=await p.locator('#scrub').getAttribute('aria-valuetext');
  assert.match(value,/19:\d+:\d+/);
  await save(p,'02-悬停读数');
  await p.mouse.move(300,500);await pause(p,120);assert.equal((await metrics(p)).open,'true');await idle(p);
  await pause(p,500);assert.equal((await metrics(p)).h,35);
  await p.evaluate(()=>{window.clicked=0;document.getElementById('closeMock').onclick=()=>++window.clicked});
  await p.locator('#closeMock').click();assert.equal(await p.evaluate(()=>window.clicked),1);
});
test('press to pin, inspect both accounts, switch ranges, click through outside and use Esc',async t=>{
  const p=await pageFor(t);
  await toggle(p);await p.mouse.move(110,402);await pause(p,380);
  assert.equal((await metrics(p)).locked,'true');
  await p.locator('[data-account="1"]').click();
  assert.equal(await p.locator('#alias').innerText(),'副号');
  assert.deepEqual(await p.locator('#numbers b').allTextContents(),['36%','66%']);
  await p.locator('[data-hours="24"]').click();
  assert.equal((await update(p,null)).hours,24);
  await p.locator('[data-hours="168"]').click();
  assert.equal((await update(p,null)).hours,168);
  await p.locator('[data-hours="3"]').click();await p.mouse.move(710,201);
  await save(p,'03-副号');
  await p.keyboard.press('Escape');await idle(p);
  await pause(p,440);await toggle(p);
  await p.locator('.ProseMirror').click();await idle(p);await p.keyboard.insertText('点击外部后可打字');
  assert.equal(await p.locator('.ProseMirror').innerText(),'点击外部后可打字');
  await pause(p,250);await toggle(p);await p.locator('#peek').click();await idle(p);
});
test('keyboard sampling, composition, return focus and reduced motion',async t=>{
  const p=await pageFor(t,{still:true});
  await p.locator('.ProseMirror').focus();await p.keyboard.press('Alt+Shift+q');await ready(p);
  assert.equal(await p.locator('#peek').evaluate(el=>el.matches(':focus')),true);
  await p.locator('#scrub').focus();await p.keyboard.press('ArrowLeft');
  assert.match(await p.locator('#scrub').getAttribute('aria-valuetext'),/20:58:00/);
  await p.keyboard.press('Home');assert.match(await p.locator('#scrub').getAttribute('aria-valuetext'),/18:00:00/);
  await p.keyboard.press('End');assert.match(await p.locator('#scrub').getAttribute('aria-valuetext'),/21:00:00/);
  await p.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true})));
  assert.equal((await metrics(p)).open,'true');
  await p.keyboard.press('Escape');await idle(p);
  assert.equal(await p.evaluate(()=>document.activeElement.classList.contains('ProseMirror')),true);
  await p.evaluate(setTask,'running');
  assert.equal(await p.locator('#wave i').first().evaluate(n=>getComputedStyle(n).animationName),'none');
  assert.equal(await p.locator('#shell').evaluate(n=>getComputedStyle(n).transitionDuration),'0s');
});
test('all WCE phases share one visual surface; stripped clock and original element survive',async t=>{
  const p=await pageFor(t);
  for(const phase of ['working','running','testing','editing','approval','error','stopped','done']){
    await p.evaluate(setTask,phase);await pause(p,50);
    assert.equal(await p.locator('#task').getAttribute('data-phase'),phase);
    assert.equal(await p.locator('#elapsed').innerText(),'07:26');
    assert.equal(await p.locator('#codex-prism-task-island').evaluate(n=>getComputedStyle(n).visibility),'hidden');
    healthy(await metrics(p));
    if(phase==='testing')await save(p,'04-运行');
    if(phase==='approval')await save(p,'05-等待确认');
  }
  await p.evaluate(setTask,null);await pause(p,70);assert.equal(await p.locator('#task').isVisible(),false);
  assert.equal(await p.locator('#peek').isVisible(),true);
  await p.evaluate(setTask,'running');
  await p.evaluate(()=>window.testIsland.dispose());
  assert.equal(await p.locator('#wce-quota-island').count(),0);
  assert.equal(await p.locator('#codex-prism-task-island').evaluate(n=>getComputedStyle(n).visibility),'visible');
  assert.deepEqual(await p.evaluate(()=>[QyinGlass.inspect().length,document.querySelectorAll('.qg-media-signal').length]),[0,0]);
});
test('single profile, unavailable and empty windows, true zero, unsupported duration and sparse reset',async t=>{
  const p=await pageFor(t,{state:scene({one:true,first:true}),light:true,still:true});
  await toggle(p);
  assert.ok(await p.locator('#accounts').isHidden());
  assert.equal(await p.locator('[data-series]').count(),0);
  await save(p,'06-首次读取');
  await update(p,scene({single:true}));
  assert.equal(await p.locator('.pair').count(),1);assert.match(await p.locator('.pair').innerText(),/周/);
  await update(p,scene({unknown:true}));assert.match(await p.locator('.pair').innerText(),/未知/);
  assert.match(await p.locator('.absolute').innerText(),/未知/);
  await update(p,scene({zero:true}));assert.equal(await p.locator('.pair b').first().innerText(),'0%');
  await update(p,scene({empty:true}));assert.equal(await p.locator('.pair b').first().innerText(),'—');
  assert.equal(await p.locator('#empty').isVisible(),true);
  await update(p,scene({disconnect:true}));
  assert.deepEqual(await p.locator('.pair b').allTextContents(),['—','—']);
  assert.match(await p.locator('#note').innerText(),/中断/);
  assert.equal(await p.locator('#reading').innerText().then(s=>s.includes('21:00')),true);
  assert.match(await p.locator('#updated').innerText(),/过期/);
  await save(p,'07-断线');
  await update(p,scene({reset:true,openGap:true}));
  assert.equal(await p.locator('[data-series="0"]').count(),4);
  assert.equal(await p.locator('[data-series="1"]').count(),3);
  await save(p,'08-重置和缺口');
  await update(p,scene({multi:true,blocked:true}));
  assert.match(await p.locator('#note').innerText(),/受限/);
  await p.locator('#groups').selectOption('1');assert.match(await p.locator('.pair').innerText(),/1h/);
  await update(p,scene({spare:true}));assert.ok(await p.locator('#accounts').isHidden());
});
test('account invalidation, refresh, clear confirmation, deadline crossing and stale heartbeat',async t=>{
  const p=await pageFor(t,{still:true});
  await toggle(p);await p.locator('#refresh').click();
  assert.equal((await update(p,null)).refresh,0);assert.equal((await update(p,main)).refresh,-1);
  await p.locator('#more').click();
  await p.locator('#clear').dispatchEvent('click');
  assert.equal(await p.locator('#cancelClear').isVisible(),false);
  await p.locator('#clear').click();assert.equal((await update(p,null)).clear,false);
  await p.locator('#cancelClear').click();await p.locator('#clear').click();await p.locator('#clear').click();
  assert.equal((await update(p,null)).clear,true);
  assert.equal((await update(p,{cleared:true})).clear,false);
  assert.match(await p.locator('#clearStatus').innerText(),/已清空/);
  await p.locator('#back').click();
  const due=scene();due.profiles[0].groups[0].windows[0].reset=at+80;
  await update(p,due);await p.evaluate(()=>{window.testClock+=1000});
  await pause(p,150);
  assert.equal(await p.locator('#cycles strong').first().innerText(),'—');
  assert.match(await p.locator('#note').innerText(),/等待平台确认/);
  await p.evaluate(()=>{window.testClock+=361000});
  await update(p,main);assert.deepEqual(await p.locator('.pair b').allTextContents(),['—','—']);
  assert.match(await p.locator('#note').innerText(),/过期/);
  await p.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{source:window,origin:location.origin,
    data:{type:'mcp-notification',method:'account/rateLimits/updated',params:{rateLimits:{primary:{usedPercent:99999}}}}})));
  assert.equal((await update(p,null)).hint,true);
  await p.evaluate(()=>window.dispatchEvent(new MessageEvent('message',{source:window,origin:location.origin,
    data:{type:'mcp-notification',method:'account/updated'}})));
  assert.equal((await update(p,null)).changed,true);
  assert.equal(await p.locator('.pair b').first().innerText(),'—');
});
test('island never covers a centered title, native buttons, menu, or composer',async t=>{
  const p=await pageFor(t,{still:true});
  await p.evaluate(()=>{
    const middle=document.createElement('button');middle.id='tab';middle.textContent='会话标签';
    middle.style.cssText='height:29px;width:136px;position:absolute;top:5px;left:calc(50% - 68px)';
    document.querySelector('header').append(middle);
  });await pause(p,120);
  healthy(await metrics(p));assert.ok((await metrics(p)).y>=39);
  await toggle(p);healthy(await metrics(p));
  await p.evaluate(()=>{const modal=document.createElement('dialog');modal.setAttribute('aria-modal','true');
    modal.innerHTML='<button id="review">测试确认</button>';document.body.append(modal);modal.showModal()});
  await pause(p,90);assert.equal(await p.locator('#peek').isVisible(),false);
  await p.locator('#review').click();await p.evaluate(()=>document.querySelector('dialog').remove());
  await pause(p,140);assert.equal(await p.locator('#peek').isVisible(),true);
});
test('press interruption, cancel, repeated mount and heartbeat expiry leave no glass nodes',async t=>{
  const p=await pageFor(t);
  await toggle(p);
  const pin=await p.locator('#pin').boundingBox();
  await p.mouse.move(pin.x+20,pin.y+12);await p.mouse.down();await p.mouse.move(pin.x-65,pin.y+15,{steps:8});
  await p.mouse.up();assert.equal((await metrics(p)).locked,'true');
  await pause(p,650);await p.locator('#pin').click();assert.equal((await metrics(p)).locked,'false');
  await p.locator('#pin').click();assert.equal((await metrics(p)).locked,'true');
  await p.keyboard.press('Escape');await pause(p,70);await p.locator('#peek').click();await ready(p);
  assert.equal((await metrics(p)).locked,'true');
  await p.evaluate(()=>window.testIsland.dispose());
  for(let i=0;i<4;i++){
    await p.evaluate('('+fixtureBody({lease:220})+')('+JSON.stringify(main)+','+at+')');
    if(i!==3)await p.evaluate(()=>window.testIsland.dispose());
  }
  await pause(p,440);
  assert.deepEqual(await p.evaluate(()=>[QyinGlass.inspect().length,document.querySelectorAll('#wce-quota-island,.qg-media-signal').length]),[0,0]);
});
for(const deviceScaleFactor of [1,1.25,1.5,2])test('window-centered at '+deviceScaleFactor*100+'% DPI, compact and expanded',async t=>{
  const p=await pageFor(t,{still:true,deviceScaleFactor});
  for(const [i,width] of [320,375,425,540,640,768,1152,1366,1920].entries()){
    const height=width<425?630:width<768?680:800;
    await p.setViewportSize({width,height});
    await p.evaluate(paintPaper,i%2===1);await p.evaluate(setTask,'approval');
    await update(p,main);await pause(p,60);
    healthy(await metrics(p));
    await toggle(p);healthy(await metrics(p));
    await p.locator('[data-account="1"]').click();healthy(await metrics(p));
    if(deviceScaleFactor===1&&width===375)await save(p,'09-窄窗');
    await p.locator('[data-account="0"]').click();
    await p.keyboard.press('Escape');await pause(p,35);
    await p.evaluate(setTask,null);await pause(p,40);
    healthy(await metrics(p));
  }
});
test('theme change, performance mode, disabled WebGL, and no titlebar movement on sidebar resize',async t=>{
  const p=await pageFor(t);
  await p.evaluate(()=>{document.documentElement.dataset.codexPrismPerfMode='performance';
    document.getElementById('aside').style.width='64px'});
  await p.evaluate(paintPaper,true);await p.evaluate(setTask,'running');
  await toggle(p);healthy(await metrics(p));await pause(p,180);
  assert.equal(await p.evaluate(()=>QyinGlass.inspect()[0].quality),'light');
  assert.equal(await p.evaluate(()=>QyinGlass.inspect()[0].renderer),'layered');
  await save(p,'10-浅色轻量');
  await p.evaluate(()=>delete document.documentElement.dataset.codexPrismPerfMode);
  await pause(p,240);
  assert.equal(await p.evaluate(()=>QyinGlass.inspect()[0].warnings.length),0);
  assert.equal(await p.evaluate(()=>QyinGlass.version),'3.0.0');
});
test('touch tap can reach the complete panel and a short window scrolls instead of capturing the editor',async t=>{
  const p=await pageFor(t,{width:375,height:470,hasTouch:true});
  await p.locator('#peek').tap();await ready(p);healthy(await metrics(p));
  const box=await p.locator('#panel').evaluate(n=>[n.clientHeight,n.scrollHeight]);
  assert.ok(box[0]<box[1]);
  await p.locator('[data-account="1"]').tap();assert.equal(await p.locator('#alias').innerText(),'副号');
  await p.locator('.ProseMirror').tap();await idle(p);
});
test('real production world refuses unrelated contexts, gets one lease, and unmounts on WCE disposal',async t=>{
  const p=await pageFor(t,{install:false});
  const compiled=compileIsland(key);
  const exec=(s,location={protocol:'app:',host:'-',pathname:'/index.html',search:''})=>
    p.evaluate(([code,l])=>Function('location','return '+code)(l),[s,location]);
  for(const loc of [
    {protocol:'https:',host:'-',pathname:'/index.html'},
    {protocol:'app:',host:'other',pathname:'/index.html'},
    {protocol:'app:',host:'-',pathname:'/index.html',search:'?initialRoute=%2Favatar-overlay'},
    {protocol:'app:',host:'-',pathname:'/overlay.html'}
  ])assert.equal(await exec(compiled,loc),'skip');
  await p.evaluate(()=>document.getElementById('codex-prism-dock-host').remove());
  assert.equal(await exec(compiled),'waiting');
  await p.evaluate(code=>{
    window.__codexPrismHostCall=()=>{};
    Function('location',code)({protocol:'app:',host:'-',pathname:'/index.html',search:''});
  },compileRuntimeBundle({language:'zh-CN',mascot:{enabled:false}}).script);
  assert.equal(await exec(compiled),'ok');
  assert.equal(await exec(compiled),'ok');
  assert.equal(await exec(compileIsland('9'.repeat(32))),'busy');
  assert.equal(await p.locator('#wce-quota-island').count(),1);
  assert.equal(await p.evaluate(()=>document.querySelector('#wce-quota-island').shadowRoot),null);
  assert.equal(await exec(exchangeScript('f'.repeat(32),null,true)),null);
  const status=await exec(exchangeScript(key,main));assert.equal(status.visible,true);
  await p.evaluate(()=>window.__codexPrismDispose());
  assert.equal(await exec(exchangeScript(key)),null);
  assert.equal(await p.locator('#wce-quota-island').count(),0);
});

test('title button follows the WCE triangle, never opens on hover and keeps the editor focused',async t=>{
  const p=await pageFor(t,{install:false,deviceScaleFactor:1.5});
  const exec=code=>p.evaluate(s=>Function('location','return '+s)({
    protocol:'app:',host:'-',pathname:'/index.html',search:''}),code);
  await p.evaluate(code=>{
    document.getElementById('codex-prism-dock-host').remove();
    window.__codexPrismHostCall=()=>{};
    Function('location',code)({protocol:'app:',host:'-',pathname:'/index.html',search:''});
  },compileRuntimeBundle({language:'zh-CN',mascot:{enabled:false}}).script);
  assert.equal(await exec(compileIsland(key,true)),'ok');
  const pulse=data=>exec(exchangeScript(key,data));
  const sample={day:{count:12345678,date:'2026-06-15'},at:Date.now()};
  const btn=p.locator('#wce-quota-island');
  assert.equal((await pulse(sample)).visible,true);
  await pause(p,120);
  const box=await btn.boundingBox(),tri=await p.locator('#codex-prism-dock-host button.trigger').boundingBox();
  assert.ok(Math.abs(tri.x-box.x-box.width-2)<.6&&Math.abs(box.y-tri.y)<.6&&Math.abs(box.height-tri.height)<.6);
  assert.equal(await btn.getAttribute('data-ready'),'1');
  const editor=p.locator('.ProseMirror');await editor.focus();await p.keyboard.insertText('编辑中');
  await btn.hover();await pause(p,460);assert.equal((await pulse()).open,false);
  const awake=exec(triggerWait(key));await btn.click();
  assert.equal(await awake,true);
  const r=await pulse();assert.ok(r.open&&r.edge&&Number.isSafeInteger(r.anchor.x)&&r.anchor.y>0);
  assert.equal(await editor.evaluate(n=>n===document.activeElement),true);
  await p.keyboard.insertText('，继续');assert.equal(await editor.textContent(),'编辑中，继续');
  await btn.click();assert.equal((await pulse()).open,false);
  await p.keyboard.press('Alt+Shift+q');assert.equal((await pulse()).open,true);
  await p.keyboard.press('Escape');assert.equal((await pulse()).open,false);
  await btn.click();assert.ok((await pulse()).open);
  await editor.click();assert.equal((await pulse()).open,false);
  await p.mouse.move(80,180);await save(p,'14-标题栏用量按钮');
  await pulse({...sample,at:Date.now()-301000});assert.equal(await btn.getAttribute('data-ready'),'0');
  await p.evaluate(()=>{const m=document.createElement('dialog');m.id='modal';document.body.append(m);m.showModal()});
  assert.equal((await pulse()).visible,false);
  await p.evaluate(()=>document.getElementById('modal').remove());
  await p.setViewportSize({width:320,height:610});await pause(p,150);
  const visible=(await pulse()).visible;
  if(visible){
    const b=await btn.boundingBox(),left=await p.locator('#name').boundingBox();
    assert.ok(b.x>=left.x+left.width);
  }
  await exec(exchangeScript(key,null,true));
  assert.equal(await btn.count(),0);assert.equal(await p.locator('#codex-prism-dock-host').count(),1);
});
test('100% in both windows, long timer, CSS zoom, overlay control area and reduced WCE mode',async t=>{
  const data=scene({first:true,one:true});
  for(const w of data.profiles[0].groups[0].windows){w.left=100;w.points[0][1]=100}
  const p=await pageFor(t,{state:data,width:320,height:655});
  await p.evaluate(setTask,'approval');
  await p.evaluate(()=>{document.querySelector('.cp-status-clock').textContent='1234:59';
    document.documentElement.dataset.codexPrismMotion='reduced'});
  await pause(p,180);
  healthy(await metrics(p));
  assert.equal(await p.locator('#wce-quota-island').evaluate(n=>n.hasAttribute('data-still')),true);
  await toggle(p);healthy(await metrics(p));
  assert.deepEqual(await p.locator('.pair b').allTextContents(),['100%','100%']);
  await p.keyboard.press('Escape');
  await p.setViewportSize({width:1170,height:820});
  for(const zoom of [1.25,1.5,.9,1]){
    await p.evaluate(v=>document.documentElement.style.zoom=String(v),zoom);
    await update(p,null);await pause(p,110);healthy(await metrics(p));
    await toggle(p);healthy(await metrics(p));await p.keyboard.press('Escape');
  }
  await p.setViewportSize({width:850,height:660});
  await p.evaluate(()=>Object.defineProperty(navigator,'windowControlsOverlay',{configurable:true,
    value:{visible:true,getTitlebarAreaRect:()=>new DOMRect(0,0,550,48)}}));
  await update(p,null);await pause(p,90);assert.ok((await metrics(p)).y>=48);
});

test('Qyin follows only sharp WCE media, releases lost sources, and keeps lite mode usable',async t=>{
  const p=await pageFor(t);
  await p.evaluate(()=>{
    const layer=document.createElement('div');layer.id='codex-prism-wallpaper-layer';layer.setAttribute('data-sharp','');
    layer.style='position:fixed;inset:0;pointer-events:none;z-index:-3;';
    const img=document.createElement('img');img.src=document.getElementById('paper').toDataURL();
    img.className='cp-wp-media';img.style='width:100%;height:100%;object-fit:cover';
    layer.append(img);document.body.append(layer);
  });
  await p.waitForFunction(()=>QyinGlass.inspect()[0]?.source==='image');
  await toggle(p);await pause(p,330);
  let optic=await p.evaluate(()=>QyinGlass.inspect()[0]);
  assert.equal(optic.state,'ready');assert.ok(['webgl','layered'].includes(optic.renderer));
  await p.evaluate(()=>document.getElementById('codex-prism-wallpaper-layer').remove());
  await p.waitForFunction(()=>QyinGlass.inspect()[0].renderer==='layered'&&QyinGlass.inspect()[0].source==='none');
  await p.evaluate(()=>{document.documentElement.dataset.codexPrismPerfMode='performance'});
  await pause(p,200);optic=await p.evaluate(()=>QyinGlass.inspect()[0]);assert.equal(optic.quality,'light');
  await p.locator('[data-account="1"]').click();assert.equal(await p.locator('#alias').innerText(),'副号');
  healthy(await metrics(p));
});

test('real WebGL-disabled browser has layered glass, keyboard access and no external fallback',async t=>{
  const local=await chromium.launch({...launch,headless:true,args:['--disable-webgl']});
  t.after(async()=>{await local.close()});
  const p=await pageFor(t,{browser:local,still:true});
  await p.evaluate(()=>{
    const layer=document.createElement('div');layer.id='codex-prism-wallpaper-layer';layer.dataset.sharp='';
    const image=new Image();image.className='cp-wp-media';image.src=document.getElementById('paper').toDataURL();
    layer.append(image);document.body.append(layer);
  });
  await p.keyboard.press('Alt+Shift+q');await ready(p);await pause(p,160);
  assert.equal(await p.evaluate(()=>QyinGlass.inspect()[0].renderer),'layered');
  healthy(await metrics(p));await p.keyboard.press('Escape');await idle(p);
});
