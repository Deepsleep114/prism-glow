/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-31. */
/* Prism Glow · GPL-3.0-only · Modified 2026-12-30. */
/* Codex Prism · GPL-3.0-only · Modified 2026-12-21 by XiGuaOhh for v0.3.11. */
// SPDX-License-Identifier: GPL-3.0-only
// Modified 2026-12-27 for Source Wallpapers 1.0.1.
export function movie(rev, mime = 'video/mp4', externalMusic = false, directURL, factory, period, options, createGlass) {
  let stream, glass, meterTime=0, meterFrames=0, rainFrames=0;
  const image = mime.startsWith('image/');
  let music,
    musicURL,
    musicFailed = false;
  if (window.__codexPrismEngineMedia) return false;
  const state = window.__codexPrismEnginePanel?.read(-1, '');
  if (!state || state.revision !== rev || state.on === false) return false;
  // Settings can change while opening a URL and again before the first frame.
  options = { ...options, ...state.hq };
  const l = document.getElementById('codex-prism-wallpaper-layer'),
    old = l?.querySelector('video.cp-wp-media,img.cp-wp-media');
  if (!old) throw Error('Missing original');
  const source = old.dataset.source,
    v = document.createElement(image ? 'img' : 'video'),
    style = document.createElement('style');
  const video = old.tagName === 'VIDEO',
    op = Object.getOwnPropertyDescriptor(old, 'play'),
    oq = Object.getOwnPropertyDescriptor(old, 'pause');
  let live = true,
    ready = false,
    resume = !video || !old.paused || document.hasFocus(),
    misses = 0,
    beat = Date.now(),
    audible = false;
  const chunks = [];
  let url;
  // Avoid cropping most of a phone wallpaper away on landscape displays.
  // A single small, blurred still fills the margins without a second decoder.
  let backdrop, backdropPainted = false, pendingPaint;
  const resize = new ResizeObserver(adapt);
  function cancelPaint() {
    if (!pendingPaint) return;
    if (pendingPaint.video) v.cancelVideoFrameCallback?.(pendingPaint.id);
    else cancelAnimationFrame(pendingPaint.id);
    pendingPaint = null;
  }
  function detachBackdrop() {
    cancelPaint();
    backdrop?.remove();
    backdropPainted = false;
  }
  function paintBackdrop() {
    if (!live || !backdrop?.isConnected || v.readyState < 2) return false;
    try {
      const ctx = backdrop.getContext('2d');
      ctx.filter = 'blur(7px)';
      ctx.drawImage(v, -16, -16, 160, 128);
      backdropPainted = true;
      return true;
    } catch {
      // Keep the original composition even if canvas drawing is disabled.
      return false;
    }
  }
  function requestBackdropPaint() {
    if (backdropPainted) return;
    // A paused media element can still expose its last decoded frame. Draw it
    // synchronously instead of waiting forever for a new video frame.
    if (paintBackdrop()) return cancelPaint();
    if (pendingPaint) return;
    const request = pendingPaint = {video: !!v.requestVideoFrameCallback};
    const draw = () => {
      if (pendingPaint !== request) return;
      pendingPaint = null;
      paintBackdrop();
    };
    request.id = request.video ? v.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
  }
  function adapt() {
    if (!live || !ready || !v.videoWidth || !v.videoHeight || !l.clientWidth || !l.clientHeight) return;
    const ratio = (l.clientWidth * v.videoHeight) / (l.clientHeight * v.videoWidth);
    if (Math.min(ratio, 1 / ratio) >= 0.7) {
      detachBackdrop();
      for (const node of [v,glass?.canvas]) if (node) {
        for (const attr of ['object-fit','inset','width','height']) node.style.removeProperty(attr);
      }
      return;
    }
    for (const node of [v,glass?.canvas]) if (node)
      Object.assign(node.style, { objectFit: 'contain', inset: '0', width: '100%', height: '100%' });
    if (!backdrop) {
      backdrop = document.createElement('canvas');
      backdrop.className = 'we-video-backdrop';
      backdrop.width = 128;
      backdrop.height = 96;
      backdrop.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:.78';
    }
    if (!backdrop.isConnected) l.insertBefore(backdrop, v);
    requestBackdropPaint();
  }
  v.className = 'cp-wp-media we-gallery-video';
  v.muted = true;
  v.volume = 0.2;
  v.loop = true;
  v.playsInline = true;
  style.textContent =
    '#codex-prism-wallpaper-layer > :is(video,img,.cp-reading-frame).cp-wp-media:not(.we-gallery-video){visibility:hidden!important}';
  function sync() {
    if (!live || !url) return;
    if (image) return;
    const quiet = !audible || !document.hasFocus() || document.hidden;
    v.muted = externalMusic || quiet;
    if (music) {
      music.muted = quiet;
      if (quiet || !resume || old.__cpPresentationPaused) music.pause();
      else if (music.paused && !musicFailed)
        music.play().catch((e) => {
          if (e.name !== 'AbortError') musicFailed = true;
        });
    }
    if (document.hidden || !resume || old.__cpPresentationPaused) v.pause();
    else if (v.paused)
      v.play().catch((e) => {
        if (!live || e.name === 'AbortError') return;
        if (stats.windowed) stream.fallback();
        else clean();
      });
  }
  const p = async () => {
      resume = true;
      sync();
    },
    q = () => {
      resume = false;
      sync();
    };
  function clean() {
    if (!live) return;
    live = false;
    clearInterval(timer);
    window.removeEventListener('keydown', key, true);
    for (const ev of ['blur', 'focus', 'visibilitychange']) window.removeEventListener(ev, sync, true);

    v.onerror = null;
    if (image) v.onload = null;
    else v.onloadeddata = null;
    glass?.dispose();
    glass = null;
    stream?.dispose();
    stream = null;
    resize.disconnect();
    detachBackdrop();
    backdrop = null;
    if (music) {
      music.pause();
      music.removeAttribute('src');
      music.load();
      URL.revokeObjectURL(musicURL);
    }
    if (!image) v.pause();
    v.remove();
    v.removeAttribute('src');
    if (!image) v.load();
    chunks.length = 0;
    if (url) URL.revokeObjectURL(url);
    style.remove();
    for (const [k, f, desc] of [
      ['play', p, op],
      ['pause', q, oq],
    ])
      if (old[k] === f) {
        if (desc) Object.defineProperty(old, k, desc);
        else delete old[k];
      }
    delete window.__codexPrismEngineMedia;
    if (ready && video && old.isConnected && resume && document.hasFocus()) old.play().catch(() => {});
  }
  const key = (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyW') {
      e.preventDefault();
      window.__codexPrismEnginePanel?.disable();
      clean();
    }
  };
  const timer = setInterval(() => {
    if (
      (Date.now() - beat > 9000 && ++misses >= 2) ||
      !old.isConnected ||
      source !== old.dataset.source ||
      (ready && !v.isConnected)
    )
      clean();
  }, 1200);
  window.addEventListener('keydown', key, true);
  for (const ev of ['blur', 'focus', 'visibilitychange']) window.addEventListener(ev, sync, true);
  v.onerror = () => {
    if (stats.windowed) stream.fallback();
    else clean();
  };
  v[image ? 'onload' : 'onloadeddata'] = () => {
    if (!live || ready) return;
    ready = true;
    if (video) {
      resume = !old.paused || document.hasFocus();
      old.pause();
      Object.defineProperties(old, {
        play: { configurable: true, value: p },
        pause: { configurable: true, value: q },
      });
    }
    l.insertBefore(v, l.querySelector('.cp-wp-dim'));
    stats.width = image ? v.naturalWidth : v.videoWidth;
    stats.height = image ? v.naturalHeight : v.videoHeight;
    if (!image && createGlass) {
      try { glass = createGlass(v,stats,options); } catch { stats.effect='unavailable'; }
    }
    adapt();
    resize.observe(l);
    l.append(style);
    sync();
  };
  const stats = { frames: 0 };
  window.__codexPrismEngineMedia = {
    clean,
    stats,
    tune(value) {
      if (!live) return;
      options = { ...options, ...value };
      glass?.update(options);
    },
    append(id, b, soundtrack = false) {
      if (!live || id !== rev || (soundtrack ? !externalMusic || !url || music : url)) return false;
      beat = Date.now();
      misses = 0;
      if (b) chunks.push(new Blob([Uint8Array.fromBase64(b)]));
      else {
        if (soundtrack) {
          musicURL = URL.createObjectURL(new Blob(chunks, { type: 'audio/mpeg' }));
          chunks.length = 0;
          music = new Audio();
          music.loop = true;
          music.volume = 0.2;
          music.onerror = () => {
            musicFailed = true;
          };
          music.src = musicURL;
          sync();
          return true;
        }
        url = URL.createObjectURL(new Blob(chunks, { type: mime }));
        chunks.length = 0;
        v.src = url;
        if (!image) v.load();
      }
      return true;
    },
    tick(sound) {
      beat = Date.now();
      misses = 0;
      audible = !!sound;
      sync();
      if (stats.windowed) stream.check();
      stats.audioFailed = musicFailed;
      const q = !image && ready && v.getVideoPlaybackQuality();
      stats.frames = ready ? (image ? 1 : Math.max(1,q.totalVideoFrames)) : 0;
      if (q) {
        const presented = q.totalVideoFrames - q.droppedVideoFrames;
        const now = performance.now(), ms = now-meterTime;
        stats.dropped = q.droppedVideoFrames;
        stats.paused = v.paused || document.hidden;
        if (!meterTime || ms >= 1250 || stats.paused) {
          stats.fps = meterTime && !stats.paused ? Math.max(0,Math.round((presented-meterFrames)*1000/ms)) : 0;
          stats.glFps = meterTime && !stats.paused ? Math.max(0,Math.round(((stats.rainFrames||0)-rainFrames)*1000/ms)) : 0;
          meterTime=now; meterFrames=presented; rainFrames=stats.rainFrames||0;
        }
      }
      return {
        ...stats,
        hidden: document.hidden,
        focus: document.hasFocus(),
        paused: v.paused,
        width: stats.width,
        muted: v.muted,
      };
    },
  };

  if (directURL) {
    stats.direct = true;
    url = directURL;
    if (factory) stream = factory(v, url, stats, period, sync);
    if (!stream) v.src = url;
    if (!image) v.load();
  }
  return true;
}
export function mount(eco, rev, width=1280, height=720, fps=24) {
  const cache = [],
    soundParts = [];
  let music,
    audioUrl,
    decoding = false,
    audioFailed = false;
  let cadence = 1000 / 24,
    lastArrival = 0,
    elapsed = 0;
  let cursor = 0,
    loopTimer,
    due,
    fade = 0,
    bytes = 0;
  const tail = document.createElement('canvas');
  tail.width = eco ? width : 1;
  tail.height = eco ? height : 1;
  // Decode at most one cached JPEG in advance. Keep presentation on the
  // playback clock rather than adding variable decode time to each interval.
  let prepared = null, skipFraction = 0;
  function prepare() {
    const item = cache[cursor];
    if (!active || prepared || !item || item.bad || blocked() || document.hidden) return;
    const slot = (prepared = { bitmap: null });
    createImageBitmap(item.blob)
      .then((bitmap) => {
        if (active && prepared === slot) slot.bitmap = bitmap;
        else bitmap.close();
      })
      .catch(() => {
        if (prepared === slot) prepared = null;
      });
  }
  function play() {
    if (!active) return;
    if (document.hidden || blocked()) {
      due = performance.now();
      loopTimer = setTimeout(play, 100);
      return;
    }
    const now = performance.now();
    if (now < due - 1) {
      loopTimer = setTimeout(play, due - now);
      return;
    }
    // Skip before JPEG decode, keeping the original timeline and canvas.
    const focused = document.hasFocus();
    const budget = focused && (old.__cpTypingBudget || old.__cpScrollBudget);
    const interval = !focused ? 125 : budget ? Math.max(cadence, 1000 / 16) : cadence;
    if (!decoding) {
      if (!cursor) {
        tail.getContext('2d').drawImage(cv, 0, 0);
        tailLevel = level;
        fade = 12;
        stats.loops++;
      }
      const next = prepared;
      prepared = null;
      draw(cache[cursor], next?.bitmap);
      if (budget) skipFraction += interval / cadence - 1;
      else skipFraction = 0;
      const skip = Math.floor(skipFraction);
      skipFraction -= skip;
      cursor += 1 + skip;
      if (cursor >= cache.length) cursor = 0;
      prepare();
    }
    due = Math.max(now - 20, due) + interval;
    loopTimer = setTimeout(play, Math.max(1, due - performance.now() - 1));
  }

  const l = document.querySelector('#codex-prism-wallpaper-layer'),
    old = l?.querySelector('video.cp-wp-media,img.cp-wp-media');
  if (!old || window.__codexPrismEngineMedia || !Uint8Array.fromBase64) throw Error('Unavailable or active');
  const cv = document.createElement('canvas'),
    ctx = cv.getContext('2d', { alpha: false });
  cv.width = width;
  cv.height = height;
  cv.className = 'cp-wp-media';
  cv.style.isolation = 'isolate';
  const style = document.createElement('style');
  style.textContent =
    '#codex-prism-wallpaper-layer > :is(video,img,.cp-reading-frame).cp-wp-media{visibility:hidden!important}';
  const stats = { frames: 0, width, height, target: fps, canDecode: !eco && !!window.VideoDecoder && !!window.EncodedVideoChunk };
  let decoder, time=0, meterAt=0, meterFrames=0;
  function closeDecoder() {
    if (decoder && decoder.state!=='closed') decoder.close();
    decoder=null;
  }
  function failedGPU() {
    closeDecoder();
    stats.hwError=true;
  }
  function h264(id, data, key) {
    if (!active || eco || id!==rev || stats.hwError || !stats.canDecode) return false;
    if (stats.frames && (blocked() || document.hidden)) {closeDecoder();return false;}
    try {
      if (!decoder) {
        if (!key) return false;
        decoder=new VideoDecoder({
          output:frame=>{
            if (!active || stats.hwError) {frame.close();return;}
            stats.path='NVENC';
            draw({},frame);
          },
          error:failedGPU,
        });
        decoder.configure({codec:'avc1.640034',codedWidth:width,codedHeight:height,
          optimizeForLatency:true,hardwareAcceleration:'no-preference'});
      }
      if (decoder.decodeQueueSize>5) {closeDecoder();return false;}
      const chunk=new EncodedVideoChunk({type:key?'key':'delta',
        timestamp:Math.round(time++ * 1000000/fps),data:Uint8Array.fromBase64(data)});
      decoder.decode(chunk);
      return true;
    } catch {failedGPU();return false;}
  }
  // Give queued heartbeats a turn after a long main-thread stall.
  let misses = 0, heartbeat = Date.now(),
    active = true,
    resume = !old.paused;
  const source = old.dataset.source;
  const video = old.tagName === 'VIDEO';
  const origPlay = Object.getOwnPropertyDescriptor(old, 'play'),
    origPause = Object.getOwnPropertyDescriptor(old, 'pause');
  const playProxy = async () => {
      resume = true;
    },
    pauseProxy = () => {
      resume = false;
    };
  const blocked = () => (video ? !resume : !!old.__cpPresentationPaused);
  function take() {
    if (!video) return;
    resume = !old.paused || document.hasFocus();
    old.pause();
    Object.defineProperties(old, {
      play: { configurable: true, value: playProxy },
      pause: { configurable: true, value: pauseProxy },
    });
  }
  function release() {
    for (const [name, proxy, descriptor] of [
      ['play', playProxy, origPlay],
      ['pause', pauseProxy, origPause],
    ]) {
      if (old[name] === proxy) {
        if (descriptor) Object.defineProperty(old, name, descriptor);
        else delete old[name];
      }
    }
  }
  // Wallpaper Engine can deliver a uniform grey surface while loading.
  const meter = document.createElement('canvas');
  meter.width = 16;
  meter.height = 9;
  const gauge = meter.getContext('2d', { willReadFrequently: true });
  stats.rejected = 0;
  stats.peak = 0;
  stats.softened = 0;
  let level, tailLevel, brightRun = 0;
  function flash(frame, item) {
    gauge.drawImage(frame, 0, 0, 16, 9);
    const d = gauge.getImageData(0, 0, 16, 9).data;
    let sum = 0, neutral = 0;
    for (let i = 0; i < d.length; i += 4) {
      sum += d[i] + 2 * d[i + 1] + d[i + 2];
      if (Math.abs(d[i] - 178) < 6 && Math.abs(d[i + 1] - 178) < 6 && Math.abs(d[i + 2] - 178) < 6)
        neutral++;
    }
    // Cache the estimate, never a second image or a readback of the live canvas.
    const y = (item.level = Math.round(sum / (4 * 144)));
    stats.peak = Math.max(stats.peak, y);
    if (neutral >= 140 || (y > 245 && d.every((v, i) => i % 4 === 3 || Math.abs(v - y) < 4))) {
      stats.rejected++;
      return true;
    }
    return false;
  }
  function clean() {
    if (!active) return;
    active = false;
    closeDecoder();
    clearTimeout(loopTimer);
    prepared?.bitmap?.close();
    prepared = null;
    cache.length = 0;
    clearInterval(timer);

    release();
    window.removeEventListener('keydown', key, true);
    cv.remove();
    style.remove();
    if (music) {
      music.pause();
      music.removeAttribute('src');
      music.load();
    }
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    soundParts.length = 0;
    window.removeEventListener('blur', mute);
    document.removeEventListener('visibilitychange', mute);
    delete window.__codexPrismEngineMedia;
    if (old.isConnected && resume && old.tagName === 'VIDEO' && document.hasFocus())
      old.play().catch(() => {});
  }
  const key = (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyW') {
      e.preventDefault();
      window.__codexPrismEnginePanel?.disable();
      clean();
    }
  };
  function mute() {
    music?.pause();
  }
  window.addEventListener('blur', mute);
  document.addEventListener('visibilitychange', mute);
  async function draw(item, bitmap) {
    if (!active || decoding || item.bad || (stats.frames && blocked())) {
      bitmap?.close();
      return;
    }
    decoding = true;
    let f;
    try {
      f = bitmap ?? (await createImageBitmap(item.blob));
      if (!active || (stats.frames && blocked()) || (item.bad ??= flash(f, item))) return;
      // Blend abrupt full-frame flashes into the existing opaque surface.
      // A sustained scene change reaches full brightness within a few frames.
      const rise = item.level - level;
      if (rise > 65 || (brightRun && rise > 20)) {
        ctx.globalAlpha = Math.min(1, (12 + 14 * brightRun++) / rise);
        stats.softened++;
      } else brightRun = 0;
      ctx.drawImage(f, 0, 0, width, height);
      level = level === undefined ? item.level : level + rise * ctx.globalAlpha;
      ctx.globalAlpha = 1;
      if (fade) {
        ctx.globalAlpha = fade-- / 13;
        ctx.drawImage(tail, 0, 0);
        if (tailLevel !== undefined) level += (tailLevel - level) * ctx.globalAlpha;
        ctx.globalAlpha = 1;
      }
      if (!stats.frames++) {
        l.insertBefore(cv, l.querySelector('.cp-wp-dim'));
        l.append(style);
        take();
      }
    } catch {
      // A single corrupt JPEG must not uncover the original wallpaper.
      item.bad = true;
      stats.rejected++;
      ctx.globalAlpha = 1;
    } finally {
      f?.close();
      decoding = false;
    }
  }
  const timer = setInterval(() => {
    if (
      (Date.now() - heartbeat > 9000 && ++misses >= 2) ||
      old.dataset.source !== source ||
      !old.isConnected ||
      (stats.frames && !cv.isConnected)
    )
      clean();
  }, 1500);
  window.addEventListener('keydown', key, true);
  window.__codexPrismEngineMedia = {
    stats,
    clean,
    append(id, b) {
      if (!active || id !== rev || audioUrl) return false;
      if (b) soundParts.push(new Blob([Uint8Array.fromBase64(b)]));
      else {
        audioUrl = URL.createObjectURL(new Blob(soundParts, { type: 'audio/mpeg' }));
        soundParts.length = 0;
        music = new Audio(audioUrl);
        music.volume = 0.2;
        music.loop = true;
        music.onerror = () => {
          audioFailed = true;
        };
      }
      return true;
    },
    h264,
    frame(id, b) {
      if (!active || id !== rev || stats.cached || (!eco && stats.frames && (blocked() || decoding))) return;
      closeDecoder();
      stats.path='JPEG';
      const item = { blob: new Blob([Uint8Array.fromBase64(b)], { type: 'image/jpeg' }) };
      draw(item);
      if (eco) {
        const now = performance.now();
        if (lastArrival) elapsed += Math.min(100, now - lastArrival);
        lastArrival = now;
        const full = bytes + item.blob.size > 80 * 1024 * 1024;
        if (!full) {
          cache.push(item);
          bytes += item.blob.size;
        }
        if (full || cache.length >= 576 || elapsed >= 24000) {
          cadence = Math.max(1000 / 24, elapsed / Math.max(1, cache.length - 1));
          stats.cached = cache.length;
          stats.bytes = bytes;
          stats.loops = 0;
          due = performance.now() + 1000 / 24;
          prepare();
          loopTimer = setTimeout(play, 41);
        }
      }
    },
    tick(sound) {
      heartbeat = Date.now();
      misses = 0;
      if (music && !audioFailed) {
        if (!sound || document.hidden || !document.hasFocus()) mute();
        else if (music.paused)
          music.play().catch((e) => {
            if (e.name !== 'AbortError') audioFailed = true;
          });
      }
      stats.audioFailed = audioFailed;
      stats.musicReady = !!music && music.readyState >= 2;
      stats.paused = blocked() || document.hidden;
      const now=performance.now(), ms=now-meterAt;
      if (!meterAt || ms>=1250 || stats.paused) {
        stats.fps = meterAt && !stats.paused ? Math.round((stats.frames-meterFrames)*1000/ms) : 0;
        meterAt=now; meterFrames=stats.frames;
      }
      return { ...stats, paused: blocked(), hidden: document.hidden, focus: document.hasFocus() };
    },
  };
  return true;
}

