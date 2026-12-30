/* WCE · GPL-3.0-only · Isolated Electron rehearsal, no network or debugging port.
 * Invoke electron.exe test/quota/electron.cjs <dedicated QA dir>.
 * Replaces only the socket with Electron's in-process debugger on our own hidden
 * BrowserWindows. The actual WCE compiler, target filter, quota world, heartbeat,
 * account projection and teardown run unchanged. All quota observations are fake. */
const {app,BrowserWindow,protocol,session}=require('electron');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const root=process.argv.at(-1);
if(!root||!path.isAbsolute(root))throw Error('Pass a dedicated absolute QA path');
fs.mkdirSync(root,{recursive:true});
app.setPath('userData',fs.mkdtempSync(path.join(root,'window-')));
app.setPath('sessionData',app.getPath('userData'));
app.commandLine.appendSwitch('disable-background-networking');
protocol.registerSchemesAsPrivileged([{scheme:'app',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const windows=new Map(),worlds=new Map(),calls=new Set();
class LocalSocket extends EventTarget{
  static OPEN=1;
  constructor(url){
    super();
    this.id=new URL(url).pathname.split('/').at(-1);
    this.page=windows.get(this.id).webContents;
    assert.ok(this.page.debugger.isAttached());
    this.readyState=1;queueMicrotask(()=>this.dispatchEvent(new Event('open')));
  }
  async send(raw) {
    const {id,method,params}=JSON.parse(raw);
    calls.add(method);
    let msg;
    try{
      const result=await this.page.debugger.sendCommand(method,params);
      if(method==='Page.createIsolatedWorld')worlds.set(this.id,result.executionContextId);
      if(result?.exceptionDetails)console.error('quota page error',result.exceptionDetails.text,
        (result.exceptionDetails.exception?.description||'').slice(0,350));
      msg={id,result};
    }catch(e){msg={id,error:{message:e.message}}}
    this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(msg)}));
  }
  close(){this.readyState=3;this.dispatchEvent(new Event('close'))}
}
global.WebSocket=LocalSocket;
app.whenReady().then(async()=>{
  const {compileRuntimeBundle}=await import('../../src/runtime/bundle-compiler.mjs');
  const {DesktopBridge}=await import('../../src/quota/desktop.mjs');
  const {QuotaHub}=await import('../../src/quota/hub.mjs');
  const {Journal}=await import('../../src/quota/journal.mjs');
  const {normalize,MINUTE}=await import('../../src/quota/model.mjs');
  const {mockWindow,paintPaper,scene}=await import('./scene.mjs');
  const winSession=session.fromPartition('quota-isolated');
  winSession.protocol.handle('app',()=>new Response(mockWindow.replace('<div id="codex-prism-dock-host"></div>',''),
    {headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'"}}));
  winSession.webRequest.onBeforeRequest((req,cb)=>cb({cancel:!(/^(app|data|blob):/.test(req.url))}));
  winSession.setPermissionRequestHandler((_c,_p,cb)=>cb(false));
  const bundle=compileRuntimeBundle({language:'zh-CN',motionLevel:'smooth',taskIsland:true,
    wallpaper:{enabled:true,scene:'aurora',blur:0},mascot:{enabled:false}});
  const start=Date.now();
  const seed=scene().profiles;
  const hub=new QuotaHub({profiles:[{slot:0},{slot:1}],journal:new Journal(),
    read:async()=>{throw Error('fixture requested unexpected refresh')}});
  for(const e of hub.entries) {
    e.identity={id:'fixture'+e.index,stable:true,known:true};
    e.verified=true;e.lastTry=start;e.due=start+180*MINUTE;
    for(let i=0;i<91;i++){
      const sample={};
      for(const w of seed[e.index].groups[0].windows){
        const primary=w.mins===300;
        sample[primary?'primary':'secondary']={usedPercent:100-w.points[i][1],windowDurationMins:w.mins,
          resetsAt:Math.floor((start+(primary?104:1710)*MINUTE)/1000)};
      }
      e.snapshot=normalize({rateLimits:sample},start-(90-i)*2*MINUTE);
      hub.journal.record(e.index,e.identity,e.snapshot);
    }
  }
  async function inject(w){
    await w.webContents.executeJavaScript('('+paintPaper.toString()+')(false);window.__codexPrismHostCall=()=>{};true');
    await w.webContents.executeJavaScript(bundle.script+';true');
  }
  async function page(id,url,width,height,task) {
    const w=new BrowserWindow({show:false,width,height,frame:false,paintWhenInitiallyHidden:true,
      webPreferences:{session:winSession,offscreen:true,backgroundThrottling:false,contextIsolation:true,nodeIntegration:false,sandbox:true}});
    windows.set(id,w);
    await w.loadURL(url);
    await inject(w);
    if(task)await w.webContents.executeJavaScript(`(()=>{
      const c=document.querySelector('[data-composer-surface-variant]');
      const stop=document.createElement('button');stop.dataset.stopResponse='';stop.id='task-stop';stop.textContent='Stop';
      c.append(stop);const turn=document.createElement('div');
      turn.dataset.turnTranscript='';turn.dataset.turnId='synthetic-turn';turn.dataset.turnStatus='running';turn.id='test-turn';
      document.querySelector('main').prepend(turn);return true;
    })()`);
    w.webContents.debugger.attach('1.3');
    return w.webContents;
  }
  const main=await page('main','app://-/index.html',1152,760,true);
  const other=await page('other','app://-/detached-window.html',820,690,false);
  const pet=await page('pet','app://-/index.html?initialRoute=%2Favatar-overlay',620,560,false);
  const report=[];
  const bridge=new DesktopBridge({hub,report:r=>report.push(r),verify:async()=>true,
    list:async port=>[...windows].map(([id,w])=>({type:'page',id,url:w.webContents.getURL(),
      webSocketDebuggerUrl:'ws://127.0.0.1:'+port+'/devtools/page/'+id}))});
  const pulse=async()=>bridge.update({activePort:55555,activeBrowserPath:'synthetic'});
  const amount=wc=>wc.executeJavaScript("document.querySelectorAll('#wce-quota-island').length");
  const status=wc=>wc.executeJavaScript(`(()=>{
    const task=document.getElementById('codex-prism-task-island'),host=document.getElementById('wce-quota-island');
    return {hidden:document.hidden,active:!!host&&!host.hidden,merged:!!host?.hasAttribute('data-merge'),
      task:task?.dataset.phase??null,visibility:task?getComputedStyle(task).visibility:null,
      private:!!host&&!host.shadowRoot&&!window.__wceQuotaWorldV1&&!window.QyinGlass,
      wce:!!document.getElementById('codex-prism-dock-host')};
  })()`);
  await pause(380);
  await pulse();await pause(540);
  const before=await status(main);
  console.log('mounted',before,'bridge',report.at(-1));
  assert.equal(await amount(main),1);assert.equal(await amount(other),1);assert.equal(await amount(pet),0);
  assert.equal(before.private,true);assert.equal(before.active,true);assert.equal(before.wce,true);
  assert.equal(before.merged,true);assert.equal(before.visibility,'hidden');
  async function capture(wc,filename) {
    const picture=await wc.capturePage();
    assert.ok(!picture.isEmpty());
    fs.writeFileSync(path.join(root,filename+'.png'),picture.toPNG());
  }
  await capture(main,'electron-idle');
  await main.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,composed:true,code:'KeyQ',altKey:true,shiftKey:true}));true");
  await pause(670);
  const view=await pulse();assert.equal(view.open,true);
  await capture(main,'electron-open');
  const inspection=(await main.debugger.sendCommand('Runtime.evaluate',{contextId:worlds.get('main'),
    expression:'QyinGlass.inspect()',returnByValue:true})).result.value;
  console.log('inspection',inspection);
  assert.ok(inspection.some(i=>i.type==='surface'));
  await main.executeJavaScript("document.querySelector('#test-turn').dataset.turnStatus='waiting_for_approval';true");
  await pause(360);
  const approval=await status(main);
  assert.equal(approval.task,'approval');assert.ok(approval.merged);
  await main.executeJavaScript("document.querySelector('#test-turn').dataset.turnStatus='completed';document.getElementById('task-stop').remove();true");
  await pause(3000);
  const completed=await status(main);
  assert.equal(completed.merged,false);assert.equal(completed.active,true);
  await main.executeJavaScript("document.getElementById('test-turn').dataset.turnStatus='running';const stop=document.createElement('button');stop.dataset.stopResponse='';stop.textContent='Stop';document.querySelector('[data-composer-surface-variant]').append(stop);true");
  await pause(250);
  assert.ok((await status(main)).merged);
  await other.loadURL('app://-/detached-window.html?reload=yes');await inject(windows.get('other'));
  await pulse();await pulse();await pause(100);
  assert.equal(await amount(other),1);
  assert.equal(await amount(main),1);
  await bridge.close();
  const after=await status(main);
  assert.equal(await amount(main),0);assert.equal(await amount(other),0);
  assert.equal(after.visibility,'visible');assert.equal(after.wce,true);
  const {FloatingBridge}=await import('../../src/quota/floating.mjs');
  const buttonHub=new QuotaHub({profiles:[{}],journal:new Journal(),read:async()=>{
    const snapshot=normalize({rateLimits:{primary:{windowDurationMins:10080,usedPercent:33}}});
    snapshot.day={date:'2026-06-15',count:12345678};
    return {identity:{id:'demo',known:true,stable:true},snapshot};
  }});
  const placements=[],frames=[];
  const panel=new FloatingBridge({hub:buttonHub,report:()=>{},write:d=>frames.push(d)});
  let wakes=0;
  const action=new DesktopBridge({hub:buttonHub,verify:async()=>true,wake:()=>wakes++,
    popup:{panel,place:p=>placements.push(p)},
    list:async port=>[{type:'page',id:'main',url:main.getURL(),webSocketDebuggerUrl:'ws://127.0.0.1:'+port+'/devtools/page/main'}]});
  const tick=()=>action.update({activePort:55555,activeBrowserPath:'synthetic'});
  await tick();await buttonHub.entries[0].running;await tick();await pause(220);
  const rect=await main.executeJavaScript(`(()=>{
    const el=document.getElementById('wce-quota-island'),r=el.getBoundingClientRect();
    const dock=document.getElementById('codex-prism-dock-host').getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),gap:dock.left-r.right,
      valid:el.dataset.ready==='1',aligned:Math.abs(r.top-dock.top)<.6};
  })()`);
  assert.ok(rect.valid&&rect.aligned&&Math.abs(rect.gap-2)<.6,JSON.stringify(rect));
  const click=async()=>{
    for(const type of ['mouseMove','mouseDown','mouseUp'])
      main.sendInputEvent({type,x:rect.x,y:rect.y,button:'left',clickCount:1});
    await pause(170);await tick();
  };
  assert.equal(placements.length,0);
  await click();assert.ok(wakes>0&&placements.at(-1)?.y>0);
  assert.equal(frames.at(-1).profiles[0].windows[0].left,67);
  await click();assert.equal(placements.at(-1),null);
  await click();assert.ok(placements.at(-1));
  action.dismiss(true);await tick();assert.equal(action.active,null);
  await action.close();assert.equal(await amount(main),0);
  console.log('button-to-native',JSON.stringify({aligned:rect.aligned,clicked:true,wakes,closed:true}));
  assert.deepEqual([...calls].sort(),['Page.createIsolatedWorld','Page.getFrameTree','Runtime.evaluate']);
  console.log(JSON.stringify({ok:true,versions:process.versions.electron,chrome:process.versions.chrome,
    before,approval,completed,after,report,methods:[...calls]}));
  for(const w of windows.values())w.destroy();
  app.quit();
}).catch(err=>{console.error(err.stack);app.exit(1)});
setTimeout(()=>{console.error('rehearsal timeout');app.exit(2)},40000).unref();
