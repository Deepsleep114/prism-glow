/* WCE · Codex quota island · GPL-3.0-only · 2026-12-30.
 * One bounded stdio exchange. No tool requests, transcript access, login,
 * proactive refresh, reset/credit action or general purpose RPC forwarding. */
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {normalize,applyUpdate} from './model.mjs';

const MAX_LINE=2*1024*1024;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const field=value=>typeof value==='string' && value.length<=1024 ? value.trim() : '';
export const issues=Object.freeze(['login','unsupported','owner','timeout','unavailable','format',
  'offline','limited','aborted','missing','duplicate','busy']);
const fault=code=>new Error(issues.includes(code)?code:'unavailable');

function ownerOf(value) {
  const a=value?.account;
  if(!a)throw fault('login');
  if(a.type!=='chatgpt')throw fault('unsupported');
  const user=field(value.userId)||field(a.email).toLowerCase();
  const workspace=field(a.workspaceName);
  return {user:user?hash(user):null, workspace:workspace?hash(workspace):null};
}
function classify(data) {
  // Never forward error strings, which can contain URLs or account details.
  const msg=String(data?.message??'').slice(0,2048);
  if(/\b(401|403)\b|unauthoriz|sign[ -]?in|log[ -]?in|not authenticated/i.test(msg))return 'login';
  if(/\b429\b|too many requests/i.test(msg))return 'limited';
  if(data?.code===-32601)return 'unsupported';
  return 'offline';
}
export function childEnvironment(home,source=process.env) {
  const env={};
  for(const name of ['SystemRoot','WINDIR','PATH','PATHEXT','SystemDrive','COMSPEC','TEMP','TMP',
    'USERPROFILE','HOME','HOMEDRIVE','HOMEPATH','LOCALAPPDATA','APPDATA','ProgramData','ProgramFiles',
    'ProgramFiles(x86)','PROCESSOR_ARCHITECTURE','LANG','TZ','NUMBER_OF_PROCESSORS',
    'HTTPS_PROXY','HTTP_PROXY','ALL_PROXY','NO_PROXY','SSL_CERT_FILE','SSL_CERT_DIR']) {
    if(source[name])env[name]=source[name];
  }
  return {...env,CODEX_HOME:home,RUST_LOG:'off'};
}
export function serverArgs(dir,stateDir=dir) {
  return ['app-server','--stdio','--log-dir',dir,
    '-c','analytics.enabled=false','-c','feedback.enabled=false','-c','history.persistence="none"',
    '-c','otel.exporter="none"','-c','otel.trace_exporter="none"','-c','otel.metrics_exporter="none"',
    '-c','check_for_update_on_startup=false','-c','features.plugins=false',
    '-c','sqlite_home='+JSON.stringify(stateDir)];
}

function removeScratch(root,dir) {
  // Only an OS-generated direct child of this run's temp root can be retired.
  if (!dir || path.dirname(path.resolve(dir))!==path.resolve(root) ||
      !/^wce-q-[A-Za-z0-9_-]{6}$/.test(path.basename(dir))) return false;
  try { fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});return true }
  catch { return false }
}

// A fresh SQLite home may cost tens of seconds to initialize on a large
// profile. Reuse only the CLI's scratch database across polls of that profile.
// Login, stdio, working directory, logs and account checks stay per request.
export function sessionReader(tmpRoot=os.tmpdir()) {
  const dirs=new Map(), pending=new Set();
  let closed=false;
  return {
    async read(options) {
      if(closed || options.signal?.aborted)throw fault('aborted');
      if(!path.isAbsolute(options.home))throw fault('missing');
      let state=dirs.get(options.home);
      if(!state) {
        state=fs.mkdtempSync(path.join(tmpRoot,'wce-q-'));
        dirs.set(options.home,state);
      }
      const request=readOnce({...options,tmpRoot},state);
      pending.add(request);
      try{return await request}finally{pending.delete(request)}
    },
    async close() {
      closed=true;
      await Promise.allSettled([...pending]);
      let clean=true;
      for(const dir of dirs.values())if(!removeScratch(tmpRoot,dir))clean=false;
      dirs.clear();
      return clean;
    }
  };
}

