/* WCE · Codex quota island · GPL-3.0-only · 2026-12-30.
 * The only contract between the account reader and the view is defined here.
 * Monetary, reset-credit, plan and account fields never enter a renderer. */
export const MINUTE = 60_000;
export const RETAIN = 7 * 24 * 60 * MINUTE;
export const STALE = 5 * MINUTE;
export const GAP = 5 * MINUTE;
const integer = Number.isSafeInteger;
const record = v => v && typeof v === 'object' && !Array.isArray(v);
const validGroup = k => typeof k === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(k);
const pct = v => integer(v) && v >= 0 && v <= 100;
const slots = ['primary','secondary'];

function parseWindow(raw, slot, at) {
  if (!record(raw)) return null;
  const {usedPercent, windowDurationMins:duration, resetsAt} = raw;
  const mins = integer(duration) && duration > 0 && duration <= 5_256_000 ? duration : null;
  const reset = integer(resetsAt) && resetsAt > 0 && resetsAt < 253402300800
    ? resetsAt * 1000 : null;
  return {slot, key:mins ? 'm'+mins : 'unknown-'+slot, mins,
    left:pct(usedPercent) ? 100-usedPercent : null, reset, at};
}

function parseGroup(key, raw, at) {
  if (!record(raw) || !validGroup(key)) return null;
  const windows = slots.map(slot => parseWindow(raw[slot],slot,at)).filter(Boolean);
  if (windows.length===2 && windows[0].key===windows[1].key) {
    for (const w of windows) w.key+='-'+w.slot;
  }
  windows.sort((a,b)=>(a.mins??Infinity)-(b.mins??Infinity));
  return {key, windows, blocked:raw.spendControlReached===true ||
    (typeof raw.rateLimitReachedType==='string' && raw.rateLimitReachedType.length>0)};
}

// Full snapshots replace the complete set. Never add the single-bucket alias.
export function normalize(read, at=Date.now()) {
  if (!record(read) || !integer(at) || at<1) throw Error('invalid-snapshot');
  const map = read.rateLimitsByLimitId;
  let entries = record(map) ? Object.entries(map) : [];
  if (!entries.length && record(read.rateLimits)) {
    entries = [[read.rateLimits.limitId ?? 'codex',read.rateLimits]];
  }
  const groups = entries.map(([k,v])=>parseGroup(k,v,at)).filter(Boolean);
  if (!groups.length) throw Error('invalid-snapshot');
  groups.sort((a,b)=>Number(b.key==='codex')-Number(a.key==='codex'));
  return {at, allowed:typeof read.ordinaryUsageAllowed==='boolean'?read.ordinaryUsageAllowed:null,
    groups:groups.slice(0,24)};
}

// Use only with a verified, same-owner transport. A desktop notification from
// another connection is an invalidation hint, never a replacement snapshot.
export function applyUpdate(state, notice, at) {
  const update=notice?.rateLimits;
  if (!state || !validGroup(update?.limitId) || !integer(at) || at<state.at) return null;
  const i=state.groups.findIndex(g=>g.key===update.limitId);
  if (i<0) return null;
  const group=state.groups[i], windows=[...group.windows];
  const delta=parseGroup(update.limitId,update,at);
  if (!delta?.windows.length) return null;
  for (const w of delta.windows) {
    const j=windows.findIndex(old=>old.key===w.key);
    if (j<0 || !w.mins || w.left===null || w.key.includes('-')) return null;
    const old=windows[j];
    if (old.reset && (old.reset<=at || (w.reset && w.reset!==old.reset))) return null;
    windows[j]={...old,at,left:w.left,reset:w.reset??old.reset};
  }
  const groups=state.groups.slice();
  groups[i]={...group,windows,blocked:group.blocked||delta.blocked};
  return {...state,at,groups};
}

export function usable(w, now) {
  return !!w && pct(w.left) && now>=w.at-5000 && now-w.at<STALE &&
    (!w.reset || w.reset>now);
}

export function windowLabel(mins, long=false) {
  if (mins===10080) return long?'周额度':'周';
  if (!mins) return long?'周期未知':'未知';
  if (!(mins%1440)) return mins/1440+(long?' 天':'d');
  if (!(mins%60)) return mins/60+(long?' 小时':'h');
  return mins+(long?' 分钟':'m');
}

// One point is [sample time ms, remaining %, next reset ms or 0, break before].
// Never interpolate across unobserved data, an allowance increase or a reset.
export function cut(prev, next) {
  return !prev || !!next[3] || next[0]<=prev[0] || next[0]-prev[0]>GAP ||
    (prev[2] && next[0]>=prev[2]) || prev[2]!==next[2] || next[1]>prev[1];
}
export function rate(points, now, blocked=false) {
  const end=points.at(-1);
  if (!end || end[0]>now+5000 || now-end[0]>=STALE || !end[2] || end[2]<=now) return null;
  let i=points.length-1;
  while (i>0 && end[0]-points[i-1][0]<=60*MINUTE && !cut(points[i-1],points[i])) --i;
  const first=points[i], span=end[0]-first[0], count=points.length-i;
  if (count<3 || span<10*MINUTE) return null;
  const drop=first[1]-end[1], perHour=drop*60*MINUTE/span;
  const result={minutes:Math.round(span/MINUTE),perHour,eta:null};
  if (blocked || count<6 || span<30*MINUTE || drop<3 || end[1]===0) return result;
  let drops=0, max=0, mid=first;
  for (let j=i+1;j<points.length;j++) {
    const d=points[j-1][1]-points[j][1];
    if (d>0) drops++;
    max=Math.max(d,max);
    if (Math.abs(end[0]-points[j][0]-span/2)<Math.abs(end[0]-mid[0]-span/2)) mid=points[j];
  }
  if (drops<3 || max>drop*.55 || mid===first || mid===end) return result;
  const a=(first[1]-mid[1])/(mid[0]-first[0]), b=(mid[1]-end[1])/(end[0]-mid[0]);
  if (Math.min(a,b)*2<Math.max(a,b)) return result;
  const eta=end[0]+end[1]*span/drop;
  if (eta>now && eta<end[2] && eta-now<24*60*MINUTE) result.eta=Math.round(eta);
  return result;
}

// Bound SVG complexity for a long history. Retain both ends of each segment,
// its extrema and all discontinuities. The cursor uses original observations.
export function reduceForPlot(points, pixels) {
  if (points.length<=pixels*2) return points;
  const base=points[0][0], scale=pixels/Math.max(1,points.at(-1)[0]-base);
  const out=[];
  let start=0;
  while(start<points.length) {
    const x=Math.floor((points[start][0]-base)*scale);
    let lo=start,hi=start,j=start+1;
    for(;j<points.length && Math.floor((points[j][0]-base)*scale)===x &&
       !cut(points[j-1],points[j]);j++) {
      if(points[j][1]<points[lo][1])lo=j;
      if(points[j][1]>points[hi][1])hi=j;
    }
    for(const idx of new Set([start,Math.min(lo,hi),Math.max(lo,hi),j-1])) out.push(points[idx]);
    start=j;
  }
  return out;
}
