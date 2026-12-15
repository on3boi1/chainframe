// Local-only checks for stored provider results and custom examples. Uses no external sites.
import {createRequire} from 'node:module';
import {writeFile, mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.STUDIO_URL||'http://127.0.0.1:4322',out='output/studio/refinement';
assert.match(base,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const status=async()=>(await fetch(base+'/api/status',{redirect:'error'})).json();
const before=await status();assert.equal(before.liveData,false);
const results={cases:[],errors:[],external:0,complete:false};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking','--no-first-run']});
try{
for(const width of [390,768,1440]){
 const context=await browser.newContext({viewport:{width,height:width===390?844:960},timezoneId:'Africa/Lagos',isMobile:width<880,hasTouch:width<880,reducedMotion:'reduce'});
 await context.route('**/*',r=>{if(new URL(r.request().url()).origin===base)return r.continue();results.external++;return r.abort()});
 const p=await context.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>results.errors.push(e.message));
 const loc=s=>p.locator(s);
 const shot=async slug=>{
   await p.evaluate(()=>document.fonts.ready);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),slug+' overflow '+width);
   if(width!==768)await p.screenshot({path:out+'/'+slug+'-'+width+'.png',animations:'disabled'});
 };
 const details={width,examples:[]};results.cases.push(details);
 await p.goto(base+'/archive?q=nosana');
 await loc('details.versions').first().locator('summary').click();
 assert.ok(await loc('.versions[open] .archive-entry').count()>=1);
 await loc('#more-filters').click();await loc('[name=from]').fill('2026-12-08');await loc('[name=to]').fill('2026-12-03');
 await p.waitForFunction(()=>document.querySelector('#acount')?.textContent.includes('on or after'));
 await loc('#archive-filters .ghost').click();
 await loc('#alist a[href="/frame/fox-7637-settlement"]').waitFor();
 await loc('#alist a[href="/frame/nosana-market"]').click();
 await loc('.frame-actions [href="#proof"]').click();
 await loc('#proof [href*="/frame/mint-proof-"]').click();
 await loc('#proof details[open] .evbody a[href*="explorer.solana.com/tx/"]').first().waitFor();
 assert.match(await loc('#proof').innerText(),/Helius confirmed/);
 assert.equal(await loc('#mint-proof').count(),0);
 details.savedMintVerification=p.url().split('/').at(-1);
 await shot('nosana-verification');
 await p.goto(base+'/frame/wallet-sol-e456fd8deb1e#wallet');
 await loc('#wallet').waitFor();await loc('#wallet').evaluate(e=>e.scrollIntoView());
 const wallet=await loc('#wallet').innerText();
 for(const label of ['2 of 4','PYUSD','USDC','Compressed NFT','Token-2022','SPL Token','Unpriced'])assert.ok(wallet.includes(label),label);
 await shot('holdings');
 await p.goto(base+'/frame/wallet-sol-d51dfd2a30b2');
 await loc('#chart').waitFor();assert.match(await loc('#wallet').innerText(),/0 of 78/);
 await loc('.chapter-index summary').click();await loc('.chapter-list .chapter').filter({hasText:/swap/i}).first().click();
 assert.match(await loc('#scene-title').innerText(),/swap/i);
 details.swapChapter=await loc('#scene-title').innerText();
 assert.equal(await loc('#wallet .evidence-item').count(),20);
 await loc('#wallet .evidence-item').first().locator('summary').click();
 assert.match(await loc('#wallet details.evidence-item[open] a').first().getAttribute('href'),/^https:\/\/explorer.solana.com\/tx\//);
 await p.goto(base+'/frame/transaction-sol-b804658a70e6');
 await loc('#wallet').waitFor();assert.match(await loc('#replay').innerText(),/Jupiter/i);
 await shot('transaction');
 for(let i=0;i<3;i++){
   await p.goto(base+'/investigate');
   await loc('[data-example="'+i+'"]').click();const name=await loc('#query').inputValue();
   await loc('button[form=entry]').click();await loc('#confirm-window').waitFor();
   assert.ok(await loc('#confirm-window').isEnabled(),name);await loc('#confirm-window').click();
   await loc('#chart').waitFor();assert.match(await loc('.frame-dateline').innerText(),/Custom dates/);
   details.examples.push({name,count:await loc('#counter').innerText(),slug:p.url().split('/').at(-1)});
 }
 await p.goto(base+'/investigate?q=NOS&preset=custom&start=2026-12-03T10:05&end=2026-12-03T10:10&tz=UTC');
 await loc('#confirm-window').click();await loc('[role=alert]').waitFor();assert.match(await loc('main').innerText(),/between recorded observations/);
 await loc('.preview-actions .btn').click();await loc('#range-start').waitFor();assert.equal(await loc('#range-start').inputValue(),'2026-12-03T10:05');
 await context.close();
}
assert.equal(results.external,0);assert.deepEqual(results.errors,[]);
assert.deepEqual(before.usage,(await status()).usage);results.complete=true;
}finally{await browser.close();await writeFile(out+'/saved-results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));}
