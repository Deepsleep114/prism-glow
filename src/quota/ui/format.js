/* WCE · Quota island · GPL-3.0-only · 2026-12-30. */
const two=n=>String(n).padStart(2,'0');
const day=at=>{const d=new Date(at);return (d.getMonth()+1)+'/'+d.getDate()};
const stamp=(at,date=false,sec=false)=>{
  const d=new Date(at);
  return (date?day(at)+' ':'')+two(d.getHours())+':'+two(d.getMinutes())+(sec?':'+two(d.getSeconds()):'');
};
const percent=n=>Number.isInteger(n)&&n>=0&&n<=100?n+'%':'—';
function tint(w) {
  return w.mins===10080?'week':w.mins===300?'short':w.tone||'short';
}
function duration(delta) {
  const sec=Math.max(0,Math.ceil(delta/1000));
  if(sec<60)return sec+' 秒';
  const min=Math.ceil(sec/60);
  if(min>=1440)return Math.floor(min/1440)+'天 '+two(Math.floor((min%1440)/60))+':'+two(min%60);
  if(min>=60)return Math.floor(min/60)+'时'+two(min%60)+'分';
  return min+' 分';
}
const explain={
  login:'请先在对应的 Codex 中登录 ChatGPT',
  unsupported:'此登录方式未提供 Codex 额度',
  owner:'账户发生变化，正在重新核对',
  offline:'连接中断，等待重新读取',
  unavailable:'官方额度服务暂不可用',
  limited:'请求过于频繁，稍后自动重试',
  timeout:'读取超时，稍后自动重试',
  format:'未识别额度格式，请更新 Codex',
  duplicate:'与主号是同一账户，已隐藏重复入口',
  missing:'找不到对应的 Codex 配置目录',
  aborted:'本次查询已取消'
};
function reason(profile,group,windows,now,warning) {
  if (warning) return [warning==='clear'?'本机文件未能清除，请在托盘重试':
    warning==='read'?'原历史读取失败，已保留原文件。本次仅在内存中记录':'历史写入失败，本次记录暂留内存',true];
  if(profile.error)return [explain[profile.error]||'暂时无法连接',true];
  if(!profile.at && profile.busy)return ['正在向 Codex 读取最新额度…',false];
  if(profile.allowed===false||group?.blocked)return ['平台报告使用受限，剩余百分比不代表当前可用',true];
  if(!windows.length)return ['平台暂无额度窗口',false];
  if(windows.some(w=>w.reset&&w.reset<=now))return ['已到重置时间，等待平台确认',true];
  if(windows.some(w=>now-w.at>=STALE||w.at>now+5000))return ['读数已过期，正在等待更新',true];
  if(windows.some(w=>w.left===0))return ['当前窗口额度已用尽，重置后将重新读取',true];
  if(windows.some(w=>w.left==null))return ['部分读数缺失，未计入速度估算',true];
  const prediction=windows.filter(w=>w.rate?.eta>now).sort((a,b)=>a.rate.eta-b.rate.eta)[0];
  if(prediction)return [windowLabel(prediction.mins,true)+'按近期速度约 '+duration(prediction.rate.eta-now)+'后用尽',true];
  const low=windows.filter(w=>w.left<=10).sort((a,b)=>a.left-b.left)[0];
  if(low)return [windowLabel(low.mins,true)+'仅剩 '+percent(low.left)+'，请留意剩余量',true];
  if(profile.known===false)
    return ['无法核实账号或工作区，暂只显示本次读数',false];
  if(windows.every(w=>!w.points.length))return ['尚无历史记录，收到下次读数后开始采样',false];
  if(windows.some(w=>!w.mins||!w.reset))return ['平台未报告完整周期，暂停耗尽估算',false];
  if(!windows.some(w=>w.rate))return ['连续采样满 10 分钟后显示消耗速度',false];
  return ['消耗速度按每小时下降的百分点计算',false];
}
