/* Codex Prism · GPL-3.0-only. Fake scheduled tasks, Run values and installation folders. */
import assert from 'node:assert/strict';
import child from 'node:child_process';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {getPaths} from '../src/config/store.mjs';
import {installEntrypoints,uninstallEntrypoints,installationPending,startDaemonDetached} from '../src/platform/win-launcher.mjs';

const windows={skip:process.platform!=='win32'};

// Run the actual control flow against a process-local in-memory task and key.
test('setup verifies startup registration, retires only its fallback, and reports failed removals',windows,()=>{
  const source=fs.readFileSync(new URL('../src/platform/win-autostart.ps1',import.meta.url),'utf8')
    .replace('[Security.Principal.WindowsIdentity]::GetCurrent()', "@{ Name='Fixture'; User=@{Value='SYNTHETIC'} }");
  const mock=String.raw`
$ErrorActionPreference='Stop'
$script:task=$null
$script:value=$null
$script:key=[pscustomobject]@{}
$script:key | Add-Member ScriptMethod GetValue { return $script:value }
$script:key | Add-Member ScriptMethod Close {}
function Get-Item($LiteralPath,$ErrorAction) {
  if ($LiteralPath -notlike 'HKCU:\*\Run') { throw 'wrong registry path' }
  return $script:key
}
function Test-Path { return $true }
function New-Item { throw 'unexpected key creation' }
function New-ItemProperty($LiteralPath,$Name,$Value,$PropertyType,$ErrorAction) {
  if ($blockRun) { throw 'run denied' }
  if ($null -ne $script:value) { throw 'unexpected overwrite' }
  $script:value=$Value
}
function Remove-ItemProperty {
  if ($blockRemove) { throw 'remove denied' }
  if (!$noOp) { $script:value=$null }
}
function Get-ScheduledTask($TaskPath,$TaskName,$ErrorAction) {
  if ($TaskPath -ne '\' -or $TaskName -ne 'CodexPrismDaemon' -or $noQuery) { throw 'query denied' }
  if (!$script:task) {
    throw [Management.Automation.ErrorRecord]::new([Exception]::new('not found'),'CmdletizationQuery_NotFound_TaskName',
      [Management.Automation.ErrorCategory]::ObjectNotFound,$TaskName)
  }
  $script:task
}
function New-ScheduledTaskAction($Execute,$Argument) { @{Execute=$Execute; Arguments=$Argument} }
function New-ScheduledTaskTrigger {
  @{CimClass=@{CimClassName='MSFT_TaskLogonTrigger'};Enabled=$true;UserId='Fixture'}
}
function New-ScheduledTaskSettingsSet { 'settings' }
function Register-ScheduledTask($Action,$Trigger) {
  if ($blockTask) { throw 'task denied' }
  if ($script:task) { throw 'unexpected overwrite' }
  $script:task=@{State='Ready';Actions=@($Action);Triggers=@($Trigger);Principal=@{UserId='Fixture'}}
}
function Enable-ScheduledTask { $script:task.State='Ready' }
function Unregister-ScheduledTask {
  if ($blockRemove) { throw 'remove denied' }
  if (!$noOp) { $script:task=$null }
}
`;
  const matrix=String.raw`
function Check-Startup($mode) {
  & $manager -Mode $mode -DaemonVbs "D:\中文 & O'Brien\StartDaemonSilent.vbs"
}
$blockTask=$true
Check-Startup Install
$blockTask=$false
Check-Startup Install
$blockTask=$true
Check-Startup Install
$script:task.State='Disabled'
Check-Startup Install
Check-Startup Remove
Check-Startup Remove
$blockRun=$true
Check-Startup Install
$blockRun=$false
Check-Startup Install
$blockTask=$false
$blockRemove=$true
Check-Startup Install
Check-Startup Remove
$blockRemove=$false
$noOp=$true
Check-Startup Remove
$noOp=$false
Check-Startup Remove
$script:value='other app'
Check-Startup Install
Check-Startup Remove
$script:value=$null
Check-Startup Install
$script:task.Actions[0].Arguments='external'
Check-Startup Install
Check-Startup Remove
$noQuery=$true
Check-Startup Install
$noQuery=$false
$script:task=$null
$blockTask=$true
Check-Startup Install
$blockTask=$false
$blockRemove=$true
Check-Startup Install
$blockRemove=$false
$script:task.Triggers[0].Enabled=$false
Check-Startup Install
`;
  const script=mock+'\n$manager={\n'+source+'\n}\n'+matrix;
  const out=child.execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {encoding:'utf8',windowsHide:true,timeout:15000});
  const result=out.trim().split(/\r?\n/).map(s=>JSON.parse(s));
  assert.deepEqual(result.map(r=>[r.task,r.run]),[
    ['missing','owned'], ['owned','missing'], ['owned','missing'], ['owned','missing'],
    ['missing','missing'], ['missing','missing'], ['missing','missing'], ['missing','owned'],
    ['owned','owned'], ['owned','owned'], ['owned','owned'], ['missing','missing'],
    ['owned','foreign'], ['missing','foreign'], ['owned','missing'], ['foreign','owned'],
    ['foreign','missing'], ['unknown','missing'],
    ['missing','owned'], ['owned','owned'], ['unknown','owned'],
  ]);
  assert.deepEqual(result[1].removed,['run']);
  assert.deepEqual(result[4].removed,['task']);
  assert.deepEqual(result[5].removed,[]);
  for(const i of [6,9,10]) assert.deepEqual(result[i].failed,['task','run']);
  assert.deepEqual(result[8].failed,['run']);
  assert.deepEqual(result[11].removed,['task','run']);
  assert.deepEqual(result[17].failed,['task']);
  assert.deepEqual(result[20].failed,['task']);
});

