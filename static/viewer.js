import {chaptersFor,stageMarkup,wireStage} from './viewer-stage.js';
import {xLink,sourceLabel,titleOf,isMintCheck} from './templates.js';
import {$,api,esc,fmt,signed,date,clock,preciseClock,icon,labels,networkName,shortAddr,copyText,safeLink,url} from './ui.js';

const cls={market:'Recorded data',observed:'Recorded data',reported:'Reported event',analysis:'Analysis',interpretation:'Analysis',verified:'Verified transaction or account',unknown:'Insufficient evidence'};
const sourceDate=s=>/^\d{4}-\d\d-\d\d$/.test(s)?date(s)+' · day precision':date(s)+' · '+preciseClock(s)+' UTC';
function alternateExplorer(url){
  const match=/^https:\/\/explorer\.solana\.com\/tx\/([1-9A-HJ-NP-Za-km-z]{64,88})$/.exec(url||'');
  return match?safeLink('https://solana.fm/tx/'+match[1],'Open on SolanaFM','source-link'):'';
}
function verificationLink(tx,f){
  if(!f.mintVerificationAvailable||f.kind==='transaction'||!tx.signature)return '';
  const query=new URLSearchParams({q:tx.signature,kind:'transaction',fresh:'1'});
  return '<a class="source-link" href="/investigate?'+esc(query.toString())+'">Check this transaction again</a>';
}
function frameSource(f){
  const source=typeof f.source==='string'?f.source:f.source?.name||f.source?.label||'Source record';
  return isMintCheck(f)?source+' · Solana check by Helius':source;
}
function coverageNotes(f){
  const notes=new Set(f.coverage);
  return Array.from(notes,note=>{
    if(isMintCheck(f)&&note.startsWith('This frozen capture has no Helius transaction receipt.')){
      return 'The original price capture covered market data only. A separate Helius check follows. The seller, trades and cause of the price move remain unknown.';
    }
    return note;
  });
}
function poolFlows(events){
  const max=Math.max(...events.map(e=>e.usd));
  const list=events.slice().reverse().map(e=>{
    const added=e.kind==='add',width=Math.max(.5,49*e.usd/max).toFixed(2);
    const receipt=/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(e.signature)?safeLink('https://explorer.solana.com/tx/'+e.signature,'Transaction ↗','source-link'):'';
    return '<li><div><b>'+ (added?'Added':'Removed')+' · '+fmt(e.usd,'USD')+'</b><time>'+sourceDate(e.t)+'</time></div><span class="flow-bar" aria-hidden="true"><i class="'+(added?'added':'removed')+'" style="width:'+width+'%"></i></span>'+receipt+'</li>';
  }).join('');
  return '<section class="viewer-section" id="pool-flows"><div class="column-label"><p class="kicker">Pool liquidity</p><h2>Money added and removed</h2><p>USD value of both tokens in each priced event returned for this window.</p></div><details class="evidence-item"><summary><strong>Inspect '+events.length+' liquidity record'+(events.length===1?'':'s')+'</strong>'+icon('plus',17)+'</summary><ul class="pool-flows">'+list+'</ul></details></section>';
}
function inspectProof(f){
  const proof=f.evidence.find(e=>e.kind==='verified'&&e.label==='Finalized receipt involving this mint');
  const rows=f.evidence.map((e,i)=>{
    const capture=/^\/api\/captures\/[0-9a-f]{64}$/.test(e.capture||'')?'<a class="source-link" target="_blank" rel="noopener" href="'+esc(e.capture)+'">Inspect original capture</a>':'';
    return '<details class="evidence-item"'+(e===proof?' open':'')+'><summary><span class="evnum">'+String(i+1).padStart(2,'0')+'</span><span><small>'+esc(cls[e.kind]||e.kind)+'</small><strong>'+esc(e.label)+'</strong></span>'+icon('plus',17)+'</summary><div class="evbody"><p>'+esc(e.detail)+'</p><p class="meta">'+sourceDate(e.observedAt)+'</p><div class="proof-links">'+safeLink(e.url,'Open source record','source-link')+alternateExplorer(e.url)+capture+'</div>'+(e.sha256?'<p class="digest">SHA-256 '+esc(e.sha256)+'</p>':'')+'</div></details>';
  }).join('');
  return '<section id="proof" class="viewer-section" tabindex="-1"><div class="column-label"><div class="kicker">'+icon('book',16)+'Frame Proof</div><h2>Check the sources</h2><p>'+(proof?'Helius confirmed a transaction involving this token during the recorded period. The transaction alone cannot explain the price move.':'Open a record to see what it shows, when it was captured and where it came from.')+'</p></div><div>'+rows+'<details class="evidence-item" open><summary><span class="evnum">∴</span><span><small>Limits of the data</small><strong>What these records can tell you</strong></span>'+icon('plus',17)+'</summary><div class="evbody"><ul>'+coverageNotes(f).map(c=>'<li>'+esc(c)+'</li>').join('')+'</ul><p class="meta">Observed '+sourceDate(f.observedAt)+'</p><p class="digest">Frame SHA-256 '+esc(f.digest)+'</p></div></details></div></section>';
}
function analyticalNotes(f){
  const a=f.analysis,comp=a.comparisons||[], fp=a.fingerprint||[];
  return (fp.length?'<section class="viewer-section" id="fingerprint"><div class="column-label"><div class="kicker">'+icon('pulse',16)+'Frame Fingerprint</div><h2>How unusual was it?</h2><p>Select a measure to see how it was calculated.</p></div><div class="stat-list">'+fp.map(m=>'<details class="stat"><summary><span>'+esc(({'Maximum drawdown':'Largest drop from a peak','Price shock':'Biggest single move','Historical percentile':'Share of past moves this size or smaller','Robust deviation':'Deviation from the typical move','Volume multiple':'Volume compared with the median'})[m.label]||m.label)+'</span><strong>'+esc(fmt(m.value,m.unit))+'</strong>'+icon('plus',14)+'</summary><p>'+esc(m.basis)+'</p></details>').join('')+'</div></section>':'')+
  (comp.length?'<section class="viewer-section" id="context"><div class="column-label"><div class="kicker">'+icon('stack',16)+'Frame Context</div><h2>How did it compare?</h2><p>The gap shows how far ahead or behind '+esc(f.asset.symbol)+' finished, in percentage points. Each comparison uses matching dates.</p></div><div class="comparison"><div class="comp-row comp-head"><span>Compared with</span><span>Change</span><span>Gap</span></div>'+comp.map(c=>'<div class="comp-row"><span>'+esc(c.name)+'<small>'+c.pairs+' matched points</small></span><b>'+signed(c.peerReturn)+'</b><b>'+signed(c.excess,'pp')+'</b></div>').join('')+'</div></section>':'');
}
function walletBody(f){
  const tx=f.transactions[0], h=f.holdings||[],nfts=h.filter(x=>!x.fungible),tokens=h.filter(x=>x.fungible),priced=tokens.filter(x=>x.usd!=null&&!x.suspectedSpam);
  const eligible=tokens.filter(t=>!t.suspectedSpam).length;
  const label=f.nativeUsd!=null&&!priced.length?'SOL value only':'Value of priced assets';
  const availability=(h.length>=100?'Only the first 100 assets are shown. ':'')+
    (eligible?priced.length+' of '+eligible+' eligible tokens have prices. ':'')+
    (f.nativeUsd==null&&f.nativeBalance!=null?'SOL has no dollar price. ':'')+
    'NFTs and flagged tokens are excluded.';
  const subtotal=priced.reduce((n,x)=>n+x.usd,0)+(f.nativeUsd||0);
  const legs=f.receipt?.nativeTransfers||[];
  return '<section class="viewer-section" id="wallet" tabindex="-1"><div class="column-label"><div class="kicker">'+icon('scan',16)+'Frame Wallet</div><h2>'+ (legs.length?'Where the SOL went':'Holdings and activity')+'</h2><p>'+esc(f.receipt?'The sale price covers the NFT. The balance change includes every payment and fee in the transaction.':f.kind==='transaction'?'This saved receipt covers a single transaction.':'Holdings reflect the time checked. Only priced assets count toward the dollar total. Activity covers the selected dates and may be incomplete.')+'</p></div><div>'+
  (f.inventoryAt?'<p class="meta">Holdings checked '+esc(sourceDate(f.inventoryAt))+'</p>':'')+
  (legs.length?'<div class="flow"><div class="list-caption">SOL transfers<span>SOL</span></div>'+legs.map(l=>'<div class="flow-leg"><span title="'+esc(l.fromUserAccount)+'">'+esc(shortAddr(l.fromUserAccount))+'</span><i aria-hidden="true"></i><span title="'+esc(l.toUserAccount)+'">'+esc(shortAddr(l.toUserAccount))+'</span><strong>'+fmt(l.amount/1e9,'',6)+'</strong></div>').join('')+'</div>':'')+
  (f.receipt&&tx?.netChange!=null?'<div class="row"><span>Buyer’s net balance change</span><b>'+fmt(tx.netChange,'SOL',8)+'</b></div>':'')+
  (f.nativeBalance!=null?'<div class="row"><span>SOL balance</span><b>'+fmt(f.nativeBalance,'SOL',9)+(f.nativeUsd!=null?'<small>'+fmt(f.nativeUsd,'USD')+'</small>':'')+'</b></div>':'')+
  (priced.length||f.nativeUsd!=null?'<div class="row"><span>'+label+'</span><b>'+fmt(subtotal,'USD')+'</b></div>':f.inventoryKnown?'<p class="hint">No dollar prices were available.</p>':'')+
  (f.inventoryKnown?'<p class="hint">'+esc(availability)+'</p>':'')+
  (tokens.length?'<details class="explain assets" '+(tokens.length<=8?'open':'')+'><summary>Tokens ('+tokens.length+')</summary><div class="list-caption">Holding<span>Amount · value · share</span></div>'+tokens.map(t=>'<div class="row"><span>'+esc(t.symbol||t.name||shortAddr(t.mint))+'<small>'+esc(t.suspectedSpam?'Flagged as spam · excluded':(t.standard||'Token')+' · '+shortAddr(t.mint))+'</small></span><span>'+fmt(t.amount,'',6)+'<small>'+ (t.usd==null?'Unpriced':fmt(t.usd,'USD')+(subtotal&&!t.suspectedSpam?' · '+fmt(100*t.usd/subtotal,'%'):''))+'</small></span></div>').join('')+'</details>':'')+
  (nfts.length?'<details class="explain assets" '+(nfts.length<=6?'open':'')+'><summary>NFT holdings ('+nfts.length+')</summary>'+nfts.map(n=>'<div class="row"><span>'+safeLink('https://explorer.solana.com/address/'+encodeURIComponent(n.mint),n.name||shortAddr(n.mint),'source-link')+'</span><small>'+esc(n.standard)+'</small></div>').join('')+'</details>':'')+
  (!h.length&&f.inventoryKnown?'<p class="meta space">No assets appeared in the saved ownership check.</p>':!h.length&&f.nativeBalance==null?'<p class="notice space">This receipt does not show current balances.</p>':'')+
  (!tx&&f.historyKnown?'<p class="meta space">No finalized activity was returned for this interval.</p>':'')+
  (tx?'<div class="list-caption space">Transactions<span>Newest first</span></div>'+(f.coverage.some(c=>c.includes('Older activity remains'))?'<p class="hint">This page includes '+f.transactions.length+' transactions. Earlier activity is missing.</p>':'')+f.transactions.map(t=>'<details class="evidence-item"><summary><span><small>'+esc(t.time?sourceDate(t.time):'Timestamp unavailable')+'</small><strong>'+esc(t.kind)+'</strong></span>'+icon('plus')+'</summary><div class="evbody"><p>'+esc((t.detail||"").replace(/(\d+) parsed transfer instruction\(s\) in the finalized receipt\./g,(_,n)=>n+(n==='1'?' transfer':' transfers')+' in the finalized receipt.'))+'</p>'+((t.transfers||[]).length?'<ul>'+t.transfers.map(l=>'<li>'+esc(l.direction)+' · '+esc(l.amount??'Unknown amount')+' '+esc(l.unit)+' · '+esc(shortAddr(l.source))+' → '+esc(shortAddr(l.destination))+'</li>').join('')+'</ul>':'')+'<p class="digest">'+esc(t.signature)+'</p>'+safeLink(t.url,'Inspect transaction','source-link')+alternateExplorer(t.url)+verificationLink(t,f)+'</div></details>').join(''):'')+'</div></section>';
}
export function mount(main,f){
  const a=f.analysis,p=f.points,n=p.length,asset=f.asset,isWallet=['wallet','transaction'].includes(f.kind),chapters=chaptersFor(f),w=f.requestedWindow||f.window;
  const animated=f.kind==='wallet'&&!f.receipt?f.transactions.length>=2:n>2;
  const type=labels[f.kind]||f.kind,range=sourceDate(w.start)+' — '+sourceDate(w.end);
  const sameDay=date(w.start)===date(w.end);
  const shortWindow=w.start===w.end?sourceDate(w.start):sameDay?date(w.start)+' · '+preciseClock(w.start)+'–'+preciseClock(w.end)+' UTC':date(w.start,w.start.slice(0,4)!==w.end.slice(0,4))+' — '+date(w.end)+' UTC';
  main.innerHTML='<article class="page wrap frame-page"><header class="frame-heading"><div><p class="kicker"><a href="/archive">Archive</a><span class="slash">/</span>'+esc(type)+' · '+esc(networkName(asset.network))+'</p><h1 class="pagetitle">'+esc(titleOf(f))+'</h1><div class="frame-dateline"><span>'+esc(sourceLabel(f))+'</span><time title="'+esc(range)+'">'+esc(shortWindow)+'</time><span>'+esc(frameSource(f))+'</span></div></div><div class="frame-actions">'+(isWallet?'<a class="minorlink" href="#wallet">'+(f.inventoryKnown?'View holdings':'Transfers')+' ↓</a>':'')+'<a href="#proof" class="btn">'+icon('book',15)+'Inspect evidence</a><button class="ghost" id="share">'+icon('link',15)+(f.hosted?'Copy link':'Copy local link')+'</button></div></header>'+
  (f.unlisted&&f.expiresAt?'<p class="meta">Unlisted · Anyone with this link can view the report until '+date(f.expiresAt)+' at '+clock(f.expiresAt)+' UTC.</p>':'')+
  stageMarkup(f,chapters)+'<div class="share-strip"><div class="meta">'+(isWallet?f.transactions.length+' transaction record'+(f.transactions.length===1?'':'s'):n+' observation'+(n===1?'':'s'))+(isWallet?' · Solana':f.kind==='nft'?' · Asking prices':' · '+esc(f.unit))+'</div><div>'+safeLink(f.chartUrl,'Open source ↗','minorlink')+'<button id="export" class="btn">'+icon('download',15)+'Download '+(animated?'replay':'card')+'</button>'+(f.kind==='wallet'&&f.inventoryKnown&&animated?'<button id="portfolio-export" class="btn">'+icon('download',15)+'Portfolio card</button>':'')+'</div></div><p class="hint" id="export-status" role="status"></p>'+
  '<details class="time-record"><summary>Exact times and asset details</summary><div><p>'+esc(range)+'</p>'+(f.requestedTimeZone?'<p>Requested timezone · '+esc(f.requestedTimeZone)+'</p>':'')+(asset.address?'<button id="address" class="address" aria-label="Copy public address" title="'+esc(asset.address)+'">'+esc(asset.address)+' '+icon('copy',13)+'</button>':'')+'<p>'+esc(f.sourceMode==='Recorded observations'?'Recalculated from the saved observations within your dates.':f.subtitle)+'</p></div></details>'+
  (isWallet?walletBody(f):'')+(f.sales?'<section class="method-block"><h2>Completed sales</h2><p>'+fmt(f.sales.count24h,'count')+' sales over 24 hours. Mean sale price '+esc(fmt(f.sales.average24h,f.unit))+'.</p></section>':'')+analyticalNotes(f)+inspectProof(f)+'<div class="frame-foot"><a class="minorlink" href="/archive">Return to the archive</a>'+xLink+'</div></article>';
  if(f.liquidityEvents?.length)main.querySelector('#proof').insertAdjacentHTML('beforebegin',poolFlows(f.liquidityEvents));
  for(const name of ['fingerprint','context']){const section=main.querySelector('#'+name);if(!section)continue;
    const fold=document.createElement('details'),sum=document.createElement('summary'),label=section.querySelector('.kicker')?.textContent||name;
    fold.className='research-fold';fold.id=name;section.removeAttribute('id');
    sum.innerHTML='<span>'+esc(label)+'</span><b>'+esc(name==='fingerprint'?'How unusual was the move?':'Compare price changes')+'</b>'+icon('plus',16);
    section.replaceWith(fold);fold.append(sum,section);if(location.hash==='#'+name)fold.open=true;
  }
  $('#share').onclick=e=>copyText(location.href.split('#')[0],e.currentTarget);if($('#address'))$('#address').onclick=e=>copyText(asset.address,e.currentTarget);
  if(f.sourceMode==='Recorded case'){
    const dataset=document.createElement('a');dataset.className='source-link space';dataset.href='/api/recorded/'+encodeURIComponent(f.slug);dataset.target='_blank';dataset.rel='noopener';dataset.textContent='View the saved data';
    main.querySelector('#proof .column-label').append(dataset);
  }
  if(f.kind==='market'&&asset.address&&asset.network?.toLowerCase()==='solana'&&!f.parentSlug){
    const target=main.querySelector('#proof .column-label'),panel=document.createElement('div');
    panel.className='space';
    panel.innerHTML=f.mintVerificationAvailable?'<button class="btn" id="mint-proof">Check token and transactions</button><p class="meta" role="status"></p>':'<p class="meta">Live Solana checks are off.</p>';
    if(f.savedMintProof){
      const saved=document.createElement('a');
      saved.href='/frame/'+encodeURIComponent(f.savedMintProof)+'#proof';
      saved.className='source-link';saved.textContent='View saved Solana verification';
      target.append(saved);
    }
    const explorer=document.createElement('a');explorer.href='https://explorer.solana.com/address/'+encodeURIComponent(asset.address);explorer.className='source-link';explorer.target='_blank';explorer.rel='noopener';explorer.textContent='Token on Solana Explorer ↗';target.append(explorer,panel);
    const button=panel.querySelector('button');if(button)button.onclick=async()=>{button.disabled=true;panel.lastElementChild.textContent='Checking the token and transactions for these dates…';try{const proof=await api('/api/frames/'+encodeURIComponent(f.slug)+'/mint-proof',{});if(button.isConnected)location.assign('/frame/'+encodeURIComponent(proof.slug)+'#proof');}catch(error){panel.lastElementChild.textContent=error.message;button.disabled=false;}};
  }
  const download=async(e,format)=>{
    const b=e.currentTarget,output=$('#export-status');
    const progress=message=>{if(output.isConnected)output.textContent=message;};
    b.disabled=true;progress('Preparing your download on this device…');
    try{
      let href,ext,generated=false;
      try{
        const out=await api('/api/frames/'+encodeURIComponent(f.slug)+'/export',format?{format}:{});
        href=out.url;ext=href.endsWith('.mp4')?'mp4':'png';
      }catch(err){
        if(err.status!==501||!f.hosted)throw err;
        const {browserExport}=await import('./browser-export.js');
        const blob=await browserExport(f,format,progress);
        if(!b.isConnected)return;
        ext=({'video/mp4':'mp4','video/webm':'webm','image/png':'png'})[blob.type.split(';')[0]];
        if(!ext)throw new Error('Unable to prepare this download.');
        generated=true;href=URL.createObjectURL(blob);setTimeout(()=>URL.revokeObjectURL(href),600000);
      }
      if(!b.isConnected)return;
      const link=document.createElement('a');link.href=href;link.download=f.slug+(format?'-portfolio':'')+'.'+ext;
      link.textContent='Download '+ext.toUpperCase()+(ext==='png'?' card':' replay');link.className='source-link';
      output.replaceChildren(generated&&animated&&!format&&ext==='png'?'Video recording is unavailable in this browser. ':'',link);
      link.click();
    }catch(err){progress(err.message);}finally{b.disabled=false;}
  };
  $('#export').onclick=e=>download(e);
  if($('#portfolio-export'))$('#portfolio-export').onclick=e=>download(e,'portfolio');
  return wireStage(main,f,chapters);
}
