/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/* Prism Glow · GPL-3.0-only · 2026-12-28
 * Dock views, in-memory usage snapshot and a pointer-responsive wallpaper. */
const glowPresets = [
  ['clear','清透','Clear',{liquidGlass:true,glassStrength:78,ambientGlow:true,intensity:54,
    bubbleStyle:'prism',titleStyle:'clear',wallpaper:{blur:0,panelAlpha:48,bubbleAlpha:46,convOverlay:10}}],
  ['mist','磨砂','Frost',{liquidGlass:false,glassStrength:0,ambientGlow:false,intensity:30,
    bubbleStyle:'aura',titleStyle:'mist',wallpaper:{blur:14,panelAlpha:76,bubbleAlpha:68,convOverlay:25}}],
  ['halo','流光','Glow',{liquidGlass:true,glassStrength:92,ambientGlow:true,intensity:89,
    bubbleStyle:'prism',titleStyle:'mist',wallpaper:{blur:3,panelAlpha:59,bubbleAlpha:53,convOverlay:15}}],
];
function glowFinishes(ui) {
  const picks=el('div','glow-picks');
  for (const [id,zh,en,options] of glowPresets) {
    const match=(a,b)=>Object.keys(a).every(k=>typeof a[k]==='object'?match(a[k],b[k]):a[k]===b[k]);
    const label=text(zh,en);
    const style={immersiveTitle:true,...options};
    const pick=button('glow-pick',label,()=>patchConfig(style),
      el('span','glow-sample',el('i')),el('span','',label));
    pick.dataset.finish=id;
    picks.append(pressed(pick,match(style,config)));
  }
  const go=text('数据中心','Usage');
  const jump=button('chip glow-jump',go,()=>ui.show('usage'),icon('usage',14),go,icon('arrow',12));
  return el('section','themes',heading(text('玻璃质感','Glass finish'),
    !config.hiddenTabs.includes('usage') && jump),picks,
    config.performanceMode && note(text('轻量模式下会简化折射和动态光效。','Lightweight mode reduces refraction and lighting.')));
}

// This layer is a sibling of the current media, so Wallpaper Engine can safely
// replace the canvas without replacing our interaction. No input is captured.
function mountGlowLight() {
  const halo=el('div','glow-halo');
  halo.setAttribute('aria-hidden','true');
  let enabled=false, pending=0, x=0,y=0;
  const paused=()=>doc.hidden || (config.blurSaver && !doc.hasFocus());
  function hide() {
    if (pending) cancelAnimationFrame(pending);
    pending=0;
    halo.removeAttribute('data-lit');
  }
  function remove() {
    hide();
    win.removeEventListener('pointermove',move);
    win.removeEventListener('blur',hide);
    doc.removeEventListener('pointerleave',hide);
    doc.removeEventListener('visibilitychange',hide);
    halo.remove();
    enabled=false;
  }
  function move(e) {
    if (e.pointerType==='touch' || paused()) return;
    x=e.clientX; y=e.clientY;
    if (!pending) pending=requestAnimationFrame(()=>{
      pending=0;
      if (!enabled || !halo.isConnected) return;
      if (paused()) return hide();
      halo.style.transform='translate3d('+x+'px,'+y+'px,0) translate(-50%,-50%)';
      setAttr(halo,'data-lit','1');
    });
  }
  function apply(layer,wp) {
    if (!layer || !wp.pointerLight || !moving() || config.performanceMode ||
        !config.enabled || !config.intensity) { if (enabled) remove(); return; }
    if (halo.parentNode!==layer) layer.append(halo);
    if (paused()) hide();
    if (enabled) return;
    enabled=true;
    win.addEventListener('pointermove',move,{passive:true});
    win.addEventListener('blur',hide);
    doc.addEventListener('pointerleave',hide);
    doc.addEventListener('visibilitychange',hide);
  }
  return {apply,remove};
}

