// Read-only browser regression for the hosted release and user-triggered file downloads.
// Runs in a fresh browser context. Pass STUDIO_URL and optionally CHECK_FRAME_SLUG.
import {createRequire} from 'node:module';
import {mkdirSync,statSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const base=process.env.STUDIO_URL||'http://127.0.0.1:8798';
const out='.runtime/release-qa';
mkdirSync(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:['--disable-background-networking','--disable-extensions']});
try{
for(const width of [390,1440]){
 const ctx=await browser.newContext({baseURL:base,viewport:{width,height:width<600?844:950},acceptDownloads:true});
 const page=await ctx.newPage();page.setDefaultTimeout(12500);
 const errors=[];page.on('pageerror',e=>errors.push(e.name));page.on('response',r=>{if(r.status()>=400&&r.status()!==501)errors.push(new URL(r.url()).pathname+' '+r.status());});
 async function visit(path,anchor){
   await page.goto(path,{waitUntil:'domcontentloaded',timeout:25000});await page.locator(anchor).first().waitFor({state:'attached'});
   const delta=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);assert.ok(delta<3,path+' overflow '+delta);
   console.log('OK',width,path,anchor);
 }
 await visit('/','.hero');await page.screenshot({path:out+'/home-'+width+'.png'});
 await visit('/investigate','#query');await page.fill('#query','nosXBVoaCTtYdLvKY6Csb4AC8JCdQKKAaWYtx2ZMoo7');await page.locator('#query').press('Enter');
 await page.locator('#play').waitFor();assert.ok(page.url().endsWith('/frame/nosana-market'));await page.click('#play');
 await page.waitForFunction(()=>{const x=document.getElementById('scrub');return +x.value>0&&+x.value<+x.max;});await page.click('#play');
 await page.getByRole('button',{name:'Compare',exact:true}).click();await page.locator('#proof').waitFor({state:'attached'});
 await page.screenshot({path:out+'/nosana-'+width+'.png'});
 console.log('Verified replay, comparison and evidence',width);
 await visit('/archive','.archive-entry');await visit('/radar','#scan');
 await visit('/frame/wallet-sol-d51dfd2a30b2','#wallet');
 await visit('/frame/mad-lads-november-2026','#play');
 if(width>400&&process.env.CHECK_FRAME_SLUG){
   await visit('/frame/'+process.env.CHECK_FRAME_SLUG,'#export');
   const download=page.waitForEvent('download',{timeout:33000});await page.click('#export');const item=await download;
   const dest=out+'/'+item.suggestedFilename();await item.saveAs(dest);assert.ok(statSync(dest).size>5000);console.log('Browser export',item.suggestedFilename(),statSync(dest).size);
 }
 assert.deepEqual(errors,[]);await ctx.close();
}
}finally{await browser.close();}
