import {esc,date,fmt,signed,icon,labels,makeTrace} from './ui.js';
const slugLink=f=>'/frame/'+encodeURIComponent(f.slug);
const caseNames={'nosana-market':'Nosana’s December decline','mad-lads-november-2026':'Mad Lads listing prices','fox-7637-settlement':'Where did 72 SOL go?','solana-ftx':'Solana during the FTX collapse'};
const xLogo='<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor"><path d="M18.9 2h3.7l-8.08 9.24L24 22h-7.42l-5.82-7.6L4.1 22H.38l8.61-9.83L0 2h7.61l5.27 6.96L18.9 2Zm-1.3 18.1h2.05L6.5 3.8H4.32L17.6 20.1Z"/></svg>';
const xLink='<a class="native-x" href="https://x.com/chainframe8" target="_blank" rel="noopener noreferrer">'+xLogo+' @chainframe8 <span aria-hidden="true">↗</span></a>';
function trace(f){
 const coords=makeTrace(f.trace||[],360,100,7).split(' ').filter(Boolean);
 if(!coords.length)return '';
 if(f.kind==='nft')return coords.map((point,i)=>{const [x,y]=point.split(',');return i?'H'+x+'V'+y:'M'+x+' '+y;}).join('');
 return 'M'+coords.join('L');
}
function caseArt(f){
 const d=trace(f),wallet=['wallet','transaction'].includes(f.kind);
 return '<div class="case-art '+esc(f.kind)+'" aria-hidden="true">'+(wallet?'<div class="receipt-emblem">'+icon('scan',46)+'</div>':'<svg viewBox="0 0 360 115" preserveAspectRatio="none"><g class="mini-grid"><path d="M0 25H360M0 63H360M0 100H360"/></g><path d="'+d+'" fill="none" stroke="currentColor" stroke-width="2.2" vector-effect="non-scaling-stroke"/></svg>')+'</div>';
}

