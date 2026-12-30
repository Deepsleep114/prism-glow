/* WCE · Quota island · GPL-3.0-only · 2026-12-30.
 * Work exclusively in the owning viewport, never the center of a chat pane. */
function placement({width,height,peek,rows,controls,ideal,floor,composerTop}) {
  const mid=width/2,maxWidth=Math.max(0,width-24);
  const title=rows.filter(r=>r.height>=20&&r.top<52&&r.bottom>0).sort((a,b)=>a.top-b.top)[0];
  let y=title?Math.min(8,Math.max(2,Math.round(title.top+(title.height-peek)/2))):6;
  const cap=Math.min(422,maxWidth);
  const reserved=Math.max(36,title?.bottom||0);
  const obstacles=[...controls,
    {left:width-151,right:width,top:0,bottom:reserved},
    {left:0,right:82,top:0,bottom:reserved}];
  // Also protect the expanded panel. Do not move the target under a hovering
  // pointer or take the sidebars into account when calculating its center.
  let room=0;
  for (let pass=0;pass<8;pass++) {
    room=maxWidth;
    let below=y;
    for(const r of obstacles) {
      if(r.bottom<=y || r.top>=y+peek+1 || r.right<=0 || r.left>=width)continue;
      const distance=Math.max(0,mid-r.right,r.left-mid)-7;
      room=Math.min(room,Math.floor(distance*2));
      if(distance*2<Math.max(Math.min(322,cap),floor))below=Math.max(below,r.bottom+5);
    }
    if(room>=Math.max(Math.min(322,cap),floor)||below<=y||y>125)break;
    y=Math.ceil(below);
  }
  const view=Math.min(cap,room);
  const end=Math.min(height,composerTop>0?composerTop-6:height);
  const vertical=Math.floor(end-y-peek-9);
  return {y,view,width:Math.min(ideal,view),height:Math.max(0,vertical),
    hide:view<Math.min(floor,264)||vertical<0||width<260};
}

