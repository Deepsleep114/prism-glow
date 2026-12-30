/* WCE · GPL-3.0-only · 2026-12-30. Offline native build. No downloads, no install. */
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const out=path.resolve(process.argv[2]||path.join(root,'dist','WCE-Quota'));
if(process.platform!=='win32')throw Error('Windows .NET Framework 4.x required');
if(fs.existsSync(out))throw Error('Choose a new output directory. No overwrite.');
const source=path.join(root,'src','quota','windows');
const inside=path.join(out,'app');
const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');

function icon() {
  const sizes=[16,24,32,48,64,128];
  const head=Buffer.alloc(6+16*sizes.length);head.writeUInt16LE(1,2);head.writeUInt16LE(sizes.length,4);
  const images=[head];let offset=head.length;
  for(const [i,n] of sizes.entries()) {
    const raw=Buffer.alloc(40+n*n*4+Math.ceil(n/32)*n*4);
    raw.writeUInt32LE(40,0);raw.writeUInt32LE(n,4);raw.writeUInt32LE(n*2,8);
    raw.writeUInt16LE(1,12);raw.writeUInt16LE(32,14);raw.writeUInt32LE(n*n*4,20);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const u=(x+.5)/n,v=(y+.5)/n;
      const dist=Math.hypot(Math.max(0,Math.abs(u-.5)-.18),Math.max(0,Math.abs(v-.5)-.18));
      const a=Math.round(255*Math.min(1,Math.max(0,(.303-dist)*n+.5)));
      const color=dist>.261?[89,133,165]:[14+12*(1-v),31+21*(1-v),53+23*(1-v)];
      // Two offset, rounded quota tracks on tinted glass.
      const line=(start,end,cy)=>Math.hypot(u-Math.max(start,Math.min(end,u)),v-cy);
      const top=line(.235,.765,.36),bottom=line(.235,.765,.64);
      let rgb=Math.min(top,bottom)<.067?[66,93,114]:color;
      if(line(.235,.69,.36)<.068)rgb=[100,232,209];
      if(line(.235,.505,.64)<.068)rgb=[255,200,125];
      const k=40+((n-y-1)*n+x)*4;
      raw[k]=rgb[2];raw[k+1]=rgb[1];raw[k+2]=rgb[0];raw[k+3]=a;
    }
    const d=6+i*16;
    head[d]=head[d+1]=n;head.writeUInt16LE(1,d+4);head.writeUInt16LE(32,d+6);
    head.writeUInt32LE(raw.length,d+8);head.writeUInt32LE(offset,d+12);
    offset+=raw.length;images.push(raw);
  }
  return Buffer.concat(images);
}
const copy=(name,rel=name)=>{
  const dest=path.join(inside,rel);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.copyFileSync(path.join(root,name),dest,fs.constants.COPYFILE_EXCL);
};
fs.mkdirSync(inside,{recursive:true});
for(const name of ['LICENSE','NOTICE','THIRD_PARTY_NOTICES.md','bin/quota-island.mjs',
  'src/platform/codex-env.mjs','src/platform/linux-codex.mjs','src/platform/win-codex-helper.ps1',
  'src/platform/win-codex-native.cs','src/cdp/transport.mjs','src/cdp/target-filter.mjs',
  'src/daemon/local-usage.mjs','src/daemon/wallpaper-engine/library.mjs','src/daemon/wallpaper-engine/webm.mjs',
  'src/daemon/wallpaper-engine/windows.mjs',
  ...['reader.mjs','model.mjs','hub.mjs','journal.mjs','desktop.mjs','floating.mjs','bundle.mjs',
    'ui/format.js','ui/plot.js','ui/layout.js','ui/island.js','ui/island.html','ui/island.css','ui/trigger.js',
    'glass/core.js','glass/glass.css','glass/surface.js','glass/optics.js','glass/button.js',
    'glass/LICENSE-MIT','glass/qyin-runtime.json','windows/QuotaIsland.cs','windows/GlassWindow.cs',
    'windows/ClearRim.cs','windows/LocalLens.cs','windows/MonitorBackdrop.cs','windows/TokenChart.cs','windows/QuotaIsland.manifest',
    'windows/token-monitor/DockBackdrop.cs','windows/token-monitor/NativeCurve.cs','windows/token-monitor/LICENSE',
    'windows/build.mjs','windows/启动说明.txt'].map(file=>'src/quota/'+file)
])copy(name);
fs.copyFileSync(path.join(source,'启动说明.txt'),path.join(out,'使用与停用.txt'));
const file=path.join(out,'启动额度岛.exe'),ico=path.join(inside,'quota.ico');
fs.writeFileSync(ico,icon(),{flag:'wx'});
execFileSync(compiler,['/nologo','/target:winexe','/optimize+','/platform:anycpu','/codepage:65001',
  '/out:'+file,'/win32icon:'+ico,'/win32manifest:'+path.join(source,'QuotaIsland.manifest'),
  '/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:System.Web.Extensions.dll','/r:System.Xaml.dll',
  ...['WindowsBase','PresentationCore','PresentationFramework','WindowsFormsIntegration'].map(d=>'/r:'+path.join(path.dirname(compiler),'WPF',d+'.dll')),
  ...['QuotaIsland.cs','GlassWindow.cs','ClearRim.cs','LocalLens.cs','MonitorBackdrop.cs','TokenChart.cs'].map(f=>path.join(source,f))],{windowsHide:true,stdio:'inherit'});
// Token Monitor's unmodified Windows 11 backdrop is built from the two
// accompanying MIT sources. Use only the Windows/.NET references on disk.
const gac=name=>{
  const folder=path.join(process.env.SystemRoot,'Microsoft.NET','assembly','GAC_MSIL',name);
  const ref=fs.readdirSync(folder).map(v=>path.join(folder,v,name+'.dll')).find(f=>fs.existsSync(f));
  if(!ref)throw Error('Missing Windows assembly '+name);
  return ref;
};
const refs=['System.Web.Extensions.dll','System.Numerics.dll',
  path.join(path.dirname(compiler),'System.Runtime.WindowsRuntime.dll'),
  gac('System.Runtime'),gac('System.Numerics.Vectors'),
  ...['Foundation','Graphics','UI'].map(k=>path.join(process.env.SystemRoot,'System32','WinMetadata','Windows.'+k+'.winmd'))];
execFileSync(compiler,['/nologo','/target:winexe','/optimize+','/platform:x64','/codepage:65001',
  '/out:'+path.join(inside,'TokenMonitor.DockBackdrop.exe'),...refs.map(r=>'/r:'+r),
  ...['DockBackdrop.cs','NativeCurve.cs'].map(n=>path.join(source,'token-monitor',n))],{windowsHide:true,stdio:'inherit'});
const check=execFileSync(process.execPath,['bin/quota-island.mjs','self-check'],{cwd:inside,encoding:'utf8',windowsHide:true});
if(!check.startsWith('OK|'))throw Error('Portable smoke test failed');
const files=fs.readdirSync(out,{recursive:true}).filter(f=>fs.statSync(path.join(out,f)).isFile()).sort();
const digest=files.map(f=>createHash('sha256').update(fs.readFileSync(path.join(out,f))).digest('hex')+'  '+f.replaceAll('\\','/')).join('\r\n');
fs.writeFileSync(path.join(out,'SHA256SUMS.txt'),digest+'\r\n',{flag:'wx'});
console.log(check.trim(),files.length+' files + manifest');
