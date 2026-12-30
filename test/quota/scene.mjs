/* WCE · GPL-3.0-only · Synthetic fixtures. Not linked from the launcher. */
import {normalize, MINUTE} from '../../src/quota/model.mjs';
import {Journal} from '../../src/quota/journal.mjs';
import {QuotaHub} from '../../src/quota/hub.mjs';
import {sources} from '../../src/quota/bundle.mjs';

export const at=Date.parse('2026-12-30T21:00:00+08:00');
export function scene({one=false,first=false,disconnect=false,reset=false,single=false,unknown=false,
  empty=false,spare=false,zero=false,openGap=false,blocked=false,lag=false,multi=false}={}) {
  const hub=new QuotaHub({profiles:one?[{}]:[{},{}],journal:new Journal(),now:()=>at});
  for(const s of hub.entries) {
    const b=s.index===1;
    s.identity={id:'fixture-'+s.index,known:true,stable:true};s.verified=true;
    const resetTime=at+(b?51:97)*MINUTE;
    const wReset=at+(b?3.5*1440:2010)*MINUTE;
    for(let i=first?90:0;i<=90;i++) {
      const t=at-(90-i)*2*MINUTE;
      // Keep both missing stretches independent of the short-window reset.
      if(openGap && (i>25&&i<40 || i>72&&i<78))continue;
      const step=Math.floor(i/6);
      const delta=b?[0,3,7,13,16,25,26,31,37,40,41,49,50,52,54,55][step]:
        [0,2,3,5,7,9,14,15,19,21,22,25,29,31,34,36][step];
      const used=(b?9:3)+delta;
      const primary={usedPercent:zero?100:reset&&i>62?Math.floor((i-62)/3):used,
        windowDurationMins:unknown?null:300,
        resetsAt:unknown?null:reset&&i<=62?(at-55*MINUTE)/1000:resetTime/1000};
      const secondary={usedPercent:(b?17:74)+Math.floor(delta*.32),windowDurationMins:10080,resetsAt:wReset/1000};
      const g={limitId:'codex',primary:single||empty?null:primary,secondary:unknown||empty?null:secondary};
      const response={rateLimits:g,ordinaryUsageAllowed:!blocked};
      if(multi)response.rateLimitsByLimitId={codex:g,'codex-rapid':{primary:{...primary,windowDurationMins:60}}};
      s.snapshot=normalize(response,t-(lag?360000:0));
      hub.journal.record(s.index,s.identity,s.snapshot);
    }
    if(disconnect)s.error='offline';
    if(b&&spare){s.verified=false;s.error='login';s.snapshot=null}
  }
  return hub.project(168);
}
export function fixtureBody({lease=0}={}) {
  const {body,css,markup}=sources();
  return `((initial,at)=>{
    ${body}
    window.testClock=at;
    const q=window.testIsland=mountIsland({markup:${JSON.stringify(markup)},css:${JSON.stringify(css)},
      now:()=>window.testClock,mode:'open',lease:${lease}});
    q.exchange(initial);
  })`;
}
export const mockWindow=`<!doctype html><html lang="zh-CN" data-theme="dark"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Codex · 窗口隔离验收</title><style>
  *{box-sizing:border-box}body{margin:0;background:#0e1930;color:#eff6ff;
  font:14px "Segoe UI Variable Text","Segoe UI","Microsoft YaHei UI",sans-serif;overflow:hidden}
  button{font:inherit;color:inherit;border:0;background:none}
  #root{height:100vh}
  #paper{position:absolute;inset:0;width:100%;height:100%;z-index:-5}
  header{position:absolute;height:48px;inset:0 0 auto;display:flex;align-items:center;justify-content:space-between;
    padding-left:18px;color:inherit}
  #buttons{height:100%;display:flex;align-items:stretch}
  #buttons button{width:44px;height:100%;display:flex;align-items:center;justify-content:center}
  #buttons svg{stroke:currentColor;fill:none;stroke-width:1.25;width:16px;height:16px}
  #name{display:flex;gap:10px;align-items:center;font-weight:600;letter-spacing:-.25px}
  #name svg{width:19px}
  #name small{font-size:12px;opacity:.75;letter-spacing:0;font-weight:400}
  #aside{width:235px;position:absolute;top:50px;bottom:0}
  main{display:grid;justify-items:center;gap:18px;position:absolute;bottom:13%;left:50%;transform:translateX(-50%);width:min(610px,calc(100vw - 34px))}
  h1{font-size:27px;letter-spacing:-1px;margin:0;font-weight:500}
  [data-composer-surface-variant]{border:1px solid #e9f5ff42;backdrop-filter:blur(20px);box-shadow:0 7px 32px #0002;
    background:#08132198;border-radius:22px;width:100%;padding:15px 16px 11px}
  .ProseMirror{height:42px;outline:none;opacity:.9;white-space:pre-wrap}
  .ProseMirror:empty::before{content:'向 Codex 提问';opacity:.65}
  #composer-row{display:flex;justify-content:space-between;align-items:center;font-size:12px}
  #composer-row button{border-radius:50%;background:#f0f5fc;color:#172233;height:28px;width:28px}
  #tag{position:absolute;bottom:16px;left:18px;font-size:11px;letter-spacing:.06em;opacity:.7}
  #codex-prism-task-island{position:fixed;left:50%;top:0}
  .light{background:#d6e7f2;color:#152b47}
  .light [data-composer-surface-variant]{background:#f6fbff96;border-color:#fff9}
  .light #composer-row button{background:#10263e;color:#ecf5ff}
  @media(max-width:680px){#name small{display:none}header{padding-left:10px;height:36px}}
  @media(max-height:700px){main{bottom:52px}h1{display:none}}
  @media(max-width:540px){h1{font-size:21px}}
  </style><body>
  <canvas id="paper" aria-hidden="true"></canvas>
  <div id="root"><div data-app-shell-frame data-app-shell-page-surface="true">
  <header data-app-shell-titlebar="true" data-app-shell-application-menu-bar="true">
  <button id="name"><svg viewBox="0 0 24 22"><defs><linearGradient id="prism"><stop stop-color="#75e6d5"/><stop offset=".5" stop-color="#bfbeff"/><stop offset="1" stop-color="#ffbab1"/></linearGradient></defs><path fill="url(#prism)" d="M12 1 23 21H1Z"/><path fill="#fff" opacity=".34" d="M12 1v14L1 21Z"/></svg>Codex　<small>新任务</small></button>
  <div id="buttons"><button aria-label="最小化"><svg viewBox="0 0 18 18"><path d="M3 9h12"/></svg></button>
  <button aria-label="最大化"><svg viewBox="0 0 18 18"><rect x="3.5" y="3.5" width="11" height="11"/></svg></button>
  <button id="closeMock" aria-label="关闭"><svg viewBox="0 0 18 18"><path d="M4 4l10 10M14 4 4 14"/></svg></button></div>
  </header>
  <aside id="aside" data-app-shell-left-panel-appearance></aside>
  <main data-app-shell-main-surface><h1>今天想做点什么？</h1>
  <div data-composer-surface-variant="default">
  <div data-composer-input-layout><div class="ProseMirror" contenteditable="true"></div></div>
  <div id="composer-row"><span>＋　 prism-glow</span><button aria-label="测试输入" type="button">↑</button></div>
  </div></main></div></div>
  <div id="codex-prism-dock-host"></div>
  <div id="tag">隔离验收　/　模拟额度</div>
  </body></html>`;