function sandbox(t) {
  const parent=fs.realpathSync(os.tmpdir());
  const home=fs.mkdtempSync(path.join(parent,"prism-安装 & O'Brien-"));
  const paths=getPaths(home);
  const replies={
    shortcut:'missing',
    startup:{task:'missing',run:'missing',removed:[],failed:[]},
  };
  const realExec=child.execFileSync;
  child.execFileSync=(_exe,args)=>{
    const script=path.basename(args[args.indexOf('-File')+1]);
    if(script==='win-shortcut.ps1')return args.includes('Install')?'custom':replies.shortcut;
    if(script==='win-autostart.ps1')return JSON.stringify(replies.startup);
    if(script==='win-codex-helper.ps1')return '{"ok":true,"appId":"example","installLocation":"mock"}';
    throw Error('Unexpected process');
  };
  syncBuiltinESMExports();
  t.after(()=>{
    child.execFileSync=realExec;
    syncBuiltinESMExports();
    assert.equal(path.dirname(fs.realpathSync(home)),parent);
    fs.rmSync(home,{recursive:true,force:true});
  });
  return {home,paths,replies};
}

test('foreign shortcut blocks setup before writes. Uninstall lists failures and retries without losing settings',windows,t=>{
  const {home,paths,replies}=sandbox(t);
  replies.shortcut='foreign';
  assert.throws(()=>installEntrypoints(home),/Codex \(Prism\).lnk/);
  assert.equal(fs.existsSync(paths.root),false);
  replies.shortcut='missing';
  installEntrypoints(home);
  fs.writeFileSync(paths.configFile,'kept');
  replies.shortcut='foreign';
  replies.startup={task:'owned',run:'missing',removed:[],failed:['task']};
  const remove=fs.unlinkSync;
  fs.unlinkSync=file=>{
    if(file===paths.daemonVbs)throw Object.assign(Error('in use'),{code:'EPERM'});
    return remove(file);
  };
  let result;
  try {result=uninstallEntrypoints({},home);} finally {fs.unlinkSync=remove;}
  assert.equal(result.ok,false);
  assert.deepEqual(result.failed.map(f=>f.item),['ScheduledTask:CodexPrismDaemon',paths.daemonVbs]);
  assert.deepEqual(result.skipped,[result.shortcutPath]);
  assert.ok(!result.removed.includes('HKCU_Run:CodexPrismDaemon'));
  assert.ok(fs.existsSync(paths.daemonVbs));
  replies.startup={task:'missing',run:'missing',removed:['task'],failed:[]};
  result=uninstallEntrypoints({},home);
  assert.equal(result.ok,true);
  assert.deepEqual(result.removed,['ScheduledTask:CodexPrismDaemon',paths.daemonVbs]);
  assert.equal(fs.readFileSync(paths.configFile,'utf8'),'kept');
});

