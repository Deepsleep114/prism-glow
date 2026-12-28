/* Prism Glow · GPL-3.0-only · Modified 2026-12-28. */
// SPDX-License-Identifier: GPL-3.0-only
// Modified 2026-12-27 for Source Wallpapers 1.0.1.
import path from 'node:path';
import fs from 'node:fs';
import { atomicWriteFileSync, assertNoSymlink } from '../../config/store.mjs';

export function quality(value) {
  const slider = (n, min, max, fallback) =>
    Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  return {
    resolution: [1080, 1440, 2160].includes(value?.resolution) ? value.resolution : 0,
    fps: [24, 30, 60].includes(value?.fps) ? value.fps : 60,
    rain: value?.rain !== false,
    amount: slider(value?.amount, 0, 200, 50),
    size: slider(value?.size, 50, 200, 100),
    refraction: slider(value?.refraction, 0, 160, 100),
  };
}
export function sceneSize(item, options) {
  const { resolution } = quality(options);
  const [w,h] = item.resolution || [3840,2160];
  if (resolution && Math.abs((w/h)/(16/9)-1)<0.001) return [Math.round(resolution*16/9),resolution];
  const scale = Math.min(resolution ? Infinity : 1, (resolution || 2160)/h, (resolution || 2160)*16/9/w);
  const even = n => Math.max(64,Math.floor((n*scale+1e-7)/2)*2);
  return [even(w),even(h)];
}
export function preferences(value, library) {
  const item = library.find((it) => it.id === value?.uid);
  return {
    uid: item?.id ?? library[0]?.id ?? '',
    on: !!item && value.on === true,
    mode: value?.mode === 'live' ? 'live' : 'eco',
    audible: !!item?.audio && value.audible === true,
    ...(value?.hq && typeof value.hq === 'object' ? { hq: quality(value.hq) } : {}),
  };
}
export function restoreRequested(root) {
  try {
    const p = assertNoSymlink(path.join(root, 'wallpaper-engine.json'));
    if (!fs.existsSync(p) || fs.statSync(p).size > 4096) return false;
    const state = JSON.parse(fs.readFileSync(p, 'utf8'));
    return state?.on === true && typeof state.uid === 'string' && !!state.uid;
  } catch {
    return false;
  }
}
export function preferenceStore(root, library) {
  const file = path.join(root, 'wallpaper-engine.json');
  function read() {
    let value;
    try {
      value = JSON.parse(fs.readFileSync(assertNoSymlink(file), 'utf8'));
    } catch {}
    return preferences(value, library);
  }
  function save(value) {
    if (
      !library.some((a) => a.id === value?.uid) ||
      typeof value.on !== 'boolean' ||
      typeof value.audible !== 'boolean' ||
      !['eco', 'live'].includes(value.mode)
    )
      return false;
    atomicWriteFileSync(file, JSON.stringify(preferences(value, library), null, 2) + '\n');
    return true;
  }
  return { read, save };
}
