/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2027-01-01. */
/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/* Prism Glow · GPL-3.0-only · Modified 2026-12-28. */
/* Codex Prism · GPL-3.0-only · Modified 2026-12-26 by jayjay9191. */
/* Codex Prism · GPL-3.0-only · Modified 2026-12-21 by XiGuaOhh for Wallpaper Engine support. */
/* Codex Prism Dock · GPL-3.0-only · 2026-12-14 · Modified 2026-12-18
 * Port of the RMvdesi/obsidian-prism drawer, adapted to Codex window controls. */
function mountPrismDock() {
  const host = el('div');
  host.id = 'codex-prism-dock-host';
  const shadow = host.attachShadow({mode:'open'});
  let open = false, activeTab = 'appearance', previous, titlebar;
  let importing = '', pendingFile = '', pendingRequest = 0, importTimer, updateTimer, iconTimer;
  let toastTimer, busyTimer, confirmNode, dragging, lastRender, positionId;
  const views = {appearance:appearanceView,wallpaper:wallpaperView,motion:motionView,mascot:mascotView,usage:()=>usage.view(),system:systemView};
  const opener = button('trigger','Wallpaper Codex Engine',()=>setOpen(!open),mark());
  opener.title='Wallpaper Codex Engine   ·   Alt + Shift + P';
  opener.setAttribute('aria-keyshortcuts','Alt+Shift+P');
  opener.setAttribute('aria-controls','prism-panel');
  const head = el('header','dock-head');
  const rail = el('nav','dock-rail');
  const main = el('main','dock-main');
  const handle = el('div','dock-resize-handle');
  const minWidth=380, maxWidth=560, workspaceMin=680, defaultWidth=424;
  for (const [key,value] of Object.entries({role:'separator','aria-orientation':'vertical','aria-valuemin':minWidth,'aria-valuemax':maxWidth})) setAttr(handle,key,value);
  const notice = el('div','notice');
  notice.setAttribute('role','status');
  notice.hidden = true;
  const panel = el('section','prism-dock',handle,head,rail,main,notice);
  panel.id='prism-panel';
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-label','Wallpaper Codex Engine');
  panel.tabIndex=-1;
  panel.inert = true;
  host.dataset.dockOpen='0';
  const upload = el('input');
  upload.type='file'; upload.hidden=true;
  upload.accept='image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm';
  shadow.append(el('style','',DOCK_CSS),opener,panel,upload);
  doc.body.append(host);
  const ui = {
    filter:'all',get busy(){return Boolean(importing || pendingFile);},toast,hide,show,ask,refresh:()=>render(true),
    update:{phase:'idle',current:UI_VERSION,bytes:0},repairIcon,
    resetWidth(){ if (config.dockWidth!==defaultWidth) patchConfig({dockWidth:defaultWidth}); },
    pick:()=>upload.click(),
    cancelLoading() {
      clearTimeout(busyTimer);
      pendingFile='';
      pendingRequest=0;
    },
    loading(key) {
      pendingFile=key;
      pendingRequest=receipts ? lastWrite+1 : 0;
      clearTimeout(busyTimer);
      busyTimer=setTimeout(()=>mediaError('failed'),35000);
      render();
    },
  };
  // A dialog blocks new reads, but replies can refresh the inert page
  // underneath it without rebuilding the dialog or moving its focus.
  const usage=glowUsage(ui,()=>open && activeTab==='usage',()=>!!confirmNode);
  win.__codexPrismGlowUsage=usage.complete;
  const observer = new ResizeObserver(schedulePosition);
  const watchedBars=new Set();
  const visibility=new MutationObserver(schedulePosition);
  const visibilityAttrs=['hidden','aria-hidden','inert','class','style','data-app-shell-active-page'];
  function watchBars(bars) {
    // A hidden bar may return without a route event. Keep its size observer
    // alive and watch visibility on its ancestor path, not the chat subtree.
    for (const bar of watchedBars) if (!bars.includes(bar)) {
      observer.unobserve(bar);
      watchedBars.delete(bar);
    }
    visibility.disconnect();
    const parents=new Set();
    for (const bar of bars) {
      if (!watchedBars.has(bar)) { watchedBars.add(bar);observer.observe(bar); }
      for(let n=bar;n && n!==doc.body && !parents.has(n);n=n.parentElement){
        parents.add(n);
        visibility.observe(n,{attributes:true,attributeFilter:visibilityAttrs});
        if(n.hasAttribute('data-app-shell-workspace-row'))break;
      }
    }
  }
  listen(doc,'transitionend',event=>{
    if (event.propertyName==='opacity' && [...watchedBars].some(bar=>event.target.contains(bar))) schedulePosition();
  },{capture:true,passive:true});
  function syncPosition() {
    positionId=0;
    if (disposed) return;
    const wco=navigator.windowControlsOverlay;
    const cap=wco?.visible ? wco.getTitlebarAreaRect() : null;
    // Codex keeps inactive pages before the live header in the workspace.
    const bars=[...doc.querySelectorAll(titlebarSel)];
    watchBars(bars);
    const bar=bars.find(node=>{
      if (inactiveSurface(node) || !node.checkVisibility({visibilityProperty:true,opacityProperty:true})) return false;
      const r=node.getBoundingClientRect();
      return r.width>0 && r.height>0 && r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth;
    });
    if (bar!==titlebar) {
      titlebar?.removeAttribute('data-codex-prism-titlebar-anchor');
      titlebar?.removeAttribute('data-cp-fixed-title');
      titlebar=bar;
    }
    const r=bar?.getBoundingClientRect();
    const safe=r && r.top>=0 && r.top<16 && r.height>0 && r.height<=80;
    const overlay=cap?.width>0 && cap.height>0;
    if (bar) setAttr(bar,'data-codex-prism-titlebar-anchor',!overlay && safe ? '' : null);
    const right=overlay ? innerWidth-cap.right :
      parseFloat(getComputedStyle(bar || de).getPropertyValue('--spacing-token-safe-header-right')) || 138;
    const top=overlay ? cap.top : safe ? r.top : 0;
    const height=Math.min(48,Math.max(24,overlay ? cap.height : safe ? r.height : 36));
    host.style.right=Math.max(0,Math.round(right))+'px';
    host.style.top=Math.round(top)+'px';
    host.style.height=Math.round(height)+'px';
    host.style.setProperty('--dock-titlebar-inset',Math.round(top+height)+'px');
    syncDockSpace();
  }
  function schedulePosition() {
    if (!positionId && !disposed) positionId=requestAnimationFrame(syncPosition);
  }
  // config.dockWidth is the preference. The grab owns only its preview.
  // Read the panel's CSS cap, never the titlebar button's right inset or a
  // previous frame's docked attribute. Avoid measuring an animated width.
  function geometry() {
    const viewport=Number.isFinite(innerWidth) && innerWidth>0 ? innerWidth : 0;
    const preferred=Number.isFinite(config.dockWidth)
      ? Math.max(minWidth,Math.min(maxWidth,Math.round(config.dockWidth))) : defaultWidth;
    const compact=viewport<=420;
    // A percentage offset can leave max-width serialized as a calc().
    // Resolve right on the fixed panel and feed that length into its CSS.
    const style=getComputedStyle(panel);
    const right=parseFloat(style.right);
    const inset=Number.isFinite(right) ? Math.max(0,right) : 0;
    if (panel.style.getPropertyValue('--dock-resolved-right')!==inset+'px')
      panel.style.setProperty('--dock-resolved-right',inset+'px');
    const cap=parseFloat(style.maxWidth);
    const available=Number.isFinite(cap) ? Math.max(0,Math.min(cap,viewport,maxWidth)) : 0;
    const budget=Math.max(0,viewport-inset-workspaceMin);
    const split=!!(open && config.keepOpen && budget>=minWidth && available>=minWidth &&
      doc.querySelector('#root [data-app-shell-workspace-row]'));
    const max=compact ? viewport : split ? Math.min(available,budget) : available;
    const adjustable=open && !compact && Math.floor(max)>minWidth;
    const width=compact ? viewport : Math.min(max,preferred);
    return {viewport,inset,preferred,split,max,width,adjustable};
  }
  function clearDrag() {
    if (!dragging) return;
    const {id}=dragging;
    dragging=null;
    panel.classList.remove('is-resizing');
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
  }
  // A changed viewport or layout invalidates the original grab coordinates.
  // An incoming preference, by contrast, must survive a cancelled gesture.
  function currentLayout() {
    const layout=geometry();
    if (dragging && (!layout.adjustable || layout.viewport!==dragging.viewport ||
        layout.inset!==dragging.inset || layout.max!==dragging.max || layout.split!==dragging.split)) clearDrag();
    return layout;
  }
  function syncDockSpace(layout=currentLayout()) {
    const {preferred,split,max,width,adjustable}=layout;
    const shown=dragging?.preview ?? width;
    const space=split ? shown+layout.inset : 0;
    setAttr(de,'data-codex-prism-docked',split ? '1' : null);
    setAttr(handle,'aria-disabled',!adjustable);
    setAttr(handle,'tabindex',adjustable?0:-1);
    setAttr(handle,'aria-valuemin',adjustable?minWidth:shown);
    setAttr(handle,'aria-valuemax',adjustable?max:shown);
    setAttr(handle,'aria-valuenow',shown);
    styleVar('dock-space',space+'px');
    host.style.setProperty('--ag-dock-user-width',preferred+'px');
    if (split || dragging?.preview!=null) host.style.setProperty('--dock-width',shown+'px');
    else host.style.removeProperty('--dock-width');
    if (titlebar) setAttr(titlebar,'data-cp-fixed-title',split && titlebar.getBoundingClientRect().top>=20?'1':null);
  }
  // A clipped edge may be fractional. Only an intentional change becomes
  // an integral preference. Pushing against a limit is a no-op.
  function adjustedWidth(layout,initial,requested) {
    if (!layout.adjustable || !Number.isFinite(requested)) return null;
    const shown=Math.max(minWidth,Math.min(layout.max,requested));
    if (shown===initial) return null;
    const next=Math.min(Math.floor(layout.max),Math.round(shown));
    return next===initial ? null : next;
  }
  function commitWidth(layout,next) {
    if (layout.adjustable && Number.isInteger(next) && next>=minWidth && next<=maxWidth &&
        Math.min(next,layout.max)!==layout.width) patchConfig({dockWidth:next});
    else syncDockSpace(layout);
  }
  function requestEngineGallery() {
    if(dock?.engineSupport && activeTab==='wallpaper' && location.pathname==='/index.html' && !win.__codexPrismEnginePanel)
      sendHost({type:'engineGallery'});
  }
  function setOpen(next,restore=true) {
    if (open===next) return;
    open=next;
    if (!next) {
      usage.forget();
      if (activeTab==='usage') main.replaceChildren();
    }
    setAttr(host,'data-dock-open',+open);
    setAttr(opener,'aria-expanded',open);
    setAttr(de,'data-codex-prism-open',open ? 1 : null);
    panel.inert=!open;
    syncDockSpace();
    mascot.avoidDock();
    if (open) {
      schedulePosition();
      previous=doc.activeElement===host ? null : doc.activeElement;
      render(true);
      requestEngineGallery();
      panel.focus({preventScroll:true});
    } else {
      dismiss();
      notice.hidden=true;
      if (restore) (previous?.isConnected ? previous : opener).focus({preventScroll:true});
      previous=null;
    }
  }
  function updateState(state,restore=false) {
    clearTimeout(updateTimer);
    clearTimeout(iconTimer);
    ui.update=state;
    if(state.iconRepair==='busy') {
      iconTimer=setTimeout(()=>iconState('failed'),25000);
    }
    if (['checking','fetching','applying'].includes(state.phase)) {
      updateTimer=setTimeout(()=>updateState({...state,phase:'offline'}),state.phase==='checking'?15000:90000);
    }
    if (restore && !open && !doc.hidden) { activeTab='system';setOpen(true); }
    else if (activeTab==='system') render(true);
  }
  function systemClick(event) {
    return event instanceof MouseEvent && event.isTrusted && panel.contains(event.currentTarget) &&
      open && activeTab==='system' && !disposed;
  }
  function iconState(iconRepair) {
    clearTimeout(iconTimer);
    ui.update={...ui.update,iconRepair};
    if(activeTab==='system')render(true);
  }
  function repairIcon(event) {
    if(!systemClick(event) || !ui.update.iconRepair || ui.update.iconRepair==='busy')return;
    iconState('busy');
    iconTimer=setTimeout(()=>iconState('failed'),25000);
    if(!sendHost({type:'repairShortcutIcon',access:updateAccess}))iconState('failed');
  }
  function toast(message,actionLabel,run) {
    clearTimeout(toastTimer);
    notice.hidden=false;
    notice.replaceChildren(el('span','',message));
    if (actionLabel) notice.append(button('text-button',actionLabel,()=>{notice.hidden=true;run();}));
    toastTimer=setTimeout(()=>{notice.hidden=true;},actionLabel?5300:2750);
  }
  function dismiss() {
    confirmNode?.remove();
    confirmNode=null;
    main.inert=rail.inert=head.inert=false;
  }
  function ask(message,yes,run) {
    dismiss();
    const cancel = button('chip',text('取消','Cancel'),()=>{dismiss();panel.focus();});
    const okay = button('chip primary',yes,event=>{
      if(!(event instanceof MouseEvent) || !event.isTrusted || event.currentTarget!==okay) return;
      run(event);dismiss();
    });
    confirmNode=el('div','question',el('div','dock-group',el('strong','',message),el('div','wrap',cancel,okay)));
    confirmNode.setAttribute('role','alertdialog');
    confirmNode.setAttribute('aria-label',message);
    main.inert=rail.inert=head.inert=true;
    panel.append(confirmNode);
    cancel.focus();
  }
  function hide(id,hidden) {
    if (id==='system') return;
    const list=new Set(config.hiddenTabs);
    if (hidden) list.add(id); else list.delete(id);
    if (list.has(activeTab)) activeTab='system';
    patchConfig({hiddenTabs:[...list]});
    if (hidden) toast(tabInfo().find(t=>t[0]===id)[1]+text('页签已隐藏',' tab hidden'),text('撤销','Undo'),()=>{hide(id,false);show(id);});
  }
  function show(id) {
    if (!views[id] || config.hiddenTabs.includes(id) || confirmNode) return;
    const changed=activeTab!==id;
    activeTab=id;
    main.scrollTop=0;
    render(true);
    requestEngineGallery();
    rail.querySelector('.is-active')?.focus({preventScroll:true});
    if (changed && moving()) main.animate([{opacity:.3,translate:'0 5px'},{opacity:1,translate:'0 0'}],
      {duration:200,easing:'cubic-bezier(.2,.8,.25,1)'});
  }
  // Removing a focused text field fires change before blur in Chromium.
  // Keep both the field and its card connected, including during IME input.
  function replaceAround(kept,nodes,replacement) {
    const index=nodes.indexOf(replacement);
    while (kept.previousSibling) kept.previousSibling.remove();
    while (kept.nextSibling) kept.nextSibling.remove();
    kept.before(...nodes.slice(0,index));
    kept.after(...nodes.slice(index+1));
  }
  function renderContent(content) {
    const editor=shadow.activeElement;
    if (editor?.matches('input.font-input') && main.contains(editor)) {
      const card=content.find(node=>node.querySelector('.font-input')?.dataset.focus===editor.dataset.focus);
      if (card) {
        const next=card.querySelector('.font-input');
        editor.placeholder=next.placeholder;
        setAttr(editor,'aria-label',next.getAttribute('aria-label'));
        replaceAround(editor,[...card.childNodes],next);
        replaceAround(editor.parentNode,content,card);
        return;
      }
      // The host removed this tab. Detaching it is not a user commit.
      editor.onchange=null;
    }
    main.replaceChildren(...content);
  }
  function render(force=false) {
    if (!open || disposed) return;
    if (config.hiddenTabs.includes(activeTab)) activeTab='system';
    // Width changes need layout only, except for the value on System.
    const viewConfig={...config};
    if (activeTab!=='system') delete viewConfig.dockWidth;
    if (activeTab==='motion') {
      delete viewConfig.uiFont;
      delete viewConfig.codeFont;
    }
    const current=JSON.stringify([activeTab,viewConfig,heat.prefs,mode(),de.lang,motion(),ui.busy,ui.filter]);
    if (!force && current===lastRender) {
      if (activeTab==='motion') main.querySelectorAll('.font-input').forEach(updateFontCard);
      return;
    }
    lastRender=current;
    const focus=shadow.activeElement?.dataset.focus;
    const scroll=main.scrollTop;
    const tabs=tabInfo();
    panel.dataset.activeTab=activeTab;
    const keep=text('固定面板','Pin dock');
    const pin=pressed(action('pin',keep,()=>patchConfig({keepOpen:!config.keepOpen})),config.keepOpen);
    const on=text('启用 Wallpaper Codex Engine','Enable Wallpaper Codex Engine');
    const close=action('close',text('关闭','Close'),()=>setOpen(false));
    const name=tabs.find(t=>t[0]===activeTab)[1];
    head.replaceChildren(el('div','dock-head-top',el('h2','dock-title',mark(),'Wallpaper Codex Engine',el('small','',name)),
      el('div','dock-head-actions',pin,prismSwitch(on),close)));
    const top=el('div','rail-top-group'), bottom=el('div','rail-bottom-group');
    const visible=tabs.filter(t=>!config.hiddenTabs.includes(t[0]));
    for (const [idx,[id,label]] of tabs.entries()) {
      if (config.hiddenTabs.includes(id)) continue;
      const b=button('rail-btn'+(id===activeTab?' is-active':''),label,()=>show(id),icon(id,19),el('span','',label));
      b.title=label+'   ·   '+(idx+1)+(id==='system'?'':text('   ·   右键隐藏','   ·   Right-click to hide'));
      b.dataset.tab=id; b.dataset.focus='tab/'+id;
      setAttr(b,'aria-current',id===activeTab?'page':null);
      if (id!=='system') b.oncontextmenu=e=>{e.preventDefault();hide(id,true);};
      b.onkeydown=e=>{
        if (e.key==='ArrowUp'||e.key==='ArrowDown') {
          e.preventDefault();
          const i=visible.findIndex(t=>t[0]===id);
          show(visible[(i+visible.length+(e.key==='ArrowDown'?1:-1))%visible.length][0]);
        }
      };
      (id==='system'?bottom:top).append(b);
    }
    rail.replaceChildren(top,bottom);
    const content=views[activeTab](ui);
    if (!config.enabled && activeTab!=='system') content.unshift(button('upload',text('已暂停 · 点击恢复','Paused · Enable effects'),()=>patchConfig({enabled:true})));
    const engine=scroll>0 && activeTab==='wallpaper' && main.querySelector('#prism-wallpaper-engine');
    renderContent(content);
    main.scrollTop=scroll;
    // Wallpaper Engine puts its card back in a mutation observer. The shorter
    // gallery can clamp the scroll position until that card is back.
    if (engine && main.scrollTop<scroll) queueMicrotask(()=>{
      if (engine.isConnected) main.scrollTop=scroll;
    });
    if (focus && shadow.activeElement?.dataset.focus!==focus) {
      const target=[...shadow.querySelectorAll('[data-focus]')].find(x=>x.dataset.focus===focus);
      (target || panel).focus({preventScroll:true});
    }
  }
  function apply() {
    host.dataset.theme=mode();
    host.dataset.lightPaper=config.lightPreset;
    host.dataset.darkTone=config.darkPalette;
    host.dataset.accent=config.accent;
    setAttr(host,'data-tinted',colors.colors?'1':null);
    setAttr(host,'data-glass',config.liquidGlass && config.glassStrength>0?'1':null);
    host.dataset.motion=motion();
    handle.setAttribute('aria-label',text('面板宽度','Resize dock'));
    rail.setAttribute('aria-label',text('设置分类','Settings tabs'));
    setAttr(opener,'aria-expanded',open);
    syncDockSpace();
    if (!titlebar?.isConnected) schedulePosition();
    render();
  }
  function mediaError(reason,id) {
    if (id) {
      if (id!==importing) return;
      clearTimeout(importTimer);
      importing='';
    } else ui.cancelLoading();
    render();
    toast(reason==='full' ? text('图库已满，请先移除一项','Gallery full. Remove an item first.') :
      reason==='settings' ? text('设置保存失败，已恢复上次保存的值','Could not save settings. Restored saved values.') :
      reason==='unavailable' ? text('壁纸文件已丢失或无法读取，请重新导入','Wallpaper unavailable. Import it again.') :
      reason==='spectrum' ? text('极光流光视频缺失或损坏，请更新插件。','Prism Spectrum is missing or corrupt. Update Codex Prism.') :
      reason==='offline' ? text('未连接到 Prism 后台，设置仅在当前窗口生效','Prism offline. Changes are temporary.') :
      text('载入失败，请检查媒体格式和大小','Cannot load media. Check format and size.'));
  }
  upload.onchange=async()=>{
    const file=upload.files?.[0];
    upload.value='';
    if (!file || ui.busy) return;
    const id=importing='wp-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
    importTimer=setTimeout(()=>mediaError('failed',id),35000);
    render();
    toast(text('正在导入…','Importing…'));
    try {
      await paper.uploadMediaFile(file,sendHost,id,()=>!disposed && importing===id);
    } catch (error) {mediaError(error.message,id);}
  };
  handle.onpointerdown=e=>{
    if (e.button!==0 || dragging || !Number.isFinite(e.clientX)) return;
    const layout=currentLayout();
    syncDockSpace(layout);
    if (!layout.adjustable) return;
    try { handle.setPointerCapture(e.pointerId); } catch { return; }
    const {viewport,inset,split,max,width}=layout;
    dragging={id:e.pointerId,x:e.clientX,viewport,inset,split,max,width,preview:null};
    panel.classList.add('is-resizing');
  };
  function previewWidth(layout,x) {
    const dx=dragging.x-x;
    return Math.abs(dx)>1 ? adjustedWidth(layout,dragging.width,dragging.width+dx) : null;
  }
  handle.onpointermove=e=>{
    if (e.pointerId!==dragging?.id) return;
    const layout=currentLayout();
    if (dragging) dragging.preview=previewWidth(layout,e.clientX);
    syncDockSpace(layout);
  };
  handle.onpointerup=e=>{
    if (e.pointerId!==dragging?.id) return;
    const layout=currentLayout();
    // A release can carry a newer position than the last move event.
    const next=dragging?.preview!=null ? previewWidth(layout,e.clientX) : null;
    clearDrag();
    commitWidth(layout,next);
  };
  handle.onpointercancel=handle.onlostpointercapture=e=>{
    if (e.pointerId!==dragging?.id) return;
    clearDrag();
    syncDockSpace();
  };
  handle.ondblclick=()=>{
    if (!dragging) commitWidth(currentLayout(),defaultWidth);
  };
  handle.onkeydown=e=>{
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    if (dragging) return;
    const layout=currentLayout();
    commitWidth(layout,adjustedWidth(layout,layout.width,layout.width+(e.key==='ArrowLeft'?10:-10)));
  };
  listen(win,'keydown',ev=>{
    const inside=ev.composedPath().includes(host);
    if (ev.altKey && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && ev.code==='KeyP') {
      ev.preventDefault();ev.stopPropagation();
      if (!ev.repeat) setOpen(!open);
      return;
    }
    if (!open || !inside || ev.isComposing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key==='Escape') {
      ev.preventDefault();ev.stopPropagation();
      if (confirmNode) {dismiss();panel.focus();} else setOpen(false);
    } else if (!confirmNode && /^[1-6]$/.test(ev.key) && !ev.composedPath()[0]?.matches?.('input:not([type="range"]),textarea,[contenteditable]')) {
      ev.preventDefault();ev.stopPropagation();
      show(tabInfo()[Number(ev.key)-1][0]);
    }
  },{capture:true});
  listen(doc,'pointerdown',ev=>{
    if (open && !config.keepOpen && !ev.composedPath().includes(host)) setOpen(false,false);
  },{capture:true});
  listen(win,'resize',()=>{
    syncDockSpace();
    schedulePosition();
  });
  listen(navigator.windowControlsOverlay,'geometrychange',schedulePosition);
  listen(win,bondCore.EVENT_NAME,()=>{
    if (open && activeTab==='mascot') main.querySelector('.bond')?.replaceWith(bondPanel());
  });
  syncPosition();
  return {
    apply, updateState, toast, schedulePosition, offline:()=>mediaError('offline'),mediaError,
    waitingFor(id) { return id===pendingRequest; },
    importDone(id,activated) {
      if (!id || id!==importing) return;
      clearTimeout(importTimer);
      importing='';
      if (activated) {
        win.__codexPrismEnginePanel?.disable();
        ui.filter='local';
      }
      mascot.notify('files-changed');
      render(true);
      toast(activated ? text('已应用壁纸','Wallpaper applied') : text('已导入图库，保留当前壁纸','Imported. Kept current wallpaper.'));
    },
    synced(media) {
      if (pendingFile && config.wallpaper.file===pendingFile && !config.wallpaper.scene) {
        ui.cancelLoading();
        win.__codexPrismEnginePanel?.disable();
        toast(text('已应用壁纸','Wallpaper applied'));
      } else if (media && pendingFile) ui.cancelLoading();
      if (media || activeTab==='wallpaper') render(true);
    },
    destroy() {
      clearDrag();
      clearTimeout(importTimer);
      usage.forget();
      delete win.__codexPrismGlowUsage;
      clearTimeout(updateTimer); clearTimeout(iconTimer); clearTimeout(busyTimer); clearTimeout(toastTimer); cancelAnimationFrame(positionId);
      visibility.disconnect(); watchedBars.clear();
      observer.disconnect(); titlebar?.removeAttribute('data-codex-prism-titlebar-anchor');
      titlebar?.removeAttribute('data-cp-fixed-title');
      host.remove();
    },
  };
}
