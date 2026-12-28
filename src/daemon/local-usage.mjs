/* Prism Glow · 2026-12-28 · GPL-3.0-only
 * No database, cache or remote queries. Process individual usage entries, never
 * thread totals. Only bounded, per-model counts make it back to the renderer. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const MAX_LINE = 16 * 1024;
const MARKER = Buffer.from('"token_usage_record"');
const count = n => Number.isSafeInteger(n) && n >= 0;
const localDay = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
const fields = ['input', 'cached', 'output', 'reasoning', 'requests'];
const zero = () => ({input:0, cached:0, output:0, reasoning:0, requests:0});
const plus = (to, row) => { for (const k of fields) to[k] += row[k]; };
const total = r => r.input + r.output;
const validName = s => typeof s === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,63}$/i.test(s)
  && !/^(?:sk-|ghp_|github_pat_)/i.test(s);

// Split on bytes. Even a multi-megabyte embedded image has constant memory cost.
// Never deserialize a message, user instruction, tool result or turn context.
async function visit(file, consume, buffer) {
  const handle = await fs.open(file, 'r');
  try {
    let remaining = (await handle.stat()).size;
    let pending = Buffer.alloc(0), discard = false;
    while (remaining > 0) {
      const {bytesRead:n} = await handle.read(buffer, 0, Math.min(remaining, buffer.length), null);
      if (!n) break;
      remaining -= n;
      const chunk = buffer.subarray(0,n);
      let i = 0;
      while (i < n) {
        let j = chunk.indexOf(10, i);
        const tail = j === -1;
        if (tail) j = n;
        if (j - i + pending.length > MAX_LINE) discard = true;
        if (!discard) {
          const part = chunk.subarray(i,j);
          const row = pending.length ? Buffer.concat([pending,part]) : part;
          if (tail && remaining > 0) pending = Buffer.from(row);
          else if (row.subarray(0,200).includes(MARKER)) consume(row);
        }
        if (!tail) { pending = Buffer.alloc(0); discard = false; }
        i = j + 1;
      }
    }
  } finally { await handle.close(); }
}

// Only visit the Codex sessions/YYYY/MM/DD and archived_sessions trees.
// Paths are never accepted from a renderer. Skip junctions and symlinks.
export async function readLocalUsage(root, now = new Date()) {
  const end = localDay(now);
  const spans = [1,7,30].map(days => ({days, totals:zero(), models:new Map(), trend:Array(days).fill(0)}));
  const seen = new Set(), buffer = Buffer.allocUnsafe(512 * 1024);
  let skipped = 0, invalid = 0, files = 0, bytes = 0, partial = false;
  function accept(raw) {
    const line=raw.toString('utf8');
    if (!/^\s*\{\s*(?:"timestamp"\s*:\s*"[^"\\]{10,45}"\s*,\s*)?(?:"ordinal"\s*:\s*\d+\s*,\s*)?"type"\s*:\s*"token_usage_record"\s*[,}]/.test(line)) return;
    let obj;
    try { obj=JSON.parse(line); } catch { invalid++; return; }
    if (obj.type !== 'token_usage_record') return;
    const date=new Date(obj.timestamp);
    if (typeof obj.timestamp !== 'string' || !Number.isFinite(date.getTime())) { invalid++; return; }
    const age=end-localDay(date);
    if (age<0 || age>=30) return;
    const payload=obj.payload, u=payload?.usage, id=payload?.response_id;
    const input=u?.input_tokens, output=u?.output_tokens;
    const cached=u?.cached_input_tokens ?? 0, reasoning=u?.reasoning_output_tokens ?? 0;
    if (![input, output, cached, reasoning].every(count) || cached>input || reasoning>output ||
        !count(input+output) || !count(total(spans[2].totals)+input+output) ||
        typeof id!=='string' || !id.length || id.length>256) { invalid++; return; }
    if (seen.has(id) || !input && !output) return;
    if (seen.size>=500000) { partial=true; return; }
    seen.add(id);
    const name=validName(payload.model) ? payload.model : '';
    const row={input,output,cached,reasoning,requests:1};
    for (const span of spans) {
      if (age>=span.days) continue;
      plus(span.totals,row);
      span.trend[span.days-age-1]+=input+output;
      const model=span.models.has(name) || span.models.size<128 ? name : '';
      if (!span.models.has(model)) span.models.set(model,zero());
      plus(span.models.get(model),row);
    }
  }
  async function walk(dir, depth=0) {
    let entries;
    try {
      const st=await fs.lstat(dir);
      if (!st.isDirectory() || st.isSymbolicLink()) { skipped++; return; }
      entries=await fs.readdir(dir,{withFileTypes:true});
    } catch (e) { if (depth || e.code!=='ENOENT') skipped++; return; }
    for (const entry of entries.sort((a,b)=>b.name.localeCompare(a.name))) {
      if (partial) return;
      if (entry.isSymbolicLink()) { skipped++; continue; }
      const full=path.join(dir,entry.name);
      if (entry.isDirectory() && depth<3 && /^\d{2,4}$/.test(entry.name)) {
        await walk(full,depth+1);
      } else if (entry.isFile() && /^rollout-[a-z0-9._-]+\.jsonl$/i.test(entry.name)) {
        try {
          const stat=await fs.lstat(full);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1) { skipped++; continue; }
          if (localDay(stat.mtime)<end-29) continue;
          if (files>=20000 || bytes+stat.size>16*1024**3) { partial=true; break; }
          files++; bytes+=stat.size;
          await visit(full,accept,buffer);
        } catch { skipped++; }
      }
    }
  }
  // An explicitly configured CODEX_HOME is resolved by the daemon.
  const top=await fs.lstat(root).catch(()=>null);
  if (top?.isDirectory() && !top.isSymbolicLink()) {
    for (const sub of ['sessions','archived_sessions']) await walk(path.join(root,sub));
  } else if (top) skipped++;
  return {at:now.getTime(), partial:partial || skipped>0 || invalid>0, spans:spans.map(s=>({
    ...s, models:[...s.models].map(([name,row])=>({name,...row})).sort((a,b)=>total(b)-total(a))
  }))};
}

if (!isMainThread && workerData?.kind==='glow-count') {
  readLocalUsage(workerData.root).then(data=>parentPort.postMessage(data),
    ()=>parentPort.postMessage({error:'read'}));
}

export function scanInWorker(root) {
  return new Promise(resolve=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{kind:'glow-count',root},execArgv:[]});
    const timer=setTimeout(()=>{ resolve({error:'timeout'}); void worker.terminate(); },60000);
    worker.once('message',data=>{clearTimeout(timer); resolve(data);});
    worker.once('error',()=>{clearTimeout(timer); resolve({error:'read'});});
    worker.once('exit',()=>{clearTimeout(timer); resolve({error:'read'});});
  });
}