export function controls(initial, items, defaults = {resolution:0,fps:60,rain:true,amount:50,size:100,refraction:100}) {
  if (window.__codexPrismEnginePanel || window.__codexPrismEngineMedia) {
    // The bridge may have been absent when the user clicked Off. The new
    // connection gets one opportunity to save that action before takeover.
    window.__codexPrismEnginePanel?.retryOff?.();
    return false;
  }
  const preferred = initial.uid;
  const hq = { ...defaults, ...initial.hq };
  let customized = !!initial.hq, handoff = false, asking = false;
  let mode = initial.mode,
    on = initial.on,
    root,
    misses = 0,
    beat = Date.now(),
    status = '',
    revision = 0;
  const el = (tag, cls, label) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (label) e.textContent = label;
    return e;
  };
  const card = el('section', 'dock-group'),
    head = el('div', 'section-head'),
    title = el('h3', '', 'Wallpaper Engine'),
    power = el('button', 'switch'),
    bar = el('div', 'segments wide'),
    note = el('p', 'hint');
  card.id = 'prism-wallpaper-engine';
  power.type = 'button';
  power.setAttribute('role', 'switch');
  power.setAttribute('aria-label', 'Wallpaper Engine');
  power.append(el('span', ''));
  head.append(title, power);
  bar.setAttribute('role', 'group');
  const row = el('div', 'setting'),
    label = el('span', 'setting-label'),
    sound = el('button', 'switch');
  let audible = initial.audible,
    error = false;
  sound.type = 'button';
  sound.setAttribute('role', 'switch');
  sound.append(el('span', ''));
  const saveWarning = el('div', 'we-save-warning'), saveMessage = el('span', 'hint'),
    retrySave = el('button', 'chip');
  saveWarning.setAttribute('role', 'alert');
  saveWarning.hidden = true;
  retrySave.type = 'button';
  retrySave.onclick = save;
  saveWarning.append(saveMessage, retrySave);
  let pendingSave, saveTimer;
  function saveResult(id, ok) {
    if (!pendingSave || id !== pendingSave) return false;
    clearTimeout(saveTimer);
    // A timeout is provisional: the same request can still succeed later.
    if (typeof ok === 'boolean') pendingSave = null;
    retrySave.disabled = false;
    saveWarning.hidden = ok === true;
    return true;
  }
  function save() {
    // Several slider edits can share one playback revision. A delayed reply
    // must not dismiss a later error or revive an out-of-date warning.
    const saveId = crypto.randomUUID?.() ??
      Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
    pendingSave = saveId;
    clearTimeout(saveTimer);
    retrySave.disabled = true;
    saveTimer = setTimeout(() => saveResult(saveId), 6000);
    try {
      window.__codexPrismHostCall(
        JSON.stringify({ type: 'enginePreferences', saveId, revision, uid: chosen.id, on, mode, audible,
          ...(customized ? { hq } : {}) }),
      );
    } catch { saveResult(saveId, false); }
  }
  sound.onclick = () => {
    audible = !audible;
    save();
    paint();
  };
  row.append(label, sound);
  const css = el(
    'style',
    '',
    `
#prism-wallpaper-engine .we-grid{display:grid;grid-auto-rows:72px;align-content:start;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;max-height:169px;overflow:auto;overscroll-behavior:contain;padding:2px 3px 3px 2px;scrollbar-width:thin}
#prism-wallpaper-engine .we-pick{all:unset;min-width:0;position:relative;cursor:pointer;border-radius:9px;overflow:hidden;height:72px;display:flex;background:#202531;color:white;box-sizing:border-box}
#prism-wallpaper-engine .we-pick img{width:100%;height:100%;object-fit:cover}
#prism-wallpaper-engine .we-pick:hover img{filter:brightness(1.15)}
#prism-wallpaper-engine .we-pick span{position:absolute;bottom:0;left:0;right:0;font-size:10px;line-height:16px;padding:13px 6px 3px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;background:linear-gradient(transparent,#000c)}
#prism-wallpaper-engine .we-pick:focus-visible,#prism-wallpaper-engine .we-pick[aria-pressed=true]{outline:2px solid var(--cp-accent,#72dccc)}
#prism-wallpaper-engine .we-pick[aria-pressed=true]::after{content:'✓';position:absolute;top:4px;right:4px;color:#132432;background:#93f0df;border-radius:50%;width:16px;line-height:16px;text-align:center;font-size:11px;font-weight:bold}
#prism-wallpaper-engine .we-title{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;font-weight:600}
#prism-wallpaper-engine .we-hq{display:grid;gap:10px;min-width:0}
#prism-wallpaper-engine .we-hq>div{min-width:0}
#prism-wallpaper-engine .we-info{display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:11px;line-height:1.45;color:var(--ink-muted);font-variant-numeric:tabular-nums;flex-wrap:wrap}
#prism-wallpaper-engine .we-source{color:var(--cp-accent,var(--ink-primary));font-weight:600}
#prism-wallpaper-engine .we-hq label{display:grid;grid-template-columns:minmax(58px,auto) 1fr 34px;align-items:center;gap:8px;font-size:12px}
#prism-wallpaper-engine .we-hq input{min-width:0;width:100%;margin:0;accent-color:var(--cp-accent,currentColor)}
#prism-wallpaper-engine .we-hq output{text-align:right;font-size:11px;font-variant-numeric:tabular-nums}
#prism-wallpaper-engine .we-hq .we-warn{background:var(--recessed);border-radius:10px;padding:10px;display:grid;gap:8px}
#prism-wallpaper-engine .we-hq button{white-space:normal;line-height:1.3;min-height:26px;font-size:11px}
#prism-wallpaper-engine .we-hq .we-choices{display:grid;gap:6px}
#prism-wallpaper-engine .we-short{font-size:11px;color:var(--ink-muted)}
#prism-wallpaper-engine .we-save-warning{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center}
#prism-wallpaper-engine [hidden]{display:none!important}
`,
  );
  let chosen = items.find((x) => x.id === preferred) || items[0],
    filter = 'all';
  const grid = el('div', 'we-grid'),
    tabs = el('div', 'segments wide'),
    current = el('div', 'we-title');
  const picks = [];
  for (const id of ['all', 'scene', 'video', 'local', 'web']) {
    const b = el('button', 'segment');
    b.type = 'button';
    b.dataset.filter = id;
    b.onclick = () => {
      filter = id;
      paint();
      grid.scrollTop = 0;
    };
    tabs.append(b);
  }
  function setCard(b, item) {
    b.title = item.title;
    b.setAttribute('aria-label', item.title);
    const img = b.firstElementChild;
    if (item.thumb) img.src = item.thumb;
    else img.removeAttribute('src');
    b.lastElementChild.textContent = item.title;
  }
  for (const item of items) {
    const b = el('button', 'we-pick'),
      img = el('img', '');
    b.type = 'button';
    img.alt = '';
    b.append(img, el('span', ''));
    setCard(b, item);
    b.onclick = () => {
      if (chosen === item && on && status !== 'error') return;
      if (!document.querySelector('#codex-prism-wallpaper-layer :is(video,img).cp-wp-media')) return;
      chosen = item;
      handoff = asking = false;
      audible = false;
      on = true;
      restart();
    };
    grid.append(b);
    picks.push([b, item]);
  }
  const box = el('div','we-hq'), info = el('div','we-info'), badge=el('span','we-source'),
    liveData = el('span','we-measured'), warning = el('div','we-warn'), warningText=el('p','hint');
  info.append(badge,liveData);
  const translations = [];
  const words=(target,zh,en)=>{translations.push([target,zh,en]);return target;};
  words(saveMessage, '工坊设置未保存，重启后可能恢复旧设置。', 'Workshop settings were not saved. Restarting may restore the previous settings.');
  words(retrySave, '重试保存', 'Retry save');
  function group(id,zh,en,choices,update) {
    const section=el('div','we-choices'), buttons = el('div','segments wide');
    buttons.setAttribute('role','group');
    section.dataset.group=id;
    if (zh) section.append(words(el('span','we-short'),zh,en));
    for (const [value,cn,eng] of choices) {
      const btn = words(el('button','segment'),cn,eng);
      btn.type='button';
      btn.dataset.value=String(value);
      btn.onclick=e=>update(value,e);
      buttons.append(btn);
    }
    section.append(buttons);
    return { section, draw(show,value) {
      section.hidden=!show;
      for (const btn of buttons.children)
        btn.setAttribute('aria-pressed',String(btn.dataset.value===String(value)));
    }};
  }
  function restart() {
    revision++;
    status='';
    error=false;
    window.__codexPrismEngineMedia?.clean();
    save(); paint();
  }
  const select=(name,value,reload)=>{
    if (hq[name]===value) return;
    hq[name]=value; customized=true;
    if (reload && on) {
      // A new scene process would execute the web project again.
      if (handoff) { handoff=false; asking=true; }
      return restart();
    }
    window.__codexPrismEngineMedia?.tune?.(hq);
    save(); paint();
  };
  const source=group('source','','',[[false,'本地媒体','Local media'],[true,'原引擎','Original WE']],(raw,event)=>{
    if (!raw) {
      asking=false;
      if (handoff) { handoff=false; restart(); } else paint();
    } else if (!handoff && chosen.webEngine && event.isTrusted) { asking=true; paint(); }
  });
  const confirm=group('confirm','','',[[false,'取消','Cancel'],[true,'本次运行','Run once']],(yes,event)=>{
    if (yes && event.isTrusted && asking && chosen.webEngine) {
      asking=false; handoff=true; on=true; audible=false;
      restart();
    } else { asking=false; paint(); }
  });
  words(warningText,'仅对信任的壁纸启用。网页在 Wallpaper Engine 中运行，可能联网或发声。每次重新启动网页都需要确认。','Only for trusted wallpapers. WE runs its web code and may use network or audio. Confirm each new launch.');
  warning.append(warningText,confirm.section);
  const pixels=group('resolution','场景分辨率','Scene resolution',[[0,'原生','Native'],[1080,'1080p','1080p'],[1440,'1440p','1440p'],[2160,'4K','4K']],v=>select('resolution',v,true));
  const fps=group('fps','渲染上限','Frame limit', [24,30,60].map(n=>[n,n+' FPS',n+' FPS']),v=>select('fps',v,!chosen.rain||handoff));
  const effect=group('glass','','',[[true,'WebGL 雨滴','WebGL rain'],[false,'仅原片','Video only']],v=>select('rain',v,false));
  const sliders = el('div','we-hq');
  for (const [key,zh,en,low,high] of [['amount','雨量','Density',0,200],['size','水滴大小','Size',50,200],['refraction','玻璃折射','Refraction',0,160]]) {
    const line=el('label','range-row'), input=el('input','slider'), output=el('output','metric');
    input.type='range'; input.min=low; input.max=high; input.step=1; input.name=key;
    input.value=hq[key]; output.value=input.value+(key==='amount'?'':'%');
    const fill=()=>input.style.setProperty('--amount',100*(Number(input.value)-low)/(high-low)+'%');
    fill();
    input.oninput=()=>{
      hq[key]=Number(input.value); customized=true;
      fill();
      output.value=input.value+(key==='amount'?'':'%');
      window.__codexPrismEngineMedia?.tune?.(hq);
    };
    input.onchange=()=>{save();measure();};
    line.append(words(el('span',''),zh,en),input,output);
    sliders.append(line);
  }
  box.append(info,source.section,warning,effect.section,sliders,pixels.section,fps.section);
  card.append(css, head, saveWarning, tabs, grid, current, bar, box, row, note);
  let translate=(zh)=>zh;
  function measure() {
    if (!card.isConnected) return;
    const tr=translate, s=window.__codexPrismEngineMedia?.stats;
    const raw=handoff || chosen.kind==='scene'||chosen.kind==='local';
    const fx=chosen.rain&&!handoff&&hq.rain&&hq.amount;
    const origin=raw ? (s?.path || tr('原引擎','Engine')) : chosen.kind==='web' ?
      tr('预览图','Preview') : chosen.kind==='image' ? tr('原图','Source image') :
      fx ? (s?.effect==='unavailable'||s?.effect==='lost' ? tr('原片 · 特效不可用','Video · no FX') : 'WebGL 2') :
      tr('原片直放','Source video');
    const size = s?.width && s?.height ? s.width+'×'+s.height : '';
    const speed = s?.paused ? tr('暂停','Paused') : s?.fps ?
      (fx && s?.glFps ? tr('雨滴 ','FX ')+s.glFps : s.fps)+' FPS' : '';
    const label = [size,speed].filter(Boolean).join(' · ');
    if (badge.textContent!==origin) badge.textContent=origin;
    if (liveData.textContent!==label) liveData.textContent=label;
    info.title='Source Wallpapers 1.0.1'+(s?.glFps ? ' · WebGL '+s.glFps+' FPS' : '');
  }
  function change(next, m) {
    if (next === on && m === mode) return;
    const reload = on || next;
    handoff = asking = false;
    on = next;
    mode = m;
    if (reload) return restart();
    save();
    paint();
  }
  power.onclick = () => change(!on, mode);
  for (const id of ['eco', 'live']) {
    const b = el('button', 'segment');
    b.type = 'button';
    b.onclick = () => change(on, id);
    b.dataset.mode = id;
    bar.append(b);
  }
  function paint() {
    const gallery = root?.querySelector('#prism-panel[data-active-tab="wallpaper"] .themes');
    if (!gallery) return;
    const cn = gallery.querySelector('.switch')?.getAttribute('aria-label') !== 'Wallpaper';
    const tr = (zh, en) => (cn ? zh : en);
    translate=tr;
    for (const [node,zh,en] of translations) node.textContent=tr(zh,en);
    const available = !!document.querySelector('#codex-prism-wallpaper-layer :is(video,img).cp-wp-media');
    const names = cn ? ['全部', '场景', '视频', '本地', '网页'] : ['All', 'Scenes', 'Videos', 'Local', 'Web'];
    const hasWeb = items.some(item => item.web || item.kind === 'web');
    [...tabs.children].forEach((b, i) => {
      b.hidden = b.dataset.filter === 'web' && !hasWeb;
      b.textContent = names[i];
      b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
    });
    for (const [b, item] of picks) {
      if (item.kind === 'web') b.lastElementChild.textContent = tr('预览 · ', 'Preview · ') + item.title;
      if (item.rain) b.lastElementChild.textContent = 'WebGL · '+item.title;
      b.hidden = filter !== 'all' && item.kind !== filter && !(filter==='web' && item.web);
      b.setAttribute('aria-pressed', String(item === chosen));
    }
    const preview = chosen.kind === 'web' && !handoff;
    const isVideo = !handoff && (chosen.kind === 'video' || chosen.kind==='image' || preview);
    bar.hidden = isVideo || handoff;
    const rain=chosen.rain&&!handoff;
    source.draw(chosen.webEngine, handoff);
    warning.hidden=!asking;
    effect.draw(rain,hq.rain);
    sliders.hidden=!rain||!hq.rain;
    pixels.draw(!isVideo,hq.resolution);
    if (!isVideo && chosen.resolution) pixels.section.firstChild.textContent =
      tr('场景分辨率 · 源 ','Resolution · source ')+chosen.resolution.join('×');
    fps.draw((!isVideo && (mode==='live'||handoff)) || (rain && hq.rain),hq.fps);
    row.hidden=handoff;
    current.textContent = chosen.title;
    current.title = chosen.title;
    label.textContent = !chosen.audio
      ? tr('无音轨', 'No audio')
      : error
        ? tr('壁纸音频不可用', 'Audio unavailable')
        : tr('壁纸音频', 'Wallpaper audio');
    sound.setAttribute('aria-label', label.textContent);
    sound.setAttribute('aria-checked', String(audible));
    sound.disabled = !on || error || !chosen.audio;
    sound.title = tr('仅播放此场景的音乐，失焦时静音。', 'Only this scene. Muted in background.');
    power.disabled = !available && !on;
    power.setAttribute('aria-checked', String(on));
    bar.setAttribute('aria-label', tr('播放模式', 'Playback mode'));
    for (const b of bar.children) {
      const eco = b.dataset.mode === 'eco';
      b.textContent = eco ? tr('省电循环', 'Eco loop') : tr('纯实时', 'Live');
      b.setAttribute('aria-pressed', String(mode === b.dataset.mode));
    }
    const tip = handoff ? tr('网页由 Wallpaper Engine 运行，声音由它控制。','Web page and audio run in Wallpaper Engine.')
      : rain && ['unavailable','lost'].includes(window.__codexPrismEngineMedia?.stats?.effect) ?
          tr('已保留原片。可选原引擎恢复网页特效。','Video retained. Select Original WE for the project effects.')
      : rain && hq.rain ? tr('原片直放，雨滴与折射实时渲染。','Original video with live refraction and rain.')
      : chosen.inherited ? tr('使用已订阅基础项目的背景原图。','Source image from the subscribed base project.')
      : chosen.kind==='image' ? tr('显示本地原图，不加载网页脚本。','Local source image. No web scripts.')
      : preview
      ? tr('仅显示预览图，不运行网页脚本。', 'Preview only. Web scripts are disabled.')
      : isVideo
        ? tr('原视频循环播放。', 'Loops the original video.')
        : mode === 'eco'
          ? tr('最多缓存 24 秒，以 24 FPS 为上限。','Loops up to 24 seconds at up to 24 FPS.')
          : tr('实际帧率受原引擎上限和显卡性能影响。','Frame rate depends on the WE cap and GPU.');
    const state = !available
      ? tr('请先开启图库壁纸', 'Enable gallery wallpaper first')
      : status === 'error'
        ? isVideo
          ? tr('播放失败，点击缩略图重试', 'Video unavailable. Select to retry.')
          : tr(
                '请检查 64 位 Wallpaper Engine，点击缩略图重试',
                'Check 64-bit Wallpaper Engine and select to retry',
            )
        : !on
          ? tr('已关闭', 'Off')
          : status === 'loop'
            ? tr('循环中', 'Looping')
            : status === 'play'
              ? preview
                ? tr('预览', 'Preview')
                : tr('实时播放', 'Playing')
              : /^\d+%$/.test(status)
                ? tr('视频加载中 ', 'Loading video ') + status
                : tr('启动中', 'Starting');
    note.textContent = state + ' · ' + tip;
    if (gallery.nextElementSibling !== card) {
      gallery.after(card);
      const selected = grid.querySelector('[aria-pressed=true]');
      if (selected && !selected.hidden)
        grid.scrollTop = selected.offsetTop - grid.firstElementChild.offsetTop;
    }
    measure();
  }
  const observer = new MutationObserver(() => {
    if (!card.isConnected) paint();
  });
  function bind() {
    const next = document.getElementById('codex-prism-dock-host')?.shadowRoot;
    if (root !== next) {
      observer.disconnect();
      root = next;
      if (root) observer.observe(root, { subtree: true, childList: true });
      paint();
    }
  }
  function dispose() {
    clearInterval(timer);
    clearTimeout(saveTimer);
    pendingSave = null;
    observer.disconnect();
    card.remove();
    window.__codexPrismEngineMedia?.clean();
    delete window.__codexPrismEnginePanel;
  }
  const timer = setInterval(() => {
    if (Date.now() - beat > 15000 && ++misses >= 2) dispose();
    else bind();
  }, 1500);
  bind();
  window.__codexPrismEnginePanel = {
    sourceVersion:'1.0.1',
    dispose,
    saveResult,
    retryOff() {
      if (!on && (pendingSave || !saveWarning.hidden)) save();
    },
    endHandoff(rev) {
      if (revision !== rev || !handoff) return false;
      handoff = asking = false;
      restart();
      return true;
    },
    refreshItem(rev, item) {
      if (revision !== rev || !on || handoff || chosen.id !== item?.id) return false;
      const [button] = picks.find(([, entry]) => entry === chosen);
      // Keep the click handler's object identity but discard obsolete fields.
      for (const key of Object.keys(chosen)) delete chosen[key];
      Object.assign(chosen, item);
      asking = false;
      if (!chosen.audio) audible = false;
      if (filter !== chosen.kind && !(filter === 'web' && chosen.web)) filter = 'all';
      setCard(button, chosen);
      paint();
      return true;
    },
    disable: () => {
      if (on) change(false, mode);
    },
    read(rev, result, fault = false) {
      beat = Date.now();
      misses = 0;
      if (rev === revision && on && fault && !error) {
        error = true;
        audible = false;
        paint();
      }
      if (rev === revision && on) {
        measure();
        if (result === 'off') change(false, mode);
        if (status !== result) {
          status = result;
          paint();
        }
      }
      return {
        revision,
        mode,
        on,
        audible,
        uid: chosen.id,
        hq:{ ...hq },
        handoff:!!handoff,
        hidden: document.hidden,
        available: !!document.querySelector('#codex-prism-wallpaper-layer :is(video,img).cp-wp-media'),
      };
    },
  };
  return true;
}
