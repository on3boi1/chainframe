// Run against a local, provider-disabled studio. No third-party sites are visited.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.STUDIO_URL||'http://127.0.0.1:4322';
assert.match(base,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/,'Use a local STUDIO_URL without a trailing slash');
const out='output/studio/refinement', mint='nosXBVoaCTtYdLvKY6Csb4AC8JCdQKKAaWYtx2ZMoo7';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
async function local(path){
  assert.match(path,/^\/[a-z0-9-]+(?:\/[a-z0-9.-]+)*$/i);
  const response=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(8000)});
  assert.equal(response.status,200,path);
  return response;
}
async function status(){
  const data=await (await local('/api/status')).json();
  assert.equal(data.liveData,false,'Refusing to test a live or unrecognised server');
  return data.usage;
}
const initialUsage=await status();
const editions=await (await local('/editions/manifest.json')).json();
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-background-networking','--disable-extensions','--no-first-run']});
const report={date:new Date().toISOString(),browser:browser.version(),base,liveData:false,
  conditions:'One cold homepage per viewport. Chrome emulation, DPR 1, 80 ms latency, 1.6 Mbps down, 750 kbps up, reduced motion. Replay uses normal motion and local network. CPU throttle is listed per viewport.',
  runs:[],externalRequests:0,errors:[],passed:false};