export function readProfile(options) {return readOnce(options)}

// The service's reporting date need not match midnight in the user's time
// zone. Keep only calendar dates and integers in memory. Reject conflicting
// duplicates rather than adding them twice or treating missing data as zero.
export function tokenDays(result) {
  if(!Array.isArray(result?.dailyUsageBuckets)||result.threadUsage)return [];
  const days=new Map();
  for(const row of result.dailyUsageBuckets) {
    const date=row?.startDate,n=row?.tokens;
    if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isSafeInteger(n)||n<0)continue;
    const t=Date.parse(date+'T00:00:00Z');
    if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==date)continue;
    days.set(date,days.has(date)&&days.get(date)!==n?null:n);
  }
  return [...days.keys()].filter(date=>days.get(date)!==null).sort().slice(-3660)
    .map(date=>({date,count:days.get(date)}));
}
export const latestTokenDay=result=>tokenDays(result).at(-1)??null;

// Only the dedicated CLI instance speaks here. A request is never selected by
// the renderer. Commands on the desktop have no route to this stdio pipe.
async function readOnce({exe,home,signal,timeoutMs,launch=spawn,clock=Date.now,
  tmpRoot=os.tmpdir(),onStage=()=>{},usage=false},stateDir) {
  if (signal?.aborted)throw fault('aborted');
  if(!path.isAbsolute(exe) || !path.isAbsolute(home))throw fault('missing');
  let dir;
  try {
    if(!fs.statSync(home).isDirectory()) throw fault('missing');
    dir=fs.mkdtempSync(path.join(tmpRoot,'wce-q-'));
  }catch{throw fault('missing')}
  try {
    return await new Promise((resolve,reject)=>{
      let child,finished=false,closed=false,killTimer, result, error;
      let waitFor=0,limitReply,requestAt,before,pendingUpdate,buffer='',reRead=false,days=[],usageTimer;
      let usageIssue=usage?'timeout':'',usageAt=0;
      // Cold CLI initialization and the network round trip have independent
      // deadlines. An explicit timeout still caps the entire transaction.
      let timer=setTimeout(()=>finish('timeout'),timeoutMs??90_000);
      const abort=()=>finish('aborted');
      function complete() {
        if(closed)return;
        closed=true;
        clearTimeout(timer); clearTimeout(killTimer);clearTimeout(usageTimer);
        signal?.removeEventListener('abort',abort);
        if(error||!result) reject(fault(error||'unavailable'));
        else resolve(result);
      }
      function finish(code,value) {
        if(finished)return;
        finished=true;error=code;result=value;
        clearTimeout(timer);clearTimeout(usageTimer);buffer='';pendingUpdate=limitReply=undefined;
        if(!child || child.exitCode!=null) {complete();return;}
        child.stdin.end();
        // Only our own ephemeral child. Never target a desktop or another CLI.
        killTimer=setTimeout(()=>{
          try{ child.kill(); }catch{}
          killTimer=setTimeout(complete,450);
        },code==='aborted'||code==='timeout'?10:650);
      }
      function send(obj) {
        if(finished)return;
        if(obj.id!==undefined)waitFor=obj.id;
        child.stdin.write(JSON.stringify(obj)+'\n');
      }
      function askLimits(legacy=false) {
        send({id:legacy?4:2,method:'account/rateLimits/read',
          ...(!legacy?{params:{excludeResetCreditDetails:true}}:{})});
      }
      function checkAgain(){
        clearTimeout(usageTimer);
        send({method:'account/read',id:3,params:{refreshToken:false}});
      }
      function receive(msg) {
        if(finished || !msg || typeof msg!=='object')return;
        if (msg.method) {
          if(msg.id!==undefined)return; // No server-initiated RPCs.
          if(msg.method==='account/updated' && before && msg.params?.reason!=='workspaceRoutingReady') {
            finish('owner');return;
          }
          if(msg.method==='account/rateLimits/updated' && limitReply) {
            const at=clock();
            const newer=applyUpdate(pendingUpdate||limitReply,msg.params,at);
            if(!newer)reRead=true;
            else pendingUpdate=newer;
          }
          return;
        }
        if(msg.id!==waitFor)return;
        if(msg.error) {
          if(waitFor===2 && msg.error.code===-32602){askLimits(true);return;}
          if(waitFor===5&&classify(msg.error)!=='login'&&classify(msg.error)!=='limited'){
            usageIssue=classify(msg.error);
            checkAgain();return;
          }
          finish(classify(msg.error));return;
        }
        if(!Object.hasOwn(msg,'result')){finish('format');return;}
        const r=msg.result;
        if(waitFor===0) {
          if(timeoutMs==null){
            clearTimeout(timer);
            timer=setTimeout(()=>finish('timeout'),45_000);
          }
          onStage('initialized');
          send({method:'initialized',params:{}});
          send({method:'account/read',id:1,params:{refreshToken:false}});
        } else if(waitFor===1) {
          before=ownerOf(r);
          onStage('account');
          askLimits();
        } else if(waitFor===2||waitFor===4) {
          requestAt=clock();
          limitReply=normalize(r,requestAt);
          const id=field(r.accountId);
          before.bucketOwner=id?hash(id):null;
          onStage('limits');
          if(usage){
            usageTimer=setTimeout(checkAgain,16000);
            send({method:'account/usage/read',id:5,params:{}});
          }else checkAgain();
        } else if(waitFor===5){
          days=tokenDays(r);
          usageAt=clock();usageIssue=days.length?'':'missing';
          checkAgain();
        } else if(waitFor===3) {
          const after=ownerOf(r);
          if(before.user!==after.user || (before.workspace&&after.workspace&&before.workspace!==after.workspace) || reRead) {
            finish('owner');return;
          }
          const stable=!!(before.user&&before.bucketOwner);
          // A workspace label may become available during routing or change
          // without an account change. Prefer the verified backend identifier.
          const workspace=before.bucketOwner||(before.workspace===after.workspace?before.workspace:null);
          const id=before.user&&workspace?hash([before.user,workspace]):randomUUID();
          finish(null,{identity:{id,stable,known:!!(before.user&&workspace)},
            snapshot:usage?{...(pendingUpdate||limitReply),day:days.at(-1)??null,days,usageAt,usageIssue}:pendingUpdate||limitReply});
        }
      }
      try {
        child=launch(exe,serverArgs(dir,stateDir),{cwd:dir,windowsHide:true,shell:false,
          env:childEnvironment(home),stdio:['pipe','pipe','ignore']});
        signal?.addEventListener('abort',abort,{once:true});
        child.on('error',()=>finish('unavailable'));
        child.stdin.on('error',()=>finish('unavailable'));
        child.stdout.on('error',()=>finish('offline'));
        child.on('close',complete);
        child.stdout.setEncoding('utf8');
        child.stdout.on('data',chunk=>{
          if(finished)return;
          buffer+=chunk;
          let end;
          while((end=buffer.indexOf('\n'))!==-1){
            if(end>MAX_LINE)return finish('format');
            const line=buffer.slice(0,end).trim();
            buffer=buffer.slice(end+1);
            if(!line)continue;
            try { receive(JSON.parse(line)); }
            catch(e){ finish(issues.includes(e?.message)?e.message:'format'); }
            if(finished)return;
          }
          if(buffer.length>MAX_LINE)finish('format');
        });
        send({method:'initialize',id:0,params:{clientInfo:{name:'wce_quota_island',title:'WCE Quota Island',version:'0.1.0'},
          capabilities:{experimentalApi:false,explicitGatewayOauth:true}}});
      }catch{finish('unavailable');}
    });
  } finally {
    removeScratch(tmpRoot,dir);
  }
}
