/* Prism Glow · GPL-3.0-only · Modified 2026-12-30. */
// SPDX-License-Identifier: GPL-3.0-only
// Modified 2026-12-27 for Source Wallpapers 1.0.1: original media and scene metadata.
// Modified 2026-12-21 for platform-native catalog paths.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { framePeriod } from './webm.mjs';
import { steamPath, thumbnails } from './windows.mjs';
const check = (value) => {
  if (!value) throw Error('Unsupported wallpaper');
};
async function file(dir, name) {
  check(typeof name === 'string' && name && !/[\\/:\0]/.test(name) && !/[. ]$/.test(name));
  const p = path.join(dir, name);
  check((await fs.lstat(p)).isFile());
  return p;
}
async function readJSON(p) {
  check((await fs.stat(p)).size <= 16000000);
  return JSON.parse((await fs.readFile(p, 'utf8')).replace(/^\uFEFF/, ''));
}
async function readAt(handle, start, length) {
  const data = Buffer.alloc(length);
  check((await handle.read(data, 0, length, start)).bytesRead === length);
  return data;
}
async function inspect(pkg) {
  const handle = await fs.open(pkg, 'r');
  try {
    const size = (await handle.stat()).size;
    const header = await readAt(handle, 0, Math.min(1048576, size));
    let pos = 0;
    function number() {
      const value = header.readUInt32LE(pos);
      pos += 4;
      return value;
    }
    check(number() === 8 && /^PKGV(000[235679]|001[789]|002[0-5])$/.test(header.toString('latin1', 4, 12)));
    pos = 12;
    const count = number();
    check(count <= 10000);
    const entries = new Map();
    for (let i = 0; i < count; i++) {
      const n = number();
      check(n <= 4096);
      const key = header.toString('utf8', pos, pos + n);
      pos += n;
      check(!entries.has(key));
      entries.set(key, [number(), number()]);
    }
    function range(key) {
      const [offset, length] = entries.get(key);
      check(pos + offset + length <= size);
      return { start: pos + offset, length };
    }
    const scene = range('scene.json');
    check(scene.length <= 16000000);
    const cfg = JSON.parse(
      (await readAt(handle, scene.start, scene.length)).toString().replace(/^\uFEFF/, ''),
    );
    const { width, height } = cfg.general?.orthogonalprojection ?? {};
    const resolution = [width, height].every(n => Number.isInteger(n) && n >= 64 && n <= 32768)
      ? [width, height] : undefined;
    const sounds = cfg.objects.filter((o) => Object.hasOwn(o, 'sound'));
    const keys = [...entries.keys()].filter((k) => /\.(mp3|ogg|wav|flac|mp4|aac|m4a|webm|opus)$/i.test(k));
    if (!sounds.length && !keys.length) return { resolution };
    // Remove all embedded audio in an isolated copy. Never silently enable a
    // playlist or play an arbitrary file from inside an archive.
    check(sounds.length && keys.length && keys.length <= 64);
    check(keys.every(k => /\.(mp3|flac|ogg|wav|opus|aac|m4a)$/i.test(k)));
    const tracks = keys.map(range);
    check(tracks.reduce((n,t) => n + t.length, 0) <= 512 * 1024 ** 2);
    const spans = [...entries.keys()].map(range).filter(r => r.length).sort((a,b) => a.start-b.start);
    check(spans.every((r,i) => !i || r.start >= spans[i-1].start + spans[i-1].length));
    const track = sounds.length === 1 && keys.length === 1 && /\.mp3$/i.test(keys[0]) &&
        sounds[0].sound?.length === 1 && sounds[0].sound[0] === keys[0] &&
        tracks[0].length > 0 && tracks[0].length <= 48000000 ? tracks[0] : undefined;
    cfg.objects = cfg.objects.filter((o) => !Object.hasOwn(o, 'sound'));
    const text = JSON.stringify(cfg);
    check(Buffer.byteLength(text) <= scene.length);
    return { scene, text, track, tracks, resolution };
  } finally {
    await handle.close();
  }
}
async function movieInfo(p) {
  const f = await fs.open(p, 'r');
  try {
    const { size } = await f.stat();
    check(size <= 16 * 1024 ** 3);
    for (let pos = 0; pos + 8 <= size; ) {
      const head = await readAt(f, pos, 8);
      let n = head.readUInt32BE(),
        h = 8;
      if (n === 1) {
        n = Number((await readAt(f, pos + 8, 8)).readBigUInt64BE());
        h = 16;
      }
      check(n >= h && pos + n <= size);
      if (head.toString('ascii', 4, 8) === 'moov') {
        const meta = await readAt(f, pos + h, Math.min(n - h, 8000000));
        const codec = ['avcC', 'hvcC', 'av1C', 'vpcC'].find(k => meta.includes(k));
        check(codec);
        return { kind: 'video', mime: 'video/mp4', file: p, audio: meta.includes('mp4a'), codec };
      }
      pos += n;
    }
    throw Error('Missing movie metadata');
  } finally {
    await f.close();
  }
}
// Read only the preset's named local media. Never load the dependent HTML or scripts.
async function presetFile(dir, ref, ext, limit) {
  check(typeof ref === 'string' && /^files\/[^/\\:]+$/i.test(ref) && ext.test(ref));
  const folder = path.join(dir, 'files');
  check((await fs.lstat(folder)).isDirectory());
  const p = await file(folder, ref.slice(6));
  const size = (await fs.stat(p)).size;
  check(size > 0 && size <= limit);
  return p;
}
async function videoInfo(p) {
  if (/\.mp4$/i.test(p)) return movieInfo(p);
  check(/\.webm$/i.test(p));
  const f = await fs.open(p, 'r');
  try {
    const { size } = await f.stat();
    check(size <= 16 * 1024 ** 3);
    const header = await readAt(f, 0, Math.min(size, 65536));
    const codec = ['V_VP9', 'V_VP8', 'V_AV1'].find(k => header.includes(k));
    check(header.readUInt32BE() === 0x1a45dfa3 && header.includes('webm') && codec);
    return { kind: 'video', file: p, mime: 'video/webm', codec, period: framePeriod(header, size),
      audio: header.includes('A_OPUS') || header.includes('A_VORBIS') };
  } finally {
    await f.close();
  }
}
const images = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.png': 'image/png' };
async function picture(p) {
  const mime = images[path.extname(p).toLowerCase()];
  check(mime && (await fs.stat(p)).size <= 64 * 1024 ** 2);
  const f = await fs.open(p, 'r');
  try {
    const bytes = await readAt(f,0,12);
    check((mime === 'image/jpeg' && bytes.readUInt16BE() === 0xffd8) ||
      (mime === 'image/png' && bytes.readUInt32BE() === 0x89504e47) ||
      (mime === 'image/webp' && bytes.toString('ascii',8) === 'WEBP') ||
      (mime === 'image/gif' && bytes.toString('ascii',0,4) === 'GIF8'));
    return { file: p, mime, kind: 'image' };
  } finally { await f.close(); }
}
// A bounded local-only resolver. No HTML parsing, remote resources or script
// execution. Ambiguous projects stay in preview unless the user selects WE.
async function original(dir, m, id) {
  const night = new Date().getHours() < 6 || new Date().getHours() >= 18;
  const candidates = [];
  for (const sub of ['', 'img','images','video','videos','assets','loops','media','backgrounds']) {
    const folder = path.join(dir, sub);
    if (sub && !(await fs.lstat(folder).catch(() => null))?.isDirectory()) continue;
    const entries = await fs.readdir(folder, { withFileTypes: true });
    for (const entry of entries.slice(0,512)) {
      const name = entry.name;
      if (!entry.isFile() || name === m.preview || !/\.(mp4|webm|png|jpe?g|webp|gif)$/i.test(name)) continue;
      if (/preview|cover|poster|screenshot|thumb|logo|alpha|sprite|noise|mask|overlay|particle|texture|intro|static|transparent|loading|sample|demo|favicon|icon/i.test(name)) continue;
      const video = /\.(mp4|webm)$/i.test(name);
      const stem = name.replace(/\.[^.]+$/,'').toLowerCase();
      const scheduled = /^(day|night|sunrise|sunset)$/.test(stem);
      const main = /background|(^|[-_ ])(bg|loop|video|main|image|wallpaper|wall|scene|backdrop|landscape)($|[-_ ])|壁纸|背景/.test(stem);
      if (!video && !scheduled && !main) continue;
      const p = await file(folder,name).catch(() => '');
      if (!p) continue;
      const size = (await fs.stat(p)).size;
      if (size < 96 * 1024) continue;
      candidates.push({ p, size, video, score: (video ? 100 : 0) + (main ? 40 : 0) +
        (scheduled ? (stem === (night ? 'night':'day') ? 35 : 5) : 0) });
    }
  }
  candidates.sort((a,b) => b.score-a.score || b.size-a.size);
  if (candidates[0]?.score === 100 && candidates[1]?.score === 100) return;
  for (const { p, video } of candidates.slice(0,5)) {
    try {
      const media = await (video ? videoInfo(p) : picture(p));
      // Match the published project or a local copy with the same controls.
      const props = m.general?.properties;
      if (p === path.join(dir,'img','city-loop.webm') &&
        (id === '3787104937' || (props?.rainamount && props?.dropsize))) {
        media.rain = true;
        // The published loop is QHD. Explicit scene resolutions still work.
        if (id === '3787104937') media.resolution = [2560,1440];
      }
      return media;
    } catch {}
  }
}
async function webMedia(dir, m, id) {
  const preset = m.preset;
  if (preset?.selectvideo) {
    try {
      const video = await videoInfo(await presetFile(dir, preset.selectvideo, /\.(mp4|webm)$/i, 16 * 1024 ** 3));
      const music = await presetFile(dir, preset.selectmusic, /\.mp3$/i, 128 * 1024 ** 2).catch(() => null);
      return { ...video, music, audio: !!music || video.audio };
    } catch {
      /* A missing preset video can still have a usable cover. */
    }
  } else {
    const media = await original(dir, m, id).catch(() => null);
    if (media) return media;
  }
  const preview = await file(dir, m.preview);
  const mime = images[path.extname(preview).toLowerCase()];
  check(mime && (await fs.stat(preview)).size <= 16 * 1024 ** 2);
  return { kind: 'web', mime, file: preview };
}
async function localOK(dir) {
  const cfg = await readJSON(await file(dir, 'scene.json'));
  check(cfg.objects?.length && !cfg.objects.some((o) => Object.hasOwn(o, 'sound')));
  async function visit(folder) {
    for (const f of await fs.readdir(folder, { withFileTypes: true })) {
      check(!f.isSymbolicLink() && !/\.(mp3|ogg|wav|flac|mp4|m4a|aac)$/i.test(f.name));
      if (f.isDirectory()) await visit(path.join(folder, f.name));
    }
  }
  await visit(dir);
}
async function locate(signal, getSteam) {
  const base = await getSteam(signal);
  check(path.isAbsolute(base));
  const dirs = [base];
  const text = await fs.readFile(path.join(base, 'steamapps', 'libraryfolders.vdf'), 'utf8').catch(() => '');
  for (const match of text.matchAll(/"path"\s+"([^"]+)"/g)) dirs.push(match[1].replaceAll('\\\\', '\\'));
  const libraries = new Set();
  let installed;
  for (const dir of new Set(dirs)) {
    // Windows libraries still require a local drive, excluding UNC and device paths.
    if (!path.isAbsolute(dir) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(dir))) continue;
    const steam = path.join(dir, 'steamapps');
    libraries.add(steam);
    const exe = await file(path.join(steam, 'common', 'wallpaper_engine'), 'wallpaper64.exe').catch(
      () => null,
    );
    if (exe && !installed) installed={ steam, exe };
  }
  if (installed) return { ...installed, libraries:[installed.steam,...[...libraries].filter(d=>d!==installed.steam)] };
  throw Error('Wallpaper Engine unavailable');
}
const movies = new WeakMap();
const pages = new WeakMap();
// Opt-in hand-off to Wallpaper Engine, never an iframe or an eval in Codex.
export async function checkWebProject(item) {
  const page = pages.get(item);
  check(page && item.project === page.project && (await fs.lstat(page.dir)).isDirectory());
  for (const [name, saved] of page.files) {
    const st = await fs.lstat(await file(page.dir, name));
    check(st.dev === saved.dev && st.ino === saved.ino && st.mtimeMs === saved.mtimeMs && st.size === saved.size);
  }
  return { project: page.project, cleanup: async () => {} };
}
// Only the exact object discovered by catalog() qualifies. No renderer-supplied
// path, symlink, renamed replacement or changed file is accepted.
export async function checkedMovie(item) {
  const movie = movies.get(item);
  check(movie && movie.file === item.file);
  const { file: p, dir, size, mtime, mime } = movie;
  check((await fs.lstat(dir)).isDirectory());
  if (path.dirname(p) !== dir) check((await fs.lstat(path.dirname(p))).isDirectory());
  const st = await fs.lstat(p);
  check(st.isFile() && st.dev === movie.device && st.ino === movie.inode);
  check(st.mtimeMs === mtime && st.size === size);
  return { file: p, size, mime };
}
// A preset may precede its base project or live on a different Steam drive.
// Only directories actually listed by Steam are eligible, never a path from
// project.json. Index names, not file contents, so a retry can read one item.
async function projectIndex(libraries, exe, signal) {
  const groups = [], workshop = new Map();
  for (const steam of [...libraries,null]) {
    signal?.throwIfAborted();
    const local=steam===null;
    const parent = local
      ? path.join(path.dirname(exe), 'projects', 'myprojects')
      : path.join(steam, 'workshop', 'content', '431960');
    const entries = await fs.readdir(parent, { withFileTypes: true }).catch(() => []);
    const projects = entries.filter(e => e.isDirectory() && (local || /^\d+$/.test(e.name)));
    groups.push({ local, parent, entries: projects });
    if (!local) for (const { name } of projects) {
      if (!workshop.has(name)) workshop.set(name, []);
      workshop.get(name).push(parent);
    }
  }
  return { groups, workshop };
}