test('launcher write failures restore the prior files and interrupted upgrades require a verified retry',windows,t=>{
  const {home,paths}=sandbox(t);
  fs.mkdirSync(paths.root);
  const files=[paths.daemonVbs,paths.launcherVbs,path.join(paths.root,'LaunchCodexPrism.ps1'),paths.officialCmd];
  for(const f of files)fs.writeFileSync(f,'prior');
  const rename=fs.renameSync;
  for(const failed of files){
    fs.renameSync=(src,dst)=>{
      if(dst===failed)throw Error('write interrupted');
      return rename(src,dst);
    };
    try { assert.throws(()=>installEntrypoints(home),/write interrupted/); }
    finally { fs.renameSync=rename; }
    for(const f of files)assert.equal(fs.readFileSync(f,'utf8'),'prior');
    assert.equal(installationPending(home),false);
  }
  fs.writeFileSync(path.join(paths.root,'.prism-install-pending'),'interrupted');
  assert.throws(()=>startDaemonDetached(home),/Incomplete installation/);
  installEntrypoints(home);
  assert.equal(installationPending(home),false);
  for(const f of files.slice(0,2))assert.match(fs.readFileSync(f,'utf16le'),/\.prism-install-pending/);
});

test('CLI and interactive setup both return failure for partial removal and success after retry',windows,t=>{
  // Copy the entry scripts with inert imports. No real task, registry or daemon APIs are reachable.
  const parent=fs.realpathSync(os.tmpdir());
  const folder=fs.mkdtempSync(path.join(parent,'prism-setup-cli-'));
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(folder)),parent);
    fs.rmSync(folder,{recursive:true,force:true});
  });
  const put=(file,source)=>{
    const target=path.join(folder,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,source);
  };
  for(const file of ['bin/codex-prism.mjs','bin/setup.mjs']){
    put(file,fs.readFileSync(new URL('../'+file,import.meta.url)));
  }
  put('src/config/store.mjs','export const getPaths=()=>({root:process.cwd()}),assertNoSymlink=x=>x,readConfig=0,readRuntimeState=0;');
  put('src/daemon/daemon.mjs','export const readExistingDaemonPid=0,runDaemon=0,stopDaemonAndWait=()=>({stopped:true});');
  put('src/platform/codex-env.mjs','export const discoverActiveCodexEndpoint=0,probeCodexPackage=0,probeCodexPackageSync=0;');
  put('src/tools/probe-codex-compat.mjs','export const probeCodexCompat=0;');
  put('src/runtime/bundle-compiler.mjs','export const BASE_VERSION="test",compileRuntimeBundle=0;');
  put('src/config/spectrum.mjs','export const readSpectrumAsset=0,spectrumVideo=0,spectrumReading=0,spectrumPoster=0;');
  put('src/platform/win-launcher.mjs',
    'export const installationPending=()=>true,inspectShortcut=0,uninstallEntrypoints=()=>process.env.FAIL_TEST==="1" ? '+
    '{ok:false,failed:[{item:"StartDaemonSilent.vbs",reason:"EPERM"}],skipped:["foreign.lnk"]} : {ok:true};');
  const run=(name,fail,mode='uninstall')=>child.spawnSync(process.execPath,['bin/'+name+'.mjs',mode],{
    cwd:folder,env:{...process.env,FAIL_TEST:String(fail)},input:'Y\r\n',encoding:'utf8',windowsHide:true,timeout:12000,
  });
  const cli=run('codex-prism',1);
  assert.equal(cli.status,1);
  assert.equal(JSON.parse(cli.stdout).ok,false);
  const setup=run('setup',1);
  assert.equal(setup.status,1);
  assert.match(setup.stdout,/foreign\.lnk/);
  assert.match(setup.stderr,/StartDaemonSilent\.vbs \(EPERM\)/);
  assert.doesNotMatch(setup.stdout,/已卸载|Uninstalled\./);
  assert.equal(run('codex-prism',0).status,0);
  const retry=run('setup',0);
  assert.equal(retry.status,0);
  assert.match(retry.stdout,/已卸载|Uninstalled\./);
  const check=run('setup',0,'--check');
  assert.equal(check.status,1);
  assert.match(check.stderr,/Install\.cmd/);
});
