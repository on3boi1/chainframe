import {navigation,syncArtwork} from './navigation.js';
import {caseArt,slugLink,sourceLabel,titleOf,radarRow,homeMarkup} from './templates.js';
import {$,api,esc,fmt,signed,date,clock,icon,labels,networkName,shortAddr} from './ui.js';
const main=$('#main');let generation=0,cleanup=()=>{},featured;const aborters=new Set();
const recorded=()=>featured||(featured=api('/api/featured').catch(e=>{featured=null;throw e;}));
let viewerStyle;
function loadViewerStyle(){
  if(document.getElementById('viewer-style')?.sheet)return;
  if(!viewerStyle)viewerStyle=new Promise((resolve,reject)=>{
    const existing=document.getElementById('viewer-style');
    const link=existing||document.createElement('link');
    link.addEventListener('load',resolve,{once:true});
    link.addEventListener('error',()=>{link.remove();viewerStyle=null;reject(new Error('The replay stylesheet could not be loaded.'));},{once:true});
    if(!existing){link.id='viewer-style';link.rel='stylesheet';link.href='/viewer.css';document.head.append(link);}
  });
  return viewerStyle;
}
const nav=(path,play=false)=>{history.pushState(null,'',path);render(play);};
function categorySelect(){return '<option value="">All types</option>'+Object.entries(labels).map(([k,v])=>'<option value="'+k+'">'+esc(v)+'</option>').join('');}
function wireForm(){
 const form=$('#entry');if(form)form.onsubmit=e=>{e.preventDefault();const q=$('#query').value.trim();if(q)nav('/investigate?'+new URLSearchParams({q,tz:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'}));};
}
async function home(token){
  if(main.querySelector('.hero')&&main.querySelector('#cases .case')){wireForm();return;}
  const [frames,radar]=await Promise.all([recorded(),api('/api/radar')]);if(token!==generation)return;
  main.innerHTML=homeMarkup(frames,radar.archive);syncArtwork();wireForm();
}

function archiveRow(f,variant=false){
  const w=f.window,same=date(w.start)===date(w.end);
  const range=same?date(w.start)+' · '+clock(w.start)+(w.start===w.end?'':'–'+clock(w.end)):date(w.start,w.start.slice(0,4)!==w.end.slice(0,4))+' – '+date(w.end);
  const stats=f.records>1&&['market','nft'].includes(f.kind)&&f.metric?.value!=null?signed(f.metric.value):f.kind==='wallet'?shortAddr(f.asset.address):'';
  return '<a class="archive-entry" href="'+slugLink(f)+'">'+caseArt(f)+'<div><small>'+esc(labels[f.kind]||f.kind)+' · '+esc(networkName(f.asset.network))+'</small><h2>'+esc(titleOf(f))+'</h2><small>'+esc(sourceLabel(f))+(f.sourceMode==='Provider investigation'?' · '+date(f.observedAt)+' '+clock(f.observedAt)+' UTC':'')+(variant?' · '+f.evidenceCount+' sources · '+esc(f.slug.slice(-5)):'')+'</small></div><span class="archive-when">'+esc(range)+' UTC</span><span class="archive-change">'+esc(stats)+'</span>'+icon('chevron',16)+'</a>';
}
function archiveRows(rows){
  const groups=new Map();
  for(const f of rows){
    const key=JSON.stringify([f.kind,f.asset.address||f.asset.name,f.asset.network,f.window.start,f.window.end,sourceLabel(f),titleOf(f)]);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(f);
  }
  return [...groups.values()].map(group=>{
    if(group.length===1)return archiveRow(group[0]);
    group.sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt)||b.evidenceCount-a.evidenceCount);
    const [lead,...others]=group;
    return archiveRow(lead,true)+'<details class="explain versions"><summary>'+others.length+' other version'+(others.length===1?'':'s')+' for these dates</summary><template>'+others.map(f=>archiveRow(f,true)).join('')+'</template></details>';
  }).join('');
}
async function archive(token){
  main.innerHTML='<div class="page wrap"><div class="page-intro"><div class="kicker">'+icon('stack')+'Frame Archive</div><h1 class="pagetitle">Saved investigations</h1><p class="lede">Reopen a saved investigation with its original dates and sources.</p></div>'+
    '<form class="fieldbar" id="archive-filters"><label>Search the archive<input name="q" id="aquery" type="search" placeholder="Name, address or event" maxlength="150" autocomplete="off"></label><label>Type<select name="kind">'+categorySelect()+'</select></label><button type="button" id="more-filters" class="btn" aria-expanded="false" aria-controls="filters-extra">'+icon('filter',16)+'Filters</button><button class="ghost" type="reset">Reset</button>'+
    '<div id="filters-extra" hidden><label>Network<input name="network" placeholder="Any network" maxlength="35"></label><label>From (UTC)<input type="date" name="from"></label><label>Through (UTC)<input type="date" name="to"></label></div></form>'+
    '<div class="meta" id="acount" role="status"></div><div class="archive-list" id="alist"></div></div>';
  const form=$('#archive-filters'),list=$('#alist'),count=$('#acount'),extra=$('#filters-extra'),more=$('#more-filters');
  const initial=new URLSearchParams(location.search);
  for(const field of form.elements)if(field.name&&initial.has(field.name))field.value=initial.get(field.name);
  function expand(show){extra.hidden=!show;more.setAttribute('aria-expanded',String(show));}
  expand(['from','to','network'].some(key=>form.elements[key].value));
  more.onclick=()=>expand(extra.hidden);
  let n=0,timer,controller;
  cleanup=()=>{clearTimeout(timer);controller?.abort();};
  async function update(){
    if(token!==generation)return;
    clearTimeout(timer);controller?.abort();controller=new AbortController();
    const id=++n,query=new URLSearchParams([...new FormData(form)].map(([k,v])=>[k,v.trim()]).filter(([,v])=>v));
    activeRoute='/archive'+(query.size?'?'+query:'');history.replaceState(null,'',activeRoute);
    if(query.get('from')&&query.get('to')&&query.get('to')<query.get('from')){
      list.replaceChildren();count.textContent='Choose an end date on or after the start date.';return;
    }
    count.textContent='Searching saved cases…';
    try{
      const rows=await api('/api/archive?'+query,undefined,controller.signal);
      if(token!==generation||id!==n)return;
      count.textContent=(rows.length===60?'Showing the first 60':rows.length)+' result'+(rows.length===1?'':'s');
      list.innerHTML=rows.length?archiveRows(rows):'<div class="empty"><h2>No saved matches</h2><p>Try a shorter name or clear your filters to see all investigations.</p><button class="btn space" type="reset" form="archive-filters">Clear filters</button></div>';
    }catch(e){
      if(token!==generation||id!==n)return;
      count.textContent=e.message;list.innerHTML='<button class="btn space" id="retry-search">Try again</button>';$('#retry-search').onclick=update;
    }
  }
  // Older versions contain charts. Mount them only when the group is opened.
  list.addEventListener('toggle',event=>{
    const group=event.target;
    if(!group.matches('details.versions')||!group.open)return;
    const deferred=group.querySelector('template');
    if(deferred)deferred.replaceWith(deferred.content);
  },true);
  form.onsubmit=e=>{e.preventDefault();update();};
  form.oninput=()=>{clearTimeout(timer);timer=setTimeout(update,135);};
  form.onreset=()=>{expand(false);$('#aquery').focus();clearTimeout(timer);timer=setTimeout(update);};
  await update();
}
async function radar(token){
  main.innerHTML='<div class="page wrap"><div class="page-intro"><div class="kicker">'+icon('pulse')+'Frame Radar</div><h1 class="pagetitle">Unusual price moves</h1><p class="lede">Find the changes that stood out in each asset’s history. Open a result to replay the move and check its sources.</p></div><div id="radar-view" role="status">Loading saved signals…</div></div>';
  async function refresh(){
    const d=await api('/api/radar');if(token!==generation)return;
    const last=d.scan,active=d.liveData,description='These changes were at least as large as 95% of earlier changes measured over similar intervals. Move size includes both rises and falls.';
    $('#radar-view').innerHTML='<section class="method-block"><div><h2>Recorded signals</h2><p class="space">'+description+'</p></div><div>'+(d.archive.length?'<ul class="rowlist">'+d.archive.map(radarRow).join('')+'</ul>':'<p>No saved changes met the threshold.</p><a class="minorlink" href="/archive">Browse saved cases ↗</a>')+'</div></section>'+
      '<section class="method-block"><div><h2>Market scans</h2><button id="scan" class="btn space" '+(active?'':'disabled')+'>'+icon('scan')+(active?'Scan watchlist':'Live scans off')+'</button></div><div><p>'+(active?'Scans check the selected markets and reuse results for '+d.interval+' minutes.':'This preview uses saved data. New market scans are switched off.')+'</p><div id="scan-msg" role="status" class="meta space"></div>'+
      (last?'<details class="explain"><summary>Last saved scan · '+date(last.at)+' at '+clock(last.at)+' UTC</summary><p class="space">'+esc(last.assets.join(', '))+'</p>'+(last.candidates.length?'<ul class="rowlist">'+last.candidates.map(v=>active?radarRow(v):'<li class="row"><span>'+esc(v.title)+'</span><b>'+fmt(v.value,'%')+'</b></li>').join('')+'</ul>':last.issues?.length===last.assets.length?'<p>No markets could be checked.</p>':'<p>No unusual changes appeared in the markets checked.</p>')+(last.issues||[]).map(x=>'<p class="meta">'+esc(x)+'</p>').join('')+'</details>':'')+'</div></section></div>';
    if(active)$('#scan').onclick=async e=>{
      e.currentTarget.disabled=true;$('#scan-msg').textContent='Checking the watchlist…';
      try{await api('/api/radar/scan',{});if(token===generation)await refresh();}
      catch(err){if(token===generation){$('#scan-msg').textContent=err.message;$('#scan').disabled=false;}}
    };
  }
  await refresh();
}
async function method(token){
  const status=await api('/api/status');if(token!==generation)return;
  const guide=[
    ['Choose a case','Start with a saved investigation or enter a token, public address or question. A Frame is a saved report with the dates, measurements and sources used to build it.','/archive','Browse the archive'],
    ['Read the replay','Press Play to follow the chart. Drag the timeline or use the arrow keys to stop at a specific time. Open Chapters to jump to a high, a low or a reported event.','/frame/nosana-market','Open Nosana’s replay'],
    ['Check the evidence','Open a source to see when a price, event or transaction was recorded. A price change near an event can suggest a question. It cannot establish the cause.','/frame/nosana-market#proof','See an evidence record']
  ];
  const details=[
    ['Five evidence classes','Verified activity comes from a finalized transaction. Observed data includes recorded prices. Reported events cite a publication. Analysis describes a calculation or interpretation. Unknowns mark gaps in the evidence.'],
    ['How changes are measured','Period change compares the first and last values. The largest drop compares each point with the highest value reached before it. Fingerprint compares changes at intervals within 30% of the usual spacing. Percentiles require at least eight comparable earlier changes.'],
    ['Comparisons and gaps','Context pairs each price with the nearest unused observation within 51% of the shorter median interval. Differences in returns are in percentage points. A missing sample can leave a gap in the chart.'],
    ['Wallets and NFT prices','A wallet balance belongs to the time it was checked. Transaction history covers the dates shown and can be partial. The dollar subtotal excludes unpriced tokens, flagged assets and NFTs. An NFT floor is the lowest asking price. A sale needs its own receipt.'],
    ['Where the records come from','Nosana prices come from CoinGecko. The FTX case uses Coinbase Exchange candles. Mad Lads uses Tensor listings recorded by Poisar. The Fox purchase comes from a transaction published by Helius. Each report identifies its own sources.'],
    ['Privacy and sharing',(status.hosted?'New reports are unlisted. Anyone with a link can read the report for seven days. ':'Local links open on this computer. ')+'Search terms can appear in browser history. Use only public addresses. The studio never needs a wallet connection, seed phrase or private key. Downloads are local. Automated posts and AI replies are off.']
  ];
  main.innerHTML='<div class="page wrap"><div class="page-intro"><div class="kicker">'+icon('book')+'Chainframe guide</div><h1 class="pagetitle">How it works</h1><p class="lede">'+(status.liveData?'Recorded cases and new lookups are labelled separately.':'You’re exploring saved data. You can replay cases and choose dates within recorded price history. Live lookups are off.')+'</p></div>'+
    guide.map(([h,p,u,t])=>'<section class="method-block"><h2>'+h+'</h2><div><p>'+p+'</p><a class="minorlink space" href="'+u+'">'+t+' ↗</a></div></section>').join('')+
    '<section class="method-block"><h2>Sources and calculations</h2><div>'+details.map(([h,p])=>'<details class="explain"><summary><h3>'+h+'</h3></summary><p>'+p+'</p></details>').join('')+'</div></section></div>';
}
const closeMenu=navigation();
async function investigate(params,token){
  const editMode=!params.has('q')||params.has('edit');
  const [{studioForm,previewWindow,requestBody},status]=await Promise.all([import('./time-form.js'),editMode?api('/api/status'):null]);
  if(token!==generation)return;
  if(editMode)return studioForm(main,params,p=>nav('/investigate?'+p),status.liveData);
  const body=requestBody(params),controller=new AbortController();aborters.add(controller);
  function busy(title){main.innerHTML='<div class="page wrap busy"><p class="kicker">'+icon('scan',15)+'Investigation studio</p><h1>'+title+'</h1><p class="lede">'+esc(body.query)+'</p><div class="timing-line" aria-hidden="true"></div><div id="progress" role="status" class="steps">Checking the dates and available records…</div></div>';}
  function failure(e){if(token!==generation)return;const edit=new URLSearchParams(params);edit.set('edit','1');
    main.innerHTML='<div class="page wrap studio-room"><div class="page-intro"><p class="kicker">Investigate</p><h1 class="pagetitle">Check your search</h1></div><div class="notice" role="alert"><p>'+esc(e.message)+'</p><div id="choices"></div></div><div class="preview-actions"><a class="btn" href="/investigate?'+esc(edit.toString())+'">Edit search or dates</a><a class="ghost" href="/archive">Open the archive</a></div></div>';
    for(const c of e.choices||[]){const b=document.createElement('button');b.className='btn';b.textContent=c.label;b.onclick=()=>{const p=new URLSearchParams(params);p.set('q',c.query);if(c.kind)p.set('kind',c.kind);if(c.network)p.set('network',c.network);nav('/investigate?'+p);};$('#choices').append(b);}
  }
  async function run(p){
    busy('Building your report…');
    try{const fixed=p.explicit?{...body,query:p.query||body.query,timeZone:p.timeZone,window:p.window,preset:'custom'}:{...body,expectedWindow:p.window};let job=await api('/api/investigate',fixed,controller.signal);
      const deadline=Date.now()+150000;
      while(job.state==='running'&&token===generation){if(Date.now()>deadline)throw new Error('This is taking longer than expected. Try again or open a saved case.');$('#progress').textContent=job.stage;await new Promise(r=>setTimeout(r,350));if(token!==generation)return;job=await api('/api/jobs/'+job.id,undefined,controller.signal);}
      if(token!==generation)return;if(job.state==='failed')throw Object.assign(new Error(job.message),{choices:job.choices});
      history.replaceState(null,'','/frame/'+encodeURIComponent(job.slug));await render();
    }catch(e){failure(e);}finally{aborters.delete(controller);}
  }
  busy('Looking for a match…');
  try{const p=await api('/api/preview',body,controller.signal);if(token!==generation)return;
    if(p.slug){aborters.delete(controller);history.replaceState(null,'','/frame/'+encodeURIComponent(p.slug));return render();}
    previewWindow(main,p,body,params);if(p.available!==false)$('#confirm-window').onclick=()=>run(p);
    else{
      aborters.delete(controller);
      const target=$('.notice'),q=p.asset;
      if(q&&q.length<=150){
        const related=await api('/api/archive?'+new URLSearchParams({q})).catch(()=>[]);
        if(token!==generation||!related.length)return;
        const link=document.createElement('a');link.className='source-link';
        link.href='/archive?'+new URLSearchParams({q});link.textContent='See saved matches for '+(q.length>30?shortAddr(q):q);
        target.prepend(link);target.insertBefore(document.createElement('br'),link.nextSibling);
      }
    }
  }catch(e){aborters.delete(controller);failure(e);}
}
let activeRoute;
async function render(play=false){
  const first=activeRoute===undefined;
  activeRoute=location.pathname+location.search;
  const token=++generation;closeMenu();cleanup();cleanup=()=>{};for(const a of aborters)a.abort();aborters.clear();window.scrollTo(0,0);
  const path=location.pathname.replace(/\/$/,'')||'/';const section=path==='/investigate'?'investigate':path==='/archive'||path.startsWith('/frame/')?'archive':path==='/radar'?'radar':path==='/method'?'method':'home';document.querySelectorAll('[data-nav]').forEach(a=>{if(a.dataset.nav===section)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  document.title=({home:'Crypto replays with evidence',archive:'Saved investigations',investigate:'Investigate',radar:'Unusual price moves',method:'How it works'}[section]||'Studio')+' · Chainframe';
  if(!first)main.focus({preventScroll:true});
  try{if(path==='/')return await home(token);if(path==='/archive')return await archive(token);if(path==='/radar')return await radar(token);if(path==='/method')return await method(token);if(path==='/investigate')return await investigate(new URLSearchParams(location.search),token);
    if(path.startsWith('/frame/')){main.innerHTML='<div class="page wrap" role="status">Opening the saved report…</div>';const [f,viewer]=await Promise.all([api('/api/frames/'+encodeURIComponent(path.slice(7))),import('./viewer.js'),loadViewerStyle()]);if(token!==generation)return;document.title=titleOf(f)+' · Chainframe';cleanup=viewer.mount(main,f);
      const anchor=document.getElementById(location.hash.slice(1));
      if(anchor)requestAnimationFrame(()=>{if(anchor.isConnected){anchor.scrollIntoView();anchor.focus({preventScroll:true});}});
      if(play&&$('#play'))$('#play').click();
      return;}
    throw new Error('This page does not exist.');
  }catch(e){if(token===generation)main.innerHTML='<div class="page wrap" role="alert"><h1 class="subhead">We couldn’t open this page</h1><p class="space">'+esc(e.message)+'</p><a class="btn space" href="/archive">Browse archive</a></div>';}
}
document.addEventListener('click',e=>{const a=e.target.closest('a[href]');if(!a||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||a.target||a.hasAttribute('download'))return;const u=new URL(a.href,location.href);if(u.origin!==location.origin||u.hash||!/^\/(?:$|archive$|radar$|method$|investigate$|frame\/)/.test(u.pathname))return;e.preventDefault();nav(u.pathname+u.search,a.hasAttribute('data-play'));});
window.addEventListener('hashchange',()=>{
  const target=document.getElementById(location.hash.slice(1));
  if(!target||!main.contains(target))return;
  if(target.matches('details'))target.open=true;
  if(target.id==='proof'||target.id==='wallet'){
    if($('#play')?.getAttribute('aria-label')==='Pause replay')$('#play').click();
    target.focus({preventScroll:true});
  }
});
window.addEventListener('popstate',()=>{if(activeRoute!==location.pathname+location.search)render();});
render();
