/* WCE · GPL-3.0-only · 2026-12-30.
 * Local floating window transport. Only the child process's redirected pipe
 * carries these projections. No web server, renderer RPC or desktop injection.
 */
import {reduceForPlot, MINUTE} from './model.mjs';

export class FloatingBridge {
  constructor({hub,report,write}) {
    this.hub=hub;this.report=report;this.write=write;
    this.visible=true;this.expanded=false;this.slot=0;this.hours=3;
    this.group=[0,0];this.last='';this.lastStatus='';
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
    if(line==='refresh-current'){this.hub.refresh(this.slot);return true}
    return false;
  }
  clear(){return this.hub.clear()}
  close(){this.hub.dispose()}
  update(managed=false){
    const hub=this.hub;
    if(!managed)hub.tick({visible:this.visible,opened:this.expanded?[this.slot]:[]});
    const now=hub.now();
    const key=[hub.revision,this.slot,this.hours,this.expanded,...this.group,Math.floor(now/15000)].join('/');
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
        const draw=slot===this.slot&&this.expanded;
        const points=draw?reduceForPlot(w.points,325).slice(-12000):[];
        return {mins:w.mins,left:w.left,reset:w.reset,at:w.at,
          pace:w.rate?.perHour??null,eta:w.rate?.eta??null,points};
      });
      return {at:p.at,next:p.next,busy:p.busy,error:p.error,
        blocked:group?.blocked||p.allowed===false,group:group?.name||'',
        index,total:p.groups.length,windows};
    });
    // The Windows host uses this fixed, private schema. Never serialize an
    // identity, raw RPC result, login, account path, error message or plan.
    this.write({now,hours:this.hours,slot:this.slot,profiles:payload,warning,
      expires:now+5*MINUTE});
  }
}
