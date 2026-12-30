/* WCE · Codex quota island · GPL-3.0-only · 2026-12-30. */
import {MINUTE,usable,rate} from './model.mjs';
import {readProfile,issues} from './reader.mjs';

const COOLDOWN=15_000;
const nowDefault=()=>Date.now();
function source(profile,index) {
  return {profile,index,snapshot:null,identity:null,lastTry:-Infinity,due:0,failures:0,
    verified:false,error:'',running:null,epoch:0,signal:null};
}
function labelGroup(id,i) {
  if(id==='codex')return 'Codex';
  if(/^codex[-_.][a-zA-Z0-9._-]{1,32}$/.test(id))return id.replace(/^codex[-_.]/,'');
  return '额度组 '+(i+1);
}

// One instance per launcher, never one per renderer. Keep per-profile sequence
// counters, cancellation and cooldowns independent. No catch-up polling.
export class QuotaHub {
  constructor({profiles,journal,read=readProfile,now=nowDefault}) {
    this.entries=profiles.map(source);
    this.journal=journal;
    this.now=now;
    this.read=read;
    this.revision=1;
    this.closed=false;
    this.previous=this.now();
  }
  changed(){++this.revision}
  invalidate(index) {
    const s=this.entries[index];
    if(!s || this.closed)return;
    ++s.epoch;
    s.signal?.abort();
    s.running=null;
    s.snapshot=null;
    s.identity=null;
    s.error='owner';
    s.due=this.now();
    this.journal.pause(index);
    this.changed();
  }
  refresh(index,reason='manual') {
    const s=this.entries[index];
    if(this.closed||!s)return;
    if(s.running)return s.running;
    const at=this.now();
    if(reason==='auto' && at<s.due)return;
    if(s.error==='limited' && at<s.due)return;
    if(at-s.lastTry<COOLDOWN && at>=s.lastTry) {
      if(reason!=='auto')s.due=Math.min(s.due,s.lastTry+COOLDOWN);
      return;
    }
    s.lastTry=at;
    const epoch=++s.epoch;
    const ctl=s.signal=new AbortController();
    const job=Promise.resolve().then(()=>this.read({...s.profile,signal:ctl.signal}))
      .then(({identity,snapshot})=>{
        if(this.closed||s.epoch!==epoch)return;
        if(s.identity && identity.id!==s.identity.id)this.journal.pause(index);
        // A transient token-activity outage must not erase or relabel the
        // preceding same-owner series as a new sample. Never store it on disk.
        const prior=s.snapshot;
        if(['offline','timeout'].includes(snapshot.usageIssue)&&identity.stable&&s.identity?.stable&&
          identity.id===s.identity.id&&prior?.days?.length&&this.now()>=prior.usageAt&&
          this.now()-prior.usageAt<15*MINUTE){
          snapshot={...snapshot,days:prior.days,day:prior.day,usageAt:prior.usageAt};
        }
        s.identity=identity;
        s.verified=true;
        s.failures=0;
        s.error='';
        s.snapshot=snapshot;
        this.journal.record(index,identity,snapshot);
        this.journal.flush();
        const now=this.now();
        s.due=now+(index===0?2:3)*MINUTE;
        for(const g of snapshot.groups)for(const w of g.windows){
          if(w.reset) {
            const next=w.reset>now?w.reset+1800:now+MINUTE;
            s.due=Math.min(s.due,next);
          }
        }
      }).catch(e=>{
        if(this.closed||s.epoch!==epoch)return;
        s.error=issues.includes(e?.message)?e.message:'unavailable';
        this.journal.pause(index);
        if(['owner','login','unsupported','missing'].includes(s.error)) {
          s.snapshot=null;
          s.identity=null;
          s.verified=false;
        }
        ++s.failures;
        const delay=s.error==='owner'?COOLDOWN:s.error==='limited'?5*MINUTE:
          ['login','unsupported','missing'].includes(s.error)?5*MINUTE:
          Math.min(5*MINUTE,30_000*2**Math.min(s.failures-1,4));
        s.due=this.now()+delay;
      }).finally(()=>{
        if(s.epoch!==epoch)return;
        s.running=null; s.signal=null;
        this.changed();
      });
    s.running=job;
    this.changed();
    return job;
  }
  hint(index) {
    const s=this.entries[index];
    if(!s||s.error==='limited')return;
    s.due=Math.min(s.due,Math.max(this.now()+700,s.lastTry+30_000));
  }
  // Call on visibility/heartbeat. A hidden desktop does not start new readers.
  tick({visible=false,working=false,opened=[]}={}) {
    const t=this.now();
    if(this.closed)return;
    if(t<this.previous-5000||t-this.previous>5*MINUTE) {
      for(const e of this.entries) {
        this.invalidate(e.index);
        e.lastTry=-Infinity;
      }
    }
    this.previous=t;
    if(!visible)return;
    for (const s of this.entries) {
      if(!s.error && ((working&&s.index===0)||opened.includes(s.index))) {
        s.due=Math.min(s.due,Math.max(s.lastTry,s.snapshot?.at??0)+MINUTE);
      }
      if(t>=s.due)this.refresh(s.index,'auto');
    }
  }
  clear() {
    // Late responses may have been sent before the user's clear action.
    for(const s of this.entries){
      if(s.running){s.epoch++;s.signal?.abort();s.running=null;s.signal=null;}
      this.journal.pause(s.index);
      s.due=this.now()+MINUTE;
    }
    const ok=this.journal.clear();
    this.changed();
    return ok;
  }
  project(hours=3) {
    const now=this.now(), cutoff=now-([3,24,168].includes(hours)?hours:3)*60*MINUTE;
    const profiles=this.entries.map(s=>{
      const duplicate=s.index===1&&s.identity?.known&&this.entries[0].identity?.id===s.identity.id;
      const error=duplicate?'duplicate':s.error;
      const snap=s.snapshot;
      const groups=!snap||duplicate?[]:snap.groups.map((g,i)=>{
        const blocked=g.blocked||snap.allowed===false;
        const label=labelGroup(g.key,i);
        const name=snap.groups.some((other,j)=>j!==i&&labelGroup(other.key,j)===label)?label+' · '+(i+1):label;
        return {name,blocked,windows:g.windows.map(w=>{
          const live=!error&&usable(w,now);
          const hist=this.journal.view(s.index,s.identity,g,w,now);
          return {mins:w.mins,at:w.at,reset:w.reset,left:live?w.left:null,
            points:hist.filter(p=>p[0]>=cutoff),
            rate:live&&w.mins&&w.key==='m'+w.mins?rate(hist,now,blocked):null};
        })};
      });
      return {slot:s.index,error,busy:!!s.running,at:snap?.at||0,allowed:snap?.allowed??null,
        next:Math.max(s.lastTry+COOLDOWN,error==='limited'?s.due:0),
        available:!!(s.verified&&!duplicate),known:!!s.identity?.known,stable:!!s.identity?.stable,groups};
    });
    return {profiles,kept:this.journal.keep,warning:this.journal.warning};
  }
  dispose() {
    this.closed=true;
    for (const s of this.entries) {
      ++s.epoch; s.signal?.abort(); s.snapshot=null; s.identity=null;
    }
    this.journal.flush();
    this.journal.rows.clear();
    this.journal.live.clear();
  }
}