function mountLayout({host,shell,$,on,paintTask,reflow,dispose,refreshSkin}) {
  const doc=document, html=doc.documentElement;
  let task,wall,media,frame=0,closed=false,dirty=true,headers=[],last='',taskKey='';
  const taskNames={working:'处理中',editing:'编辑中',running:'运行中',testing:'测试中',
    approval:'等待确认',done:'已完成',error:'任务出错',stopped:'已停止'};
  const headerSel='[data-app-shell-titlebar],[data-app-shell-application-menu-bar],[role=menubar],[data-window-controls],.titlebar';
  const headerControls='button,a[href],input,select,h1,[tabindex]:not([tabindex="-1"]),[role=button],[role=tab],[role=menuitem],[data-window-control]';
  const modalSel='dialog[open],[aria-modal="true"]:not([hidden]),[data-radix-popper-content-wrapper] [role="menu"][data-state=open],'+
    '[data-image-preview-toolbar],[data-image-preview-navigation],[data-testid="image-preview-dismiss-area"]';
  const active=n=>!n.closest('[hidden],[inert],[aria-hidden=true],[data-app-shell-active-page=false],[data-state=closed]')&&
    n.checkVisibility?.({visibilityProperty:true,opacityProperty:true})!==false;
  const taskWatch=new MutationObserver(seeTask);
  const layoutWatch=new ResizeObserver(()=>schedule());
  const headerWatch=new MutationObserver(()=>{dirty=true;schedule()});
  const skinWatch=new MutationObserver(()=>{refreshSkin();schedule()});
  const wallWatch=new MutationObserver(()=>{findMedia();refreshSkin()});
  // Only the passive WCE status and formatted clock are consumed. No transcript,
  // input value, host event payload, thread ID, or chat title is collected.
  function seeTask() {
    const phase=task?.dataset.phase;
    const label=Object.hasOwn(taskNames,phase)?taskNames[phase]:'';
    const text=label?task.querySelector('.cp-status-clock')?.textContent||'':'';
    const timer=/^\d{1,6}:\d{2}$/.test(text)?text:'';
    const preview=label&&/^(预览|Preview)\s*·/.test(task.querySelector('.cp-status-title')?.textContent||'');
    const key=[label,timer,preview].join('/');
    if(key===taskKey)return;
    const changed=taskKey.split('/')[0]!==label;
    taskKey=key;
    paintTask(label?{phase,label,timer,preview}:null);
    if(changed)schedule();
  }
  function findMedia(){
    const node=doc.getElementById('codex-prism-wallpaper-layer');
    const source=node?.querySelector(':scope > img.cp-wp-media, :scope > video.cp-wp-media');
    if(node!==wall||media!==source) {
      wallWatch.disconnect(); wall=node;media=source;
      if(wall)wallWatch.observe(wall,{childList:true,attributes:true,attributeFilter:['data-sharp']});
      if(media)wallWatch.observe(media,{attributes:true,attributeFilter:['src','style','class']});
      refreshSkin();
    }
  }
  function findTask(){
    const node=doc.getElementById('codex-prism-task-island');
    if(node!==task) {
      taskWatch.disconnect();task=node;
      if(task)taskWatch.observe(task,{childList:true,subtree:true,characterData:true,
        attributes:true,attributeFilter:['data-phase','data-still']});
      seeTask();
    }
  }
  function rescan() {
    const next=[...doc.querySelectorAll(headerSel)].filter(n=>n.getBoundingClientRect().top<120&&active(n));
    if(!dirty && headers.length===next.length&&headers.every((el,i)=>el===next[i]))return;
    dirty=false;
    headers=next;layoutWatch.disconnect();headerWatch.disconnect();
    for(const head of headers) {
      layoutWatch.observe(head);
      headerWatch.observe(head,{childList:true,subtree:true,attributes:true,
        attributeFilter:['class','style','aria-hidden','hidden','data-state']});
      for(const node of head.querySelectorAll(headerControls))layoutWatch.observe(node);
    }
    const frame=doc.querySelector('[data-app-shell-frame]');
    if(frame)layoutWatch.observe(frame);
  }
  function locate(){
    if(closed)return;
    if(!host.isConnected||!doc.getElementById('root')||['avatar','pet','extension','browser'].includes(html.dataset.codexWindowType)) {
      dispose();return;
    }
    findTask();findMedia();rescan();
    const zoom=host.currentCSSZoom||1;
    const rect=n=>{
      const r=n.getBoundingClientRect();
      return {left:r.left/zoom,right:r.right/zoom,top:r.top/zoom,bottom:r.bottom/zoom,
        width:r.width/zoom,height:r.height/zoom};
    };
    const valid=r=>r.height>0&&r.width>0&&r.bottom>0&&r.top<120;
    const rows=headers.map(rect).filter(valid),controls=[];
    for(const head of headers) {
      for(const item of head.querySelectorAll(headerControls)) {
        const bounds=rect(item);
        if(valid(bounds)&&active(item))controls.push(bounds);
      }
    }
    const dock=doc.getElementById('codex-prism-dock-host');
    if(dock) {
      const r=rect(dock);
      if(valid(r)&&r.width<=96)controls.push(r);
    }
    const overlay=navigator.windowControlsOverlay;
    const native=overlay?.visible&&overlay.getTitlebarAreaRect?.();
    if(native?.height>0&&native.width>0){
      const top=native.top/zoom,bottom=native.bottom/zoom;
      controls.push({left:0,right:native.left/zoom,top,bottom},
        {left:native.right/zoom,right:innerWidth/zoom,top,bottom});
    }
    let composerTop=0;
    for(const n of doc.querySelectorAll('[data-composer-surface-variant]')) {
      const r=rect(n);
      if(r.width>50&&r.height>8&&r.top>0&&r.left<innerWidth/zoom/2+220&&r.right>innerWidth/zoom/2-220&&
         active(n))composerTop=Math.min(composerTop||Infinity,r.top);
    }
    const busy=!$('task').hidden;
    const peek=$('peek').offsetHeight||35;
    const ideal=busy?358:311;
    const result=placement({width:innerWidth/zoom,height:innerHeight/zoom,peek,rows,controls,
      ideal,floor:busy?276:236,composerTop});
    result.hide||=doc.hidden||[...doc.querySelectorAll(modalSel)].some(n=>n.getClientRects().length&&active(n));
    const key=JSON.stringify([result,peek,busy]);
    if(last!==key){last=key;reflow(result,peek);}
  }
  function schedule() {
    if(!closed&&!frame)frame=requestAnimationFrame(()=>{frame=0;locate()});
  }
  const bodyWatch=new MutationObserver(()=>{findTask();findMedia();schedule()});
  bodyWatch.observe(doc.body,{childList:true});
  skinWatch.observe(html,{attributes:true,attributeFilter:['data-theme','data-codex-prism-theme',
    'data-codex-prism-perf-mode','data-reduced-motion','data-codex-window-type','data-codex-prism-motion',
    'data-codex-prism-enabled','data-codex-prism-wallpaper']});
  on(window,'resize',schedule);
  on(window.visualViewport,'resize',schedule);
  on(navigator.windowControlsOverlay,'geometrychange',schedule);
  on(doc,'visibilitychange',()=>{refreshSkin();locate()});
  on(doc,'focusin',schedule,true);
  return {
    schedule,locate,media:()=>media,
    dispose(){
      closed=true;cancelAnimationFrame(frame);
      for(const o of [taskWatch,layoutWatch,headerWatch,bodyWatch,skinWatch,wallWatch])o.disconnect();
    }
  };
}
