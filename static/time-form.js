import {$,esc,icon,labels} from './ui.js';
import {entry} from './templates.js';
export const localZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
const choices=[['auto','Automatic'],['1h','Last hour'],['24h','24 hours'],['7d','7 days'],['30d','30 days'],['90d','90 days'],['custom','Custom range']];
const examples=[
  ['Nosana','2026-12-03T10:00','2026-12-03T16:00','3 Dec 2026'],
  ['Mad Lads','2026-11-10T00:00','2026-11-16T00:00','10–16 Nov 2026'],
  ['Solana','2022-11-07T00:00','2022-11-12T00:00','7–12 Nov 2022']
];
function localTime(date,zone){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const p=Object.fromEntries(parts.map(({type,value})=>[type,value]));
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}
export function studioForm(main,params,submit,live=false){
 const zone=params.get('tz')||localZone(),current=params.get('preset')||'auto';
 const presets=choices.filter(([key])=>live||['auto','custom',current].includes(key));
 const networks=['solana','ethereum','base','arbitrum','polygon','bsc','avalanche'];
 main.innerHTML='<div class="page wrap studio-room"><div class="page-intro"><p class="kicker"><i class="signal-glyph"></i>Investigate</p><h1 class="pagetitle">What happened?</h1><p class="lede">'+(live?'Choose a token, collection or public wallet. Check the dates before requesting new data.':'Explore saved prices and public transactions. Live lookups are off. Choose an example to fill in the dates.')+'</p></div>'+
 '<section class="range-desk" aria-label="Investigation settings">'+
 '<label class="field-title" for="query">Token, public address or question</label>'+entry(true)+
 '<div class="examples">'+examples.map(([q,,,dates],i)=>'<button class="example" type="button" data-example="'+i+'">'+q+' <small>'+dates+'</small></button>').join('')+'</div>'+
 '<p id="example-info" class="hint" role="status">Use public information only. Your browser can save searches in its history.</p>'+
 '<fieldset class="range-set"><legend>Dates</legend><div class="preset-list">'+presets.map(([key,title])=>'<label><input type="radio" name="preset" value="'+key+'" '+(key===current?'checked':'')+'><span>'+title+'</span></label>').join('')+'</div>'+
 '<p class="hint" id="range-hint"></p><div class="custom-range" id="custom-dates" hidden><label>Start date and time<input type="datetime-local" step="1" form="entry" id="range-start"></label><label>End date and time<input type="datetime-local" step="1" form="entry" id="range-end"></label></div>'+
 '<div class="zone-row"><label>Time zone<input form="entry" required id="range-zone" list="timezones" autocomplete="off" maxlength="70"></label><datalist id="timezones"></datalist><label class="check-fresh" '+(live?'':'hidden')+'><input id="fresh" type="checkbox" '+(live?'':'disabled')+'> Look up fresh data</label></div></fieldset>'+
 '<details class="explain options" '+(params.get('kind')||params.get('network')?'open':'')+'><summary>Type and network <small>Optional</small></summary><div class="config-line"><label>Investigation type<select id="query-kind"><option value="">Detect automatically</option>'+Object.entries(labels).map(([k,v])=>'<option value="'+k+'">'+esc(v)+'</option>').join('')+'</select></label><label>Network<select id="query-net"><option value="">Detect automatically</option>'+networks.map(n=>'<option value="'+n+'">'+n[0].toUpperCase()+n.slice(1)+'</option>').join('')+'</select></label></div></details>'+
 '<div class="preview-actions"><button class="btn primary" type="submit" form="entry">Preview window '+icon('chevron',15)+'</button><a class="minorlink" href="/archive">Browse saved cases ↗</a></div></section></div>';
 const query=$('#query'),kind=$('#query-kind'),network=$('#query-net'),fresh=$('#fresh'),tz=$('#range-zone'),start=$('#range-start'),end=$('#range-end');
 query.value=params.get('q')||'';kind.value=params.get('kind')||'';network.value=params.get('network')||'';fresh.checked=live&&params.get('fresh')==='1';tz.value=zone;
 const zones=[...new Set(['UTC',localZone(),...(Intl.supportedValuesOf?.('timeZone')||['Africa/Lagos','Europe/London','America/New_York','Asia/Tokyo'])])];
 $('#timezones').innerHTML=zones.map(z=>'<option value="'+esc(z)+'"></option>').join('');
 const now=new Date();
 const walls=(a,b)=>{try{start.value=localTime(a,tz.value);end.value=localTime(b,tz.value);}catch{start.value='';end.value='';}};
 const currentPreset=()=>main.querySelector('input[name=preset]:checked')?.value||'auto';
 const setRange=([,a,b])=>walls(new Date(a+'Z'),new Date(b+'Z'));
 if(live)walls(new Date(now-86400000),now);else setRange(examples.find(([q])=>q.toLowerCase()===query.value.toLowerCase())||examples[0]);
 if(params.has('start'))start.value=params.get('start');if(params.has('end'))end.value=params.get('end');
 let manuallyEdited=Boolean(params.has('start')||params.has('end'));
 for(const field of [start,end])field.addEventListener('input',()=>{manuallyEdited=true;});
 const suggested=()=>{
   if(live||manuallyEdited)return;
   const example=examples.find(([q])=>query.value.trim().toLowerCase()===q.toLowerCase());
   if(example)setRange(example);
 };
 query.addEventListener('input',suggested);
 tz.addEventListener('change',suggested);
 const sync=()=>{
   const custom=currentPreset()==='custom';
   $('#custom-dates').hidden=!custom;
   for(const field of [start,end]){field.required=custom;field.disabled=!custom;}
   $('#range-hint').textContent=custom?'These dates take priority over any dates in your question.':currentPreset()==='auto'?'Use dates in your question or open a matching saved case.':'Count back from the current time.';
 };
 main.querySelectorAll('[name=preset]').forEach(b=>b.onchange=sync);sync();
 for(const b of main.querySelectorAll('[data-example]'))b.onclick=()=>{
   const ex=examples[Number(b.dataset.example)];
   query.value=ex[0];kind.value='';network.value='';tz.value='UTC';fresh.checked=false;
   main.querySelector('[name=preset][value=custom]').checked=true;manuallyEdited=false;setRange(ex);sync();
   $('#example-info').textContent='Filled in '+ex[0]+' and its sample dates in UTC. You can change either date.';
 };
 $('#entry').onsubmit=e=>{
   e.preventDefault();
   const p=new URLSearchParams({q:query.value.trim(),tz:tz.value.trim(),preset:currentPreset()});
   if(kind.value)p.set('kind',kind.value);if(network.value)p.set('network',network.value);if(live&&fresh.checked)p.set('fresh','1');
   if(p.get('preset')==='custom'){p.set('start',start.value);p.set('end',end.value);}
   submit(p);
 };
}
export function requestBody(params){
 const body={query:params.get('q')||'',kind:params.get('kind')||'auto',network:params.get('network')||'',timeZone:params.get('tz')||localZone(),preset:params.get('preset')||'auto',fresh:params.get('fresh')==='1'};
 if(params.has('days'))body.days=Number(params.get('days'));if(body.preset==='custom')body.window={start:params.get('start'),end:params.get('end')};return body;
}
const moment=(iso,timeZone)=>new Intl.DateTimeFormat('en-GB',{timeZone,dateStyle:'medium',timeStyle:'medium'}).format(new Date(iso));
export function previewWindow(main,p,body,params){
 const edit=new URLSearchParams(params);edit.set('edit','1');
 const blocked=p.available===false,recorded=p.source==='Recorded observations',title=blocked?'No saved match':recorded?'Check your dates':'Review your request';
 const source=blocked?'Lookup unavailable':recorded?'Saved prices':'New provider request';
 const range=['start','end'].map((key,i)=>'<div><small>'+ (i?'Through':'From') +' · '+esc(p.timeZone)+'</small><strong>'+esc(moment(p.window[key],p.timeZone))+'</strong><code>'+esc(p.window[key])+'</code></div>').join('');
 main.innerHTML='<div class="page wrap studio-room"><div class="page-intro"><p class="kicker">'+icon('scan',15)+'Investigation preview</p><h1 class="pagetitle">'+title+'</h1><p class="lede">'+esc(body.query)+'</p></div>'+
 '<section class="preview-sheet"><div class="preview-id"><b>'+esc(p.asset)+'</b><span>'+source+' · '+esc(labels[p.kind]||p.kind)+'</span></div><div class="preview-range">'+range+'</div>'+
 (p.note?'<p class="hint">'+esc(p.note)+'</p>':'')+
 (blocked?'<div class="notice space" role="status">'+esc(p.unavailableReason)+'<div><a class="minorlink" href="/archive">Browse saved cases ↗</a></div></div>':'')+
 '<div class="preview-actions"><button class="btn primary" id="confirm-window" '+(blocked?'disabled':'')+'>'+(blocked?'Lookup unavailable':recorded?'Build replay':'Run investigation')+'</button><a class="btn" href="/investigate?'+esc(edit.toString())+'">Edit search or dates</a></div></section></div>';
}