import {createRequire} from 'node:module';
import {writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const roots={before:process.env.BASELINE_URL||'http://127.0.0.1:4321',after:process.env.STUDIO_URL||'http://127.0.0.1:4322'};
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-background-networking','--disable-extensions','--no-first-run']});
const rounds=[];
async function sample(base,width,playback){
  const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,reducedMotion:'reduce',timezoneId:'Africa/Lagos'});
  try{
    const p=await context.newPage();const c=await context.newCDPSession(p);
    await c.send('Network.enable');await c.send('Network.setCacheDisabled',{cacheDisabled:true});
    await c.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:200000,uploadThroughput:93750});
    await c.send('Emulation.setCPUThrottlingRate',{rate:4});
    await p.addInitScript(()=>{
      window.lab={lcp:null,cls:0};
      new PerformanceObserver(l=>{for(const e of l.getEntries())window.lab.lcp=e.startTime;}).observe({type:'largest-contentful-paint',buffered:true});
      new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.lab.cls+=e.value;}).observe({type:'layout-shift',buffered:true});
    });
    await p.goto(base,{waitUntil:'networkidle'});await p.evaluate(()=>document.fonts.ready);await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const home=await p.evaluate(()=>window.lab);assert.ok(home.lcp>0);
    if(!playback)return home;
    await c.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await c.send('Emulation.setCPUThrottlingRate',{rate:1});
    await p.goto(base+'/frame/nosana-market',{waitUntil:'networkidle'});await p.locator('#chart .chart-axis').first().waitFor();
    await p.evaluate(()=>document.fonts.ready);await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await p.emulateMedia({reducedMotion:'no-preference'});await c.send('Emulation.setCPUThrottlingRate',{rate:4});
    home.playback=await p.evaluate(async()=>{
      const play=document.querySelector('#play'),geometry=document.querySelector('#record-trace');
      const times=[],tasks=[];const obs=new PerformanceObserver(l=>tasks.push(...l.getEntries()));obs.observe({type:'longtask'});
      const start=performance.now();play.click();const handlerMs=performance.now()-start;
      await new Promise(resolve=>{function sample(t){times.push(t);if(t-start<1200)requestAnimationFrame(sample);else resolve();}requestAnimationFrame(sample);});
      play.click();tasks.push(...obs.takeRecords());obs.disconnect();
      const intervals=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
      return {handlerMs,twoFramesMs:times[1]-start,p95FrameIntervalMs:intervals[Math.ceil(intervals.length*.95)-1],longTasks:tasks.length,observationsAdvanced:Number(document.querySelector('#scrub').value),retainedGeometry:geometry===document.querySelector('#record-trace')};
    });
    assert.ok(home.playback.retainedGeometry&&home.playback.observationsAdvanced>0);
    return home;
  }finally{await context.close();}
}
try{
  for(let i=0;i<3;i++)for(const width of [320,360,390,430]){
    for(const variant of i%2===0?['before','after']:['after','before']){
      const result=await sample(roots[variant],width,width===390);
      rounds.push({round:i+1,width,variant,...result});console.log(variant,width,Math.round(result.lcp),result.playback?Math.round(result.playback.twoFramesMs):'');
    }
  }
}finally{
  const version=browser.version();await browser.close();await mkdir('output/studio/helius',{recursive:true});
  await writeFile('output/studio/helius/performance-pairs.json',JSON.stringify({chrome:version,conditions:'Cold cache, DPR 1, 4× CPU, 80 ms RTT, 1.6 Mbps down, 750 kbps up for home. Playback with no added network latency and standard motion.',rounds},null,2));
}