async function replayTiming(page,cdp,rate){
  await page.emulateMedia({reducedMotion:'no-preference'});
  await cdp.send('Emulation.setCPUThrottlingRate',{rate});
  try{
    const timing=await page.evaluate(async()=>{
      const play=document.querySelector('#play'),slider=document.querySelector('#scrub'),trace=document.querySelector('#record-trace');
      const stamps=[],start=performance.now();let secondCallbackMs;play.click();
      const handlerMs=performance.now()-start;
      await new Promise(done=>requestAnimationFrame(function sample(t){
        stamps.push(t);if(stamps.length===2)secondCallbackMs=performance.now()-start;
        if(t-start<1200||stamps.length<2)requestAnimationFrame(sample);else done();
      }));
      play.click();
      const gaps=stamps.slice(1).map((t,i)=>t-stamps[i]).sort((a,b)=>a-b);
      return {handlerMs:Math.round(handlerMs),twoFramesMs:Math.round(stamps[1]-start),
        secondCallbackMs:Math.round(secondCallbackMs),p95FrameIntervalMs:+gaps[Math.ceil(.95*gaps.length)-1].toFixed(2),
        index:Number(slider.value),retainedGeometry:!!trace&&trace===document.querySelector('#record-trace')};
    });
    assert.ok(timing.retainedGeometry&&timing.index>0&&timing.index<168);
    return timing;
  }finally{
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
    await page.emulateMedia({reducedMotion:'reduce'});
  }
}
async function journey(name,width,height,rate){
  const compact=width<880,run={name,width,height,cpuSlowdown:rate,views:[],downloads:[]};
  report.runs.push(run);
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:compact,isMobile:compact,
    reducedMotion:'reduce',timezoneId:'Africa/Lagos',serviceWorkers:'block'});
  try{
    await context.route('**/*',route=>{
      if(new URL(route.request().url()).origin===base)return route.continue();
      report.externalRequests++;return route.abort();
    });
    const page=await context.newPage(),cdp=await context.newCDPSession(page);
    page.setDefaultTimeout(30000);
    page.on('pageerror',err=>report.errors.push({name,message:err.message}));
    const el=s=>page.locator(s);
    const ready=async()=>{
      await page.evaluate(()=>document.fonts.ready);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    };
    async function check(label,selector,photo=false){
      await el(selector).first().waitFor();await ready();
      const problems=await page.evaluate(()=>{
        const issues=[];
        if(document.documentElement.scrollWidth>innerWidth+1)issues.push('page overflow');
        if(document.querySelectorAll('main h1').length!==1)issues.push('main heading');
        const chapter=document.getElementById('scene-index');
        if(chapter&&chapter.offsetWidth){
          const text=document.createRange();text.selectNodeContents(chapter);
          if(text.getClientRects().length>1)issues.push('chapter number wraps');
        }
        for(const node of document.querySelectorAll('.mast-inner .brand,.mast-end,.desktop-nav,.querybar,.case,.modebar,.playbar,.preview-range,#proof,#replay,.frame-actions,.evidence-item,.flow-leg')){
          const box=node.getBoundingClientRect();
          if(box.width&&(box.left<-.5||box.right>innerWidth+1))issues.push(node.className+' exceeds viewport');
        }
        return issues;
      });
      const tree=await cdp.send('Accessibility.getFullAXTree');
      const unnamed=tree.nodes.filter(n=>!n.ignored&&['link','button','textbox','searchbox','slider','combobox','radio','checkbox'].includes(n.role?.value)&&!n.name?.value);
      assert.deepEqual(unnamed.map(n=>n.role.value),[],name+' '+label+' unnamed controls');
      assert.deepEqual(problems,[],name+' '+label);run.views.push(label);
      if(photo)await page.screenshot({path:join(out,label+'-'+name+'.png'),animations:'disabled'});
    }
    async function navigate(section){
      if(compact)await el('#menu-toggle').click();
      await el((compact?'#mobile-menu ':'#mast ')+('[data-nav="'+section+'"]:visible')).first().click();
      await page.waitForURL(base+(section==='home'?'/':'/'+section));
      assert.equal(await el('#menu-toggle').getAttribute('aria-expanded'),'false');
    }
    async function theme(next){
      if(compact)await el('#menu-toggle').click();
      await el('[data-theme-switch]:visible').first().click();
      if(compact)await page.keyboard.press('Escape');
      assert.equal(await el('html').getAttribute('data-theme'),next);
      await el('.hero-photo img').evaluate(img=>img.decode());
    }
    async function download(slug){
      const [file]=await Promise.all([page.waitForEvent('download'),el('#export').click()]);
      assert.equal(await file.failure(),null);
      assert.equal(sha256(await readFile(await file.path())),editions[slug].sha256);
      run.downloads.push(editions[slug].file);
    }
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:200000,uploadThroughput:93750});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate});
    await page.addInitScript(()=>{
      window.lab={lcpMs:null,cls:0};
      new PerformanceObserver(list=>{for(const entry of list.getEntries())window.lab.lcpMs=entry.startTime;}).observe({type:'largest-contentful-paint',buffered:true});
      new PerformanceObserver(list=>{for(const entry of list.getEntries())if(!entry.hadRecentInput)window.lab.cls+=entry.value;}).observe({type:'layout-shift',buffered:true});
    });
    await page.goto(base,{waitUntil:'networkidle'});await ready();
    run.home=await page.evaluate(()=>window.lab);assert.ok(run.home.lcpMs>0);
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
    await check('studio','#cases a',true);
    assert.equal(await el('#menu-toggle').isVisible(),compact);
    assert.ok(await el('a[href="https://x.com/chainframe8"]').count()>=2);
    await page.keyboard.press('Tab');assert.equal(await el('a[href="#main"]').evaluate(node=>node===document.activeElement),true);
    await page.keyboard.press('Enter');await page.waitForFunction(()=>document.activeElement.id==='main');
    if(compact){
      await el('#menu-toggle').focus();await page.keyboard.press('Enter');await page.keyboard.press('Tab');
      assert.ok(await page.evaluate(()=>!!document.activeElement.closest('#mobile-menu')));
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'menu-toggle');
    }
    await theme('light');await page.reload({waitUntil:'networkidle'});
    assert.equal(await el('html').getAttribute('data-theme'),'light');
    await check('studio-light','#cases a',true);await theme('dark');
    await el('main a[data-play][href="/frame/nosana-market"]').first().click();
    await el('#play[aria-label="Pause replay"]').waitFor();
    await page.waitForFunction(()=>{const value=Number(document.querySelector('#scrub').value);return value>0&&value<168;});
    await el('#play').click();await el('#play[aria-label="Play replay"]').waitFor();
    run.heroPlayback={pausedAt:Number(await el('#scrub').inputValue())};
    await el('#scrub').fill('168');await page.evaluate(()=>window.scrollTo(0,0));
    await check('nosana','#chart .chart-axis',true);
    assert.match(await el('#counter').innerText(),/169\s*\/\s*169/);
    run.replay=await replayTiming(page,cdp,rate);
    await el('#scrub').fill('55');await el('#chart').focus();await page.keyboard.press('ArrowRight');
    assert.equal(await el('#scrub').inputValue(),'56');assert.ok(await el('#probe-tip').isVisible());
    await el('[data-mode=context]').click();assert.match(await el('#legend').innerText(),/Render/);
    await el('[data-mode=volume]').click();assert.match(await el('#legend').innerText(),/24/);
    await el('#fingerprint > summary').click();await el('#fingerprint .stat summary').first().click();
    await el('#context > summary').click();assert.match(await el('#context').innerText(),/Render/);
    await el('a[href="#proof"]').first().click();
    const source=el('#proof details').filter({has:el('a[href^="/api/captures/"]')}).first();
    await source.locator('summary').click();
    const href=await source.locator('a[href^="/api/captures/"]').first().getAttribute('href');
    run.verifiedCapture=sha256(Buffer.from(await (await local(href)).arrayBuffer()));
    assert.equal(run.verifiedCapture,href.split('/').at(-1));
    assert.equal(await el('#mint-proof:enabled').count(),0);
    await check('evidence','#proof',name!=='tablet');
    assert.equal(await el('#scrub').inputValue(),'56','Proof link lost the replay position');
    await download('nosana-market');
    await navigate('investigate');await el('#query').fill('NOS');
    assert.equal(await el('#fresh:enabled').count(),0);
    await el('label').filter({has:el('[value=custom]')}).click();
    await el('#range-start').fill('2026-12-03T11:00');await el('#range-end').fill('2026-12-03T17:00');
    assert.equal(await el('#range-zone').inputValue(),'Africa/Lagos');
    await check('dates','#range-start');
    await el('#query').press('Enter');await check('preview','#confirm-window',name==='mobile');
    await el('#confirm-window').click();await check('custom','#chart .chart-axis');
    const result=await (await local('/api/frames/'+new URL(page.url()).pathname.split('/').at(-1))).json();
    assert.equal(result.sourceMode,'Recorded observations');assert.equal(result.points.length,7);
    assert.deepEqual(result.requestedWindow,{start:'2026-12-03T10:00:00.000Z',end:'2026-12-03T16:00:00.000Z'});
    run.custom={source:result.sourceMode,window:result.requestedWindow,count:result.points.length};
    await navigate('investigate');await el('#query').fill('Bitcoin now');
    const response=page.waitForResponse(r=>r.url()===base+'/api/preview');
    await el('#query').press('Enter');assert.equal((await (await response).json()).available,false);
    await el('main a[href="/archive"]').first().waitFor();
    assert.match(await el('main').innerText(),/offline|off in this preview|saved|unavailable|paused/i);
    assert.equal(await el('#confirm-window:enabled').count(),0);await check('offline','main h1',name==='mobile');
    await navigate('archive');await check('archive','.archive-entry',name==='desktop');
    await el('#aquery').fill('no-record-expected-here');
    await page.waitForFunction(()=>!document.querySelector('.archive-entry')&&!!document.querySelector('#alist')?.innerText.trim());
    await check('no-matches','#alist');
    await el('#aquery').fill(mint);await el('#alist a[href="/frame/nosana-market"]').waitFor();
    await el('#archive-filters [type=reset]').click();
    await el('#alist a[href="/frame/fox-7637-settlement"]').click();
    await check('wallet','.receipt-value',name==='desktop');
    assert.match(await el('.receipt-value').innerText(),/72 SOL/);assert.equal(await el('.flow-leg').count(),5);
    await download('fox-7637-settlement');
    await navigate('archive');await el('#alist a[href="/frame/mad-lads-november-2026"]').click();
    await el('[data-mode=volume]').click();assert.match(await el('#legend').innerText(),/turnover|24/i);
    await el('[data-mode=price]').click();assert.match(await el('#price').innerText(),/9\.08 SOL/);
    await check('nft','#chart .chart-axis');
    await navigate('archive');await el('#alist a[href="/frame/solana-ftx"]').click();
    await el('[data-mode=candles]').click();assert.ok(await el('#record-trace rect').count()>3);
    await check('candles','#chart .chart-axis');
    await navigate('radar');await check('radar','#radar-view a[href^="/frame/"]');
    assert.equal(await el('#scan:enabled').count(),0);
    await el('#radar-view a[href^="/frame/"]').first().click();await check('signal','#replay');
    const signalUrl=new URL(page.url());
    const frame=await (await local('/api/frames/'+signalUrl.pathname.split('/').at(-1))).json();
    const selected=frame.points[Number(await el('#scrub').inputValue())];
    run.signalTime=signalUrl.searchParams.get('at');
    assert.ok(run.signalTime);assert.equal(Date.parse(selected.t),Date.parse(run.signalTime),'Radar link did not seek to the signal');
    await navigate('method');await check('method','main h2');
    await navigate('home');await el('#query').fill(mint);await el('#query').press('Enter');
    await page.waitForURL(base+'/frame/nosana-market');await check('exact-mint','#replay');
    console.log(name,run.views.length+' views, LCP '+run.home.lcpMs+'ms, play to second frame '+run.replay.twoFramesMs+'ms');
  }finally{await context.close();}
}
try{
  for(const args of [['desktop',1440,900,2],['tablet',768,1024,2],['mobile',390,844,4]])await journey(...args);
  assert.deepEqual(report.errors,[]);assert.equal(report.externalRequests,0);
  assert.deepEqual(await status(),initialUsage);report.usageUnchanged=true;report.passed=true;
}catch(error){report.failure=error.message;throw error;}
finally{await browser.close();await writeFile(join(out,'browser-results.json'),JSON.stringify(report,null,2)+'\n');}
