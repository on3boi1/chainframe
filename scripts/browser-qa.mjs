import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.STUDIO_URL||'http://127.0.0.1:4318',out=process.env.QA_OUTPUT||'output/studio/transformation';
const mint='nosXBVoaCTtYdLvKY6Csb4AC8JCdQKKAaWYtx2ZMoo7';
const widths=[320,360,390,430,700,701,768,879,880,1024,1120,1280,1440,1920];
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-background-networking','--disable-extensions','--no-first-run']});
const report={date:new Date().toISOString(),browser:browser.version(),conditions:'Cold homepage, 80 ms latency, 1.6 Mbps down, 750 kbps up, 4× CPU <= 430px, 2× otherwise, DPR 1, reduced motion',metrics:[],playback:[],checks:[],errors:[]};
const screenshot=(page,name)=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
async function bounds(page,label){
 const errs=await page.evaluate(()=>{
  const w=innerWidth,problems=[];
  if(document.documentElement.scrollWidth>w+1)problems.push('document '+document.documentElement.scrollWidth+' > '+w);
  for(const el of document.querySelectorAll('.mast-inner .brand,.mast-end,.desktop-nav,.querybar,.case,.stage-value,.modebar,.plot-date,.playbar,.chapter-index,.frame-actions,.evidence-item,.fieldbar,.preview-range,.range-desk')){
   const r=el.getBoundingClientRect();if(r.width&&r.height&&(r.left<-.5||r.right>w+1))problems.push(el.className);
  }
  const shown=[...document.querySelectorAll('.mast-inner>.brand,.desktop-nav,.mast-end')].map(x=>x.getBoundingClientRect()).filter(r=>r.width);
  if(shown.some((r,i)=>i&&r.left+1<shown[i-1].right))problems.push('overlapping navigation');
  const dates=[...document.querySelectorAll('#chart .chart-axis')].filter(el=>el.hasAttribute('text-anchor')&&Number(el.getAttribute('y'))>Number(document.querySelector('#chart')?.viewBox.baseVal.height)-14).map(el=>el.getBoundingClientRect());
  if(dates.some((r,i)=>i&&r.left<dates[i-1].right-1))problems.push('overlapping chart dates');
  return problems;
 });assert.deepEqual(errs,[],label);
}
async function toggleTheme(page,width){
 if(width<880){await page.locator('#menu-toggle').click();await page.locator('.mobile-theme').click();await page.keyboard.press('Escape');}
 else await page.locator('#theme').click();
}
async function untilFonts(page){await page.evaluate(()=>document.fonts.ready);await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}
async function playbackSample(page,cdp,width){
 const rate=width<=430?4:2;await page.emulateMedia({reducedMotion:'no-preference'});await cdp.send('Emulation.setCPUThrottlingRate',{rate});
 try{
  const sample=await page.evaluate(async()=>{
   const play=document.querySelector('#play'),geometry=document.querySelector('#record-trace'),start=performance.now();
   const times=[],tasks=[];const observer=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>e.duration)));observer.observe({type:'longtask'});
   play.click();const handlerMs=Math.round(performance.now()-start);
   await new Promise(resolve=>{function sample(t){times.push(t);if(t-start<1200)requestAnimationFrame(sample);else resolve();}requestAnimationFrame(sample);});
   play.click();tasks.push(...observer.takeRecords().map(e=>e.duration));observer.disconnect();
   const intervals=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
   return {frames:times.length,durationMs:Math.round(times.at(-1)-start),handlerMs,twoFramesMs:Math.round(times[1]-start),p95FrameIntervalMs:+intervals[Math.ceil(intervals.length*.95)-1].toFixed(2),longTasks:tasks.length,observationsAdvanced:Number(document.querySelector('#scrub').value),retainedGeometry:geometry===document.querySelector('#record-trace')};
  });
  assert.ok(sample.observationsAdvanced>0&&sample.retainedGeometry);report.playback.push({width,cpuSlowdown:rate,motion:'standard',...sample});
 }finally{await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});await page.emulateMedia({reducedMotion:'reduce'});}
}
try{
 for(const width of widths){
  const height=width<=430?844:width===1920?1080:900;
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,reducedMotion:'reduce',timezoneId:'Africa/Lagos'});
  const page=await context.newPage();page.setDefaultTimeout(8500);page.on('pageerror',e=>report.errors.push({width,message:e.message}));
  const cdp=await context.newCDPSession(page);await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:1600000/8,uploadThroughput:750000/8});await cdp.send('Emulation.setCPUThrottlingRate',{rate:width<=430?4:2});
  await page.addInitScript(()=>{window.lab={lcp:null,cls:0};new PerformanceObserver(l=>{for(const e of l.getEntries()){window.lab.lcp=e.startTime;window.lab.lcpElement=e.element?.className||e.element?.tagName;}}).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.lab.cls+=e.value;}).observe({type:'layout-shift',buffered:true});});
  await page.goto(base,{waitUntil:'networkidle'});await untilFonts(page);await bounds(page,'home '+width);
  const metrics=await page.evaluate(()=>({...window.lab,heapMiB:performance.memory?.usedJSHeapSize/1048576,imageBytes:performance.getEntriesByType('resource').filter(r=>r.name.includes('archive-reader')).reduce((a,r)=>a+r.encodedBodySize,0),transferBytes:[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].reduce((a,r)=>a+r.transferSize,0)}));report.metrics.push({width,height,...metrics});
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  const full=width===390||width===1440,tag=width===390?'mobile':'desktop';
  if(full)await screenshot(page,'studio-'+tag);
  assert.equal(await page.locator('#menu-toggle').isVisible(),width<880);
  if(width<880){
   const menu=page.locator('#menu-toggle');await menu.focus();await page.keyboard.press('Enter');assert.equal(await menu.getAttribute('aria-expanded'),'true');await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.closest('#mobile-menu')?.id),'mobile-menu');
   assert.equal(await page.locator('#mobile-menu a[data-nav=home]').getAttribute('aria-current'),'page');assert.equal(await page.locator('#mobile-menu .x-link').getAttribute('href'),'https://x.com/chainframe8');
   if(width===390)await screenshot(page,'navigation-mobile');
   await page.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');assert.ok(await menu.evaluate(el=>el===document.activeElement));
   await menu.click();await page.mouse.click(8,height-5);assert.equal(await menu.getAttribute('aria-expanded'),'false');
  }
  await toggleTheme(page,width);assert.equal(await page.locator('html').getAttribute('data-theme'),'light');await untilFonts(page);await bounds(page,'light home '+width);if(full)await screenshot(page,'studio-'+tag+'-light');
  await page.goto(base+'/frame/nosana-market',{waitUntil:'networkidle'});await page.locator('#chart .chart-axis').first().waitFor();await untilFonts(page);await bounds(page,'light Frame '+width);
  if(full)await screenshot(page,'nosana-'+tag+'-light');await toggleTheme(page,width);await bounds(page,'dark Frame '+width);if(full){await page.locator('h1').click();await screenshot(page,'nosana-'+tag);}
  if(full){
   await playbackSample(page,cdp,width);
   await page.getByRole('button',{name:'Play replay',exact:true}).click();await page.waitForFunction(()=>Number(document.querySelector('#scrub').value)>0);await page.getByRole('button',{name:'Pause replay',exact:true}).click();
   await page.locator('.chapter-index summary').click();await page.getByRole('button',{name:/The drawdown low/}).click();assert.match(await page.locator('#caption').innerText(),/28.43/);
   await page.getByRole('button',{name:'Compare',exact:true}).click();assert.match(await page.locator('#legend').innerText(),/Render/);
   await page.getByRole('button',{name:'Volume',exact:true}).click();assert.match(await page.locator('#legend').innerText(),/24-hour/);
   await page.locator('#scrub').fill('55');await page.getByRole('button',{name:'Playback speed'}).click();assert.match(await page.locator('#speed').innerText(),/1.5/);
   await page.getByRole('button',{name:'Price',exact:true}).click();await page.locator('#chart').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#scrub').inputValue(),'56');assert.ok(await page.locator('#probe-tip').isVisible());
   await page.locator('#fullscreen').click();await page.waitForFunction(()=>!!document.fullscreenElement||document.querySelector('#replay').classList.contains('expanded'));await page.locator('#fullscreen').click();
   await page.locator('#restart').click();await page.getByRole('button',{name:'Pause replay',exact:true}).click();
   await page.getByRole('link',{name:'Inspect evidence'}).click();await page.locator('#proof summary').filter({hasText:'NOS hourly USD observations'}).click();const capture=await page.getByRole('link',{name:'Inspect original capture'}).first().getAttribute('href');assert.equal((await page.request.get(base+capture)).status(),200);
   if(width===1440)await screenshot(page,'nosana-evidence');
   const download=page.waitForEvent('download');await page.locator('#export').click();const file=await download;assert.equal(await file.failure(),null);assert.match(file.suggestedFilename(),/\.mp4$/);
   if(width===1440){
    report.film=await page.evaluate(async()=>{
     const v=document.createElement('video');v.preload='auto';v.muted=true;
     return await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(new Error('Film decode timed out')),10000);v.onloadedmetadata=()=>v.currentTime=10;v.onseeked=()=>{clearTimeout(timeout);const result={width:v.videoWidth,height:v.videoHeight,durationSeconds:v.duration,verifiedSeek:v.currentTime};v.removeAttribute('src');v.load();resolve(result);};v.onerror=()=>reject(new Error('Film decode failed'));v.src='/editions/nosana-market.mp4';});
    });assert.deepEqual(report.film,{width:720,height:900,durationSeconds:20,verifiedSeek:10});
   }
   await page.goto(base+'/investigate',{waitUntil:'networkidle'});await page.locator('#query').fill('NOS');await page.locator('label').filter({has:page.locator('[value=custom]')}).click();await page.locator('#range-start').fill('2026-12-03T11:00');await page.locator('#range-end').fill('2026-12-03T17:00');assert.equal(await page.locator('#range-zone').inputValue(),'Africa/Lagos');await bounds(page,'time controls '+width);
   if(width===1440)await screenshot(page,'custom-range');await page.getByRole('button',{name:'Preview window'}).click();await page.locator('#confirm-window').waitFor();assert.match(await page.locator('.preview-sheet').innerText(),/10:00:00.000Z/);if(width===390)await screenshot(page,'custom-preview-mobile');
   await page.locator('#confirm-window').click();await page.locator('#chart .chart-axis').first().waitFor();assert.equal(await page.locator('#counter').innerText(),'7 / 7');
   if(width===1440){const f=await(await page.request.get(base+'/api/frames/'+new URL(page.url()).pathname.split('/').at(-1))).json();assert.equal(f.sourceMode,'Recorded observations');report.custom={slug:f.slug,timezone:f.requestedTimeZone,window:f.requestedWindow,observations:f.points.length};}
   await page.goto(base+'/investigate?'+new URLSearchParams({q:'NOS',tz:'UTC',preset:'custom',start:'2026-12-03T11:00',end:'2026-12-03T11:15'}));await page.locator('#confirm-window').click();await page.getByText('Single observation',{exact:true}).waitFor();assert.equal(await page.locator('#scrub').count(),0);await bounds(page,'single observation '+width);
   await page.goto(base+'/investigate?q='+encodeURIComponent('Replay Nosana between 2 PM and 8 PM yesterday')+'&tz=Africa%2FLagos');await page.locator('#confirm-window').waitFor();assert.match(await page.locator('.preview-range').innerText(),/13:00:00.000Z/);
   await page.goto(base+'/investigate?q='+encodeURIComponent('NOS between 2099-01-01 and 2099-01-03'));await page.getByText(/reaches into the future/).waitFor();
   await page.goto(base+'/frame/fox-7637-settlement');await page.locator('.receipt-value').waitFor();assert.match(await page.locator('.receipt-value').innerText(),/72 SOL/);assert.equal(await page.locator('.flow-leg').count(),5);await bounds(page,'wallet '+width);if(width===1440)await screenshot(page,'wallet');
   await page.goto(base+'/frame/mad-lads-november-2026');await page.locator('#chart .chart-axis').first().waitFor();await page.getByRole('button',{name:'Volume',exact:true}).click();assert.match(await page.locator('#legend').innerText(),/turnover/i);await page.getByRole('button',{name:'Floor',exact:true}).click();assert.match(await page.locator('#price').innerText(),/9.08 SOL/);await bounds(page,'NFT '+width);if(width===1440)await screenshot(page,'nft');
   await page.goto(base+'/frame/solana-ftx');await page.getByRole('button',{name:'Candles'}).click();assert.ok(await page.locator('#record-trace rect').count()>3);
   await page.goto(base+'/archive');await page.getByLabel('Search the archive').fill(mint);await page.waitForFunction(()=>document.querySelectorAll('.archive-entry').length>0&&[...document.querySelectorAll('.archive-entry')].every(a=>/nosana/i.test(a.innerText)));await bounds(page,'archive '+width);
   if(width<880){await page.locator('#menu-toggle').click();await page.locator('#mobile-menu a[data-nav=radar]').click();assert.equal(await page.locator('#menu-toggle').getAttribute('aria-expanded'),'false');}else await page.locator('.desktop-nav [data-nav=radar]').click();
   await page.getByRole('heading',{name:'Recorded signals'}).waitFor();await bounds(page,'radar '+width);await page.goto(base+'/method');await page.getByRole('heading',{name:'Five evidence classes'}).waitFor();await bounds(page,'method '+width);
   await page.goto(base);await page.locator('#query').fill(mint);await page.getByRole('button',{name:'Investigate',exact:true}).click();await page.waitForURL('**/frame/nosana-market');
  }else{
   for(const [route,ready] of [['/investigate','#range-zone'],['/archive','.archive-entry'],['/frame/fox-7637-settlement','.receipt-value'],['/frame/mad-lads-november-2026','#chart .chart-axis'],['/radar','#radar-view h2'],['/method','.method-block h2']]){
    await page.goto(base+route,{waitUntil:'domcontentloaded'});await page.locator(ready).first().waitFor();await bounds(page,route+' '+width);
   }
  }
  report.checks.push({width,lightDark:true,overflow:false,compactMenu:width<880,fullFlow:full});console.log('Verified '+width+'px');await context.close();
 }
 assert.deepEqual(report.errors,[]);report.passed=true;
}catch(error){report.failure=String(error.stack);throw error;}finally{await browser.close();await writeFile(join(out,'browser-results.json'),JSON.stringify(report,null,2));}
