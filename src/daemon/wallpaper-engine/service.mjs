/* Prism Glow · GPL-3.0-only · Modified 2026-12-30. */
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
export function frameReader(limit = 4000000) {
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
export function scenePacing(a, eco, fps) {
  if (a.hidden || (a.paused && a.frames && !eco)) return { idle: true, rate: 0 };
  if (eco) return { idle: false, rate: 24 };
  return { idle: false, rate: a.focus ? fps : 8 };
}

const cardFor = ({
  id,
  title,
  thumb,
  kind,
  audio,
  web,
  webEngine,
  rain,
  inherited,
  resolution,
}) => ({ id, title, thumb, kind, audio, web, webEngine, rain, inherited, resolution });

// Only count time in which new frames are expected. Sending a frame does
// not prove it was decoded, and a healthy panel heartbeat proves neither.
function stalled(feed, stats) {
  const now = Date.now();
  if (!feed.rate || stats.hidden || stats.paused || stats.cached) {
    feed.lastSent = feed.lastDrawn = now;
    return false;
  }
  if (stats.frames > feed.frames) {
    feed.frames = stats.frames;
    feed.lastDrawn = now;
  }
  return now - feed.lastSent > 14000 || now - feed.lastDrawn > 18000;
}

// The main window alone owns the decoder, audio and optional scene process.
// A failed helper must not interfere with the daemon's regular UI polling.
export function createEngine(
  root,
  {
    platform = process.platform,
    scan = catalog,
    isRunning = sceneRunning,
    accelerator = encoderPath,
    prepare = (item, web) => (web ? checkWebProject(item) : isolate(item)),
    captureScene = capture,
    sleep = wait,
  } = {},
) {
  let owner,
    pendingPanel,
    absent = false,
    suppressRestore = false;
  const seen = new WeakSet();
  const conflicts = new WeakMap();
  async function stop() {
    pendingPanel = undefined;
    const old = owner;
    if (!old) return;
    old.stopped = true;
    old.abort.abort();
    // Leave room for the main daemon to dispose the dock before its deadline.
    await Promise.race([old.done, wait(6000, undefined, { ref: false })]);
  }
  function attach(entry, manual = false) {
    if (platform !== 'win32' || !entry || owner || absent || entry.session.closed || !entry.ready)
      return;
    if (!manual && (seen.has(entry) || suppressRestore || !restoreRequested(root))) {
      seen.add(entry);
      return;
    }
    const conflict = conflicts.get(entry);
    if (!manual && conflict && Date.now() < conflict.next) return;
    seen.add(entry);
    const task = (owner = {
      entry,
      isRunning,
      accelerator,
      prepare,
      captureScene,
      sleep,
      suppressRestore,
      stopped: false,
      abort: new AbortController(),
      probe: !!conflict,
    });
    task.done = run(task, root, scan)
      .catch(() => {})
      .finally(() => {
        if (!task.stopped && task.empty) absent = true;
        // A surviving panel can still send edits via the replacement socket
        // before its heartbeat expires. Keep only its validated preferences
        // and target identity, not the closed session or its media catalog.
        if (task.mounted) pendingPanel = undefined;
        if (
          !task.stopped &&
          task.items &&
          (task.occupied || (task.mounted && entry.session.closed))
        ) {
          const target = entry.session.wsUrl;
          pendingPanel = {
            target,
            until: Date.now() + 35000,
            revision:
              task.revision ??
              (pendingPanel?.target === target ? pendingPanel?.revision : undefined),
            store: preferenceStore(
              root,
              task.items.map(({ id, audio }) => ({ id, audio })),
            ),
          };
        }
        // A disconnected renderer may keep its panel for 15–18 s. Probe
        // availability on the normal daemon poll, without repeated disk scans.
        if (task.occupied && !task.stopped && (conflict?.attempts || 0) < 12) {
          conflicts.set(entry, {
            attempts: (conflict?.attempts || 0) + 1,
            next: Date.now() + 2000,
          });
          seen.delete(entry);
        } else {
          conflicts.delete(entry);
          if (task.mounted && !task.stopped) seen.delete(entry);
        }
        if (owner === task) owner = null;
      });
    return task.done;
  }
  function save(entry, msg) {
    if (!entry?.ready || entry.session.closed || owner?.stopped) return false;
    const target = entry.session.wsUrl;
    // A different live window cannot take over the active player's settings.
    if (
      owner &&
      owner.entry !== entry &&
      (!owner.entry.session.closed || owner.entry.session.wsUrl !== target)
    )
      return false;
    const pending =
      pendingPanel && pendingPanel.target === target && pendingPanel.until > Date.now();
    const settings = !owner?.mounted && pending ? pendingPanel : owner;
    if (!settings) return false;
    const sequenced = Number.isSafeInteger(msg?.revision) && msg.revision >= 0;
    if (sequenced && msg.revision < settings.revision) return false;
    if (sequenced) settings.revision = msg.revision;
    let saved = false;
    try {
      saved = settings.store?.save(msg) === true;
    } catch {}
    // An unsuccessful off switch must not restart a wallpaper on reconnect.
    if (saved) suppressRestore = false;
    else if (msg?.on === false) suppressRestore = true;
    if (owner && !owner.mounted) owner.suppressRestore = suppressRestore;
    if (saved && msg.on && settings === pendingPanel) seen.delete(entry);
    const id = msg?.saveId;
    if (typeof id === 'string' && /^[a-f0-9-]{32,36}$/i.test(id) && !entry.session.closed) {
      entry.session
        .evaluate(
          'window.__codexPrismEnginePanel?.saveResult?.(' + JSON.stringify(id) + ',' + saved + ')',
        )
        .catch(() => {});
    }
    return saved;
  }
  return { attach, open: (entry) => attach(entry, true), stop, save };
}
async function run(task, root, scan) {
  const s = task.entry.session;
  const running = () => !task.stopped && task.entry.ready && !s.closed;
  if (
    task.probe &&
    !(await s.evaluate('!window.__codexPrismEnginePanel && !window.__codexPrismEngineMedia'))
  ) {
    task.occupied = true;
    return;
  }
  if (!running()) return;
  const all = (task.items = (await scan(root, task.abort.signal).catch(() => [])).slice());
  if (!running()) return;
  if (!all.length) {
    task.empty = true;
    return;
  }
  const cards = all.map(cardFor);
  const store = (task.store = preferenceStore(root, all));
  const stale = new Set();
  let nextScan = 0,
    lastWebRevision = -1;
  async function refresh(uid, revision) {
    if (nextScan > Date.now()) await task.sleep(nextScan - Date.now());
    if (!running()) return;
    nextScan = Date.now() + 1000;
    const found = await scan(root, task.abort.signal, { onlyId: uid }).catch(() => []);
    const item = found.find((f) => f.id === uid);
    if (!item || !running()) return;
    // Keep the exact object catalog() validated. The renderer only gets a
    // path-free card, never a file to pass back into the local movie bridge.
    const applied = await s.evaluate(
      'window.__codexPrismEnginePanel?.refreshItem?.(' +
        revision +
        ',' +
        JSON.stringify(cardFor(item)) +
        ')',
    );
    if (!applied || !running()) return;
    all[all.findIndex((f) => f.id === uid)] = item;
    stale.delete(uid);
    return item;
  }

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
    if (item.kind === 'web') await checkedMovie(item);
    if (!url && item.size > 1024 ** 3) throw Error('Large source requires direct playback');
    let mounted = false;
    try {
      if (!running()) return false;
      const args = JSON.stringify([rev, item.mime || 'video/mp4', !!item.music, url]);
      const stream =
        url && item.period ? ',' + windowedVideo.toString() + ',' + item.period : ',null,0';
      const options = ',' + JSON.stringify(hq) + (item.rain ? ',' + rainGlass.toString() : '');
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
  async function start(item, rev, format, permitGPU, handoff, frames) {
    const valid = () =>
      running() && !task.entry.attaching && (task.revision === undefined || task.revision <= rev);
    if (!valid() || (handoff && lastWebRevision === rev)) return;
    const encoder = permitGPU ? await task.accelerator() : undefined;
    if (!valid()) return;
    const tmp = await task.prepare(item, handoff);
    let child;
    try {
      // The user can switch off, change scenes or withdraw web consent
      // during the engine probe, encoder lookup or asynchronous staging.
      if (!valid()) return;
      const live = await s.evaluate('window.__codexPrismEnginePanel?.read(-1,"")');
      if (
        !valid() ||
        !live?.on ||
        !live.available ||
        live.hidden ||
        live.uid !== item.id ||
        live.revision !== rev ||
        !!live.handoff !== handoff
      )
        return;
      child = task.captureScene(item.exe, tmp.project, {
        ...format,
        hardware: !!encoder,
        web: handoff,
      });
      if (handoff) lastWebRevision = rev;
    } finally {
      if (!child) await tmp.cleanup();
    }
    const since = Date.now();
    const obj = {
      child,
      rate: format.fps,
      since,
      closing: false,
      frames: frames || 0,
      lastSent: since,
      lastDrawn: since,
      hardware: !!encoder,
      handoff,
      rev,
    };
    let timeout;
    function requestStop() {
      if (obj.closing) return;
      obj.closing = true;
      obj.relay?.close();
      if (child.exitCode !== null || child.killed) return;
      if (child.stdin.writable) child.stdin.end('stop\n');
      timeout = setTimeout(() => {
        if (child.exitCode === null && !child.killed) child.kill();
      }, 5000);
    }
    obj.requestStop = requestStop;
    obj.done = new Promise((resolve) =>
      child.once('close', async () => {
        task.abort.signal.removeEventListener('abort', requestStop);
        clearTimeout(timeout);
        if (!obj.closing) failed = true;
        try {
          await tmp.cleanup();
        } catch {
          /* Already removed or unavailable. */
        }
        resolve();
      }),
    );
    child.stdin.on('error', () => {});
    child.on('error', () => {
      if (!obj.closing) failed = true;
    });
    child.stderr.resume();
    const reader = frameReader(16 * 1024 ** 2);
    let pending = 0;
    function send(frame, key) {
      const hw = key !== undefined;
      if (obj.closing || failed || !obj.rate || pending >= (hw ? 5 : 2)) return false;
      pending++;
      const code =
        'window.__codexPrismEngineMedia?.' +
        (hw ? 'h264' : 'frame') +
        '(' +
        rev +
        ',"' +
        frame.toString('base64') +
        '"' +
        (hw ? ',' + key : '') +
        ')';
      s.evaluate(code)
        .then(() => {
          obj.lastSent = Date.now();
        })
        .catch(() => {
          if (!obj.closing) failed = true;
        })
        .finally(() => pending--);
      return true;
    }
    obj.relay = relay(
      child,
      encoder,
      format,
      send,
      (chunk) => reader(chunk, (frame) => send(frame)),
      () => {
        if (!obj.closing) failed = true;
      },
    );
    // Shutdown must reach the helper even if the panel is no longer replying.
    task.abort.signal.addEventListener('abort', requestStop, { once: true });
    return obj;
  }
  async function halt() {
    if (!feed) return;
    const job = feed;
    job.requestStop();
    await job.done;
    feed = null;
    // 'Run once' is permission for one process, not an automatic restart
    // after an extended pause. The renderer also verifies the revision.
    if (job.handoff && running()) {
      await s
        .evaluate('window.__codexPrismEnginePanel?.endHandoff?.(' + job.rev + ')')
        .catch(() => {});
    }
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
    if (task.suppressRestore) initial.on = false;
    task.revision = undefined;
    owned = await s.evaluate(
      '(' +
        controls.toString() +
        ')(' +
        JSON.stringify(initial) +
        ',' +
        JSON.stringify(cards) +
        ',' +
        JSON.stringify(quality()) +
        ')',
    );
    if (!owned) {
      task.occupied = owned === false;
      return;
    }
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
        'window.__codexPrismEnginePanel?.read(' +
          rev +
          ',' +
          JSON.stringify(result) +
          ',' +
          audioError +
          ')',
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
        if (state.on && !state.handoff && stale.has(state.uid)) {
          // Refresh only on a new selection/retry, not on each player tick.
          const updated = await refresh(state.uid, rev);
          if (!updated) {
            result = 'error';
            retry = Infinity;
            continue;
          }
          current = updated;
          continue;
        }
      }
      if (!state.on || !state.available || task.entry.attaching) {
        if (active) {
          await s.evaluate('window.__codexPrismEngineMedia?.clean()');
          await reset();
          active = false;
          result = '';
        }
        await task.sleep(500);
        continue;
      }
      const handoff = state.handoff === true && current.webEngine === true,
        eco = state.mode === 'eco' && !handoff,
        native = !handoff && ['video', 'image', 'web'].includes(current.kind),
        hq = quality(state.hq),
        [width, height] = sceneSize(current, hq),
        fps = eco ? 24 : hq.fps;
      if (handoff && !feed && lastWebRevision === rev) {
        // A delayed or unsupported endHandoff must not re-probe the engine.
        if (active) await s.evaluate('window.__codexPrismEngineMedia?.clean()');
        active = false;
        result = 'error';
        await task.sleep(500);
        continue;
      }
      if (!active) {
        if (Date.now() < retry || (await s.evaluate('document.hidden'))) {
          await task.sleep(500);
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
                  ',' +
                  width +
                  ',' +
                  height +
                  ',' +
                  fps +
                  ')',
              );
        } catch {
          stale.add(current.id);
          result = 'error';
          retry = Infinity;
          continue;
        }
        if (!active) {
          await task.sleep(300);
          continue;
        }
        started = Date.now();
      }
      const a = await s.evaluate(
        'window.__codexPrismEngineMedia?.tick(' + !!(state.audible && current.audio) + ')',
      );
      // Give the decoder its own startup window after the final chunk arrives.
      if ((a?.hidden || transfer || (a?.paused && !feed && !native)) && !a?.frames)
        started = Date.now();
      if (a && !a.frames && !a.hidden && !transfer && Date.now() - started > 18000) failed = true;
      if (a && feed && stalled(feed, a)) failed = true;
      if (direct && (!a || failed)) {
        useBlob = true;
        await s.evaluate('window.__codexPrismEngineMedia?.clean()');
        await reset();
        active = false;
        continue;
      }
      if (!a || failed) {
        if (native) stale.add(current.id);
        await s.evaluate('window.__codexPrismEngineMedia?.clean()');
        result = 'error';
        retry = native || failed ? Infinity : Date.now() + 2000;
        await reset();
        active = false;
        continue;
      }
      if (a.audioFailed) audioError = true;
      if (
        (current.music || (!native && current.track)) &&
        state.audible &&
        !loaded &&
        !transfer &&
        a.frames
      )
        sendFile(current, rev, !!current.music);
      result = a.cached
        ? 'loop'
        : a.frames
          ? 'play'
          : native && transfer && current.size
            ? Math.min(99, Math.floor((100 * transfer.bytesRead) / current.size)) + '%'
            : 'starting';
      if (!native) {
        const { idle, rate } = scenePacing(a, eco, fps);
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
              feed = await start(
                current,
                rev,
                { width, height, fps },
                !eco && a.canDecode && !a.hwError,
                handoff,
                a.frames,
              );
              if (feed) started = feed.since;
            } catch {
              stale.add(current.id);
              failed = true;
            }
          }
        } else hidden++;
        if (feed) {
          if (a.hwError || (!a.frames && Date.now() - feed.since > 10000)) feed.relay?.fallback();
          if (rate !== feed.rate) {
            feed.rate = rate;
            feed.child.stdin.write(rate + '\n');
          }
          // The external hardware encoder has a fixed frame rate. Unlike
          // the JPEG loop, it cannot pause just by writing zero to stdin.
          if (hidden >= 5 || (a.hidden && feed.hardware)) await halt();
        }
      }
      await task.sleep(300);
    }
  } finally {
    direct = false;
    const stream = transfer;
    transfer = null;
    stream?.destroy();
    if (owned && !s.closed)
      await s
        .evaluate('window.__codexPrismEnginePanel?.dispose()', { timeoutMs: 1500 })
        .catch(() => {});
    await halt();
  }
}
