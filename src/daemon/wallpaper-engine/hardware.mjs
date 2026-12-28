/* Prism Glow · GPL-3.0-only · Modified 2026-12-28. */
// SPDX-License-Identifier: GPL-3.0-only
// Source Wallpapers 1.0.1 · 2026-12-27. Optional local Windows GPU path.
// The installer pins an explicitly chosen FFmpeg by file digest. Never resolve
// an executable via the wallpaper, the page, the working directory or PATH.
import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const manifest = fileURLToPath(new URL('../../../source-wallpapers.local.json', import.meta.url));
export async function encoderPath() {
  try {
    const st=await fs.promises.lstat(manifest);
    if (!st.isFile() || st.size>4096 || process.platform!=='win32') return;
    const {file,sha256}=JSON.parse(await fs.promises.readFile(manifest,'utf8'));
    if (!/^[a-z]:[\\/]/i.test(file) || !/^ffmpeg([-.0-9a-z_]+)?\.exe$/i.test(path.basename(file))) return;
    const binary=await fs.promises.lstat(file);
    if (!binary.isFile() || binary.size>512*1024**2 || !/^[a-f0-9]{64}$/.test(sha256)) return;
    const hash=createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    if (hash.digest('hex')===sha256) return file;
  } catch {}
}

// FFmpeg inserts a four-byte start code and AUD before every access unit.
// Keep complete access units across arbitrary pipe boundaries, including
// split delimiters. A lost inter frame requires waiting for a fresh IDR.
const aud=Buffer.from([0,0,0,1,9]);
const nal=Buffer.from([0,0,1]);
export function accessUnits(emit) {
  let tail=Buffer.alloc(0), offset=0;
  return function parse(chunk) {
    if (tail.length+chunk.length>16*1024**2) throw Error('Oversize H.264 frame');
    tail=tail.length ? Buffer.concat([tail,chunk]) : chunk;
    if (tail.length<5) return;
    if (!tail.subarray(0,5).equals(aud)) throw Error('Missing access unit delimiter');
    for (;;) {
      const end=tail.indexOf(aud,Math.max(5,offset));
      if (end<0) { offset=tail.length-4; break; }
      const unit=tail.subarray(0,end);
      let key=false;
      for (let i=unit.indexOf(nal,5);i!==-1;i=unit.indexOf(nal,i+3)) {
        const type=unit[i+3]&31;
        if (type===5) {key=true;break;}
        if (type===1) break;
      }
      emit(unit,key);
      tail=tail.subarray(end);
      offset=0;
    }
  };
}
export function captureArgs(hwnd,{width,height,fps}) {
  if (!/^[1-9][0-9]{0,15}$/.test(hwnd) || !Number.isSafeInteger(+hwnd) ||
      !Number.isInteger(width)||width<64||width>3840||
      !Number.isInteger(height)||height<64||height>2160||![24,30,60].includes(fps))
    throw Error('Expected an owned window and bounded capture settings');
  const input='gfxcapture=hwnd='+hwnd+':capture_cursor=0:max_framerate='+fps+':width='+width+':height='+height+'[v]';
  return ['-hide_banner','-loglevel','error','-nostdin','-filter_complex',input,'-map','[v]','-an',
    '-c:v','h264_nvenc','-preset','p2','-tune','ull','-rc','constqp','-qp','16','-bf','0',
    '-g',String(Math.ceil(fps/2)),'-zerolatency','1','-delay','0','-bsf:v','h264_metadata=aud=insert',
    '-fps_mode','passthrough','-flush_packets','1','-f','h264','pipe:1'];
}
export function relay(owner,exe,format,send,jpeg,error) {
  let ff, ack=Buffer.alloc(0), mode=exe?'init':'jpeg', timer, synced=false;
  function close() {
    mode='closed';
    clearTimeout(timer);
    if (ff && ff.exitCode===null && !ff.killed) ff.kill();
  }
  function fallback() {
    if (mode!=='gpu') return;
    close();
    mode='jpeg';
    owner.stdin.write('jpeg\n');
  }
  function gpu(hwnd) {
    mode='gpu';
    const args=captureArgs(hwnd,format);
    ff=spawn(exe,args,{windowsHide:true,stdio:['ignore','pipe','ignore'],
      env:Object.fromEntries(['SYSTEMROOT','WINDIR','TEMP','TMP','LOCALAPPDATA','USERPROFILE','APPDATA','PROGRAMDATA','ProgramFiles','ProgramW6432']
        .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))});
    const parse=accessUnits((unit,key)=>{
      if (key) synced=true;
      if (!synced) return;
      if (!send(unit,key)) synced=false;
      else clearTimeout(timer);
    });
    timer=setTimeout(fallback,5200);
    ff.once('error',fallback);
    ff.once('close',fallback);
    ff.stdout.on('data',chunk=>{
      if (mode!=='gpu') return;
      try {parse(chunk);} catch {fallback();}
    });
    ff.stdout.on('error',fallback);
  }
  owner.on('close',close);
  owner.stdout.on('data',chunk=>{
    if (mode==='closed') return;
    try {
      if (mode==='jpeg') return jpeg(chunk);
      if (mode!=='init') throw Error('Unexpected owner data');
      ack=Buffer.concat([ack,chunk]);
      if (ack.length>32) throw Error('Unexpected HWND');
      if (!ack.includes(10)) return;
      const m=/^WE ([1-9][0-9]{0,15})\r?\n$/.exec(ack.toString('latin1'));
      if (!m) throw Error('Unverified HWND');
      gpu(m[1]);
    } catch {error();}
  });
  return { close, fallback };
}
