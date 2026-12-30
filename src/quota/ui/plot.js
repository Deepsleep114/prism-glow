/* WCE · Quota island · GPL-3.0-only · 2026-12-30.
 * Dependency-free SVG. All x coordinates are sample times, not array indexes. */
function mountPlot($,on,now) {
  const chart=$('chart'), reading=$('reading'), scrub=$('scrub'), empty=$('empty');
  const ns='http://www.w3.org/2000/svg';
  function svg(tag,attrs={},value) {
    const node=document.createElementNS(ns,tag);
    for (const [key,v] of Object.entries(attrs))node.setAttribute(key,String(v));
    if(value!=null)node.textContent=value;
    return node;
  }
  const px=v=>Math.round(v*100)/100;
  const hue=t=>'var(--'+t+')';
  const ticks=(a,b,n)=>Array.from({length:n},(_,i)=>Math.round(a+(b-a)*i/(n-1)));
  function pieces(points) {
    const groups=[];
    for(const p of points) {
      if(cut(groups.at(-1)?.at(-1),p))groups.push([]);
      groups.at(-1).push(p);
    }
    return groups;
  }
  function micro(target,w,tone,at) {
    const pts=w.points.filter(p=>p[0]>=at-180*MINUTE&&p[0]<=at+5000);
    if(!pts.length || w.left==null)return;
    const x0=pts[0][0],span=Math.max(1,pts.at(-1)[0]-x0);
    const values=pts.map(p=>p[1]),lo=Math.min(...values),hi=Math.max(...values);
    const x=p=>pts.length===1?30:px(1.5+28*(p[0]-x0)/span);
    const y=p=>hi===lo?7.5:px(12-(p[1]-lo)*9/(hi-lo));
    const line=svg('svg',{viewBox:'0 0 32 15','aria-hidden':'true'});
    for(const part of pieces(pts)) {
      if(part.length===1)line.append(svg('circle',{cx:x(part[0]),cy:y(part[0]),r:1.1,fill:hue(tone)}));
      else line.append(svg('polyline',{points:reduceForPlot(part,32).map(p=>x(p)+','+y(p)).join(' '),
        fill:'none',stroke:hue(tone),'stroke-width':1.55,'stroke-linejoin':'round','stroke-linecap':'round'}));
    }
    line.append(svg('circle',{cx:x(pts.at(-1)),cy:y(pts.at(-1)),r:1.85,fill:hue(tone)}));
    target.append(line);
  }

  let dates=[],lines=[],cursor,x,y,origin,duration,selected=-1,over=false,drag=false,past=false;
  function pick(i,force=false) {
    if(!dates.length||!cursor)return;
    i=Math.max(0,Math.min(dates.length-1,i));
    if(!force&&i===selected)return;
    selected=i;const t=dates[i];
    scrub.value=String(i);
    cursor.replaceChildren();
    const time=(past?'历史 ':'')+stamp(t,duration>3*60*MINUTE,true);
    const desc=[time];
    reading.replaceChildren(time);
    const inspect=over||drag||scrub.matches(':focus-visible')||i!==dates.length-1;
    if(inspect)cursor.append(svg('line',{x1:x(t),x2:x(t),y1:5,y2:y(0),
      stroke:'var(--sub)','stroke-opacity':.78,'stroke-dasharray':'3 4'}));
    for(const {w,tone,values} of lines) {
      const v=values.get(t);
      const label=windowLabel(w.mins)+' '+percent(v);
      const tag=document.createElement('span');
      tag.dataset.tone=tone;tag.textContent=label;
      desc.push(label);reading.append(tag);
      if(v==null)continue;
      for(const [r,o] of [[5.8,.19],[3,1]])cursor.append(svg('circle',{
        cx:x(t),cy:y(v),r,fill:hue(tone),opacity:o}));
    }
    scrub.setAttribute('aria-valuetext',desc.join('，'));
    chart.setAttribute('aria-label','剩余额度曲线，'+desc.join('，'));
  }
  function pointAt(e) {
    if(!dates.length || !duration)return;
    const box=chart.getBoundingClientRect();
    const goal=origin+Math.max(0,Math.min(1,(e.clientX-box.left-34)/(box.width-44)))*duration;
    let lo=0,hi=dates.length-1;
    while(lo<hi) {
      const mid=(lo+hi)>>1;
      if(dates[mid]<goal)lo=mid+1;else hi=mid;
    }
    if(lo && goal-dates[lo-1]<dates[lo]-goal)--lo;
    pick(lo);
  }
  on(scrub,'input',()=>{if(!drag)pick(Number(scrub.value),true)});
  on(scrub,'pointerdown',e=>{
    if(e.button!==0||!e.isPrimary)return;
    e.preventDefault();drag=true;
    scrub.setPointerCapture?.(e.pointerId);pointAt(e);
  });
  on(scrub,'pointermove',e=>{if(e.pointerType==='mouse'||drag){over=true;pointAt(e)}});
  on(scrub,'pointerenter',e=>{over=true;pointAt(e);pick(selected,true)});
  const reset=()=>{if(!drag&&!scrub.matches(':focus-visible'))pick(dates.length-1,true)};
  on(scrub,'pointerleave',()=>{over=false;reset()});
  on(scrub,'pointerup',e=>{if(drag)pointAt(e);drag=false;if(!over)reset()});
  on(scrub,'pointercancel',()=>{drag=over=false;reset()});
  on(scrub,'lostpointercapture',()=>{drag=false;if(!over)reset()});
  on(scrub,'focus',()=>pick(selected,true));
  on(scrub,'blur',()=>{if(!over){drag=false;pick(dates.length-1,true)}});

  function paint(windows,hours,message,keep=false,historical=false) {
    past=historical;
    const old=keep&&(over||drag||scrub.matches(':focus-visible'))?dates[selected]:null;
    const width=chart.clientWidth,h=chart.clientHeight;
    chart.replaceChildren();reading.replaceChildren();selected=-1;cursor=null;
    const end=now();
    duration=hours*60*MINUTE;origin=end-duration;
    lines=windows.map(w=>{
      const points=w.points.filter(p=>p[0]>=origin&&p[0]<=end+5000);
      return {w,tone:tint(w),points,values:new Map(points.map(p=>[p[0],p[1]]))};
    });
    dates=Array.from(new Set(lines.flatMap(l=>[...l.values.keys()]))).sort((a,b)=>a-b);
    scrub.disabled=!dates.length; scrub.max=String(Math.max(0,dates.length-1));
    empty.hidden=!!dates.length;
    empty.textContent=dates.length?'':message;
    if(!dates.length||width<90||h<45) {
      chart.setAttribute('aria-label',message);
      scrub.removeAttribute('aria-valuetext');return;
    }
    chart.setAttribute('viewBox','0 0 '+width+' '+h);
    x=t=>px(34+(width-44)*Math.max(0,Math.min(1,(t-origin)/duration)));
    y=v=>px(9+(h-34)*(1-v/100));
    for(const v of [100,50,0]){
      chart.append(svg('text',{x:27,y:y(v)+3.7,'text-anchor':'end',fill:'var(--sub)'},v+'%'),
        svg('line',{x1:34,x2:width-10,y1:y(v),y2:y(v),stroke:'var(--grid)','stroke-dasharray':'2.5 4'}));
    }
    const labels=ticks(origin,end,width<296?3:4);
    for(const [i,t] of labels.entries())chart.append(svg('text',{x:x(t),y:h-5,
      fill:'var(--sub)','text-anchor':i===0?'start':i===labels.length-1?'end':'middle'},
      hours===168?day(t):stamp(t)));
    const defs=svg('defs'),fills=svg('g'),strokes=svg('g');
    cursor=svg('g',{'data-layer':'cursor'});chart.append(defs,fills,strokes,cursor);
    for(const [n,{tone,points}] of lines.entries()) {
      const gradient=svg('linearGradient',{id:'f'+n,x1:0,y1:0,x2:0,y2:1});
      gradient.append(svg('stop',{offset:0,'stop-color':hue(tone),'stop-opacity':.23}),
        svg('stop',{offset:1,'stop-color':hue(tone),'stop-opacity':.012}));
      defs.append(gradient);
      const segments=pieces(points);
      for(const part of segments) {
        const visible=reduceForPlot(part,width);
        const coords=visible.map(p=>x(p[0])+','+y(p[1]));
        if(visible.length===1) {
          strokes.append(svg('circle',{cx:x(part[0][0]),cy:y(part[0][1]),r:2.6,fill:hue(tone)}));
          continue;
        }
        fills.append(svg('polygon',{fill:'url(#f'+n+')',points:
          x(part[0][0])+','+y(0)+' '+coords.join(' ')+' '+x(part.at(-1)[0])+','+y(0)}));
        strokes.append(svg('polyline',{points:coords.join(' '),fill:'none','data-series':n,
          stroke:hue(tone),'stroke-width':2.05,'stroke-linecap':'round','stroke-linejoin':'round'}));
      }
    }
    if(dates.length===1) {
      const yy=lines.some(l=>l.points[0]?.[1]>45)?y(25):y(75);
      chart.append(svg('text',{x:(34+width-10)/2,y:yy+4,'text-anchor':'middle',fill:'var(--soft)',
        'font-size':11.5},'已记录首个采样点'));
    }
    const i=old==null?-1:dates.indexOf(old);
    pick(i<0?dates.length-1:i,true);
  }
  return {paint,micro,reset(){drag=over=false;pick(dates.length-1,true)}};
}
