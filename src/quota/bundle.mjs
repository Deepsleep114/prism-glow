/* WCE · Quota island · GPL-3.0-only · 2026-12-30. */
import fs from 'node:fs';
import {Script} from 'node:vm';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const guard=`window===window.top && location.protocol==='app:' && location.host==='-' &&
  !location.username && !location.password && ['/index.html','/detached-window.html'].includes(location.pathname) &&
  !new URLSearchParams(location.search).get('initialRoute')?.startsWith('/avatar-overlay') &&
  !['extension','avatar','pet','browser'].includes(document.documentElement?.dataset.codexWindowType)`;
const ready=`document.readyState!=='loading' && document.getElementById('root') &&
  document.getElementById('codex-prism-dock-host') &&
  document.querySelector('[data-app-shell-titlebar],[data-app-shell-frame],[data-composer-surface-variant]')`;
const key='__wceQuotaWorldV1';

// Desktop can keep an empty detached page alive indefinitely. Poll only
// structural markers in its verified world until a supported shell exists.
export const islandReadiness=`(()=>{
  if(!(${guard}))return 'skip';
  if(!(${ready}))return 'waiting';
  return document.getElementById('wce-quota-island')?'busy':'ready';
})()`;

export function sources() {
  const lib=['core','optics','surface','button'].map(k=>read('glass/'+k+'.js')).join('\n;\n');
  const css=read('glass/glass.css')+'\n'+read('ui/island.css');
  const markup=read('ui/island.html');
  const ui=['format','plot','layout','island'].map(k=>read('ui/'+k+'.js')).join('\n;\n');
  const helpers=read('model.mjs').replace(/^export /gm,'');
  return {body:lib+'\n;\n'+helpers+'\n;\n'+ui,css,markup};
}
export function triggerWait(stamp){
  if(!/^[a-f0-9]{32}$/.test(stamp))throw Error('Invalid client');
  return `(()=>{const s=window.${key};return s?.stamp==='${stamp}'?s.controller.wait():false})()`;
}
export function compileIsland(stamp,trigger=false) {
  if(!/^[a-f0-9]{32}$/.test(stamp))throw Error('Invalid client');
  const {body,css,markup}=trigger?{body:read('ui/trigger.js')}:sources();
  const source=`(()=>{'use strict';
    if(!(${guard}))return 'skip';
    if(!(${ready}))return 'waiting';
    if(window.${key}?.stamp==='${stamp}' && document.getElementById('wce-quota-island'))return 'ok';
    if(document.getElementById('wce-quota-island'))return 'busy';
    ${body}
    const controller=${trigger?'mountQuotaTrigger()':'mountIsland({css:'+JSON.stringify(css)+',markup:'+JSON.stringify(markup)+'})'};
    if(!controller)return 'busy';
    window.${key}={stamp:'${stamp}',controller};
    return 'ok';
  })()`;
  new Script(source);
  return source;
}
export function exchangeScript(stamp,data=null,close=false) {
  if(!/^[a-f0-9]{32}$/.test(stamp))throw Error('Invalid client');
  return `(()=>{const session=window.${key};
    if(!session||session.stamp!=='${stamp}')return null;
    if(${!!close} || !(${guard}) || !(${ready})){
      session.controller.dispose();delete window.${key};return null;
    }
    const r=session.controller.exchange(${JSON.stringify(data)});
    if(!r)delete window.${key};
    return r;
  })()`;
}
