/* WCE · GPL-3.0-only · Explicit no-login smoke test using a NEW empty profile.
 * Example: node test/quota/empty.mjs "absolute path to official codex.exe".
 * Never borrow the caller's environment or keychain for authentication. */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readProfile,childEnvironment} from '../../src/quota/reader.mjs';
const exe=process.argv[2];
assert.ok(exe&&path.isAbsolute(exe)&&path.basename(exe).toLowerCase()==='codex.exe');
// The official CLI refuses to create helper aliases below the OS temp root.
const scratch=path.resolve(process.argv[3]||process.cwd());
const root=fs.mkdtempSync(path.join(scratch,'wce-empty-'));
try{
  const home=path.join(root,'blank');
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home,'config.toml'),'cli_auth_credentials_store="file"\n',{flag:'wx'});
  const version=execFileSync(exe,['--version'],{env:childEnvironment(home),cwd:root,encoding:'utf8',windowsHide:true}).trim();
  const stages=[];
  let code='unexpected';
  try{await readProfile({home,exe,tmpRoot:root,onStage:s=>stages.push(s)})}
  catch(e){code=e.message}
  assert.equal(code,'login');
  assert.deepEqual(stages,['initialized']);
  console.log(JSON.stringify({version,fixture:'empty-file-credential-store',initialized:true,
    account:'signed-out',quotaRead:false,modelRequests:0}));
}finally{
  if(path.dirname(root)===scratch && /^wce-empty-[\w-]{6}$/.test(path.basename(root)))
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
}
