/* WCE · GPL-3.0-only · Offline native build and synthetic view tests.
 * --test-on-desktop additionally draws a short-lived red/blue test card and
 * verifies live optics in memory. This is never started by CI or the launcher.
 */
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
if(process.platform!=='win32')throw Error('Requires Windows');
const root=fileURLToPath(new URL('../../',import.meta.url));
const windows=path.join(root,'src','quota','windows');
const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wce-native-'));
const portable=path.join(temp,'package');
const desktop=process.argv.includes('--test-on-desktop');
const run=(exe,args)=>execFileSync(exe,args,{windowsHide:true,cwd:root,encoding:'utf8',timeout:45000});
try{
  console.log(run(process.execPath,[path.join(windows,'build.mjs'),portable]).trim());
  for(const row of fs.readFileSync(path.join(portable,'SHA256SUMS.txt'),'utf8').trim().split(/\r?\n/)){
    const [hash,rel]=row.split('  ');
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(portable,rel))).digest('hex'),hash,rel);
    assert.doesNotMatch(rel,/test\/|fixture|samples|\.sqlite|\.log$/);
  }
  for(const type of (desktop?['GlassSmoke','OpticalCheck']:['GlassSmoke'])){
    const exe=path.join(portable,type+'.exe');
    run(compiler,['/nologo','/target:exe','/codepage:65001','/out:'+exe,
      '/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:System.Web.Extensions.dll','/r:System.Xaml.dll',
      ...['PresentationCore','PresentationFramework','WindowsBase'].map(lib=>'/r:'+path.join(path.dirname(compiler),'WPF',lib+'.dll')),
      ...['GlassWindow','LocalLens','ClearRim','MonitorBackdrop','TokenChart'].map(src=>path.join(windows,src+'.cs')),
      path.join(root,'test','quota',type+'.cs')]);
    const log=run(exe,[type==='GlassSmoke'?path.join(temp,'samples'):'--test-on-desktop']);
    assert.match(log,/OK/);
    console.log(log.trim());
  }
}finally{
  if(path.dirname(temp)===os.tmpdir()&&/^wce-native-[\w-]{6}$/.test(path.basename(temp)))
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:120});
}