export const isMintCheck=f=>f.slug?.startsWith('mint-proof-')||Boolean(f.parentSlug&&f.evidence?.some(e=>e.kind==='verified'&&e.label==='Finalized SPL mint account'));
export const sourceLabel=f=>f.sourceMode==='Recorded case'?'Recorded case':f.sourceMode==='Recorded observations'?'Custom dates · saved data':isMintCheck(f)?'Saved token check':f.unlisted?'Provider lookup':'Saved lookup';
export const titleOf=f=>caseNames[f.slug]||(isMintCheck(f)?f.asset.name+' · token check':f.kind==='transaction'?(f.transactions?.[0]?.kind||'Solana transaction'):f.kind==='wallet'&&f.asset.address?'Wallet '+f.asset.address.slice(0,5)+'…'+f.asset.address.slice(-5):f.kind==='market'?f.asset.name+' price history':f.kind==='nft'?f.asset.name+' listing prices':f.title);
function entry(advanced=false){
 return '<form class="entry" id="entry"><label class="sr" for="query">Asset, public address or question</label><div class="querybar">'+icon('search',19)+'<input id="query" name="q" type="search" required minlength="2" maxlength="320" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="'+(advanced?'Token, address or signature':'Token or public address')+'">'+(advanced?'':'<button class="action" type="submit">Investigate <span aria-hidden="true">↗</span></button>')+'</div></form>';
}
function hero(f){
 const actions=(f?'<a class="btn primary" data-play href="'+slugLink(f)+'">'+icon('play',16)+'Play '+esc(f.asset.name)+' replay</a>':'<a class="btn primary" href="/archive">Browse replays</a>')+'<a class="minorlink" href="/investigate">'+icon('filter',16)+'Choose dates</a>';
 return '<section class="hero gallery"><picture class="hero-photo"><source media="(max-width: 700px)" srcset="/assets/archive-reader-night-small.webp"><source media="(max-width: 1200px)" srcset="/assets/archive-reader-night-medium.webp"><img fetchpriority="high" src="/assets/archive-reader-night-wide.webp" alt=""></picture><div class="hero-veil"></div><div class="hero-content wrap"><div class="hero-copy"><p class="kicker"><i class="signal-glyph" aria-hidden="true"></i>Blockchain never forgets</p><h1><span>Replay the market.</span> <em>Check the evidence.</em></h1><p class="intro">See how crypto prices changed, trace a Solana payment or follow NFT listings. Every investigation links back to its sources.</p><div class="hero-actions">'+actions+'</div></div></div></section>'+
 (f?'<div class="feature-band"><a class="wrap feature-line" href="'+slugLink(f)+'"><span class="feature-title"><span><small>Recorded replay</small><b>'+esc(titleOf(f))+'</b></span></span>'+caseArt(f)+'<span class="feature-window">'+date(f.window.start,false)+' – '+date(f.window.end)+' UTC</span><span class="feature-stat">'+esc(f.asset.symbol)+' <b>'+signed(f.metric?.value)+'</b></span>'+icon('chevron',16)+'</a></div>':'');
}
const teasers={
 'solana-ftx':'Compare SOL and Bitcoin around the bankruptcy filing.',
 'fox-7637-settlement':'Trace the NFT purchase and check what the buyer paid.',
 'mad-lads-november-2026':'Track the lowest asking price across November.'
};
function record(f){
 return '<a class="case" href="'+slugLink(f)+'">'+caseArt(f)+'<div class="case-text"><div class="case-meta"><span>'+esc(labels[f.kind]||f.kind)+'</span><time>'+date(f.window.start)+'</time></div><h3>'+esc(titleOf(f))+'</h3><p>'+esc(teasers[f.slug]||f.asset.name)+'</p></div><span class="record-arrow" aria-hidden="true">↗</span></a>';
}
function radarRow(v){
 const source=typeof v.source==='string'?v.source:v.source?.name;
 return '<li><a class="rowlink" href="'+(v.slug?'/frame/'+encodeURIComponent(v.slug)+'?at='+encodeURIComponent(v.t):'/investigate?q='+encodeURIComponent(v.query||v.title)+'&fresh=1')+'"><div><b>'+esc(v.title)+'</b><small>'+date(v.t)+' · '+esc(source||'Saved data')+'</small></div><div class="right"><b>'+fmt(v.value,'%')+'</b><small>Move size</small></div>'+icon('chevron',16)+'</a></li>';
}
function homeMarkup(frames,signals=[]){
 const lead=frames.find(f=>f.slug==='nosana-market')||frames[0];
 const choices=['solana-ftx','fox-7637-settlement','mad-lads-november-2026'].map(slug=>frames.find(f=>f.slug===slug)).filter(Boolean);
 return hero(lead)+'<section class="section wrap"><div class="section-head"><div><p class="kicker">Frame Archive</p><h2>Saved cases</h2></div><a class="minorlink" href="/archive">Browse all <span aria-hidden="true">↗</span></a></div><div id="cases" class="cases">'+choices.map(record).join('')+'</div></section>'+
 '<section class="signal-section"><div class="wrap section split"><div><p class="kicker">'+icon('search',15)+'Investigate</p><h2 class="subhead">Find a moment in time</h2><p>Enter a token, a public Solana address or a transaction signature. You can also ask “What happened to Nosana from 2 December 2026 to 4 December 2026?”</p></div><div>'+entry()+'<a class="minorlink" href="/investigate">Choose dates and time zone ↗</a></div></div></section>'+
 (signals.length?'<section class="section wrap split"><div><p class="kicker">'+icon('pulse',16)+'Frame Radar</p><h2 class="subhead">Unusual price moves</h2><p>See which changes stood out against each asset’s history.</p><a class="minorlink" href="/radar">Explore Radar ↗</a></div><ul class="rowlist" id="home-radar">'+signals.slice(0,3).map(radarRow).join('')+'</ul></section>':'');
}
export {caseArt,slugLink,caseNames,entry,radarRow,homeMarkup,xLink};