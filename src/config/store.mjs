/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/**
 * Codex Prism — Atomic Local Config & Wallpaper Storage (%USERPROFILE%\.codex-prism)
 * Licensed under GPL-3.0-only
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ALLOWED_IMAGE_MIMES,
  ALLOWED_VIDEO_MIMES,
  MAX_IMAGE_BYTES,
  MAX_LIBRARY,
  MAX_VIDEO_BYTES,
  createDefaultConfig,
  normalizeConfig,
} from './schema.mjs';

export function getDataRoot(homeDir = os.homedir()) {
  return path.join(path.resolve(homeDir), '.codex-prism');
}

export function getPaths(homeDir = os.homedir()) {
  const root = getDataRoot(homeDir);
  return {
    root,
    configFile: path.join(root, 'config.json'),
    wallpapersDir: path.join(root, 'wallpapers'),
    stateFile: path.join(root, 'state.json'),
    pidFile: path.join(root, 'daemon.pid'),
    stopFlagFile: path.join(root, 'stop.flag'),
    logFile: path.join(root, 'daemon.log'),
    launcherVbs: path.join(root, 'LaunchCodexPrism.vbs'),
    daemonVbs: path.join(root, 'StartDaemonSilent.vbs'),
    officialCmd: path.join(root, 'LaunchOfficialCodex.cmd'),
  };
}

export function assertNoSymlink(targetPath) {
  const resolved = path.resolve(targetPath);
  const parts = [];
  let cur = resolved;
  while (true) {
    parts.unshift(cur);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  for (const p of parts) {
    try {
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink()) {
        throw new Error(`Refusing symbolic link path: ${p}`);
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      throw err;
    }
  }
  return resolved;
}

function replaceFile(tmp, destination) {
  // On Windows even a reader opening the file for a moment can deny rename.
  // Retry the same complete temporary file for at most 28 ms. Never unlink the
  // destination or retry a failed read, write or out-of-space condition.
  for (let attempt=0; ; attempt++) {
    try { return fs.renameSync(tmp,destination); }
    catch (error) {
      if (process.platform!=='win32' || attempt>=3 || error.syscall!=='rename' ||
          !['EPERM','EBUSY','EACCES'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,4 * 2 ** attempt);
    }
  }
}

export function atomicWriteFileSync(filePath, content, encoding = 'utf8', exclusive = false) {
  const resolved = assertNoSymlink(filePath);
  const dir = path.dirname(resolved);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertNoSymlink(dir);
  const tmp = path.join(
    dir,
    `.${path.basename(resolved)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  );
  try {
    if (Buffer.isBuffer(content)) {
      fs.writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' });
    } else {
      fs.writeFileSync(tmp, String(content), { encoding, mode: 0o600, flag: 'wx' });
    }
    if (exclusive) {
      // Never clobber a concurrent first-run creator. On Windows a recently
      // unlinked hard link can keep the destination delete-pending and block
      // the user's first save, so use the OS exclusive copy operation.
      if (process.platform==='win32') fs.copyFileSync(tmp,resolved,fs.constants.COPYFILE_EXCL);
      else fs.linkSync(tmp,resolved);
      try { fs.unlinkSync(tmp); } catch {}
    } else replaceFile(tmp,resolved);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {}
    throw err;
  }
}

export function ensureDataDirs(homeDir = os.homedir()) {
  const p = getPaths(homeDir);
  assertNoSymlink(p.root);
  fs.mkdirSync(p.root, { recursive: true, mode: 0o700 });
  assertNoSymlink(p.wallpapersDir);
  fs.mkdirSync(p.wallpapersDir, { recursive: true, mode: 0o700 });
  return p;
}

function readExisting(homeDir) {
  const {configFile}=getPaths(homeDir);
  assertNoSymlink(configFile);
  let raw;
  try { raw=fs.readFileSync(configFile,'utf8'); }
  catch (error) {
    if (error.code==='ENOENT') return null;
    throw error;
  }
  const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw Error('Invalid Prism configuration');
  return normalizeConfig(parsed);
}

// Preflight is read-only. Fail before stopping a working installation.
export function validateExistingConfig(homeDir = os.homedir()) {
  try { return readExisting(homeDir); }
  catch (error) {
    const zh = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh');
    throw Error(zh
      ? '无法读取 .codex-prism/config.json。请检查权限和文件内容，或从 glow-backups 恢复后再试。'
      : 'Cannot read .codex-prism/config.json. Check permissions and file contents or restore from glow-backups, then retry.',
      {cause:error});
  }
}

export function readConfig(homeDir = os.homedir()) {
  const p=ensureDataDirs(homeDir);
  // Only a missing file is a first run. Never merge a patch into a guessed baseline.
  const existing=readExisting(homeDir);
  if (existing) return existing;
  const def=createDefaultConfig();
  try {
    atomicWriteFileSync(p.configFile, JSON.stringify(def,null,2)+'\n','utf8',true);
    return def;
  } catch (error) {
    if (error.code!=='EEXIST') throw error;
    const winner=readExisting(homeDir);
    if (!winner) throw error;
    return winner;
  }
}

export function writeConfig(nextConfig, homeDir = os.homedir()) {
  const p = ensureDataDirs(homeDir);
  const normalized = normalizeConfig(nextConfig);
  atomicWriteFileSync(p.configFile, `${JSON.stringify(normalized, null, 2)}\n`);
  return normalized;
}

export function updateConfigPatch(patch, homeDir = os.homedir()) {
  const cur = readConfig(homeDir);
  const src = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const merged = {
    ...cur,
    ...src,
    wallpaper: {
      ...cur.wallpaper,
      ...(src.wallpaper && typeof src.wallpaper === 'object' && !Array.isArray(src.wallpaper) ? src.wallpaper : {}),
    },
    mascot: {
      ...cur.mascot,
      ...(src.mascot && typeof src.mascot === 'object' && !Array.isArray(src.mascot) ? src.mascot : {}),
    },
  };
  return writeConfig(merged, homeDir);
}

const MIME_TO_EXT = Object.freeze({
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
});

export function resolveWallpaperFilePath(fileName, homeDir = os.homedir()) {
  if (typeof fileName !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(fileName)) return null;
  const { wallpapersDir } = getPaths(homeDir);
  const candidate = path.resolve(wallpapersDir, fileName);
  const rel = path.relative(path.resolve(wallpapersDir), candidate);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  assertNoSymlink(candidate);
  return candidate;
}

export function saveWallpaperBuffer({ buffer, name, mime, thumb = '', activate = true }, homeDir = os.homedir()) {
  const normMime = String(mime || '').trim().toLowerCase();
  const isVideo = ALLOWED_VIDEO_MIMES.includes(normMime);
  const isImage = ALLOWED_IMAGE_MIMES.includes(normMime);
  if (!isVideo && !isImage) {
    throw new Error(`Unsupported media type: ${normMime || 'unknown'}`);
  }
  const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
    throw new Error(`Media size must be between 1 B and ${Math.round(maxBytes / (1024 * 1024))} MB`);
  }

  const { wallpaper } = readConfig(homeDir);
  const ext = MIME_TO_EXT[normMime];
  const digest = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 24);
  const fileName = `active-wallpaper-${digest}${ext}`;
  if (wallpaper.library.length >= MAX_LIBRARY && !wallpaper.library.some(x => x.file === fileName)) {
    throw new Error('library-full');
  }
  const target = resolveWallpaperFilePath(fileName, homeDir);
  if (!target) throw new Error('Invalid wallpaper target path');
  const item = { file:fileName, name:String(name || fileName).slice(0,128), mime:normMime };
  const created = [];
  function add(file, bytes) {
    assertNoSymlink(file);
    const previous=fs.statSync(file,{throwIfNoEntry:false});
    if (previous) {
      if (!previous.isFile()) throw Error('Expected a wallpaper file');
      // A copied or truncated original can still have the expected filename.
      // A valid thumbnail may differ between decoders, keep the first one.
      if (file===target && (previous.size!==bytes.length || !fs.readFileSync(file).equals(bytes))) {
        atomicWriteFileSync(file,bytes);
      }
      return;
    }
    atomicWriteFileSync(file,bytes);
    created.push(file);
  }
  try {
    // Content-addressed imports can share both the original and the thumbnail.
    add(target,buffer);
    if (typeof thumb === 'string' && thumb.length <= 24000 && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(thumb)) {
      add(target + '.preview',Buffer.from(thumb,'base64'));
    }
    const patch = activate
      ? { ...item, enabled:true, scene:'', recent:[fileName,...wallpaper.recent] }
      : { library:[...wallpaper.library,item] };
    const config = updateConfigPatch({wallpaper:patch},homeDir);
    return {fileName,target,config};
  } catch (error) {
    if (!wallpaper.library.some(x=>x.file===fileName)) {
      for (const file of created.reverse()) {
        try { fs.unlinkSync(file); } catch (cleanup) { appendLog('Import cleanup: '+cleanup.code,homeDir); }
      }
    }
    throw error;
  }
}

// Only thumbnails for registered wallpapers are transported. Originals stay on disk
// until selected. Older installations may have a reference without a thumbnail.
export function readPreviews(wallpaper, homeDir = os.homedir()) {
  const result = Object.create(null);
  for (const { file } of wallpaper.library) {
    if (!/^active-wallpaper-[a-f0-9]+\.[a-z0-9]+$/.test(file)) continue;
    // A missing or locked preview must not prevent delivery of the settings.
    try {
      const full = resolveWallpaperFilePath(file + '.preview', homeDir);
      const info = full && fs.statSync(full,{throwIfNoEntry:false});
      if (info?.isFile() && info.size <= 18000) {
        result[file] = 'data:image/jpeg;base64,' + fs.readFileSync(full).toString('base64');
      }
    } catch {}
  }
  return result;
}

export function clearWallpaper(homeDir = os.homedir(), file, cleanupFailed) {
  const { wallpaper } = readConfig(homeDir);
  const target = file ?? wallpaper.file;
  if (!wallpaper.library.some(item => item.file === target)) return readConfig(homeDir);
  const current = target === wallpaper.file;
  const next = updateConfigPatch({
    wallpaper: {
      ...(current && { enabled: Boolean(wallpaper.scene && wallpaper.enabled), file: '', name: '', mime: '' }),
      library: wallpaper.library.filter(item => item.file !== target),
    },
  }, homeDir);
  // A migrated backup or a user-managed file is never removed from disk.
  if (/^active-wallpaper-[0-9a-f]+\.(png|jpg|webp|gif|avif|mp4|webm)$/.test(target)) {
    for (const name of [target, target + '.preview']) {
      try {
        const full = resolveWallpaperFilePath(name,homeDir);
        if (full) fs.unlinkSync(full);
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        appendLog('Wallpaper removed from gallery, cleanup failed: '+(error.code || error.name),homeDir);
        cleanupFailed?.();
      }
    }
  }
  return next;
}

export function writeRuntimeState(state, homeDir = os.homedir()) {
  const payload = {
    ...(state && typeof state === 'object' ? state : {}),
    updatedAt: new Date().toISOString(),
  };
  try {
    const p = ensureDataDirs(homeDir);
    atomicWriteFileSync(p.stateFile, `${JSON.stringify(payload, null, 2)}\n`);
  } catch {}
  return payload;
}

export function readRuntimeState(homeDir = os.homedir()) {
  const p = getPaths(homeDir);
  try {
    if (!fs.existsSync(p.stateFile)) return null;
    assertNoSymlink(p.stateFile);
    return JSON.parse(fs.readFileSync(p.stateFile, 'utf8'));
  } catch {
    return null;
  }
}

export function appendLog(line, homeDir = os.homedir()) {
  try {
    const p = ensureDataDirs(homeDir);
    // Rotate log if > 512 KB
    if (fs.existsSync(p.logFile) && fs.statSync(p.logFile).size > 512 * 1024) {
      const old = fs.readFileSync(p.logFile, 'utf8');
      atomicWriteFileSync(p.logFile, old.slice(-128 * 1024));
    }
    const sanitized = String(line || '').replaceAll(os.homedir(), '<USER_HOME>');
    fs.appendFileSync(p.logFile, `[${new Date().toISOString()}] ${sanitized}\n`, 'utf8');
  } catch {}
}