function glowLightCard(wp,update) {
  const label=text('光随鼠标','Pointer light');
  return card(line(label,toggle(label,wp.pointerLight,on=>update({pointerLight:on}),
    text('让一束柔光随指针移动，图片、视频和工坊壁纸都支持。','Move a soft light over pictures, videos and Workshop scenes.'))),
    note(!wp.enabled ? text('选择一张壁纸即可使用。','Choose a wallpaper to use this effect.') :
      wp.pointerLight && (!moving() || config.performanceMode || !config.intensity) ?
      text('需要顺滑或灵动模式、系统动画、非零光效强度并关闭轻量模式。','Enable Smooth or Ultra, system animation and a positive intensity. Disable Lightweight mode.') :
      text('光效强度跟随「外观」。不影响点击或输入。','Uses Look → Intensity. Clicks and typing pass through.')));
}

// No continuous reading. One trusted click requests one snapshot. Closing the
// panel drops the snapshot, including any delayed reply from a previous scan.
function glowUsage(ui,isVisible,isConfirming) {
  let snapshot=null, pending='', timer, failed=false, range=7;
  function forget() {
    snapshot=null; pending=''; failed=false;
    clearTimeout(timer);
  }
  function complete(id,value) {
    if (!pending || id!==pending || disposed) return;
    clearTimeout(timer);
    pending='';
    failed=!Array.isArray(value?.spans);
    snapshot=failed ? null : value;
    if (isVisible()) ui.refresh();
  }
  function scan(event) {
    if (pending || !(event instanceof MouseEvent) || !event.isTrusted || !isVisible() || isConfirming() ||
        disposed || !event.currentTarget.isConnected) return;
    const id=pending=win.crypto.randomUUID?.() ??
      Array.from(win.crypto.getRandomValues(new Uint8Array(18)),b=>b.toString(16).padStart(2,'0')).join('');
    failed=false;
    timer=setTimeout(()=>complete(id,null),65000);
    ui.refresh();
    if (!sendHost({type:'glowUsage',access:updateAccess,id})) complete(id,null);
  }
  const total=m=>m.input+m.output;
  const fmt=n=>n.toLocaleString('en-US');
  const ratio=(n,d)=>!d?'—':n>0 && n/d<.001?'<0.1%':n<d && n/d>.999?'>99.9%':(100*n/d).toFixed(1).replace(/\.0$/,'')+'%';
  function breakdown(m) {
    const grid=el('dl','glow-breakdown');
    for (const [label,value] of [
      [text('输入','Input'),fmt(m.input)],[text('输出','Output'),fmt(m.output)],
      [text('其中缓存','Cached'),fmt(m.cached)],[text('其中推理','Reasoning'),fmt(m.reasoning)],
      [text('缓存命中率','Cache hit'),ratio(m.cached,m.input)],[text('响应次数','Responses'),fmt(m.requests)]
    ]) grid.append(el('div','',el('dt','',label),el('dd','',value)));
    return grid;
  }
  function modelList(span) {
    const group=card(heading(text('模型占比','Models'),el('small','glow-muted',text('按 Token','By tokens'))));
    group.classList.add('glow-models');
    const colors=['var(--accent)','#39b9a0','#9074dd','#e39857','#68a3d9','#d97c9c'];
    span.models.forEach((m,index)=>{
      const n=total(m), p=ratio(n,total(span.totals));
      const name=m.overflow ? text('其他模型','Other models') : m.name || text('未标注','Unspecified');
      const bar=el('i');
      bar.style.width=(100*n/total(span.totals))+'%';
      bar.style.background=colors[index%colors.length];
      const summary=el('summary','',el('span','glow-model-line',
        el('strong','',name),el('span','',fmt(n)),el('b','',p),icon('arrow',12)),
        el('span','glow-track',bar));
      summary.title=m.overflow ? text('其他模型，共计 '+fmt(m.requests)+' 次响应',
        'Other models, '+fmt(m.requests)+(m.requests===1?' response':' responses')) :
        text('展开输入、输出与缓存明细','Expand input, output and cache');
      summary.dataset.focus='model/'+index;
      group.append(el('details','glow-model',summary,breakdown(m)));
    });
    group.append(note(text('展开模型查看明细。缓存已计入输入，推理已计入输出。','Expand for details. Input includes cached tokens and output includes reasoning.')));
    return group;
  }
  function trend(span,at) {
    const chart=el('div','glow-chart');
    const title=el('span','glow-day');
    const peak=Math.max(...span.trend,1);
    const label=i=>{
      const date=new Date(at);
      date.setDate(date.getDate()+1+i-span.days);
      return (date.getMonth()+1)+'/'+date.getDate();
    };
    const show=i=>{ title.textContent=label(i)+'  ·  '+fmt(span.trend[i]); };
    show(span.days-1);
    span.trend.forEach((v,i)=>{
      const fill=el('i');
      fill.style.height=(v?Math.max(5,100*v/peak):2)+'%';
      const b=button('glow-bar',label(i)+' · '+fmt(v)+' tokens',()=>show(i),fill);
      if (!v) b.classList.add('empty');
      b.onmouseenter=b.onfocus=()=>show(i);
      b.onkeydown=e=>{
        const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
        if (d) { e.preventDefault(); chart.children[Math.min(span.days-1,Math.max(0,i+d))].focus(); }
      };
      chart.append(b);
    });
    return el('div','glow-trend',el('div','glow-trend-title',el('span','',label(0)+' – '+label(span.days-1)),title),chart);
  }
  function view() {
    const title=text('数据中心','Usage');
    const actionLabel=pending?text('读取中…','Reading…'):snapshot?text('刷新','Refresh'):text('读取本机用量','Read local usage');
    const read=button('chip primary',actionLabel,scan,icon(pending||snapshot?'reload':'usage',14),actionLabel);
    read.disabled=!!pending;
    const top=el('section','themes',heading(title,read));
    const disclosure=note(text('仅汇总近 30 天的本机会话用量，含归档和子任务。只解析用量条目，不上传。关闭面板会清除本次结果。','Reads usage entries from local sessions for 30 days, including archives and subagents. No uploads. Closing the panel clears the snapshot.'));
    if (!snapshot) {
      const status=el('strong','',failed?text('读取失败，请重试','Could not read. Try again.') :
        pending?text('正在汇总本机记录…','Summarizing local records…'):text('查看模型与 Token 明细','Usage by model'));
      status.setAttribute('role','status');
      return [top,card(el('div','glow-intro',icon('usage',26),status),disclosure,
        note(text('只在点击时读取。不会改写首页热力图。','Reads only on request. The home heatmap is unchanged.'))),calendarSettings(ui)];
    }
    top.append(segments(text('统计周期','Time range'),[[1,text('今天','Today')],[7,text('近 7 天','7 days')],[30,text('近 30 天','30 days')]],range,n=>{range=n;ui.refresh();},'wide'));
    const span=snapshot.spans.find(s=>s.days===range);
    const amount=total(span.totals);
    const main=card(heading(text('本机 Token','Local tokens'),
      el('small','glow-muted',new Date(snapshot.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}))),
      el('strong','glow-total',fmt(amount)));
    main.classList.add('glow-summary');
    if (amount) {
      if (range>1) main.append(trend(span,snapshot.at));
      main.append(breakdown(span.totals));
    } else main.append(note(text('该时段没有可识别的逐次用量记录。旧版日志可能缺少这些字段。','No supported response records for this period. Older logs may lack usage fields.')));
    if (snapshot.partial) main.append(note(text('有文件或记录未能计入，结果不完整。','Some files or records were skipped. Totals are partial.')));
    const clear=text('清除本次结果','Clear snapshot');
    return [top,main,...(amount?[modelList(span)]:[]),
      card(note(text('按本地日期统计，不等于账号账单或首页热力图。不同账号共用同一目录时会一起统计。','Local calendar days, separate from billing and the home heatmap. Accounts sharing a local folder are combined.')),
        disclosure,button('chip',clear,()=>{forget();ui.refresh();})),calendarSettings(ui)];
  }
  return {view,complete,forget};
}
