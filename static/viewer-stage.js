import {esc,fmt,date,clock,preciseClock,signed,icon,shortAddr} from './ui.js';
import {chartGeometry} from './replay-chart.js';
const stamp=t=>date(t)+' · '+(new Date(t).getUTCSeconds()?preciseClock(t).slice(0,8):clock(t))+' UTC';
export function chaptersFor(f){
 const p=f.points;
 // Multiple confirmed transactions can share one block time. Group them without
 // discarding the receipts, and keep the cursor at the corresponding count.
 if(f.kind==='wallet'&&!f.receipt&&p.length>1){
   return p.map((point,index)=>{
     const tx=f.transactions.filter(t=>Date.parse(t.time)===Date.parse(point.t));
     const swaps=tx.filter(t=>/swap/i.test(t.kind)).length;
     const title=tx.length===1?tx[0].kind:tx.length+' transactions'+(swaps?' · '+swaps+' swap'+(swaps===1?'':'s'):'');
     const delta=tx.length===1?tx[0].netChange:null;
     const change=delta!=null?' · SOL change '+(delta>0?'+':'')+fmt(delta,'SOL',9):'';
     return {index,t:point.t,title,caption:preciseClock(point.t)+' UTC'+change+' · '+point.v+' of '+f.transactions.length+' transactions'};
   });
 }
 const chapters=(f.analysis.chapters||[]).map(c=>{
   if(c.title==='The opening record')return {...c,title:'Opening price',caption:'The first '+(f.kind==='nft'?'listing price':'price')+' in this period was '+fmt(p[0].v,f.unit)+'.'};
   if(c.title==='The closing record'){
     const change=f.analysis.metrics[0]?.value;
     const asset=f.kind==='nft'?'The lowest asking price':f.asset.symbol;
     return {...c,title:'End of the replay',caption:asset+' finished at '+fmt(p.at(-1).v,f.unit)+(change!=null&&change!==0?', '+fmt(Math.abs(change),'%')+(change<0?' below':' above')+' its starting value.':'.')};
   }
   return c;
 });
 for(const e of f.events||[]){const idx=p.findIndex(x=>Date.parse(x.t)>=Date.parse(e.t));if(idx>=0)chapters.push({index:idx,t:e.t,title:e.label,reported:true,caption:'Reported event with '+(e.precision||'timestamp')+' precision. The publication is available in Frame Proof.'});}
 return chapters.sort((a,b)=>a.index-b.index);
}
function flows(f){
 const legs=f.receipt?.nativeTransfers||[];
 if(!legs.length)return '';
 const rows=legs.map((l,i)=>{const yy=23+i*29;return '<g><path d="M14 '+yy+'H48C75 '+yy+' 68 '+(yy+5)+' 98 '+(yy+5)+'H133" fill="none" stroke="var(--chart-line)" stroke-width="1.4"/><circle cx="14" cy="'+yy+'" r="3" fill="var(--annotation)"/><circle cx="133" cy="'+(yy+5)+'" r="3" fill="var(--chart-line)"/><text x="145" y="'+(yy+9)+'">'+esc(fmt(l.amount/1e9,'SOL',5))+'</text></g>';}).join('');
 return '<figure class="settle-flow"><figcaption>SOL transfers</figcaption><svg viewBox="0 0 288 '+(legs.length*29+22)+'" role="img" aria-label="'+legs.length+' transfers with amounts in SOL">'+rows+'</svg></figure>';
}
export function stageMarkup(f,chapters){
 const p=f.points,n=p.length,a=f.analysis,wallet=['wallet','transaction'].includes(f.kind),special=wallet&&n<=1,tx=f.transactions[0],comparisons=a.comparisons||[];
 if(!wallet&&n===1){
   const q=p[0],label=f.kind==='nft'?'Collection floor':f.kind==='sector'?'Market capitalization':'Recorded observation';
   return '<section id="replay" tabindex="-1" class="workbench receipt-bench" aria-label="Dated observation"><div class="bench-head"><div class="bench-id"><i class="signal-glyph"></i>Single observation</div><button type="button" id="fullscreen" class="iconbtn" aria-label="Toggle fullscreen">'+icon('expand',17)+'</button></div><div class="receipt-stage"><div><small class="kicker">'+label+'</small><strong id="price" class="receipt-value">'+esc(fmt(q.v,f.unit))+'</strong><p>'+esc(date(q.t)+' · '+preciseClock(q.t)+' UTC')+'</p></div></div></section>';
 }
 const peerTimes=comparisons.slice(1).map(c=>new Set(c.points.map(q=>q.t)));
 const shared=comparisons[0]?.points.filter(q=>peerTimes.every(times=>times.has(q.t))).length||0;
 const modes=[['price',f.kind==='nft'?'Floor':wallet?'Activity':'Price'],...(p.some(q=>Number.isFinite(q.o))?[['candles','Candles']]:[]),...(p.some(q=>Number.isFinite(q.volume??q.volumeBase??q.volume24h))?[['volume','Volume']]:[]),...(shared>=2?[['context','Compare']]:[])];
 const metric=a.metrics?.[0],stats=!wallet&&n>1?'<div class="stage-metric"><small>Period change</small><b>'+signed(metric?.value)+'</b></div>'+(a.drawdown?'<div class="stage-metric drawdown"><small>Largest drop</small><b>'+signed(a.drawdown.change)+'</b></div>':''):'';
 const modesHtml=modes.map(([k,v],i)=>'<button type="button" data-mode="'+k+'" aria-pressed="'+(!i)+'">'+v+'</button>').join('');
 const chart='<div class="stage-value"><div><small id="metric-label"></small><strong id="price"></strong></div><div class="stage-stats">'+stats+'</div></div><div class="chart-tools"><div class="modebar" role="group" aria-label="Chart view">'+modesHtml+'</div><time class="plot-date" id="cursor-date"></time></div><div class="chart-zone"><svg id="chart" tabindex="0" role="img" aria-label="Historical observations in UTC. Use the left and right arrow keys to inspect the series."></svg><div class="probe-tip" id="probe-tip" hidden></div></div><div id="legend" class="meta chart-legend"></div>';
 const receipt='<div class="receipt-stage"><div><small class="kicker">'+esc(tx?.kind||'Account inventory')+'</small><strong class="receipt-value">'+(tx?.amount!=null?esc(fmt(tx.amount,tx.unit||'SOL')):f.nativeBalance!=null?fmt(f.nativeBalance,'SOL'):tx?.succeeded===true?'Confirmed':tx?.succeeded===false?'Failed':'Saved record')+'</strong><p>'+esc(tx?.detail||f.subtitle)+'</p>'+(tx?'<div class="receipt-meta"><span>Slot <b>'+esc(tx.slot??'Unavailable')+'</b></span><span>Network fee <b>'+fmt(tx.fee,'SOL',9)+'</b></span></div>':'')+'</div>'+flows(f)+'</div>';
 const controls=n>1?'<div class="playbar"><button id="play" class="play-btn" aria-label="Play replay">'+icon('play',16)+icon('pause',16)+'<span>Play</span></button><button class="slim-btn" id="restart" aria-label="Restart replay">'+icon('restart',16)+'</button><input id="scrub" aria-label="Replay timeline" type="range" min="0" max="'+(n-1)+'" value="'+(n-1)+'"><span id="counter" class="meta"></span><button id="speed" class="slim-btn" aria-label="Playback speed">1×</button></div>':'';
 const strip=chapters.length&&!special?'<div class="narrative"><div class="scene-caption"><span class="scene-index" id="scene-index"></span><div><b id="scene-title"></b><p id="caption"></p></div></div><details class="chapter-index"><summary>Chapters <span>'+chapters.length+'</span></summary><div class="chapter-list">'+chapters.map((c,i)=>'<button data-ch="'+i+'" class="chapter"><small>'+date(c.t,false)+' · '+(wallet?preciseClock(c.t):clock(c.t))+'</small><b>'+esc(c.title)+'</b></button>').join('')+'</div></details></div>':'';
 return '<section class="workbench '+(special?'receipt-bench':'')+'" id="replay" tabindex="-1" aria-label="Frame replay"><div class="bench-head"><div class="bench-id"><i class="signal-glyph"></i>'+esc(special?(tx?'Transaction details':'Saved balance'):f.kind==='nft'?'Collection replay':'Frame Replay')+'</div><div class="bench-tools"><span>'+(wallet?'Solana':esc(f.asset.symbol)+' / '+esc(f.unit))+'</span><button type="button" id="fullscreen" class="iconbtn" aria-label="Toggle fullscreen">'+icon('expand',17)+'</button></div></div>'+(special?receipt:chart)+controls+strip+'</section>';
}
function volumeCaption(f){
 return f.volumeDefinition||({'rolling-24h-usd':'Trailing 24-hour trading volume in USD','interval-base-units':'Trading volume per candle in '+(f.volumeUnit||'base units')})[f.volumeKind]||(f.kind==='nft'?'Trailing 24-hour turnover in '+f.unit:'Provider-reported volume');
}
export function wireStage(main,f,chapters){
 const nodes=new Map();
 const get=id=>{if(!nodes.has(id))nodes.set(id,main.querySelector('#'+id));return nodes.get(id);};
 const svg=get('chart'),stage=get('replay'),p=f.points,n=p.length,play=get('play'),slider=get('scrub'),tip=get('probe-tip');
 const wallet=['wallet','transaction'].includes(f.kind),baseLabel=f.kind==='nft'?'Collection floor':wallet?'Transactions so far':f.kind==='sector'?'Market capitalization':'Recorded price';
 const target=Date.parse(new URLSearchParams(location.search).get('at'));
 const targetIndex=Number.isFinite(target)?p.findIndex(q=>Date.parse(q.t)===target):-1;
 let idx=targetIndex>=0?targetIndex:Math.max(0,n-1),mode='price',playing=false,speed=1,raf=0,timer=0,chart,geometryKey='',active=-1,ro,resizing=0;
 const valueAt=i=>mode==='context'?chart?.series[0]?.points[i]?.v:mode==='volume'?(p[i].volume??p[i].volumeBase??p[i].volume24h):p[i].v;
 const unit=()=>mode==='context'?'%':mode==='volume'?(f.volumeUnit||f.unit):wallet?'transactions':f.unit;
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 const chapterButtons=[...main.querySelectorAll('[data-ch]')];
 const dates=[];const dateOf=i=>dates[i]??=stamp(p[i].t);
 const playText=play?.querySelector('span');
 function playbackState(on){
  if(playing===on)return;
  playing=on;
  play.classList.toggle('is-playing',on);
  playText.textContent=on?'Pause':'Play';
  play.setAttribute('aria-label',on?'Pause replay':'Play replay');
 }
 function draw(){
  if(svg&&n&&chart){
   chart.update(idx);get('price').textContent=fmt(valueAt(idx),wallet?'count':unit());get('cursor-date').textContent=dateOf(idx);
  }
  if(slider){slider.value=idx;slider.style.setProperty('--progress',(100*idx/(n-1))+'%');slider.setAttribute('aria-valuetext',dateOf(idx)+' · '+fmt(valueAt(idx),unit()));get('counter').textContent=(idx+1)+' / '+n;}
  const chapter=chapters.reduce((index,c,i)=>c.index<=idx?i:index,0);
  if(chapter!==active&&get('caption')){
   chapterButtons[active]?.removeAttribute('aria-current');
   chapterButtons[chapter]?.setAttribute('aria-current','true');
   active=chapter;const c=chapters[active];get('scene-index').textContent=String(chapter+1).padStart(2,'0');get('scene-title').textContent=c.title;get('caption').textContent=c.caption;if(idx>0&&playing&&!motion.matches)get('scene-title').animate([{opacity:.5,transform:'translateY(2px)'},{opacity:1,transform:'translateY(0)'}],{duration:180});}
 }
 function geometry(force=false){
  if(!svg||!n)return;const width=Math.max(180,Math.round(svg.getBoundingClientRect().width)),full=document.fullscreenElement===stage||stage.classList.contains('expanded');
  const height=full?Math.max(160,Math.min(innerHeight*.57,700)):width<490?202:width<850?248:Math.min(356,Math.round(width*.25));
  const key=width+'/'+height+'/'+mode;if(!force&&key===geometryKey)return;geometryKey=key;
  chart=chartGeometry(svg,f,mode,width,height,chapters);
  get('metric-label').textContent=mode==='context'?'Change since first match':mode==='volume'?'Trading volume':baseLabel;
  const legend=get('legend');if(mode==='context')legend.innerHTML=[f.asset.symbol,...f.analysis.comparisons.map(c=>c.name)].map((name,i)=>'<span class="legend-key legend-'+(i%3)+'">'+esc(name)+'</span>').join('')+'<span>Change since first match</span>';
  else legend.textContent=mode==='volume'?volumeCaption(f):f.kind==='nft'?'Lowest asking price · '+f.unit:wallet?'Cumulative count of saved transactions':f.asset.symbol+' · '+f.unit;
  draw();
 }
 function probe(i){if(!tip||!chart)return;if(i==null){tip.hidden=true;chart.inspect(null);return;}
  const left=chart.inspect(i),point=p[i];let text=fmt(valueAt(i),unit());
  if(mode==='context')text=chart.series.map(s=>{const t=Date.parse(point.t),v=s.points.find(x=>x.t===t)?.v;return s.name+' '+signed(v);}).join(' · ');
  tip.innerHTML='<strong>'+esc(text)+'</strong><span>'+esc(date(point.t)+' · '+preciseClock(point.t)+' UTC')+'</span>';tip.hidden=false;
  const width=svg.getBoundingClientRect().width;tip.style.left=Math.max(2,Math.min(width-tip.offsetWidth-2,width*left-tip.offsetWidth/2))+'px';
 }
 function stop(){clearTimeout(timer);cancelAnimationFrame(raf);playbackState(false);}
 function start(){
  if(n<2)return;probe(null);const restart=idx===n-1;if(restart)idx=0;
  const t0=Date.parse(p[0].t),end=Date.parse(p.at(-1).t),from=Date.parse(p[idx].t),began=performance.now(),dur=Math.max(16,Math.min(32,14+chapters.length*2));
  playbackState(true);if(restart)draw();
  const timeRate=(end-t0)/(dur*1000)*speed;
  function tick(now){
   if(!playing||!chart)return;
   const at=Math.min(end,from+(now-began)*timeRate),next=chart?.timeIndex(at)??idx;
   if(idx!==next){idx=next;draw();}
   if(at>=end){stop();return;}
   const times=chart.times,nextChange=idx<n-1?(times[idx]+times[idx+1])/2:end;
   const delay=(nextChange-at)/timeRate;
   if(delay>32)timer=setTimeout(()=>{if(playing)raf=requestAnimationFrame(tick);},delay-12);
   else raf=requestAnimationFrame(tick);
  }
  raf=requestAnimationFrame(tick);
 }
 const seek=i=>{stop();probe(null);idx=Math.max(0,Math.min(n-1,i));draw();};
 if(play){play.onclick=()=>playing?stop():start();get('restart').onclick=()=>{seek(0);start();};slider.oninput=e=>seek(Number(e.target.value));get('speed').title='Change playback speed';get('restart').title='Restart from the first point';get('speed').onclick=e=>{const run=playing;stop();speed=({1:1.5,1.5:2,2:.5,.5:1})[speed];e.currentTarget.textContent=speed+'×';if(run)start();};}
 chapterButtons.forEach(b=>b.onclick=()=>{seek(chapters[Number(b.dataset.ch)].index);const fold=b.closest('details');if(innerWidth<720){fold.open=false;fold.querySelector('summary').focus({preventScroll:true});}stage.scrollIntoView({block:'nearest'});});
 main.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;main.querySelectorAll('[data-mode]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));probe(null);geometry(true);});
 if(svg){ro=new ResizeObserver(()=>{cancelAnimationFrame(resizing);resizing=requestAnimationFrame(()=>geometry());});ro.observe(svg.parentElement);geometry();
  svg.onpointermove=e=>{if(chart&&e.pointerType!=='touch'&&!playing)probe(chart.pointer(e.clientX));};svg.onpointerleave=()=>probe(null);
  svg.onclick=e=>{if(chart){const i=chart.pointer(e.clientX);seek(i);probe(i);}};svg.onkeydown=e=>{const next={ArrowLeft:idx-1,ArrowRight:idx+1,Home:0,End:n-1}[e.key];if(next!==undefined){e.preventDefault();seek(next);probe(idx);}};svg.onblur=()=>probe(null);
 }
 get('fullscreen').title='Toggle fullscreen';
 get('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(stage.requestFullscreen)await stage.requestFullscreen();else stage.classList.toggle('expanded');}catch{stage.classList.toggle('expanded');}geometry(true);};
 function change(){geometry();}function escape(e){if(e.key==='Escape'){stage.classList.remove('expanded');probe(null);geometry();}}
 function hidden(){if(document.hidden&&playing)stop();}
 document.addEventListener('fullscreenchange',change);document.addEventListener('keydown',escape);document.addEventListener('visibilitychange',hidden);
 return ()=>{stop();cancelAnimationFrame(resizing);ro?.disconnect();document.removeEventListener('fullscreenchange',change);document.removeEventListener('keydown',escape);document.removeEventListener('visibilitychange',hidden);};
}
