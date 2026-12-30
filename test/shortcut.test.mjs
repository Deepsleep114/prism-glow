/* Wallpaper Codex Engine · GPL-3.0-only · Modified 2026-12-30. */
/* Codex Prism · GPL-3.0-only · Real Windows shell links in a temporary profile. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const windows={skip:process.platform!=='win32'};
function profile(t){
  const temp=fs.realpathSync(os.tmpdir());
  // Exercise names outside the legacy ANSI code page even on Chinese Windows.
  const home=fs.mkdtempSync(path.join(temp,"prism-icon-中文 🚲 & O'Brien-"));
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(home)),temp);
    fs.rmSync(home,{recursive:true,force:true});
  });
  const appData=path.join(home,'Roaming');
  const data=path.join(home,'.codex-prism');
  const link=path.join(appData,'Microsoft/Windows/Start Menu/Programs/Codex (Prism).lnk');
  const root=path.join(home,'WindowsApps','OpenAI.Codex_1.0.0.0_x64__example');
  const source=path.join(root,'app/resources/icon-chatgpt.ico');
  const icon=path.join(data,'CodexPrism.ico');
  fs.mkdirSync(path.dirname(link),{recursive:true});
  fs.mkdirSync(path.dirname(source),{recursive:true});
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data,'LaunchCodexPrism.vbs'),"' fixture");
  const env={...process.env,USERPROFILE:home,APPDATA:appData,TEST_LINK:link,TEST_ICON:source};
  const ps=(...args)=>execFileSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive',...args],{encoding:'utf8',env,windowsHide:true,timeout:20000}).trim();
  const command=body=>ps('-Command',"$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"+body);
  command('Add-Type -AssemblyName System.Drawing;$s=[IO.File]::Create($env:TEST_ICON);try{[Drawing.SystemIcons]::Information.Save($s)}finally{$s.Dispose()}');
  // Read and change the resulting file through Explorer's independent automation API.
  const shell=body=>command(
    "$folder=(New-Object -ComObject Shell.Application).NameSpace([IO.Path]::GetDirectoryName($env:TEST_LINK));"+
    "$sc=$folder.ParseName([IO.Path]::GetFileName($env:TEST_LINK)).GetLink;"+body);
  const read=()=>JSON.parse(shell(
    "$file='';$index=$sc.GetIconLocation([ref]$file);"+
    "@{TargetPath=$sc.Path;Arguments=$sc.Arguments;WorkingDirectory=$sc.WorkingDirectory;"+
    "Description=$sc.Description;IconLocation=$file+','+$index}|ConvertTo-Json -Compress"));
  const run=mode=>ps('-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('../src/platform/win-shortcut.ps1',import.meta.url)),
    '-Mode',mode,'-PackageRoot',root,'-DataRoot',data,'-ShortcutPath',link);
  return {home,env,icon,link,source,data,root,shell,read,run};
}

test('Start menu installation keeps a working independent icon after Store package removal',windows,t=>{
  const {icon,source,data,read,run}=profile(t);
  const bytes=fs.readFileSync(source);
  assert.equal(run('Install'),'repaired');
  fs.unlinkSync(source);
  const result=read();
  assert.equal(result.IconLocation,icon+',0');
  assert.deepEqual(fs.readFileSync(icon),bytes);
  assert.equal(result.Arguments,'//B //NoLogo "'+path.join(data,'LaunchCodexPrism.vbs')+'"');
  assert.equal(result.WorkingDirectory,data);
  assert.equal(path.basename(result.TargetPath).toLowerCase(),'wscript.exe');
});

test('inspect and removal leave unrelated shortcuts, arguments and redirected folders untouched',windows,t=>{
  const {data,home,link,run,shell}=profile(t);
  assert.equal(run('Inspect'),'missing');
  assert.equal(run('Remove'),'missing');
  run('Install');
  const owned=fs.readFileSync(link);
  for(const mutation of [
    "$sc.Path=Join-Path $env:SystemRoot 'System32/notepad.exe'",
    "$sc.Arguments='some-other-application'",
  ]){
    shell(mutation+';$sc.Save($env:TEST_LINK)');
    const external=fs.readFileSync(link);
    for(const mode of ['Inspect','Install','Remove']){
      assert.equal(run(mode),'foreign');
      assert.deepEqual(fs.readFileSync(link),external);
    }
    fs.writeFileSync(link,owned);
  }
  const folder=path.dirname(link),redirected=path.join(home,'redirected');
  fs.renameSync(folder,redirected);
  fs.symlinkSync(redirected,folder,'junction');
  assert.equal(run('Remove'),'foreign');
  assert.deepEqual(fs.readFileSync(link),owned);
  fs.unlinkSync(folder);
  fs.renameSync(redirected,folder);
  shell("$sc.SetIconLocation('shell32.dll',5);$sc.Save($env:TEST_LINK)");
  assert.equal(run('Inspect'),'owned');
  fs.unlinkSync(path.join(data,'LaunchCodexPrism.vbs'));
  assert.equal(run('Remove'),'removed');
  assert.equal(fs.existsSync(link),false);
  assert.equal(run('Remove'),'missing');
});

test('an unreadable same-name link stays untouched during installation and removal', windows, t => {
  const { link, run } = profile(t);
  const original = Buffer.from('unrelated file');
  fs.writeFileSync(link, original);
  for (const mode of ['Inspect', 'Install', 'Repair', 'Remove']) {
    assert.equal(run(mode), 'foreign');
    assert.deepEqual(fs.readFileSync(link), original);
  }
});

test('repair migrates the old versioned icon once, without replacing user metadata or a custom icon',windows,t=>{
  const {read,run,icon,link,shell,source}=profile(t);
  assert.equal(run('Repair'),'missing');
  assert.equal(fs.existsSync(link),false);
  run('Install');
  shell("$sc.SetIconLocation($env:TEST_ICON.Replace('resources\\icon-chatgpt.ico','ChatGPT.exe'),0);$sc.Description='My link';$sc.Save($env:TEST_LINK)");
  fs.unlinkSync(icon);
  const before=read();
  assert.equal(run('Repair'),'repaired');
  assert.deepEqual(read(),{...before,IconLocation:icon+',0'});
  const stamp=fs.statSync(link).mtimeMs;
  assert.equal(run('Repair'),'current');
  assert.equal(fs.statSync(link).mtimeMs,stamp);
  fs.writeFileSync(icon,'bad');
  assert.equal(run('Repair'),'repaired');
  assert.deepEqual(fs.readFileSync(icon),fs.readFileSync(source));
  shell("$sc.SetIconLocation('shell32.dll',5);$sc.Save($env:TEST_LINK)");
  const custom=fs.readFileSync(link);
  assert.equal(run('Repair'),'custom');
  assert.equal(run('Install'),'custom');
  assert.deepEqual(fs.readFileSync(link),custom);
  shell("$sc.Arguments='some-other-application';$sc.Save($env:TEST_LINK)");
  const other=fs.readFileSync(link);
  assert.equal(run('Repair'),'foreign');
  assert.deepEqual(fs.readFileSync(link),other);
});

test('a damaged or unavailable package icon never destroys the saved icon or the shortcut',windows,t=>{
  const {icon,source,link,run}=profile(t);
  run('Install');
  const working=fs.readFileSync(icon);
  const original=fs.readFileSync(link);
  fs.writeFileSync(source,'invalid icon');
  assert.equal(run('Repair'),'unavailable');
  assert.deepEqual(fs.readFileSync(icon),working);
  assert.deepEqual(fs.readFileSync(link),original);
  fs.unlinkSync(source);
  assert.equal(run('Repair'),'unavailable');
  assert.deepEqual(fs.readFileSync(link),original);
});

test('portable CMD runs alone from a Unicode path, never creates a missing shortcut',windows,t=>{
  const {home,env,run,read,icon,shell}=profile(t);
  const tool='Repair-Prism-Icon.cmd';
  execFileSync(process.execPath,[fileURLToPath(new URL('../src/tools/pack-icon.mjs',import.meta.url)),home],{windowsHide:true});
  const start=()=>execFileSync(path.join(process.env.SystemRoot,'System32/cmd.exe'),['/d','/c',tool],
    {cwd:home,env,input:'\r\n',encoding:'utf8',windowsHide:true,timeout:25000});
  assert.throws(start,e=>e.stdout?.includes('Prism: missing'));
  run('Install');
  shell("$sc.SetIconLocation($env:TEST_ICON.Replace('resources\\icon-chatgpt.ico','ChatGPT.exe'),0);$sc.Save($env:TEST_LINK)");
  fs.unlinkSync(icon);
  const before=read();
  if(shell("if(Get-AppxPackage -Name OpenAI.Codex){'installed'}")==='installed'){
    assert.match(start(),/Prism: repaired/);
    assert.deepEqual(read(),{...before,IconLocation:icon+',0'});
    assert.ok(fs.statSync(icon).size>0);
    assert.match(start(),/Prism: current/);
  }else{
    assert.throws(start,e=>e.stdout?.includes('Prism: unavailable'));
    assert.deepEqual(read(),before);
  }
});
