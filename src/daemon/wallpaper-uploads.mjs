/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
import { appendLog, saveWallpaperBuffer } from '../config/store.mjs';
import {
  ALLOWED_IMAGE_MIMES,
  ALLOWED_VIDEO_MIMES,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
} from '../config/schema.mjs';

const CHUNK_CHARS = 200_000;

export function wallpaperUploads(homeDir,sync,stopped) {
  const uploads = new WeakMap();
  return function receive(entry,msg) {
    const {type} = msg;
    if (type === 'wallpaperIntent' && typeof msg.id==='string' && msg.id.length<=100) {
      entry.uploadIntent = {id:msg.id,order:sync.nextChoice()};
      uploads.delete(entry);
      return;
    }
    if (type === 'wallpaperStart') {
      const id = String(msg.id || '');
      const mime = String(msg.mime || '').toLowerCase();
      const totalChunks = Number(msg.totalChunks || 0);
      if (!id || !Number.isInteger(totalChunks) || (!ALLOWED_IMAGE_MIMES.includes(mime) && !ALLOWED_VIDEO_MIMES.includes(mime)) || totalChunks < 1 || totalChunks > 512) {
        return;
      }
      uploads.set(entry, {
        id, thumb: msg.thumb,
        order: entry.uploadIntent?.id===id ? entry.uploadIntent.order : null,
        name: String(msg.name || 'wallpaper').slice(0, 128),
        mime,
        totalChunks,
        chunks: new Array(totalChunks),
        received: 0,
      });
      return;
    }
    if (type === 'wallpaperChunk') {
      const up = uploads.get(entry);
      if (up?.id !== msg.id || msg.data?.length > CHUNK_CHARS) return;
      const idx = Number(msg.index);
      if (!up || !Number.isInteger(idx) || idx < 0 || idx >= up.totalChunks || typeof msg.data !== 'string') return;
      if (up.chunks[idx] === undefined) up.received += 1;
      up.chunks[idx] = msg.data;
      return;
    }
    if (type === 'wallpaperCommit') {
      const id = String(msg.id || '');
      const up = uploads.get(entry);
      if (up?.id !== id) return;
      uploads.delete(entry);
      entry.uploadIntent = null;
      try {
        if (up.received !== up.totalChunks) throw Error('Incomplete upload');
        const buf = Buffer.from(up.chunks.join(''), 'base64');
        const maxBytes = ALLOWED_VIDEO_MIMES.includes(up.mime) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
        if (buf.byteLength === 0 || buf.byteLength > maxBytes) throw Error('Invalid upload size');
        const activate = up.order === sync.choice;
        const saved = saveWallpaperBuffer({buffer:buf,name:up.name,mime:up.mime,thumb:up.thumb,activate},homeDir);
        return sync.broadcast(saved.config).then(()=>{
          if (entry.session.closed || stopped()) return;
          const applied = activate && sync.choice === up.order && sync.config.wallpaper.file === saved.fileName;
          return entry.session.evaluate('window.__codexPrismImportDone?.('+JSON.stringify(id)+', '+applied+')');
        }).catch(()=>{});
      } catch (err) {
        const reason = err?.message === 'library-full' ? 'full' : 'failed';
        entry.session.evaluate('window.__codexPrismMediaError?.('+JSON.stringify(reason)+', '+JSON.stringify(id)+')').catch(()=>{});
        appendLog(`Wallpaper save error: ${err?.message || err}`, homeDir);
      }
    }
  };
}
