/* Prism Glow · GPL-3.0-only · Modified 2026-12-28. */
// SPDX-License-Identifier: GPL-3.0-only
// Modified 2026-12-27 for Source Wallpapers 1.0.1.
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { windowedVideo } from './webm.mjs';
import { movie, mount, controls } from './renderer.mjs';
import { preferenceStore, restoreRequested, quality, sceneSize } from './preferences.mjs';
import { catalog, isolate, checkedMovie, checkWebProject } from './library.mjs';
import { rainGlass } from './rain.mjs';
import { relay, encoderPath } from './hardware.mjs';
import { capture, sceneRunning } from './windows.mjs';

// Named pipes can split the length prefix or pack several frames into a read.
export function frameReader(limit=4000000) {
  const prefix = Buffer.alloc(4);
  let target = prefix,
    used = 0;
  return function read(chunk, emit) {
    let offset = 0;
    while (offset < chunk.length) {
      const n = Math.min(target.length - used, chunk.length - offset);
      chunk.copy(target, used, offset, offset + n);
      used += n;
      offset += n;
      if (used !== target.length) continue;
      used = 0;
      if (target === prefix) {
        const length = prefix.readUInt32LE();
        if (length < 2 || length > limit) throw Error('Invalid frame length');
        target = Buffer.allocUnsafe(length);
      } else {
        emit(target);
        target = prefix;
      }
    }
  };
}
// A visible, unfocused Codex session may open with pause-on-blur set.
// Present a still before going idle, while a fully hidden window does no work.
export function scenePacing(a,eco,fps) {
  if (a.hidden || (a.paused && a.frames && !eco)) return { idle:true, rate:0 };
  if (eco) return { idle:false, rate:24 };
  return { idle:false, rate:a.focus ? fps : 8 };
}
// The main window alone owns the decoder, audio and optional scene process.
// A failed helper must not interfere with the daemon's regular UI polling.
export function createEngine(
  root,
  { platform = process.platform, scan = catalog, isRunning = sceneRunning, accelerator = encoderPath } = {},
) {
  let owner,
    absent = false;
  const seen = new WeakSet();
  async function stop() {
    const old = owner;
    if (!old) return;
    old.stopped = true;
    old.abort.abort();
    // Leave room for the main daemon to dispose the dock before its deadline.
    await Promise.race([old.done, wait(6000, undefined, { ref: false })]);
  }
  function attach(entry, manual = false) {
    if (platform !== 'win32' || !entry || owner || absent || entry.session.closed || !entry.ready) return;
    if (!manual && (seen.has(entry) || !restoreRequested(root))) {
      seen.add(entry);
      return;
    }
    seen.add(entry);
    const task = (owner = { entry, isRunning, accelerator, stopped: false, abort: new AbortController() });
    task.done = run(task, root, scan)
      .catch(() => {})
      .finally(() => {
        if (!task.stopped && task.empty) absent = true;
        if (task.mounted && !task.stopped) seen.delete(entry);
        if (owner === task) owner = null;
      });
    return task.done;
  }
  function save(entry, msg) {
    if (owner?.entry !== entry || owner.stopped) return;
    try {
      owner.store?.save(msg);
    } catch {}
  }
  return { attach, open: (entry) => attach(entry, true), stop, save };
}
async function run(task, root, scan) {
  const s = task.entry.session;
  const running = () => !task.stopped && task.entry.ready && !s.closed;
  const all = await scan(root, task.abort.signal).catch(() => []);
  if (!running()) return;
  if (!all.length) {
    task.empty = true;
    return;
  }
  const cards = all.map(({ id, title, thumb, kind, audio, web, webEngine, rain, inherited, resolution }) =>
    ({ id, title, thumb, kind, audio, web, webEngine, rain, inherited, resolution }));
  const store = (task.store = preferenceStore(root, all));

  let current,
    feed,
    transfer,
    failed = false,
    owned = false,
    audioError = false,
    loaded = false;
  // Only the selected file crosses the verified Prism connection. Discard
  // in-flight chunks when a selection changes. No listener or local file URL.
  function sendFile(item, rev, music = false) {
    const range = item.track;
    const stream = (transfer = fs.createReadStream(music ? item.music : item.file || item.pkg, {
      highWaterMark: 512 * 1024,
      ...(range ? { start: range.start, end: range.start + range.length - 1 } : {}),
    }));
    loaded = !item.music || music;
    (async () => {
      for await (const chunk of stream) {
        if (transfer !== stream || !running()) return;
        const ok = await s.evaluate(
          'window.__codexPrismEngineMedia?.append(' +
            rev +
            ',"' +
            chunk.toString('base64') +
            '",' +
            music +
            ')',
        );
        if (!ok) return;
      }
      if (transfer === stream && running())
        await s.evaluate('window.__codexPrismEngineMedia?.append(' + rev + ',"",' + music + ')');
    })()
      .catch(() => {
        if (transfer === stream) {
          if (range || music) audioError = true;
          else failed = true;
        }
      })
      .finally(() => {
        if (transfer === stream) transfer = null;
      });
  }
  let direct = false,
    useBlob = false;
  async function localMovie(s, item, rev, hq) {
    let url;
    if ((item.kind === 'video' || item.kind === 'image') && s.wallpaperURL) {
      // Recheck even on fallback. A stale catalog entry must not become a file read.
      await checkedMovie(item);
      if (!useBlob) url = await s.wallpaperURL(item).catch(() => undefined);
      if (!url) await checkedMovie(item);
    }
    if (item.kind==='web') await checkedMovie(item);
    if (!url && item.size>1024**3) throw Error('Large source requires direct playback');
    let mounted = false;
    try {
      if (!running()) return false;
      const args = JSON.stringify([rev, item.mime || 'video/mp4', !!item.music, url]);
      const stream = url && item.period ? ',' + windowedVideo.toString() + ',' + item.period : ',null,0';
      const options = ','+JSON.stringify(hq)+(item.rain ? ','+rainGlass.toString() : '');
      mounted = await s.evaluate('(' + movie.toString() + ')(...' + args + stream + options + ')');
      if (!mounted) return false;
      direct = !!url;
      if (!url) sendFile(item, rev);
      return true;
    } finally {
      if (url && !mounted && !s.closed)
        await s.evaluate('URL.revokeObjectURL(' + JSON.stringify(url) + ')').catch(() => {});
    }
  }
  async function start(item, rev, format, permitGPU, handoff) {
    const encoder = permitGPU ? await task.accelerator() : undefined;
    const tmp = handoff ? await checkWebProject(item) : await isolate(item);
    if (!running()) {
      await tmp.cleanup();
      return;
    }
    let child;
    try {
      child = capture(item.exe, tmp.project, {...format,hardware:!!encoder,web:handoff});
    } catch (err) {
      await tmp.cleanup();
      throw err;
    }
    const obj = { child, rate: format.fps, since: Date.now(), sent: 0, closing: false };
    obj.done = new Promise((resolve) =>
      child.once('close', async () => {
        if (!obj.closing) failed = true;
        await tmp.cleanup();
        resolve();
      }),
    );
    child.stdin.on('error', () => {});
    child.on('error', () => {
      if (!obj.closing) failed = true;
    });
    child.stderr.resume();
    const reader = frameReader(16*1024**2);
    let pending = 0;
    function send(frame,key) {
      const hw=key!==undefined;
      if (obj.closing || failed || !obj.rate || pending >= (hw ? 5 : 2)) return false;
      pending++; obj.sent++;
      const code='window.__codexPrismEngineMedia?.'+(hw?'h264':'frame')+'('+rev+',"'+
        frame.toString('base64')+'"'+(hw?','+key:'')+')';
      s.evaluate(code).catch(()=>{ if(!obj.closing) failed=true; }).finally(()=>pending--);
      return true;
    }
    obj.relay=relay(child,encoder,format,send,chunk=>reader(chunk,frame=>send(frame)),
      ()=>{if(!obj.closing) failed=true;});
    return obj;
  }
  async function halt() {
    if (!feed) return;
    feed.closing = true;
    feed.relay?.close();
    feed.child.stdin.end('stop\n');
    const job = feed;
    const timeout = setTimeout(() => {
      if (job.child.exitCode === null) job.child.kill();
    }, 4000);
    try {
      await job.done;
    } finally {
      clearTimeout(timeout);
    }
    feed = null;
  }
  async function reset() {
    direct = false;
    const stream = transfer;
    transfer = null;
    stream?.destroy();
    loaded = false;
    audioError = false;
    await halt();
    failed = false;
  }
  try {
    const initial = store.read();
    owned = await s.evaluate(
      '(' + controls.toString() + ')(' + JSON.stringify(initial) + ',' + JSON.stringify(cards) + ',' + JSON.stringify(quality()) + ')',
    );
    if (!owned) return;
    task.mounted = true;
    let rev = -1,
      result = '',
      hidden = 0,
      active = false,
      started = 0,
      delay = 15000,
      retry = 0;
    while (running()) {
      const state = await s.evaluate(
        'window.__codexPrismEnginePanel?.read(' + rev + ',' + JSON.stringify(result) + ',' + audioError + ')',
      );
      if (!state || !Number.isSafeInteger(state.revision) || state.revision < 0) break;
      if (rev !== state.revision) {
        await reset();
        active = false;
        result = '';
        hidden = 0;
        retry = 0;
        delay = 15000;
        useBlob = false;
        rev = state.revision;
        current = all.find((item) => item.id === state.uid);
        if (!current) break;
      }
      if (!state.on || !state.available || task.entry.attaching) {
        if (active) {
          await s.evaluate('window.__codexPrismEngineMedia?.clean()');
          await reset();
          active = false;
          result = '';
        }
        await wait(500);
        continue;
      }
      const handoff = state.handoff===true && current.webEngine===true,
        eco = state.mode === 'eco' && !handoff,
        native = !handoff && ['video','image','web'].includes(current.kind),
        hq=quality(state.hq), [width,height]=sceneSize(current,hq),
        fps=eco ? 24 : hq.fps;
      if (!active) {
        if (Date.now() < retry || (await s.evaluate('document.hidden'))) {
          await wait(500);
          continue;
        }
        if (!running()) break;
        try {
          active = native
            ? await localMovie(s, current, rev, hq)
            : await s.evaluate(
                'window.__codexPrismEnginePanel?.read(-1,"").revision===' +
                  rev +
                  '&&(' +
                  mount.toString() +
                  ')(' +
                  eco +
                  ',' +
                  rev +
                  ',' + width + ',' + height + ',' + fps +
                  ')',
              );
        } catch {
          result = 'error';
          retry = Infinity;
          continue;
        }
        if (!active) {
          await wait(300);
          continue;
        }
        started = Date.now();
      }
      const a = await s.evaluate(
        'window.__codexPrismEngineMedia?.tick(' + !!(state.audible && current.audio) + ')',
      );
      // Give the decoder its own startup window after the final chunk arrives.
      if ((a?.hidden || transfer || (a?.paused && !feed && !native)) && !a?.frames) started = Date.now();
      if (a && !a.frames && !a.hidden && !transfer && Date.now() - started > 18000) failed = true;
      if (direct && (!a || failed)) {
        useBlob = true;
        await s.evaluate('window.__codexPrismEngineMedia?.clean()');
        await reset();
        active = false;
        continue;
      }
      if (!a || failed) {
        await s.evaluate('window.__codexPrismEngineMedia?.clean()');
        result = 'error';
        retry = native || failed ? Infinity : Date.now() + 2000;
        await reset();
        active = false;
        continue;
      }
      if (a.audioFailed) audioError = true;
      if ((current.music || (!native && current.track)) && state.audible && !loaded && !transfer && a.frames)
        sendFile(current, rev, !!current.music);
      result = a.cached
        ? 'loop'
        : a.frames
          ? 'play'
          : native && transfer && current.size
            ? Math.min(99, Math.floor((100 * transfer.bytesRead) / current.size)) + '%'
            : 'starting';
      if (!native) {
        const {idle,rate}=scenePacing(a,eco,fps);
        if (a.cached) {
          await halt();
        } else if (!idle) {
          hidden = 0;
          if (!feed) {
            try {
              // Steam may start later than Prism. Avoid staging a large package until the engine is ready.
              if (!(await task.isRunning(current.exe, task.abort.signal))) {
                await s.evaluate('window.__codexPrismEngineMedia?.clean()');
                await reset();
                active = false;
                result = 'error';
                retry = Date.now() + delay;
                delay = Math.min(120000, delay * 2);
                continue;
              }
              if (!running()) break;
              delay = 15000;
              feed = await start(current, rev, {width,height,fps}, !eco && a.canDecode && !a.hwError, handoff);
            } catch {
              failed = true;
            }
          }
        } else hidden++;
        if (feed) {
          if (a.hwError || (!a.frames && Date.now()-feed.since>10000)) feed.relay?.fallback();
          if (rate !== feed.rate) {
            feed.rate = rate;
            feed.child.stdin.write(rate + '\n');
          }
          if (hidden >= 5) await halt();
          if (feed && !hidden && !feed.sent && Date.now() - feed.since > 14000) failed = true;
        }
      }
      await wait(300);
    }
  } finally {
    direct = false;
    const stream = transfer;
    transfer = null;
    stream?.destroy();
    if (owned && !s.closed)
      await s.evaluate('window.__codexPrismEnginePanel?.dispose()', { timeoutMs: 1500 }).catch(() => {});
    await halt();
  }
}
