/* WCE · Quota island · GPL-3.0-only · 2026-12-30.
 * This module runs in the dedicated WCE quota world. It has no Node access. */
function mountIsland({markup,css,now=Date.now,mode='closed',lease=17500}) {
  const doc=document, html=doc.documentElement, glass=window.QyinGlass;
  const id='wce-quota-island';
  if(doc.getElementById(id))return null;
  const host=doc.createElement('div');
  host.id=id;host.setAttribute('lang','zh-CN');
  const root=host.attachShadow({mode});
  const style=doc.createElement('style');
  style.textContent=css;root.append(style);
  const tpl=doc.createElement('template');
  tpl.innerHTML=markup;root.append(tpl.content);
  const linked=doc.createElement('style');
  linked.textContent=`
    body:has(> #wce-quota-island[data-merge]:not([hidden])) > #codex-prism-task-island{visibility:hidden!important}
    body:has(> #wce-quota-island) > .qg-media-signal[aria-hidden=true]{position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;contain:strict;overflow:hidden;width:1px;height:1px}
    html:has(dialog[open],[aria-modal=true]:not([hidden])) #wce-quota-island{visibility:hidden!important;pointer-events:none!important}
  `;
  const $=key=>root.getElementById(key), all=query=>[...root.querySelectorAll(query)];
  const shell=$('shell'),panel=$('panel'),peek=$('peek');
  const ctl=new AbortController();
  const on=(target,type,callback,options={})=>target?.addEventListener(type,callback,
    {...(options===true?{capture:true}:options),signal:ctl.signal});
  let disposed=false,open=false,locked=false,slot=0,hours=3,task=null,more=false,confirming=false;
  let source={profiles:[{slot:0,busy:true,groups:[]}],kept:false};
  let layout,glassPanel,pinGlass,bodySize,previousFocus,skin='',lastMedia;
  let enter,leave,checkHit,watchdog,ticker,fitFrame,loadedAt=performance.now(),refreshPending=false;
  let shape={width:311,view:422,height:420,y:7},rail=35,inside=365,progress=0;
  const groupNames=['',''];
  const plot=mountPlot($,on,now);
  const ask={refresh:-1,clear:false,hint:false,changed:false};
  let group=null,profile=source.profiles[0],windows=[];
  const reduce=window.matchMedia('(prefers-reduced-motion:reduce)');
  const quiet=()=>host.hasAttribute('data-still');
  const profileLabel=i=>i?'副号':'主号';
  const pushText=(el,s)=>{if(el.textContent!==s)el.textContent=s};
  const px=n=>Math.round(n*100)/100+'px';
  function size(p=progress,alpha=Math.max(0,(p-.32)/.68)) {
    progress=p;
    const w=shape.width+(shape.view-shape.width)*p;
    const h=rail+Math.min(shape.height,inside)*p;
    shell.style.width=px(w);shell.style.height=px(h);
    shell.style.borderRadius=px(rail/2+(23-rail/2)*p);
    panel.style.opacity=String(Math.min(1,alpha));
  }
  function measure() {
    inside=$('body').offsetHeight;
    size();
  }
  function settleSize() {
    if(disposed||host.hidden)return;
    const density=shape.width<(task?327:290)?1:0;
    shell.dataset.density=String(density);
    for(let i=density;i<3&&peek.scrollWidth>peek.clientWidth+1;i++)shell.dataset.density=String(i+1);
    measure();
  }
  function scheduleFit(){
    if(disposed||fitFrame)return;
    fitFrame=requestAnimationFrame(()=>{fitFrame=0;settleSize()});
  }
  function place(info,peekHeight) {
    rail=peekHeight;shape=info;host.hidden=info.hide;
    if(info.hide){setOpen(false);return;}
    host.style.setProperty('--view',px(info.view));
    host.style.setProperty('--y',px(info.y));
    host.style.setProperty('--room',px(info.height));
    host.toggleAttribute('data-narrow',info.view<394);
    host.toggleAttribute('data-small',info.view<337);
    size();settleSize();drawPlot(true);
    glassPanel?.refresh();
  }
  function updateSkin() {
    if(disposed)return;
    const d=html.dataset;
    const light=(d.codexPrismTheme||d.theme||'dark')==='light';
    const lite=d.codexPrismPerfMode==='performance';
    const still=lite||reduce.matches||d.reducedMotion==='true'||['off','reduced'].includes(d.codexPrismMotion);
    // The only permitted source is WCE's own sharp media layer. Motion and
    // large video textures are sampled only on demand while the panel is open.
    const media=layout?.media();
    const eligible=!lite&&!doc.hidden&&media?.isConnected&&media.parentElement?.hasAttribute('data-sharp')&&
      media.matches('img.cp-wp-media,video.cp-wp-media')&&
      /^(?:blob:|data:image\/)/.test(media.currentSrc||media.getAttribute('src')||'')&&
      (media.tagName==='IMG'||(open&&!still));
    const bg=eligible?media:null;
    const key=[light,still,lite,open].join(':');
    if(key===skin && bg===lastMedia)return;
    skin=key;lastMedia=bg;
    host.toggleAttribute('data-light',light);host.toggleAttribute('data-still',still);
    host.toggleAttribute('data-lite',lite);
    const common={theme:light?'light':'dark',darkInk:light,reduceMotion:still,
      quality:lite?'light':'auto',glint:!still};
    glassPanel?.update({...common,backdrop:bg});
    pinGlass?.update({...common,backdrop:null});
    if(still&&glassPanel) {glassPanel.seekExpansion(+open);size(+open,+open)}
  }

  function paintTask(next) {
    task=next;
    const group=$('task');group.hidden=!task;
    host.toggleAttribute('data-merge',!!task);
    if(task) {
      group.dataset.phase=task.phase;
      const running=['working','editing','running','testing'].includes(task.phase);
      $('wave').hidden=!running;
      pushText($('phase'),(task.preview?'预览 · ':'')+task.label);
      $('phase').hidden=running&&!task.preview;
      pushText($('elapsed'),task.timer);
      $('elapsed').hidden=!task.timer;
      group.title='当前窗口 · '+task.label+' '+task.timer;
    }
    accessible();scheduleFit();
  }
  function accessible() {
    const parts=[profileLabel(slot),...windows.map(w=>windowLabel(w.mins,true)+'剩余'+percent(w.left))];
    if(task)parts.unshift('当前窗口'+task.label+' '+task.timer);
    if(profile.error)parts.push(explain[profile.error]||'未连接');
    const text=parts.join('，');
    peek.setAttribute('aria-label',text+'，单击固定或收起额度面板');
    peek.setAttribute('aria-keyshortcuts','Alt+Shift+Q');
  }
  function hostRequests() {
    const result={visible:!doc.hidden&&!host.hidden,open,slot,hours,working:!!task,...ask};
    ask.refresh=-1;ask.clear=ask.hint=ask.changed=false;
    return result;
  }
  function chooseView() {
    // Never silently substitute A's data for a disconnected B selection.
    if(!source.profiles[slot])slot=0;
    profile=source.profiles[slot];
    const list=profile.groups;
    group=list.find(g=>g.name===groupNames[slot])||list[0]||null;
    if(group)groupNames[slot]=group.name;
    const at=now();
    windows=(group?.windows||[]).map((w,i)=>{
      const item={...w,tone:i?'week':'short'};
      if(w.mins!==300&&w.mins!==10080) {
        if(group.windows.some(x=>x.mins===10080))item.tone='short';
        else if(group.windows.some(x=>x.mins===300))item.tone='week';
      }
      if(profile.error||!usable(w,at)){item.left=null;item.rate=null}
      return item;
    });
  }
  function numbers(){
    const n=$('numbers');
    const items=windows.length?windows:[{left:null,mins:null,points:[]}];
    const next=items.map(w=>{
      const pair=doc.createElement('span');pair.className='pair';
      pair.dataset.tone=w.left==null?'muted':tint(w);
      const name=doc.createElement('span'),val=doc.createElement('b');
      name.textContent=windows.length?windowLabel(w.mins):profile.busy?'读取中':profile.error?'未连接':'剩余';
      val.textContent=percent(w.left);
      pair.append(name,val);
      if(w.points.length>=2)plot.micro(pair,w,tint(w),now());
      return pair;
    });
    n.replaceChildren(...next);
    shell.dataset.state=profile.error?'error':group?.blocked||windows.some(w=>w.left!=null&&w.left<=10)?
      'warn':profile.busy?'busy':windows.some(w=>w.left!=null)?'ok':'error';
    pushText($('alias'),profileLabel(slot));
    accessible();
  }
  function tools(){
    const dual=source.profiles[1]?.available||slot===1;
    $('accounts').hidden=!dual;$('brand').hidden=!!dual;
    for(const b of all('[data-account]'))b.setAttribute('aria-pressed',String(+b.dataset.account===slot));
    for(const b of all('[data-hours]'))b.setAttribute('aria-pressed',String(+b.dataset.hours===hours));
    const select=$('groups'),list=profile.groups;
    const key=JSON.stringify(list.map(g=>g.name));
    if(key!==select.dataset.key) {
      select.dataset.key=key;select.replaceChildren(...list.map((g,i)=>new Option(g.name,String(i))));
    }
    select.hidden=list.length<2&&(!group||group.name==='Codex');
    if(group)select.value=String(list.indexOf(group));
    const busy=refreshPending||profile.busy;
    $('refresh').disabled=busy||now()<profile.next;
    $('refresh').dataset.spin=String(busy);
    $('refresh').title=busy?'正在刷新':now()<profile.next?'请稍候再刷新':'刷新额度';
    const when=profile.at?stamp(profile.at,day(profile.at)!==day(now())):'';
    pushText($('updated'),profile.error?(when?when+' 过期':'未连接'):busy?'读取中…':
      when?when+' 更新':'暂无读数');
    $('updated').title=profile.at?'最近更新 '+stamp(profile.at,true,true):'等待首次读取';
    const both=source.profiles.length===2;
    $('clear').textContent=confirming?'确认清空':both?'清空两个账号的历史':'清空历史记录';
    const status=source.profiles[1]?.error;
    pushText($('secondary'),status?'副号 · '+(explain[status]||'暂时无法连接'):'');
    $('secondary').hidden=!status;
    const text=source.kept&&profile.stable?'本次已开启本机历史，最多保留 7 天。下次可在启动时关闭。':
      source.kept?'已选择保留历史。当前账号的身份或工作区信息尚不完整，暂不写入磁盘。':
      '本次历史仅在内存中，退出后丢弃。';
    pushText($('where'),text+'清空会同时删除本机以前保存的额度记录。');
  }
  function syncClock(){
    const t=now();
    for(const [i,el] of all('.cycle').entries()){
      const w=windows[i];if(!w)continue;
      const abs=el.querySelector('.absolute'),rel=el.querySelector('time');
      if(w.reset && w.reset>t && w.left!==null) {
        const today=day(w.reset)===day(t);
        pushText(abs,(today?'今天 ':day(w.reset)+' ')+stamp(w.reset)+' 重置');
        pushText(rel,'剩 '+duration(w.reset-t));
        rel.title='重置时间 '+new Date(w.reset).toLocaleString('zh-CN');
      }else{
        pushText(abs,w.reset&&w.reset<=t?'等待重置确认':w.left==null?'等待新读数':'重置时间未知');
        pushText(rel,'');
      }
    }
    const [text,alert]=reason(profile,group,windows,t,source.warning);
    pushText($('note'),text);$('foot').toggleAttribute('data-alert',alert);
  }
  function cycles(){
    const cards=windows.map(w=>{
      const el=doc.createElement('div');
      el.className='cycle';el.dataset.tone=w.left==null?'muted':tint(w);
      el.innerHTML='<div class="line"><span></span><strong></strong></div><div class="track"><i></i></div>'+
        '<div class="reset"><span class="absolute"></span><time></time></div><div class="pace"></div>';
      el.querySelector('.line span').textContent=windowLabel(w.mins,true)+'剩余';
      el.querySelector('strong').textContent=percent(w.left);
      const track=el.querySelector('.track');
      if(w.left===null)track.style.visibility='hidden';
      else track.firstChild.style.width=w.left+'%';
      const pace=el.querySelector('.pace');
      if(w.rate) {
        const amt=Number(w.rate.perHour.toFixed(1));
        pace.textContent='近 '+w.rate.minutes+' 分钟 · '+amt+' 点/时';
        pace.title='平均每小时消耗 '+amt+' 个百分点';
      }else pace.textContent='消耗速度  —';
      return el;
    });
    $('cycles').replaceChildren(...cards);
    syncClock();
  }
  function drawPlot(keep=false){
    if(!open||more||host.hidden)return;
    plot.paint(windows,hours,profile.busy?'正在读取额度…':profile.error?'暂时没有可用读数':
      windows.length?'这段时间还没有采样':'平台暂无额度窗口',keep,!!profile.error||windows.every(w=>w.left==null));
  }
  function render(keep=false) {
    if(disposed)return;
    chooseView();numbers();tools();cycles();drawPlot(keep);scheduleFit();
    armClock();
  }
  function armClock() {
    clearTimeout(ticker);if(disposed||doc.hidden)return;
    const at=now(),events=windows.filter(w=>w.left!=null)
      .flatMap(w=>[w.reset||Infinity,w.at+STALE]).filter(t=>t>at);
    if(open){
      for(const w of windows)if(w.reset>at&&w.left!=null){
        const step=w.reset-at<=MINUTE?1000:MINUTE;
        events.push(at+((w.reset-at)%step||step));
      }
      events.push(at+MINUTE-at%MINUTE);
      if(profile.next>at)events.push(profile.next);
    }
    const next=Math.min(...events);
    if(!Number.isFinite(next))return;
    ticker=setTimeout(()=>{
      if(windows.some(w=>w.left!=null&&!usable(w,now())))render(true);
      else{if(open){tools();syncClock()}armClock()}
    },Math.min(2147483646,Math.max(50,next-at+15)));
  }
  function closeTimers(){clearTimeout(enter);clearTimeout(leave);cancelAnimationFrame(checkHit)}
  function cancelAsk() {
    confirming=false;$('clear').removeAttribute('data-ask');$('cancelClear').hidden=true;
    $('clearStatus').textContent='';
  }
  function privacy(show) {
    more=show;cancelAsk();
    $('privacy').hidden=!more;$('details').hidden=more;
    $('more').setAttribute('aria-expanded',String(more));
    tools();drawPlot();measure();panel.scrollTop=0;
  }
  function setOpen(next,lock=false,restore=false){
    closeTimers();
    if(disposed)return;
    if(next && (host.hidden||shape.height<60))return;
    if(next&&!open)previousFocus=doc.activeElement===host?null:doc.activeElement;
    if(!next && root.activeElement) {
      if(restore && previousFocus?.isConnected && previousFocus!==doc.body)
        previousFocus.focus({preventScroll:true});
      else if(restore)peek.focus({preventScroll:true});
      else root.activeElement.blur();
    }
    const changed=open!==next;
    open=next;locked=open&&lock;
    shell.dataset.open=String(open);
    panel.inert=!open;panel.setAttribute('aria-hidden',String(!open));
    peek.setAttribute('aria-expanded',String(open));
    $('pin').setAttribute('aria-pressed',String(locked));
    $('pin').setAttribute('aria-label',locked?'取消固定':'固定面板');
    $('pin').title=locked?'取消固定':'固定面板';
    pushText($('pinLabel'),locked?'已固定':'固定');
    if(!open){
      if(more)privacy(false);
      panel.scrollTop=0;plot.reset();
    }
    if(changed) {
      updateSkin();
      if(open){render();measure()}
      glassPanel?.expand(open);
      if(quiet()||!glassPanel)size(+open,+open);
      armClock();
    }
  }
  function leaveLater(){
    closeTimers();
    if(open&&!locked)leave=setTimeout(()=>{
      if(!locked&&!shell.matches(':hover')&&!root.activeElement?.matches(':focus-visible'))setOpen(false);
    },280);
  }
  function bind(){
    on(shell,'pointerenter',e=>{
      closeTimers();
      if(e.pointerType!=='mouse'||e.buttons||open)return;
      // During cold starts a delayed input batch may already contain a leave.
      // Do not start dwell time on a stale hit until a fresh frame is available.
      const delayed=performance.now()-e.timeStamp>90;
      const arm=()=>{
        if(!shell.matches(':hover')||open||disposed)return;
        enter=setTimeout(()=>{
          checkHit=requestAnimationFrame(()=>{
            if(!disposed&&!open&&shell.matches(':hover'))setOpen(true);
          });
        },180);
      };
      if(delayed)checkHit=requestAnimationFrame(arm);else arm();
    });
    on(shell,'pointerleave',leaveLater);
    on(peek,'click',()=>setOpen(!locked,!locked,true));
    on(peek,'pointerdown',e=>{if(e.pointerType==='mouse')e.preventDefault()});
    on($('pin'),'click',()=>setOpen(true,!locked));
    on($('more'),'click',()=>{setOpen(true,true);privacy(!more)});
    on($('back'),'click',()=>{privacy(false);$('more').focus({preventScroll:true})});
    on($('cancelClear'),'click',()=>{cancelAsk();tools()});
    on($('clear'),'click',e=>{
      if(!e.isTrusted||!locked||!more||host.hidden)return;
      if(confirming) {
        ask.clear=true;cancelAsk();tools();$('clearStatus').textContent='正在清空…';
      }else{
        confirming=true;$('clear').setAttribute('data-ask','');$('cancelClear').hidden=false;
        tools();$('clearStatus').textContent='包括之前保存在本机的所有额度记录，无法撤销。';
      }
    });
    on($('refresh'),'click',e=>{
      if(!e.isTrusted || refreshPending||!open||profile.busy||now()<profile.next)return;
      refreshPending=true;ask.refresh=slot;tools();
    });
    for(const b of all('[data-account]'))on(b,'click',()=>{
      slot=+b.dataset.account;
      refreshPending=false;render();
    });
    for(const b of all('[data-hours]'))on(b,'click',()=>{
      hours=+b.dataset.hours;render();
    });
    on($('groups'),'change',e=>{
      groupNames[slot]=profile.groups[+e.target.value]?.name||'';render();
    });
    on(doc,'pointerdown',e=>{
      if(!e.composedPath().includes(host)){closeTimers();if(open)setOpen(false);}
    },true);
    on(doc,'keydown',e=>{
      if(e.isComposing || e.keyCode===229 || e.defaultPrevented || host.hidden ||
          doc.querySelector('dialog[open],[aria-modal="true"]:not([hidden])'))return;
      if(e.altKey&&e.shiftKey&&!e.ctrlKey&&!e.metaKey&&e.code==='KeyQ'&&!e.repeat) {
        e.preventDefault();e.stopPropagation();
        if(locked)setOpen(false,false,true);
        else {setOpen(true,true);if(open)peek.focus({preventScroll:true})}
      }else if(e.key==='Escape'&&open) {
        if(locked||root.activeElement){e.preventDefault();e.stopPropagation();}
        setOpen(false,false,true);
      }
    },true);
    on(shell,'focusout',()=>queueMicrotask(()=>{
      if(!disposed&&!locked&&!root.activeElement&&!shell.matches(':hover'))leaveLater();
    }));
    on(window,'blur',()=>{closeTimers();if(!locked)setOpen(false)});
    on(window,'pagehide',dispose);
    on(doc,'visibilitychange',()=>{if(doc.hidden){closeTimers();clearTimeout(ticker)}else render()});
    on(reduce,'change',updateSkin);
    on(window,'message',event=>{
      if(event.source!==window||event.origin!==window.location.origin||event.data?.type!=='mcp-notification')return;
      const method=event.data.method;
      if(method==='account/rateLimits/updated')ask.hint=true;
      if(method==='account/updated') {
        // No account identifiers, task data or percentages are accepted from
        // the renderer. Invalidate and verify using the isolated stdio reader.
        ask.changed=true;
        source.profiles[0]={slot:0,busy:true,error:'owner',groups:[]};
        if(!slot)render();
      }
    });
  }
  function renew() {
    if(!lease)return;
    loadedAt=performance.now();
    if(!watchdog)watchdog=setTimeout(check,lease);
    function check(){
      watchdog=0;
      if(disposed)return;
      const remaining=lease-(performance.now()-loadedAt);
      if(remaining<=0)dispose();
      else watchdog=setTimeout(check,remaining+10);
    }
  }
  function dispose() {
    if(disposed)return;
    disposed=true;
    ctl.abort();closeTimers();clearTimeout(ticker);clearTimeout(watchdog);cancelAnimationFrame(fitFrame);
    layout?.dispose();bodySize?.disconnect();
    try {pinGlass?.destroy();glassPanel?.destroy()}finally{host.remove();linked.remove()}
    source=null;profile=group=task=lastMedia=null;windows=[];
  }
  try {
    doc.head.append(linked);doc.body.append(host);
    glassPanel=glass.surface(shell,{material:.86,reflection:'soft',shine:.77,opacity:1.18,
      smoothing:.64,frost:1.18,contentMotion:'fixed',interactive:false,onExpansion:size});
    pinGlass=glass.button($('pin'),{appearance:'interaction',keepHostPaint:true,contentMotion:'subtle',
      reflection:'soft',shine:.68,backdrop:null});
    layout=mountLayout({host,shell,$,on,paintTask,reflow:place,dispose,refreshSkin:updateSkin});
    bodySize=new ResizeObserver(()=>{if(!disposed&&open){measure();drawPlot(true)}});
    bodySize.observe($('body'));bodySize.observe($('plot'));
    bind();layout.locate();updateSkin();render();renew();
  }catch(e){dispose();throw e}
  return {
    exchange(data) {
      if(disposed)return null;
      renew();
      if(!linked.isConnected)doc.head.append(linked);
      layout.locate();
      if(disposed)return null;
      if(data?.profiles&&!ask.changed){
        refreshPending=false;source=data;
        render(true);
      }
      if(data?.cleared!=null&&more)$('clearStatus').textContent=data.cleared?'已清空历史记录':'文件清除失败，请重试';
      if(data?.focus){setOpen(true,true);if(open)peek.focus({preventScroll:true})}
      return hostRequests();
    },
    dispose
  };
}