async function presetBackground(workshop, parent, id, signal) {
  const locations = workshop.get(id);
  if (!locations) return;
  // Stable order: same library first, then the original Steam discovery order.
  const ordered = locations.includes(parent) ? [parent, ...locations.filter(p => p !== parent)] : locations;
  for (const location of ordered) {
    signal?.throwIfAborted();
    try {
      const dir = path.join(location, id);
      check((await fs.lstat(dir)).isDirectory());
      const base = await readJSON(await file(dir, 'project.json'));
      check(base.type?.toLowerCase() === 'web' && !base.dependency);
      const media = await original(dir, base, id);
      if (media) return { dir, media };
    } catch { /* A duplicate in another library may still be usable. */ }
  }
}

export async function catalog(root, signal, { getSteam = steamPath, previews = thumbnails, onlyId } = {}) {
  const { libraries, exe } = await locate(signal, getSteam);
  const { groups, workshop } = await projectIndex(libraries, exe, signal);
  const list = [];
  const ids=new Set();
  for (const { local, parent, entries } of groups) {
    for (const entry of entries) {
      signal?.throwIfAborted();
      try {
        const id = local
          ? 'local-' + createHash('sha256').update(entry.name).digest('hex').slice(0, 12)
          : entry.name;
        if ((onlyId !== undefined && id !== onlyId) || ids.has(id)) continue;
        const dir = path.join(parent, entry.name);
        check((await fs.lstat(dir)).isDirectory());
        const project = await file(dir, 'project.json'), m = await readJSON(project);
        const kind = local && m.file === 'scene.json' ? 'local' : String(m.type).toLowerCase();
        const item = {
          id,
          kind,
          title: String(m.title || entry.name).slice(0, 90),
          audio: false,
          project,
          exe,
        };
        let mediaDir=dir;
        if (kind === 'web' || (m.dependency && m.preset)) {
          item.web = true;
          if (kind === 'web' && !m.dependency && /\.html?$/i.test(m.file) && await file(dir, m.file).catch(() => false)) {
            const files = await Promise.all(['project.json', m.file].map(async name => [name, await fs.lstat(path.join(dir,name))]));
            pages.set(item, { dir, project, files });
            item.webEngine = true;
          }
          let media = await webMedia(dir, m, id).catch(() => null);
          // A colour-only preset may refer to a separate subscribed web item.
          // Inherit only a verified background, never a dependency chain, script
          // or external path. Keep the preset's own preview if anything is missing.
          if (!local && (!media || media.kind==='web') && typeof m.dependency==='string' &&
            /^\d+$/.test(m.dependency) && m.dependency!==id &&
            Object.keys(m.preset||{}).every(key=>key==='schemecolor')) {
            const base = await presetBackground(workshop, parent, m.dependency, signal);
            if (base) {
              media = base.media;
              mediaDir = base.dir;
              item.inherited = true;
            }
          }
          check(media);
          Object.assign(item, media);
          item.size = (await fs.stat(item.file)).size;
        } else if (kind === 'video') {
          Object.assign(item, await videoInfo(await file(dir, m.file)));
          item.size = (await fs.stat(item.file)).size;
        } else if (kind === 'scene') {
          check(m.file === 'scene.json');
          item.pkg = await file(dir, 'scene.pkg');
          const parsed = await inspect(item.pkg);
          item.resolution = parsed.resolution;
          if (parsed.track) {
            item.track = parsed.track;
            item.audio = true;
          }
        } else if (kind === 'local') await localOK(dir);
        else continue;
        item.preview = await file(path.join(root, 'engine-thumbnails'), id + '.jpg').catch(() =>
          file(dir, m.preview).catch(() => ''),
        );
        if (!item.preview && item.inherited && item.kind === 'image' && item.size <= 16 * 1024 ** 2)
          item.preview = item.file;
        if (item.file) {
          const st = await fs.lstat(item.file);
          check(st.isFile());
          movies.set(item, {
            file: item.file,
            dir:mediaDir,
            size: st.size,
            mtime: st.mtimeMs,
            inode: st.ino,
            device: st.dev,
            mime: item.mime || 'video/mp4',
          });
        }
        list.push(item);
        ids.add(id);
      } catch {
        /* Skip unavailable files independently. */
      }
    }
  }
  signal?.throwIfAborted();
  if (!list.length) return [];
  const thumbs = await previews(
    list.map((a) => a.preview),
    signal,
  ).catch(() => []);
  list.forEach((a, i) => (a.thumb = thumbs[i] || ''));
  return list;
}
export async function isolate(item) {
  const dir = path.dirname(item.project);
  if (item.kind === 'local') await localOK(dir);
  const data = item.pkg ? await inspect(await file(dir, 'scene.pkg')) : null;
  if (item.kind === 'scene' && !data?.tracks) return { project: item.project, cleanup: async () => {} };
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'PrismScene-'));
  const cleanup = () => fs.rm(temp, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  try {
    if (data) {
      const copy = path.join(temp, 'scene.pkg');
      await fs.copyFile(item.pkg, copy);
      const f = await fs.open(copy, 'r+');
      try {
        const raw = Buffer.alloc(data.scene.length, 32);
        raw.write(data.text);
        check((await f.write(raw, 0, raw.length, data.scene.start)).bytesWritten === raw.length);
        const silence = Buffer.alloc(1024 * 1024);
        for (const track of data.tracks) {
          for (let pos = 0; pos < track.length; pos += silence.length) {
            const n = Math.min(silence.length, track.length - pos);
            check((await f.write(silence, 0, n, track.start + pos)).bytesWritten === n);
          }
        }
      } finally {
        await f.close();
      }
    } else await fs.cp(dir, temp, { recursive: true });
    const { file: name, general, title, version } = await readJSON(item.project);
    const project = path.join(temp, 'project.json');
    await fs.writeFile(project, JSON.stringify({ file: name, general, title, version, type: 'scene' }));
    return { project, cleanup };
  } catch (e) {
    await cleanup();
    throw e;
  }
}
