/* WCE · GPL-3.0-only · Synthetic warm frame and idle measurements.
 * Numbers are local browser observations, not promises for desktop GPUs. */
import {createRequire} from 'node:module';
import {mockWindow,scene,paintPaper,at,fixtureBody} from './scene.mjs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const browser=await chromium.launch({...(process.env.PRISM_BROWSER_PATH?{executablePath:process.env.PRISM_BROWSER_PATH}:{channel:'msedge'}),headless:true});
try{
  const page=await browser.newPage({viewport:{width:1366,height:800}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent(mockWindow);
  await page.evaluate(paintPaper);
  await page.evaluate(()=>{
    const frame=window.requestAnimationFrame.bind(window);
    window.calls=0;window.requestAnimationFrame=f=>{window.calls++;return frame(f)};
    window.measure=async(frames,act=false)=>{
      const times=[];let last;
      for(let i=0;i<=frames;i++){
        if(act&&i%32===0)document.getElementById('wce-quota-island').shadowRoot.getElementById('peek').click();
        const t=await new Promise(frame);if(last)times.push(t-last);last=t;
      }
      times.sort((a,b)=>a-b);
      const round=x=>+x.toFixed(2),p50=times[Math.floor(frames/2)];
      return {frames,medianMs:round(p50),p95Ms:round(times[Math.floor(frames*.95)]),
        above1x5Median:times.filter(t=>t>p50*1.5).length};
    };
  });
  const baseline=await page.evaluate(()=>window.measure(96));
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const heap=async()=>{await cdp.send('HeapProfiler.collectGarbage');
    const metrics=(await cdp.send('Performance.getMetrics')).metrics;
    return Object.fromEntries(metrics.filter(m=>['JSHeapUsedSize','Nodes','JSEventListeners'].includes(m.name)).map(m=>[m.name,m.value]));
  };
  const before=await heap();
  await page.evaluate('('+fixtureBody()+')('+JSON.stringify(scene())+','+at+')');
  await page.waitForTimeout(950);
  const idle=await page.evaluate(async()=>{
    const start=window.calls;
    await new Promise(r=>setTimeout(r,3000));return window.calls-start;
  });
  const during=await heap();
  const motion=await page.evaluate(()=>window.measure(256,true));
  await page.waitForTimeout(700);
  const heartbeat=await page.evaluate(()=>{
    const start=performance.now();
    for(let i=0;i<200;i++)window.testIsland.exchange(null);
    return +((performance.now()-start)/200).toFixed(3);
  });
  const diagnostics=await page.evaluate(()=>QyinGlass.inspect().map(({type,renderer,quality,warnings})=>({type,renderer,quality,warnings})));
  await page.evaluate(()=>{window.testIsland.dispose();window.testIsland=null;});
  await page.waitForTimeout(300);
  const after=await heap();
  const result={browser:browser.version(),baseline,motion,idleFramesIn3s:idle,heartbeatMeanMs:heartbeat,before,during,after,diagnostics};
  console.log(JSON.stringify(result,null,2));
  assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>QyinGlass.inspect().length),0);
  assert.equal(idle,0);
}finally{await browser.close()}
