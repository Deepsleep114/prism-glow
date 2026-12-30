/* WCE · GPL-3.0-only · Only WCE geometry and the most recent token bucket.
 * Keep all event state in the private world, with no hook in the app world. */
function mountQuotaTrigger({lease=17500,mode='closed'}={}){
  const doc=document,id='wce-quota-island';
  if(doc.getElementById(id))return null;
  const host=doc.createElement('div');
  host.id=id;host.lang='zh-CN';host.dataset.quotaButton='1';
  const root=host.attachShadow({mode});
  const style=doc.createElement('style'),btn=doc.createElement('button');
  style.textContent=`
    :host{all:initial;position:fixed!important;z-index:2147483639;display:block;
      user-select:none;pointer-events:auto;-webkit-app-region:no-drag;app-region:no-drag;
      color:#f3f6ff;font:12px/1 "Segoe UI Variable","Segoe UI","Microsoft YaHei UI",sans-serif}
    :host([data-day]){color:#142139}
    :host([hidden]){display:none!important}
    button{box-sizing:border-box;display:flex;align-items:center;justify-content:center;
      font:inherit;font-variant-numeric:tabular-nums;gap:4px;width:100%;height:100%;padding:0 5px;
      background:transparent;border:0;outline-offset:-2px;border-radius:6px;color:inherit;
      white-space:nowrap;cursor:pointer;-webkit-app-region:no-drag;app-region:no-drag}
    button:is(:hover,[aria-expanded=true]){background:color-mix(in srgb,currentColor 12%,transparent)}
    button:focus-visible{outline:1px solid currentColor}
    b{font-size:13px;font-weight:650;letter-spacing:.08px}
    span{font-size:11.5px;opacity:.85}
    :host([data-small]) span{display:none}
    :host([data-small]) b{font-size:12px}
  `;
  const amount=doc.createElement('b'),unit=doc.createElement('span');
  unit.textContent='Tokens';btn.type='button';
  btn.setAttribute('aria-haspopup','dialog');btn.setAttribute('aria-expanded','false');
  btn.setAttribute('aria-keyshortcuts','Alt+Shift+Q');
  btn.append(amount,unit);root.append(style,btn);doc.body.append(host);
  const ctl=new AbortController();
  function on(el,name,fn,capture=false){el.addEventListener(name,fn,{capture,signal:ctl.signal})}
  let open=false,dead=false,dirty=false,changed=false,waiter,timeout,lastPulse=performance.now();
  let dock,observer,scheduled=0,offsetX=0,offsetY=0;
  let tokenDay=null,at=0,expires=0,delayed=false,local=false,partial=false;
  const resize=new ResizeObserver(schedule);
  function compact(n){
    for(const [k,suffix] of [[1e15,'Q'],[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']])
      if(n>=k)return String(Math.round(n/k*10)/10)+suffix;
    return String(n);
  }
  function render(){
    const valid=tokenDay&&Number.isSafeInteger(tokenDay.count)&&tokenDay.count>=0&&
      /^\d{4}-\d\d-\d\d$/.test(tokenDay.date)&&Date.now()<expires;
    const text=valid?compact(tokenDay.count):'—';
    const owner=local?'本机 · 主号目录':'官方 · 主号';
    const title=owner+' · '+(valid?tokenDay.date+' 已用 '+tokenDay.count.toLocaleString('en-US')+' Tokens':
      at?'暂无有效的每日 Token 统计':'正在读取每日 Token 用量');
    if(amount.textContent!==text)amount.textContent=text;
    btn.title=title+(partial?'\n部分本机记录未统计':delayed?'\n日统计更新延迟':'')+'\n查看 Codex 额度   ·   Alt + Shift + Q';
    btn.setAttribute('aria-label',title+'，查看额度');
    host.dataset.ready=valid?'1':'0';
  }
  function signal(){
    dirty=true;
    if(waiter){const done=waiter;waiter=null;clearTimeout(timeout);done(true)}
  }
  function state(next){
    if(open===next)return;
    open=next;btn.setAttribute('aria-expanded',String(open));signal();
  }
  function toggle(e){
    if(!e.isTrusted||host.hidden||dead)return;
    const mouse=e.type==='click'&&e.detail>0;
    offsetX=mouse?e.screenX-e.clientX-screenX:(outerWidth-innerWidth)/2;
    offsetY=mouse?e.screenY-e.clientY-screenY:(outerHeight-innerHeight)/2;
    state(!open);
  }
  function locate(){
    if(dead)return;
    const next=doc.getElementById('codex-prism-dock-host');
    if(!host.isConnected||!next){dispose();return}
    if(dock!==next){
      observer?.disconnect();resize.disconnect();dock=next;
      observer=new MutationObserver(schedule);
      observer.observe(dock,{attributes:true,attributeFilter:['style','hidden','data-dock-open']});
      resize.observe(dock);
    }
    const anchor=dock.shadowRoot?.querySelector('button.trigger')||dock;
    const r=anchor.getBoundingClientRect(),scale=host.currentCSSZoom||1;
    const modal=doc.querySelector('dialog[open],[aria-modal="true"]:not([hidden]),[data-image-preview-toolbar],[data-testid="image-preview-dismiss-area"]');
    const dark=(doc.documentElement.dataset.codexPrismTheme||doc.documentElement.dataset.theme)!=='light';
    host.toggleAttribute('data-day',!dark);
    let room=r.left-6*scale;
    for(const node of doc.querySelectorAll(
      '[data-app-shell-titlebar] :is(button,a,input,select,[role=button],[role=tab]),'+
      '[data-app-shell-application-menu-bar] :is(button,a,[role=menuitem]),[data-window-control]')){
      const b=node.getBoundingClientRect();
      if(b.width>0&&b.height>0&&b.top<r.bottom-1&&b.bottom>r.top+1&&b.left<r.left&&
        !node.closest('[hidden],[aria-hidden=true],[data-app-shell-active-page=false]')&&
        node.checkVisibility?.({opacityProperty:true,visibilityProperty:true})!==false)
        room=Math.min(room,r.left-b.right-6*scale);
    }
    const w=room>=104*scale?102:64;
    host.toggleAttribute('data-small',w<90);
    host.hidden=doc.hidden||!!modal||room<64*scale||r.height<15||r.width<=0||r.left>innerWidth||
      anchor.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false;
    if(host.hidden){state(false);return}
    const pos={left:(r.left/scale-w-2)+'px',width:w+'px',top:r.top/scale+'px',height:r.height/scale+'px'};
    for(const [k,v] of Object.entries(pos))if(host.style[k]!==v)host.style[k]=v;
  }
  function schedule(){
    if(!scheduled&&!dead)scheduled=requestAnimationFrame(()=>{scheduled=0;locate()});
  }
  function dispose(){
    if(dead)return;
    dead=true;ctl.abort();resize.disconnect();observer?.disconnect();
    cancelAnimationFrame(scheduled);clearInterval(timer);clearTimeout(timeout);
    signal();host.remove();tokenDay=null;
  }
  on(btn,'pointerdown',e=>{if(e.pointerType==='mouse')e.preventDefault()});
  on(btn,'click',toggle);
  on(doc,'pointerdown',e=>{if(open&&e.isTrusted&&!e.composedPath().includes(host))state(false)},true);
  on(doc,'keydown',e=>{
    if(e.isComposing||!e.isTrusted||e.defaultPrevented||e.repeat||host.hidden)return;
    if(e.altKey&&e.shiftKey&&!e.ctrlKey&&!e.metaKey&&e.code==='KeyQ'){
      e.preventDefault();e.stopPropagation();toggle(e);
    }else if(open&&e.key==='Escape'){
      e.preventDefault();e.stopPropagation();state(false);
    }
  },true);
  on(window,'message',e=>{
    if(e.source!==window||e.origin!==location.origin||e.data?.type!=='mcp-notification')return;
    if(e.data.method==='account/updated'){
      changed=true;tokenDay=null;at=0;render();state(false);signal();
    }
  });
  on(window,'resize',schedule);on(doc,'visibilitychange',locate);on(window,'pagehide',dispose);
  const timer=setInterval(()=>{
    if(performance.now()-lastPulse>lease){dispose();return}
    if(tokenDay&&Date.now()>=expires){tokenDay=null;render()}
  },1000);
  render();locate();
  return {
    dispose,
    wait(){
      if(dead||dirty)return true;
      if(waiter)waiter(false);
      clearTimeout(timeout);
      return new Promise(resolve=>{
        waiter=resolve;timeout=setTimeout(()=>{waiter=null;resolve(false)},5000);
      });
    },
    exchange(data){
      if(dead)return null;
      lastPulse=performance.now();locate();if(dead)return null;
      if(data?.dismiss)state(false);
      if(data&&Object.hasOwn(data,'day')&&!changed){
        tokenDay=data.day;at=data.at;delayed=!!data.delayed;local=!!data.local;
        partial=!!data.partial;expires=at+(local?600000:300000);render();
      }
      const b=host.getBoundingClientRect(),dpr=devicePixelRatio||1;
      const result={visible:!host.hidden,open,changed,edge:dirty,working:!!doc.getElementById('codex-prism-task-island')};
      if(open)result.anchor={x:Math.round((screenX+offsetX+b.right)*dpr),
        y:Math.round((screenY+offsetY+b.bottom+7)*dpr)};
      dirty=changed=false;
      return result;
    }
  };
}