export function paintPaper(light=false){
  document.documentElement.dataset.theme=light?'light':'dark';
  document.body.classList.toggle('light',light);
  const c=document.getElementById('paper');
  const dpr=Math.min(2,devicePixelRatio);
  const w=c.width=innerWidth*dpr,h=c.height=innerHeight*dpr;
  const ctx=c.getContext('2d');
  const base=ctx.createLinearGradient(0,0,w,h);
  (light?['#c9deed','#b9dbe7','#88b3c8']:['#071225','#16325a','#071426']).forEach((v,i)=>base.addColorStop(i*.5,v));
  ctx.fillStyle=base;ctx.fillRect(0,0,w,h);
  function glow(x,y,r,color) {
    const g=ctx.createRadialGradient(x*w,y*h,0,x*w,y*h,w*r);
    g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
    ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  }
  glow(.43,.13,.47,light?'#ffffff75':'#526efa57');
  glow(.07,.69,.41,light?'#66bbd788':'#079aa484');
  glow(.85,.96,.53,light?'#e3fafc86':'#030913c9');
  function veil(curve,colors) {
    ctx.beginPath();ctx.moveTo(-.1*w,curve[0]*h);
    ctx.bezierCurveTo(.3*w,curve[1]*h,.6*w,curve[2]*h,w*1.1,curve[3]*h);
    ctx.strokeStyle=colors[2];ctx.lineWidth=dpr;ctx.stroke();
    ctx.lineTo(w*1.2,h*1.3);ctx.lineTo(-w*.2,h*1.2);ctx.closePath();
    const g=ctx.createLinearGradient(.5*w,curve[1]*h,.37*w,.9*h);
    g.addColorStop(0,colors[0]);g.addColorStop(1,colors[1]);ctx.fillStyle=g;ctx.fill();
  }
  veil([-.53,-.74,.69,.31],light?['#edffff9c','#4170920d','#fbffffa1']:['#6baff9b8','#1e408003','#9be8ff78']);
  veil([.05,.65,.17,.95],light?['#6da0c359','#cff0ff00','#ecfffba9']:['#164e7eac','#0b4e5500','#baedff57']);
  veil([.92,.75,1.22,.03],light?['#f5fffc31','#60b0df30','#f3feff44']:['#467bc422','#06162d59','#99dbff35']);
}
export function setTask(phase='running',clock='07:26'){
  let el=document.getElementById('codex-prism-task-island');
  if(!phase){el?.remove();return;}
  if(!el){
    el=document.createElement('div');el.id='codex-prism-task-island';
    el.innerHTML='<span class="cp-status-title">运行命令</span><span class="cp-status-clock"></span>';
    document.body.append(el);
  }
  el.dataset.phase=phase;el.querySelector('span.cp-status-clock').textContent=clock;
}
