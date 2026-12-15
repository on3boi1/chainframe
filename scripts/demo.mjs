// Record the real local studio in Chromium, then encode the silent submission film.
// Run with Node 24, Playwright on NODE_PATH, Chrome and FFmpeg on PATH.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdir,writeFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=createRequire(import.meta.url)('playwright');
const base='http://127.0.0.1:4322',dir='output/submission',scratch='.runtime/demo';
const output=join(dir,'chainframe-demo.mp4'),fps=24;
const mint='nosXBVoaCTtYdLvKY6Csb4AC8JCdQKKAaWYtx2ZMoo7';
const local=async path=>(await fetch(base+path,{redirect:'error'})).json();
const status=await local('/api/status');
assert.equal(status.liveData,false,'Only a provider-disabled preview may be recorded.');
const market=await local('/api/frames/nosana-market');
assert.equal(market.asset.address,mint);assert.equal(market.points.length,169);
await mkdir(dir,{recursive:true});await mkdir(scratch,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--disable-background-networking','--disable-extensions','--no-first-run']});
const frames=[],chapters=[],errors=[];
const context=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1,timezoneId:'Africa/Lagos',serviceWorkers:'block',reducedMotion:'reduce'});
await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===base&&(!['POST','PUT','DELETE','PATCH'].includes(route.request().method())||url.pathname==='/api/preview'))return route.continue();
  errors.push('Blocked nonlocal request or write');return route.abort();
});
const page=await context.newPage(),cdp=await context.newCDPSession(page);
page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
const $=s=>page.locator(s).first();
const settle=async()=>{await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(85);};
async function go(path,selector){
  await page.goto(base+path,{waitUntil:'load'});await $(selector).waitFor();await settle();
}
async function place(selector,y=78){
  await $(selector).evaluate((node,y)=>window.scrollBy({top:node.getBoundingClientRect().top-y,behavior:'instant'}),y);
}
// Caption rail and click cues are film graphics, separate from the studio UI.
async function caption(number,title,line){
  console.log('Scene',number,(frames.length/fps).toFixed(1),title);
  chapters.push({start:frames.length/fps,title,line});
  await page.evaluate(({number,title,line})=>{
    document.getElementById('film-label')?.remove();
    const footer=document.createElement('aside');footer.id='film-label';
    footer.style.cssText='position:fixed;z-index:100001;pointer-events:none;bottom:0;left:0;width:100%;height:88px;background:#192218;border-top:1px solid #46533e;box-shadow:0 -12px 20px #0c100d33;display:flex;gap:24px;align-items:center;padding:0 46px;color:#f4f3e8';
    const section=document.createElement('span');section.style.cssText='display:flex;align-items:center;gap:13px;min-width:195px;font:600 16px var(--sans);letter-spacing:1.3px;text-transform:uppercase;color:#d2ef88';
    const index=document.createElement('b');index.style.cssText='font:34px var(--serif);letter-spacing:0';index.textContent=number;
    section.append(index,title);
    const text=document.createElement('div');text.style.cssText='padding-left:23px;border-left:1px solid #53604c;font:500 26px/1.35 var(--sans);letter-spacing:-.4px;white-space:nowrap';text.textContent=line;
    footer.append(section,text);document.body.append(footer);
    if(text.getBoundingClientRect().right>1255)throw new Error('Caption too wide: '+line);
  },{number,title,line});
}
async function shot(count=1,name=''){
  const frame=Buffer.from((await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:96,fromSurface:true,captureBeyondViewport:false})).data,'base64');
  if(name)await writeFile(join(scratch,name+'.jpg'),frame);
  for(let i=0;i<count;i++)frames.push(frame);
}
async function mark(selector){
  const box=await $(selector).boundingBox();assert.ok(box,selector);
  if(box.y<0||box.y+box.height>643)await place(selector,340);
  await $(selector).hover();
  await $(selector).evaluate(node=>{
    const rect=node.getBoundingClientRect(),cue=document.createElement('div');cue.id='film-cue';
    cue.style.cssText='z-index:100000;pointer-events:none;position:fixed;border:2px solid #d6f78a;background:#ccff740e;border-radius:7px;box-shadow:0 0 22px #c3ef8829;';
    Object.assign(cue.style,{top:rect.top-4+'px',left:rect.left-4+'px',width:rect.width+8+'px',height:rect.height+8+'px'});
    document.body.append(cue);
  });
  await shot(12);
  await page.evaluate(()=>document.getElementById('film-cue')?.remove());
}
async function click(selector){await mark(selector);await $(selector).click();}
async function idea(){
  await go('/','.hero');
  chapters.push({start:frames.length/fps,title:'X tagging concept · Not live'});
  await page.evaluate(()=>{
    const slide=document.createElement('aside');
    slide.style.cssText='position:fixed;inset:0;z-index:100002;background:linear-gradient(90deg,#0e130f 0%,#0e130ff5 33%,#0e130fcd 55%,#0e130f38 100%),url(/assets/archive-reader-night-wide.webp) 55% center/cover no-repeat;color:var(--ink);padding:56px 66px;font:500 25px var(--sans)';
    slide.innerHTML='<div style="display:flex;align-items:center;gap:10px;font-size:26px;letter-spacing:-1px;font-weight:650"><img src="/assets/mark.svg" height="34" alt="">Chainframe</div>'+
      '<div style="margin-top:69px;color:#d1ed88;font:600 21px var(--sans);letter-spacing:.5px">X tagging concept · Not live</div>'+
      '<div style="margin-top:23px;font:75px/1.03 var(--serif);letter-spacing:-1px"><i style="color:#d5ed9a">@chainframe8</i><br>What happened to Nosana?</div>'+
      '<div id="concept-flow" style="margin-top:55px;max-width:736px;font:500 25px var(--sans)"></div>';
    const flow=slide.querySelector('#concept-flow');
    for(const [i,label] of ['A tag would start an investigation.','Chainframe would check market and Solana records.','A person would review the replay before replying.'].entries()){
      const row=document.createElement('div');row.style.cssText='border-top:1px solid #485642;padding:14px 0;display:flex;gap:20px;align-items:center;opacity:0';
      const step=document.createElement('span');step.style.cssText='color:#d5ed9a;font:17px var(--mono)';step.textContent='0'+(i+1);
      row.append(step,label);flow.append(row);
    }
    document.body.append(slide);
  });
  await settle();await shot(44);
  for(let index=0;index<3;index++){
    for(let step=1;step<=5;step++){
      await page.evaluate(({index,step})=>{const el=document.querySelector('#concept-flow').children[index];el.style.opacity=step/5;el.style.transform='translateY('+(5-step)*1.5+'px)';},{index,step});
      await shot(1);
    }
    await shot(index===2?79:35,index===2?'concept':'');
  }
}
try{
  await go('/','.hero');
  await caption('01','Chainframe','One token. Seven days. What happened to Nosana?');await shot(72,'opening');
  await click('.nav-invest');await $('#query').waitFor();await settle();
  await caption('02','Token search','Paste the Solana mint address to open the saved case.');
  await $('#query').focus();await shot(17);
  await page.keyboard.insertText(mint);await shot(53,'search');
  await $('#query').press('Enter');await page.waitForURL(base+'/frame/nosana-market');await $('#chart .chart-axis').waitFor();await settle();
  await caption('03','Replay','CoinGecko recorded 169 hourly prices. NOS ended 8.8% lower.');
  await shot(64,'nosana');await place('#replay',68);
  await $('#speed').click();await $('#speed').click();await mark('#play');
  // Chrome's controlled clock samples actual application playback at 12 Hz.
  // The output is 24 fps, retaining each captured state for two frames.
  const now=Date.now();await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(now+1000));
  await $('#play').evaluate(b=>b.click());await page.mouse.move(8,8);
  for(let i=0;i<144;i++){
    if(i===29)await caption('03','Replay','Follow the price from its peak on 2 December.');
    if(i===86)await caption('03','Replay','At the low, NOS was 28.43% below that peak.');
    await page.clock.runFor(i%3===2?84:83);
    await shot(2,i===98?'replay':'');
  }
  await page.clock.resume();await page.waitForTimeout(90);
  assert.equal(await $('#scrub').inputValue(),'168');
  await click('[data-mode=context]');await page.mouse.move(8,8);
  await caption('04','Compare','Compare NOS with Solana and Render over the same week.');
  await shot(78,'compare');
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  await click('a[href="#proof"]');
  const source='#proof details:has(a[href^="/api/captures/"]) summary';
  await $(source).click();await place('#proof',73);await settle();
  await caption('05','Evidence','Open the original price data and check when it was saved.');
  await shot(76,'evidence');
  if(market.savedMintProof){
    const verify='#proof a[href^="/frame/mint-proof-"]';await click(verify);
    await page.waitForURL(base+'/frame/'+market.savedMintProof+'#proof');
    await $('#proof details[open] a[href^="https://explorer.solana.com/tx/"]').waitFor();await settle();
    await place('#proof details[open]',240);
    await caption('05','Evidence','Helius confirms a transaction. Its impact on price is unknown.');
    await shot(91,'receipt');
  }
  await go('/frame/fox-7637-settlement','.receipt-value');
  assert.equal(await $('.receipt-value').innerText(),'72 SOL');
  await caption('06','Wallet','Trace a 72 SOL purchase through five transfers.');await shot(81,'wallet');
  await click('a[href="#wallet"]');await place('#wallet',75);
  await caption('06','Wallet','Check the buyer’s balance change, including fees.');await shot(66,'transfers');
  await go('/frame/mad-lads-november-2026','#chart .chart-axis');
  await caption('07','NFT listings','Track the lowest asking price for Mad Lads in SOL.');await shot(57,'collectibles');
  await place('#replay',68);await click('[data-mode=volume]');await page.mouse.move(8,8);
  await caption('07','NFT listings','Switch to trading volume to see how much changed hands.');await shot(62,'volume');
  await click('.desktop-nav [data-nav=radar]');const signal='#radar-view a[href*="?at="]';
  await $(signal).waitFor();await settle();await caption('08','Radar','Find a move that stood out in the saved price history.');await shot(72,'radar');
  await click(signal);await $('#chart .chart-axis').waitFor();await settle();
  const url=new URL(page.url()),sourceFrame=await local('/api/frames/'+url.pathname.split('/').at(-1));
  assert.equal(sourceFrame.points[Number(await $('#scrub').inputValue())].t,url.searchParams.get('at'));
  await place('#replay',68);await caption('08','Radar','Jump to the exact hour and inspect the move.');await shot(74,'signal');
  await idea();
  const final=await local('/api/status');assert.equal(final.liveData,false);assert.deepEqual(final.usage,status.usage);assert.deepEqual(errors,[]);
}finally{await browser.close();}
const duration=frames.length/fps;
console.log('Encoding',duration.toFixed(1),'seconds');
const encoder=spawn('ffmpeg',['-v','error','-nostdin','-y','-f','image2pipe','-framerate',String(fps),'-c:v','mjpeg','-i','pipe:0','-an','-vf','scale=iw:ih:in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-preset','veryfast','-crf','16','-threads','4','-pix_fmt','yuv420p','-movflags','+faststart','-metadata','title=Chainframe | Replay the market. Check the evidence.',output],{windowsHide:true,stdio:['pipe','ignore','inherit']});
const result=once(encoder,'close');
for(const frame of frames)if(!encoder.stdin.write(frame))await once(encoder.stdin,'drain');
encoder.stdin.end();assert.equal((await result)[0],0);
const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,width,height,pix_fmt,nb_frames,avg_frame_rate:format=duration,size','-of','json',output],{encoding:'utf8',windowsHide:true}));
const stream=probe.streams[0];assert.equal(stream.codec_name,'h264');assert.equal(stream.pix_fmt,'yuv420p');
assert.equal(+stream.nb_frames,frames.length);assert.equal(stream.width,1280);assert.equal(stream.height,720);
assert.ok(duration>=40&&duration<=65);assert.ok((await stat(output)).size<35e6);
for(const [name,t] of [['first',0],['middle',duration/2],['last',duration-.12]]){
  execFileSync('ffmpeg',['-v','error','-y','-ss',t.toFixed(3),'-i',output,'-frames:v','1',join(scratch,name+'.png')],{windowsHide:true});
}
execFileSync('ffmpeg',['-v','error','-xerror','-i',output,'-f','null','-'],{windowsHide:true});
await writeFile(join(scratch,'verification.json'),JSON.stringify({probe,chapters,liveData:false,usageUnchanged:true},null,2));
console.log(probe);
