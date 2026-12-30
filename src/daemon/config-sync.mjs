/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
import crypto from 'node:crypto';
import { createDefaultConfig } from '../config/schema.mjs';
import { appendLog, clearWallpaper, readConfig, readPreviews, updateConfigPatch, writeConfig } from '../config/store.mjs';
import { SPECTRUM } from '../config/spectrum.mjs';
import { activeMediaKey, selectWallpaperFile, readLocalMedia, transferWallpaper } from './wallpaper-media.mjs';

// A poll, a binding and a media transfer can all be at different await points.
// There is one current snapshot. Only the per-window delivery may await.
export function configSync(homeDir, sessions, stopped) {
  let current, selection;
  const mediaKey = cfg => activeMediaKey(cfg,homeDir);

  function accept(cfg, unavailable=false) {
    const rev = crypto.createHash('sha256').update(JSON.stringify(cfg)).digest('hex').slice(0,12);
    if (rev !== current?.rev || unavailable !== current.unavailable) current = {cfg,rev,unavailable};
    return current;
  }

  function refresh() {
    try { return accept(readConfig(homeDir)); }
    catch (error) {
      if (!current?.unavailable) appendLog('Configuration read failed: '+(error.code || error.name),homeDir);
      // Defaults here are only for rendering. Every mutation rereads the disk.
      return accept(current?.cfg ?? createDefaultConfig(),true);
    }
  }

  const needsPush = entry => entry.snapshot !== current || entry.pushedMediaKey !== mediaKey(current.cfg);

  async function deliver(entry,forceMedia) {
    const {session} = entry;
    while (!session.closed && !stopped()) {
      let snapshot = current;
      const mKey = mediaKey(snapshot.cfg);
      const needMedia = forceMedia || entry.pushedMediaKey !== mKey;
      const wp = snapshot.cfg.wallpaper;
      const target = selection?.file === wp.file && wp.enabled && !wp.scene
        ? selection : null;
      if (target && mKey !== target.key) throw Error('Wallpaper unavailable');
      if (needMedia && mKey) {
        const discard = () => session.evaluate('delete window.__codexPrismIncomingMedia; true;').catch(()=>{});
        let cancelled = false;
        const valid = () => {
          if (stopped() || session.closed || (current !== snapshot && mediaKey(current.cfg) !== mKey)) {
            cancelled = true;
            return false;
          }
          // An unrelated edit does not require retransmitting a large video.
          snapshot = current;
          return true;
        };
        try {
          await transferWallpaper(session,snapshot.cfg,homeDir,target?.bytes,valid);
          if (cancelled || !valid()) {
            await discard();
            continue;
          }
          if (mediaKey(snapshot.cfg) !== mKey) throw Error('Wallpaper changed during transfer');
        } catch (error) {
          await discard();
          throw error;
        }
      }
      if (session.closed || stopped()) return;
      const {cfg,rev,unavailable}=snapshot;
      const ack=entry.requestId ?? 0;
      const libraryKey = cfg.wallpaper.library.map(x=>x.file).join('|');
      const payload = {...cfg,_revision:rev,_ack:ack,_readError:unavailable,_mount:entry.mounting===true};
      if (forceMedia || entry.libraryKey !== libraryKey) payload._thumbs = readPreviews(cfg.wallpaper,homeDir);
      const applied = await session.evaluate(
        'window.__codexPrismApplyHostState && window.__codexPrismApplyHostState('+
          JSON.stringify(payload)+', '+needMedia+', '+(process.platform==='win32' && entry.mainWindow===true)+')',
        {awaitPromise:true, timeoutMs:15000}
      );
      if (applied === 'superseded') {
        entry.snapshot = null;
        return;
      }
      if (applied !== true) throw Error('Renderer did not accept Prism state');
      entry.libraryKey = libraryKey;
      entry.snapshot = snapshot;
      entry.pushedMediaKey = mKey;
      if (current === snapshot) return;
      forceMedia = false;
    }
  }

  // Always resume from the latest snapshot, including after a failed send.
  function push(entry,forceMedia=false) {
    const send = () => deliver(entry,forceMedia);
    const pending = (entry.sync ?? Promise.resolve()).then(send,send);
    const clear = () => { if (entry.sync === pending) entry.sync = null; };
    pending.then(clear,clear);
    entry.sync = pending;
    return pending;
  }

  async function broadcast(cfg, optimisticEntry, selected) {
    const previous = current;
    if (selected) selection = selected;
    const snapshot = accept(cfg);
    for (const entry of sessions.values()) {
      if (entry.session.closed || !entry.ready || entry.attaching) continue;
      if (entry === optimisticEntry && !entry.sync && entry.snapshot === previous && !previous.unavailable &&
          entry.pushedMediaKey === mediaKey(cfg) && current === snapshot) {
        entry.snapshot = snapshot;
        continue;
      }
      try { await push(entry); }
      catch (err) { appendLog('Broadcast sync warning: '+(err.code || err.name),homeDir); }
    }
    if (selected && selection === selected) {
      selection = null;
      if (mediaKey(cfg) !== selected.key) selected.lost();
    }
  }

  // A choice is ordered when the user acts, before any image decode or upload.
  let choice = 0;
  const nextChoice = () => ++choice;

  function saveError(entry,requestId,error,media=false) {
    appendLog('Settings not saved: '+(error.code || error.name),homeDir);
    entry.snapshot = null;
    entry.session.evaluate('window.__codexPrismSaveError?.('+requestId+', '+media+')').catch(()=>{});
    refresh();
    push(entry).catch(()=>{});
  }

  function stageMedia(candidate,previous,entry,requestId) {
    const key = mediaKey({enabled:true,wallpaper:candidate});
    if (!key) throw Error('Wallpaper unavailable');
    const bytes = readLocalMedia(candidate,homeDir);
    const lost = () => {
      // Restore only the selection. Keep unrelated intervening edits intact.
      try {
        const {wallpaper:now} = readConfig(homeDir);
        if (now.file !== candidate.file || now.scene || !now.enabled) return;
        const {file,name,mime,kind,scene,recent,enabled} = previous;
        const indexed = !file || file===SPECTRUM.file || now.library.some(item=>item.file===file);
        const prior = indexed ? {file,name,mime,kind,scene,recent,enabled}
          : {file:'',name:'',mime:'',scene,recent,enabled:enabled && Boolean(scene)};
        const restored = updateConfigPatch({wallpaper:prior},homeDir);
        void broadcast(restored);
        saveError(entry,requestId,Error('Wallpaper unavailable'),true);
      } catch (error) { saveError(entry,requestId,error,true); }
    };
    return {file:candidate.file,key,bytes,lost};
  }

  function save(entry,msg) {
    const {type,patch} = msg;
    const requestId = entry.requestId = Number.isSafeInteger(msg.requestId) ? msg.requestId : 0;
    let media = false;
    try {
      if (type === 'wallpaperClear') {
        let incomplete = false;
        const next = clearWallpaper(homeDir,msg.file,()=>{incomplete=true;});
        if (incomplete) entry.session.evaluate('window.__codexPrismSaveError?.('+requestId+', false, true)').catch(()=>{});
        if (current.cfg.wallpaper.file === msg.file) nextChoice();
        return broadcast(next);
      }
      const cur = readConfig(homeDir);
      if (type === 'resetConfig') {
        const def = createDefaultConfig();
        const {file,name,mime,kind,library,favorites,recent} = cur.wallpaper;
        Object.assign(def.wallpaper,{file,name,mime,kind,library,favorites,recent,enabled:false});
        const next = writeConfig(def,homeDir);
        nextChoice();
        entry.session.evaluate('window.__codexPrismResetDone?.('+requestId+')').catch(()=>{});
        return broadcast(next);
      }
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return;
      const wp = patch.wallpaper;
      if (wp && (typeof wp !== 'object' || Array.isArray(wp))) return;
      const selecting = wp && ['file','scene','enabled'].some(key=>Object.hasOwn(wp,key));
      let selected;
      if (wp) {
        const requested = wp.file;
        selectWallpaperFile(cur.wallpaper,wp);
        if (requested && !wp.file) {
          media = true;
          throw Error('Unknown gallery item');
        }
      }
      const change = selecting || Object.hasOwn(patch,'enabled');
      if (change) {
        const candidate = {...cur.wallpaper,...wp};
        if ((patch.enabled ?? cur.enabled) && candidate.enabled && !candidate.scene &&
            candidate.file && candidate.file !== SPECTRUM.file) {
          media = true;
          selected = stageMedia(candidate,cur.wallpaper,entry,requestId);
          media = false;
        }
      }
      const next = updateConfigPatch(patch,homeDir);
      if (msg.migration === true) {
        entry.session.evaluate('window.__codexPrismMigrated?.('+requestId+')').catch(()=>{});
      }
      if (change) nextChoice();
      return broadcast(next,change ? null : entry,selected);
    } catch (error) { saveError(entry,requestId,error,media); }
  }

  return {refresh,needsPush,push,broadcast,save,nextChoice,
    get config(){return current.cfg;}, get choice(){return choice;}};
}
