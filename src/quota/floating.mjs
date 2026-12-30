/* WCE · GPL-3.0-only · 2026-12-30.
 * Local floating window transport. Only the child process's redirected pipe
 * carries these projections. No web server, renderer RPC or desktop injection.
 */
import {reduceForPlot, MINUTE} from './model.mjs';
import {scanInWorker} from '../daemon/local-usage.mjs';

const DAY=86400000;
const iso=t=>new Date(t).toISOString().slice(0,10);
// Calendar arithmetic on date labels avoids shifting a reporting day by the
// time-zone offset or a DST change. Weeks start on Monday.
export function usageChart(days,at,weekly=false,offset=0){
  const d=new Date(at),today=Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
  const monday=today-((d.getDay()+6)%7)*DAY;
  const values=new Map();
  for(const row of days||[])if(row.date<=iso(today))values.set(row.date,row.count);
  const first=values.size?Date.parse(values.keys().next().value+'T00:00:00Z'):today;
  const max=Math.max(0,Math.ceil((monday-first)/(DAY*7)));
  offset=Math.max(0,Math.min(max,offset));
  const end=monday-offset*7*DAY+6*DAY;
  const width=weekly?7:1,length=weekly?8:7;
  const start=end-(width*length-1)*DAY;
  const points=[];
  let total=0,count=0;
  for(let i=0;i<length;i++){
    const t=start+i*width*DAY;
    let sum=0,n=0;
    for(let j=0;j<width;j++){
      const v=values.get(iso(t+j*DAY));
      if(v!=null){sum+=v;n++}
    }
    count+=n;total+=sum;
    points.push({date:iso(t),value:n&&Number.isSafeInteger(sum)?sum:null,days:n,future:t>today});
  }
  return {weekly,offset,older:start>first,newer:offset>0,from:iso(start),to:iso(end),
    total:count&&Number.isSafeInteger(total)?total:null,count,points};
}

export class FloatingBridge {
  constructor({hub,report,write,local=false,scan=scanInWorker,wake=()=>{}}) {
    this.hub=hub;this.report=report;this.write=write;
    this.visible=true;this.expanded=false;this.slot=0;this.hours=3;
    this.group=[0,0];this.last='';this.lastStatus='';
    this.metric='quota';this.offset=0;
    this.local=local;this.scan=scan;this.wake=wake;this.activity=[];
    this.lastScan=[];this.scans=[];this.closed=false;
  }
  // The renderer never supplies a path or a command to start local reading.
  // Only the native launcher and the native source selector can opt in.
  readLocal(slot,manual=false){
    const profile=this.hub.entries[slot]?.profile;
    if(!profile?.home||!this.local||this.closed||this.scans[slot])return;
    const now=this.hub.now(),delta=now-(this.lastScan[slot]??-Infinity);
    if(delta>=0&&delta<(manual?60000:300000))return;
    this.lastScan[slot]=now;
    const ctl=this.scans[slot]=new AbortController();
    this.hub.changed();
    return Promise.resolve().then(()=>this.scan(profile.home,{daysOnly:true,signal:ctl.signal}))
      .catch(()=>({error:'read'})).then(result=>{
        if(ctl.signal.aborted||this.closed||this.scans[slot]!==ctl)return;
        this.scans[slot]=null;
        this.activity[slot]=result?.days?result:{error:'read',days:[],at:now};
        this.hub.changed();this.wake();
      });
  }
  stopLocal(){
    for(const ctl of this.scans)ctl?.abort();
    this.scans=[];this.activity=[];this.lastScan=[];
  }
  title(){
    const sample=this.activity[0];
    return this.local?{day:sample?.days.at(-1)??null,at:sample?.at||0,
      local:true,delayed:!!sample?.error,partial:!!sample?.partial}:null;
  }
  command(line) {
    if(line==='hide'||line==='show'){
      this.visible=line==='show';this.last='';return true;
    }
    const view=/^view ([01]) (3|24|168) ([01]) ([0-9]|1[0-9]|2[0-3])$/.exec(line);
    if(view && this.hub.entries[+view[1]]){
      this.slot=+view[1];this.hours=+view[2];this.expanded=view[3]==='1';
      this.group[this.slot]=+view[4];return true;
    }
    if(line==='refresh-current'){
      if(this.metric!=='quota'&&this.local)this.readLocal(this.slot,true);
      else this.hub.refresh(this.slot);
      return true;
    }
    if(line==='source local'||line==='source official'){
      const next=line==='source local';
      if(next===this.local)return true;
      this.stopLocal();this.local=next;
      for(const s of this.hub.entries){
        s.profile.usage=!next;
        if(!next)this.hub.refresh(s.index);
      }
      this.hub.changed();return true;
    }
    const selection=/^metric (quota|daily|weekly) (\d{1,4})$/.exec(line);
    if(selection){
      this.metric=selection[1];this.offset=Number(selection[2]);return true;
    }
    return false;
  }
  clear(){return this.hub.clear()}
  close(){this.closed=true;this.stopLocal();this.hub.dispose()}
  update(managed=false){
    const hub=this.hub;
    if(!managed)hub.tick({visible:this.visible,opened:this.expanded?[this.slot]:[]});
    if(this.local&&this.visible&&this.expanded&&this.metric!=='quota')this.readLocal(this.slot);
    const now=hub.now();
    const key=[hub.revision,this.slot,this.hours,this.expanded,this.metric,this.offset,...this.group,Math.floor(now/15000)].join('/');
    if(key===this.last||!this.visible)return;
    this.last=key;
    const {profiles,kept,warning}=hub.project(this.hours);
    const statuses=profiles.map(p=>p.error||(p.at?'ok':p.busy?'reading':'pending'));
    const status=[...statuses,kept,warning].join('/');
    if(!managed&&status!==this.lastStatus){
      this.lastStatus=status;
      this.report({state:'floating',count:1,profiles:statuses,keep:kept,warning});
    }
    const payload=profiles.map((p,slot)=>{
      const index=p.groups[this.group[slot]]?this.group[slot]:0;
      const group=p.groups[index];
      const windows=(group?.windows||[]).map(w=>{
        const draw=slot===this.slot&&this.expanded&&this.metric==='quota';
        const points=draw?reduceForPlot(w.points,325).slice(-12000):[];
        return {mins:w.mins,left:w.left,reset:w.reset,at:w.at,
          pace:w.rate?.perHour??null,eta:w.rate?.eta??null,points};
      });
      const active=slot===this.slot&&this.expanded&&this.metric!=='quota';
      const local=this.activity[slot];
      const days=this.local?local?.days:p.available&&!p.error?hub.entries[slot].snapshot?.days:null;
      const usage=active&&days?usageChart(days,now,this.metric==='weekly',this.offset):null;
      return {at:p.at,next:p.next,busy:p.busy,error:p.error,usage,
        usageIssue:!active?'':this.local?(local?.error?'read':local?.partial?'partial':this.scans[slot]?'scanning':''):
          hub.entries[slot].snapshot?.usageIssue||'',
        blocked:group?.blocked||p.allowed===false,group:group?.name||'',
        index,total:p.groups.length,windows};
    });
    // The Windows host uses this fixed, private schema. Never serialize an
    // identity, raw RPC result, login, account path, error message or plan.
    this.write({now,hours:this.hours,slot:this.slot,local:this.local,profiles:payload,warning,
      expires:now+5*MINUTE});
  }
}
