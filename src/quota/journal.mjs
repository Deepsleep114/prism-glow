/* WCE · Codex quota island · GPL-3.0-only · 2026-12-30. */
import {createHmac, randomBytes} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {cut, RETAIN, usable} from './model.mjs';

const maxFile=8*1024*1024, maxRows=120000, perSeries=12000;
const filename='observations-v1.json';
const hex=/^[0-9a-f]{64}$/;
const safePoint=p=>Array.isArray(p)&&p.length===4&&p.every(Number.isSafeInteger)&&
  p[0]>0&&p[1]>=0&&p[1]<=100&&(p[2]===0||p[2]>p[0])&&(p[3]===0||p[3]===1);

function inspectDir(dir) {
  const entry=fs.lstatSync(dir,{throwIfNoEntry:false});
  if(entry && (!entry.isDirectory()||entry.isSymbolicLink()))throw Error('unsafe-directory');
}
function inspectFile(file) {
  const entry=fs.lstatSync(file,{throwIfNoEntry:false});
  if(entry && (!entry.isFile()||entry.isSymbolicLink()||entry.nlink>1))throw Error('unsafe-file');
  return entry;
}
export function clearSaved(dir) {
  inspectDir(dir);
  const file=path.join(dir,filename);
  if(inspectFile(file))fs.unlinkSync(file);
  // A crash before rename may have left an anonymous temporary copy.
  if (fs.existsSync(dir)) for (const item of fs.readdirSync(dir)) {
    if (/^observations-v1\.[a-f0-9]{24}\.tmp$/.test(item)) {
      const f=path.join(dir,item);
      if (inspectFile(f)) fs.unlinkSync(f);
    }
  }
}

// Privacy by projection. No raw responses or profile paths in the on-disk schema.
// The path alone never establishes an identity. Account and workspace must both
// be known to reload an old series. An interrupted observation ends its segment.
export class Journal {
  constructor({dir=null,keep=false,now=Date.now()}={}) {
    this.dir=dir;
    this.keep=keep&&!!dir;
    this.salt=randomBytes(32).toString('hex');
    this.rows=new Map();
    this.live=new Map();
    this.warning='';
    this.dirty=false;
    if (this.keep) this.load(now);
  }
  load(now) {
    try {
      inspectDir(this.dir);
      const file=path.join(this.dir,filename);
      const st=inspectFile(file);
      if (!st) return;
      if(st.size>maxFile)throw Error('oversize');
      const obj=JSON.parse(fs.readFileSync(file,'utf8'));
      if(obj?.v!==1 || !hex.test(obj.salt) || !Array.isArray(obj.series) ||
         obj.series.length>512 || typeof obj.salt!=='string')throw Error('bad-version');
      const rows=new Map();
      let total=0;
      for(const row of obj.series) {
        if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||!hex.test(row[0])||
            rows.has(row[0])||!Array.isArray(row[1])||row[1].length>perSeries||
            (total+=row[1].length)>maxRows)throw Error('bad-row');
        if(!row[1].every((p,i)=>safePoint(p)&&(!i||p[0]>row[1][i-1][0])))throw Error('bad-time');
        const points=row[1].filter(p=>p[0]>=now-RETAIN&&p[0]<=now+5000);
        if (points.length) rows.set(row[0],{points,persist:true});
        if (points.length!==row[1].length) this.dirty=true;
      }
      this.salt=obj.salt;
      this.rows=rows;
      if(this.dirty)this.flush();
    } catch {
      // Never replace a prior file after an interrupted or invalid read.
      this.keep=false;this.warning='read';
    }
  }
  flush() {
    if (!this.dirty||!this.keep) return;
    let tmp;
    try {
      inspectDir(this.dir);
      fs.mkdirSync(this.dir,{recursive:true,mode:0o700});
      const file=path.join(this.dir,filename);
      inspectFile(file);
      const series=[];
      for(const [key,row] of this.rows) if(row.persist&&row.points.length) series.push([key,row.points]);
      const json=JSON.stringify({v:1,salt:this.salt,series});
      if(Buffer.byteLength(json)>maxFile)throw Error('oversize');
      const name=path.join(this.dir,'observations-v1.'+randomBytes(12).toString('hex')+'.tmp');
      const fd=fs.openSync(name,'wx',0o600);
      tmp=name;
      try{ fs.writeFileSync(fd,json);fs.fsyncSync(fd); }finally{ fs.closeSync(fd); }
      fs.renameSync(tmp,file);
      this.dirty=false;
      this.warning='';
    } catch {
      if (tmp) try { fs.unlinkSync(tmp); }catch{}
      this.warning='write';
    }
  }
  clear() {
    this.rows.clear();
    this.live.clear();
    this.salt=randomBytes(32).toString('hex');
    this.dirty=false;
    this.warning='';
    if(this.dir)try{ clearSaved(this.dir); }catch{ this.keep=false;this.warning='clear'; }
    return !this.warning;
  }
  key(slot,owner,group,w) {
    return createHmac('sha256',this.salt).update(JSON.stringify([slot,owner,group.key,w.key])).digest('hex');
  }
  pause(slot) { this.live.delete(slot); }
  prune(now) {
    let total=0;
    for (const [id,row] of this.rows) {
      const points=row.points;
      let i=0;
      while (i<points.length&&points[i][0]<now-RETAIN)i++;
      if(i){ points.splice(0,i); this.dirty||=row.persist; }
      if(!points.length)this.rows.delete(id);
      total+=points.length;
    }
    if(total>maxRows||this.rows.size>512){
      const ordered=[...this.rows].sort((a,b)=>a[1].points.at(-1)[0]-b[1].points.at(-1)[0]);
      for (const [id,row] of ordered) {
        if (total<=maxRows&&this.rows.size<=512)break;
        this.rows.delete(id); total-=row.points.length; this.dirty||=row.persist;
      }
    }
  }
  record(slot,identity,snapshot) {
    const before=this.live.get(slot)??new Set(), next=new Set();
    for(const g of snapshot.groups) for(const w of g.windows){
      if(!usable(w,snapshot.at))continue;
      const key=this.key(slot,identity.id,g,w);
      const persist=!!(this.keep&&identity.stable&&w.mins&&w.key==='m'+w.mins);
      if(!this.rows.has(key))this.rows.set(key,{points:[],persist});
      const row=this.rows.get(key), pts=row.points;
      const prev=pts.at(-1);
      if (prev && prev[0]>w.at)continue;
      next.add(key);
      if (prev && prev[0]===w.at && prev[1]===w.left && prev[2]===(w.reset||0))continue;
      if (prev && prev[0]===w.at) pts.pop();
      const p=[w.at,w.left,w.reset||0,0];
      p[3]=Number(!before.has(key)||cut(pts.at(-1),p));
      pts.push(p);
      if (pts.length>perSeries)pts.splice(0,pts.length-perSeries);
      this.dirty||=persist;
    }
    this.live.set(slot,next);
    this.prune(snapshot.at);
  }
  view(slot,identity,group,w,now) {
    const pts=this.rows.get(this.key(slot,identity.id,group,w))?.points??[];
    return pts.filter(p=>p[0]>=now-RETAIN && p[0]<=now+5000);
  }
}
