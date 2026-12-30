/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/* Codex Prism · GPL-3.0-only · Files are selected by the normalized config, never by an arbitrary path. */
import fs from 'node:fs';
import { resolveWallpaperFilePath } from '../config/store.mjs';
import { SPECTRUM, readSpectrumAsset, spectrumVideo, spectrumReading } from '../config/spectrum.mjs';
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from '../config/schema.mjs';

// Validate an indexed selection before changing config.json. Keep these bytes
// for the initial delivery so multiple windows don't have to reopen the file.
export function readLocalMedia(wp,homeDir) {
  const file=resolveWallpaperFilePath(wp.file,homeDir);
  if (!file) throw Error('Invalid wallpaper');
  const st=fs.statSync(file);
  const limit=wp.mime.startsWith('video/') ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (!st.isFile() || st.size<1 || st.size>limit) throw Error('Invalid wallpaper');
  const bytes=fs.readFileSync(file);
  if (st.size!==bytes.length) throw Error('Wallpaper changed');
  return bytes;
}

export function activeMediaKey(cfg, homeDir) {
  const wp = cfg.wallpaper;
  if (!cfg.enabled || !wp.enabled || wp.scene || !wp.file) return '';
  if (wp.file === SPECTRUM.file) return SPECTRUM.file + (cfg.smartVideo ? '' : ':single');
  try {
    const full = resolveWallpaperFilePath(wp.file, homeDir);
    if (!full) return '';
    const st = fs.statSync(full);
    return wp.file + ':' + st.size + ':' + Math.trunc(st.mtimeMs);
  } catch {
    return '';
  }
}

export function selectWallpaperFile(wallpaper, patch) {
  const selected = patch.file === SPECTRUM.file ? SPECTRUM : wallpaper.library.find(x => x.file === patch.file);
  for (const field of ['library', 'file', 'mime', 'kind', 'name']) delete patch[field];
  if (selected) Object.assign(patch, selected);
}

// Only our two hash-checked files use this 12 x 1 s fragmented layout.
// Read top-level box lengths once instead of scanning large blobs in each renderer.
function boundaries(bytes) {
  const offsets=[];
  for(let at=0; at<bytes.length;) {
    const length=bytes.readUInt32BE(at);
    if (length<8 || at+length>bytes.length) throw new Error('Invalid Spectrum fragment');
    if (bytes.toString('ascii',at+4,at+8)==='moof') offsets.push(at);
    at+=length;
  }
  if (offsets.length!==12) throw new Error('Unexpected Spectrum duration');
  return [...offsets,bytes.length];
}

// Deliver each slice separately so a full base64 string is never allocated by the daemon.
// The renderer consumes and deletes this per-window queue in __codexPrismApplyHostState.
export async function transferWallpaper(session, cfg, homeDir, selectedBytes, current=()=>true) {
  const file = cfg.wallpaper.file;
  const bytes = file === SPECTRUM.file
    ? readSpectrumAsset(spectrumVideo)
    : selectedBytes ?? readLocalMedia(cfg.wallpaper,homeDir);
  await session.evaluate('window.__codexPrismIncomingMedia = []; true;');
  if (!bytes) return;
  const queue='window.__codexPrismIncomingMedia';
  async function send(data, target) {
    const chunkBytes=150_000;
    for(let offset=0;offset<data.length;offset+=chunkBytes) {
      if (!current()) return;
      const chunk=data.toString('base64',offset,offset+chunkBytes);
      await session.evaluate(target+'.push('+JSON.stringify(chunk)+'); true;');
    }
  }
  await send(bytes,queue);
  if(file===SPECTRUM.file && current()) {
    const low=cfg.smartVideo ? readSpectrumAsset(spectrumReading) : null;
    const index=[boundaries(bytes),low && boundaries(low)];
    await session.evaluate(queue+'.index='+JSON.stringify(index)+'; '+queue+'.low=[]; true;');
    if(low) await send(low,queue+'.low');
  }
}
