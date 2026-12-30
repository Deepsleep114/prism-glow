/* Prism Glow · Modified 2026-12-31 · GPL-3.0-only
 * No database, cache or remote queries. Process individual usage entries, never
 * thread totals. Only bounded, per-model counts make it back to the renderer. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const MAX_LINE = 64 * 1024;
const MAX_FILES = 20000;
const MAX_BYTES = 16 * 1024 ** 3;
const MAX_MODELS = 128;
const WORKER_TIMEOUT_MS = 60000;
const TYPE = Buffer.from('type');
const MARKER = Buffer.from('token_usage_record');
const OTHER = Symbol('overflow');
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const localDay = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
const fields = ['input', 'cached', 'output', 'reasoning', 'requests'];
const zero = () => ({ input: 0, cached: 0, output: 0, reasoning: 0, requests: 0 });
const plus = (to, row) => {
  for (const k of fields) to[k] += row[k];
};
const total = (r) => r.input + r.output;
const validName = (s) =>
  typeof s === 'string' &&
  /^[a-z0-9][a-z0-9._:/-]{0,63}$/i.test(s) &&
  !/^(?:sk-|ghp_|github_pat_)/i.test(s);
// Windows Node 22.16 can report dev=0 by path and a volume ID by handle.
const sameFile = (a, b) =>
  a.ino === b.ino &&
  (a.dev === b.dev || (process.platform === 'win32' && (a.dev === 0 || b.dev === 0)));

// Account for the date written in the record *before* applying its UTC offset.
// Date.parse alone silently carries dates like 2026-02-29 into the next month.
function recordDate(value) {
  if (typeof value !== 'string') return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ]|$)/.exec(value);
  if (!parts) return null;
  const year = Number(parts[1]),
    month = Number(parts[2]),
    day = Number(parts[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const limit = month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
  if (month < 1 || month > 12 || day < 1 || day > limit) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

// Compare the top-level "type" key and value on bytes. The only retained state
// for an oversized row is JSON nesting, string escapes and a comparison cursor.
// A quoted example or a nested usage object in a message must never opt it in.
function usageType(bytes, s = { depth: 0 }) {
  if (s.found !== undefined) return s.found;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (s.quoted) {
      if (s.escape) {
        s.escape = false;
        continue;
      }
      if (b === 92) {
        s.escape = true;
        s.match = null;
        continue;
      } // backslash
      if (b !== 34) {
        if (s.match && s.match[s.pos++] !== b) s.match = null;
        continue;
      }
      s.quoted = false;
      if (s.depth === 1) {
        if (!s.value) s.typeKey = s.match === TYPE && s.pos === TYPE.length;
        else if (s.typeKey) return (s.found = s.match === MARKER && s.pos === MARKER.length);
      }
    } else if (b === 34) {
      s.quoted = true;
      s.pos = 0;
      s.match = s.depth !== 1 ? null : !s.value ? TYPE : s.typeKey ? MARKER : null;
    } else if (b === 123 || b === 91) {
      // { [
      if (!s.depth && b === 91) return (s.found = false);
      s.depth++;
    } else if (b === 125 || b === 93) {
      // } ]
      if (--s.depth === 0) return (s.found = false);
    } else if (s.depth === 1 && b === 58)
      s.value = true; // :
    else if (s.depth === 1 && b === 44) s.value = s.typeKey = false; // ,
  }
}

// Split on bytes. Even a multi-megabyte embedded image has constant memory cost.
// Never deserialize a message, user instruction, tool result or turn context.
async function visit(file, stat, consume, buffer, exhausted) {
  const handle = await fs.open(file, 'r');
  try {
    const current = await handle.stat();
    if (!current.isFile() || current.nlink !== 1 || !sameFile(current, stat)) return 1;
    let remaining = stat.size,
      skipped = 0,
      pending = null,
      oversized = null;
    while (remaining > 0 && !exhausted()) {
      const { bytesRead: n } = await handle.read(
        buffer,
        0,
        Math.min(remaining, buffer.length),
        null,
      );
      if (!n) return skipped + 1;
      remaining -= n;
      const chunk = buffer.subarray(0, n);
      let i = 0;
      while (i < n) {
        let j = chunk.indexOf(10, i);
        const end = j !== -1 || !remaining;
        if (j === -1) j = n;
        const part = chunk.subarray(i, j);
        // Allow a trailing CR, even when the next LF lands in a new buffer.
        const size = part.length + (pending?.length || 0);
        if (
          !oversized &&
          size > MAX_LINE &&
          (size !== MAX_LINE + 1 || (part.at(-1) ?? pending?.at(-1)) !== 13)
        ) {
          oversized = { depth: 0 };
          if (pending) usageType(pending, oversized);
        }
        if (oversized) {
          if (usageType(part, oversized) && end) skipped++;
        } else {
          const row = pending ? Buffer.concat([pending, part]) : part;
          if (!end) pending = Buffer.from(row);
          else if (row.includes(MARKER) && usageType(row) && consume(row) === false) return skipped;
        }
        if (end) pending = oversized = null;
        i = j + 1;
      }
    }
    return skipped;
  } finally {
    await handle.close();
  }
}

// Only visit the Codex sessions/YYYY/MM/DD and archived_sessions trees.
// Paths are never accepted from a renderer. Skip junctions and symlinks.
export async function readLocalUsage(root, now = new Date(), daysOnly = false) {
  const end = localDay(now);
  const activity = daysOnly ? new Map() : null;
  const spans = [1, 7, 30].map((days) => ({
    days,
    totals: zero(),
    models: new Map(),
    trend: Array(days).fill(0),
  }));
  const seen = new Set(),
    buffer = Buffer.allocUnsafe(512 * 1024),
    older = [];
  let skipped = 0,
    invalid = 0,
    files = 0,
    bytes = 0,
    partial = false;
  // Leave room to return the partial snapshot before the worker is terminated.
  const deadline = performance.now() + WORKER_TIMEOUT_MS - 2000;
  function exhausted() {
    if (performance.now() >= deadline) partial = true;
    return partial;
  }
  function accept(raw) {
    let obj;
    try {
      obj = JSON.parse(raw.toString('utf8'));
    } catch {
      invalid++;
      return;
    }
    if (obj.type !== 'token_usage_record') return;
    const date = recordDate(obj.timestamp);
    if (!date) {
      invalid++;
      return;
    }
    const age = end - localDay(date);
    if (age < 0 || age >= (activity ? 3660 : 30)) return;
    const payload = obj.payload,
      u = payload?.usage,
      id = payload?.response_id;
    const input = u?.input_tokens,
      output = u?.output_tokens;
    const cached = u?.cached_input_tokens ?? 0,
      reasoning = u?.reasoning_output_tokens ?? 0;
    if (
      ![input, output, cached, reasoning].every(count) ||
      cached > input ||
      reasoning > output ||
      !count(input + output) ||
      !count(total(spans[2].totals) + input + output) ||
      typeof id !== 'string' ||
      id.length > 256 ||
      !id.trim()
    ) {
      invalid++;
      return;
    }
    if (seen.has(id) || (!input && !output)) return;
    if (seen.size >= 500000) {
      partial = true;
      return false;
    }
    seen.add(id);
    // Separate opt-in view for the quota companion. Do not send per-model
    // names, file paths, response IDs, message contents or raw rows to it.
    if (activity) {
      const date = new Date((end - age) * 86400000).toISOString().slice(0, 10);
      const next = (activity.get(date) || 0) + input + output;
      if (count(next)) activity.set(date, next);
      else invalid++;
      return;
    }
    const name = validName(payload.model) ? payload.model : '';
    const row = { input, output, cached, reasoning, requests: 1 };
    for (const span of spans) {
      if (age >= span.days) continue;
      plus(span.totals, row);
      span.trend[span.days - age - 1] += input + output;
      const models = span.models;
      // Unspecified and overflow have separate buckets outside the named limit.
      const named = models.size - Number(models.has('')) - Number(models.has(OTHER));
      const model = name && !models.has(name) && named >= MAX_MODELS ? OTHER : name;
      if (!models.has(model)) models.set(model, zero());
      plus(models.get(model), row);
    }
  }
  // Old mtimes only affect priority. Copies/restores can preserve a timestamp
  // that predates the responses inside. Visit recent sessions and archives first.
  async function scanFile(full, deferred) {
    try {
      const stat = await fs.lstat(full);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
        skipped++;
        return;
      }
      if (deferred && !sameFile(stat, deferred)) {
        skipped++;
        return;
      }
      if (files >= MAX_FILES) {
        partial = true;
        return;
      }
      if (!deferred && localDay(stat.mtime) < end - 29) {
        if (older.length < MAX_FILES - files) older.push({ full, ino: stat.ino, dev: stat.dev });
        else skipped++;
        return;
      }
      if (bytes + stat.size > MAX_BYTES) {
        skipped++;
        return;
      }
      files++;
      bytes += stat.size;
      skipped += await visit(full, stat, accept, buffer, exhausted);
    } catch {
      skipped++;
    }
  }
  async function walk(dir, depth = 0) {
    if (exhausted()) return;
    let entries;
    try {
      const st = await fs.lstat(dir);
      if (!st.isDirectory() || st.isSymbolicLink()) {
        skipped++;
        return;
      }
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (e) {
      if (depth || e.code !== 'ENOENT') skipped++;
      return;
    }
    for (const entry of entries.sort((a, b) => b.name.localeCompare(a.name))) {
      if (exhausted()) return;
      if (entry.isSymbolicLink()) {
        skipped++;
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth < 3 && /^\d{2,4}$/.test(entry.name)) {
        await walk(full, depth + 1);
      } else if (entry.isFile() && /^rollout-[a-z0-9._-]+\.jsonl$/i.test(entry.name)) {
        await scanFile(full);
      }
    }
  }
  // An explicitly configured CODEX_HOME is resolved by the daemon.
  const top = await fs.lstat(root).catch((e) => {
    if (e.code !== 'ENOENT') skipped++;
    return null;
  });
  if (top?.isDirectory() && !top.isSymbolicLink()) {
    for (const sub of ['sessions', 'archived_sessions']) await walk(path.join(root, sub));
    for (const deferred of older) {
      if (exhausted()) break;
      await scanFile(deferred.full, deferred);
    }
  } else if (top) skipped++;
  if (activity) return {
    at: now.getTime(),
    partial: partial || skipped > 0 || invalid > 0,
    days: [...activity.keys()].sort().map((date) => ({date, count: activity.get(date)})),
  };
  return {
    at: now.getTime(),
    partial: partial || skipped > 0 || invalid > 0,
    spans: spans.map((s) => ({
      ...s,
      models: [...s.models]
        .map(([name, row]) =>
          name === OTHER ? { name: 'Other models', overflow: true, ...row } : { name, ...row },
        )
        .sort((a, b) => total(b) - total(a)),
    })),
  };
}

if (!isMainThread && ['glow-count','quota-days'].includes(workerData?.kind)) {
  readLocalUsage(workerData.root, new Date(), workerData.kind === 'quota-days').then(
    (data) => parentPort.postMessage(data),
    () => parentPort.postMessage({ error: 'read' }),
  );
}

export function scanInWorker(root, {daysOnly = false, signal} = {}) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve({error:'aborted'});
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { kind: daysOnly ? 'quota-days' : 'glow-count', root },
      execArgv: [],
    });
    const stop = () => { void worker.terminate(); };
    signal?.addEventListener('abort', stop, {once:true});
    const timer = setTimeout(() => {
      resolve({ error: 'timeout' });
      void worker.terminate();
    }, WORKER_TIMEOUT_MS);
    worker.once('message', (data) => {
      clearTimeout(timer);
      resolve(data);
    });
    worker.once('error', () => {
      clearTimeout(timer);
      resolve({ error: 'read' });
    });
    worker.once('exit', () => {
      signal?.removeEventListener('abort', stop);
      clearTimeout(timer);
      resolve({ error: 'read' });
    });
  });
}
