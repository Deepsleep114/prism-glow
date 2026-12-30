/* WCE · GPL-3.0-only · Optional QA document. No imports from this file in the product.
 * Run "node test/quota/offline.mjs PATH.html" in the source checkout. */
import fs from 'node:fs';
import path from 'node:path';
import {mockWindow,paintPaper,setTask,at,scene} from './scene.mjs';
import {sources} from '../../src/quota/bundle.mjs';

const dest=process.argv[2];
if(!dest||path.extname(dest)!=='.html')throw Error('Choose an output .html');
const {body,css,markup}=sources();
const mit=fs.readFileSync(new URL('../../src/quota/glass/LICENSE-MIT',import.meta.url),'utf8');
const data={default:scene(),first:scene({one:true,first:true}),offline:scene({disconnect:true}),
  reset:scene({openGap:true,reset:true}),zero:scene({zero:true}),miss:scene({unknown:true}),multiple:scene({multi:true})};
const intro=`
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<!-- This is a disconnected QA document. The executable has no demo mode. -->
<!-- WCE Quota Island · GPL-3.0-only · 2026-12-30 | RMvdesi / Obsidian Prism + XiGuaOhh / Codex Prism | Qyin Liquid Glass 3.0.0
${mit}
-->
<style>
#tag{display:none}#trial{position:absolute;inset:auto 0 0;display:flex;gap:8px;align-items:center;
justify-content:space-between;background:#07152890;backdrop-filter:blur(22px);border-top:1px solid #bedcff26;
padding:10px 18px;font-size:12px;color:#f1f6ff}#trial>span{display:flex;gap:9px;align-items:center}
#trial strong{font-weight:600;color:#98f0dc}#trial select,#trial button{font:inherit;color:inherit;
padding:7px 12px;background:#081c338f;border:1px solid #cfebff44;border-radius:10px;min-height:32px;cursor:pointer}
#trial button:hover{background:#ffffff1f}#trial select option{background:#162537;color:#eff6ff}
@media(max-width:850px){#trial small{display:none}#trial{padding:8px 10px}}
@media(max-width:620px){#trial{flex-wrap:wrap}#trial select,#trial button{padding:5px 8px}main{bottom:90px}}
@media(max-height:500px){main{display:none}}
</style>`;
const foot=`<footer id="trial">
  <span><strong>离线验收 · 模拟额度</strong><small>悬停看曲线　单击固定　Esc 收起</small></span>
  <span><select id="case" aria-label="选择验收数据"><option value="default">连续采样</option>
  <option value="first">首次读取</option><option value="offline">连接中断</option>
  <option value="reset">重置与缺口</option><option value="zero">额度耗尽</option>
  <option value="miss">未知周期</option><option value="multiple">多额度组</option></select>
  <select id="demoTask" aria-label="选择任务状态"><option value="">无任务</option>
  <option value="running">运行中</option><option value="approval">等待确认</option><option value="done">已完成</option>
  <option value="stopped">已停止</option><option value="error">任务出错</option></select>
  <button id="demoTheme">浅色</button></span>
</footer>`;
const code=`(()=>{
 'use strict';
 ${body}
 const demo=${JSON.stringify(data)}, clock=${at};
 const repaint=${paintPaper.toString()},task=${setTask.toString()};
 let light=false,start=performance.now(),last=0,erased=false;
 const sample=document.getElementById('case'),job=document.getElementById('demoTask');
 function frame(){
   const data=structuredClone(demo[sample.value]);
   if(erased)for(const p of data.profiles)for(const g of p.groups)for(const w of g.windows){
     w.points=[];w.rate=null;
   }
   return data;
 }
 repaint();window.addEventListener('resize',()=>repaint(light));
 const ui=mountIsland({markup:${JSON.stringify(markup)},css:${JSON.stringify(css)},now:()=>clock,lease:0});
 const show=()=>ui.exchange(frame());
 show();
 sample.onchange=()=>{erased=false;show()};
 function sync(){
   const s=Math.floor((performance.now()-start)/1000);
   if(job.value==='running')last=s;
   task(job.value,two(Math.floor(last/60))+':'+two(last%60));
 }
 job.onchange=()=>{if(job.value==='running'){start=performance.now();last=0}sync()};
 document.getElementById('demoTheme').onclick=e=>{
   light=!light;e.currentTarget.textContent=light?'深色':'浅色';repaint(light);
 };
 setInterval(()=>{
   if(document.hidden)return;
   if(job.value==='running')sync();
   const intent=ui.exchange(null);if(!intent)return;
   if(intent.refresh>=0){erased=false;show()}
   if(intent.clear){erased=true;ui.exchange({...frame(),cleared:true})}
 },600);
})()`;
const html=mockWindow.replace('<meta charset="utf-8">','<meta charset="utf-8">'+intro)
  .replace('Codex · 窗口隔离验收','模拟数据 · Codex 额度岛离线验收')
  .replace('向 Codex 提问','本页仅供交互验收，不会发送消息')
  .replace('</body>',foot+'<script>'+code.replaceAll('</script','<\\/script')+'</script></body>');
fs.writeFileSync(dest,html,{flag:'wx'});
