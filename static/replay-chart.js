import {esc,fmt,date,clock,preciseClock} from './ui.js';
const colors=['var(--chart-line)','var(--compare-a)','var(--compare-b)'];
const volume=p=>p.volume??p.volumeBase??p.volume24h??null;
const axisFormat=(v,span)=>{
 if(v!==0&&Math.abs(v)<.0001)return v.toExponential(1);
 if(Math.abs(v)>=10000)return new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(v);
 const digits=Math.max(0,Math.min(10,Math.ceil(-Math.log10(Math.max(span,1e-12)))+1));
 return new Intl.NumberFormat('en',{maximumFractionDigits:digits}).format(v);
};
function nearest(ts,target){let a=0,b=ts.length-1;while(a<b){const m=(a+b)>>1;if(ts[m]<target)a=m+1;else b=m;}return a>0&&Math.abs(ts[a-1]-target)<Math.abs(ts[a]-target)?a-1:a;}
function stripe(points,x,y,step,cadence){
 let path='',prev=null;
 for(const p of points){
  if(!Number.isFinite(p.v)){prev=null;continue;}
  const start=!prev||cadence&&p.t-prev.t>cadence*1.65,xx=x(p.t).toFixed(1),yy=y(p.v).toFixed(1);
  path+=start?'M'+xx+' '+yy:(step?'H'+xx+'V'+yy:'L'+xx+' '+yy);prev=p;
 }
 return path;
}
export function chartGeometry(svg,f,mode,width,height,chapters){
 const p=f.points,ts=p.map(v=>Date.parse(v.t)),a=f.analysis,compact=width<580;
 if(!p.length)return null;
 const left=compact?43:62,right=width-(compact?9:24),top=43,bottom=height-29,start=ts[0],end=ts.at(-1),span=end-start||1;
 const x=t=>left+(end===start?.5:(t-start)/span)*(right-left);
 const vol=mode==='volume',comp=mode==='context',candles=mode==='candles',wallet=f.kind==='wallet';
 const peerMaps=comp?a.comparisons.map(c=>new Map(c.points.map(q=>[Date.parse(q.t),q.v]))):[];
 const aligned=t=>peerMaps.every(m=>m.has(t)),common=comp?ts.filter(aligned):[],anchor=common[0],base=comp?p[ts.indexOf(anchor)]?.v:null;
 const plotted=p.map((q,i)=>({t:ts[i],v:vol?volume(q):comp?(base>0&&aligned(ts[i])?(q.v/base-1)*100:null):q.v,h:q.h,l:q.l,o:q.o,c:q.c}));
 const series=[{name:f.asset.symbol,points:plotted}];
 if(comp)a.comparisons.forEach((c,i)=>{const lookup=peerMaps[i],initial=lookup.get(anchor);if(initial>0)series.push({name:c.name,points:common.map(t=>({t,v:(lookup.get(t)/initial-1)*100}))});});
 let lo=Infinity,hi=-Infinity;
 for(const s of series)for(const q of s.points){for(const value of candles?[q.l,q.h,q.v]:[q.v])if(Number.isFinite(value)){lo=Math.min(lo,value);hi=Math.max(hi,value);}}
 if(!Number.isFinite(lo)){lo=0;hi=1;}if(vol)lo=0;if(hi===lo){const pad=Math.abs(hi)*.04||1;hi+=pad;if(!vol)lo-=pad;}
 const delta=hi-lo;hi+=delta*.075;if(!vol)lo-=delta*.075;
 const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
 let grid='',geometry='';
 const ticksY=wallet?Math.min(4,Math.max(2,Math.floor(hi)-Math.ceil(lo)+1)):4;
 for(let i=0;i<ticksY;i++){
   const v=wallet?Math.round(Math.ceil(lo)+(Math.floor(hi)-Math.ceil(lo))*i/(ticksY-1)):lo+(hi-lo)*i/3,h=y(v);grid+='<path class="chart-grid" d="M'+left+' '+h+'H'+right+'"/><text class="chart-axis" x="'+(left-7)+'" y="'+(h+3)+'" text-anchor="end">'+esc(axisFormat(v,(hi-lo)/3))+(comp?'%':'')+'</text>';}
 const ticks=width<320&&span<3600000?2:width<430?3:width<820?4:6;
 for(let j=0;j<ticks;j++){const t=start+span*j/(ticks-1),xx=left+(right-left)*j/(ticks-1);grid+='<path class="chart-grid vgrid" d="M'+xx+' '+top+'V'+bottom+'"/><text class="chart-axis" x="'+xx+'" y="'+(height-7)+'" text-anchor="'+(j===0?'start':j===ticks-1?'end':'middle')+'">'+esc(span<ticks*60000?preciseClock(Math.round(t/1000)*1000):span<36*3600000?clock(t):date(t,false))+'</text>';}
 if(vol||candles){
  const bar=Math.max(.7,Math.min(12,(right-left)/p.length*.68));
  for(const q of plotted){const xx=x(q.t);if(vol&&Number.isFinite(q.v)){const yy=y(q.v);geometry+='<rect x="'+(xx-bar/2).toFixed(1)+'" y="'+yy.toFixed(1)+'" width="'+bar.toFixed(1)+'" height="'+Math.max(.4,bottom-yy).toFixed(1)+'" fill="var(--chart-line)"/>';}
   else if(candles&&[q.o,q.h,q.l,q.c].every(Number.isFinite)){const color=q.c>=q.o?'var(--chart-line)':'var(--rose)';geometry+='<path d="M'+xx.toFixed(1)+' '+y(q.l).toFixed(1)+'V'+y(q.h).toFixed(1)+'" stroke="'+color+'"/><rect x="'+(xx-bar/2).toFixed(1)+'" y="'+Math.min(y(q.o),y(q.c)).toFixed(1)+'" width="'+bar.toFixed(1)+'" height="'+Math.max(1,Math.abs(y(q.o)-y(q.c))).toFixed(1)+'" fill="'+color+'"/>';}}
 }else{
   series.forEach((s,j)=>{geometry+='<path d="'+stripe(s.points,x,y,(wallet||f.kind==='nft')&&!comp,wallet?0:a.cadence)+'" fill="none" stroke="'+colors[j%3]+'" stroke-width="'+(j?1.7:2.3)+'" stroke-linejoin="round" stroke-linecap="round"/>';});
 }
 const peak=f.analysis.drawdown?.peak,peakIndex=peak?ts.indexOf(Date.parse(peak.t)):-1;
 const notable=vol?[]:chapters.filter(c=>c.index>0&&c.index<p.length-1&&Number.isFinite(plotted[c.index]?.v)&&(/drawdown low|sharpest|chapter 11/i.test(c.title)||c.reported));
 const marks=notable.map((c,i)=>{const xx=x(ts[c.index]),yy=y(plotted[c.index].v??lo);return '<g class="chart-mark" data-mark="'+c.index+'"><path d="M'+xx+' '+Math.min(yy,bottom)+'V'+(top-5)+'" stroke="var(--annotation)" stroke-dasharray="2 5" opacity=".52"/><path d="M'+xx+' '+(yy-4)+'l4 4-4 4-4-4z" fill="var(--annotation)"/></g>';}).join('');
 svg.setAttribute('viewBox','0 0 '+width+' '+height);svg.style.height=height+'px';
 svg.innerHTML='<defs><clipPath id="played"><rect id="reveal" x="0" y="0" height="'+height+'" width="'+right+'"/></clipPath><g id="record-trace">'+geometry+'</g></defs>'+grid+'<use href="#record-trace" opacity=".16"/><use href="#record-trace" clip-path="url(#played)"/>'+marks+'<g id="annotation"></g><path id="time-line" stroke="var(--muted)" stroke-dasharray="3 4" opacity=".75"/><circle id="time-dot" r="4.4" fill="var(--chart-line)" stroke="var(--panel)" stroke-width="2"/><path id="probe-line" stroke="var(--ink)" stroke-dasharray="2 5" visibility="hidden"/>';
 const reveal=svg.querySelector('#reveal'),cursor=svg.querySelector('#time-line'),dot=svg.querySelector('#time-dot'),probe=svg.querySelector('#probe-line'),annotation=svg.querySelector('#annotation'),markEls=[...svg.querySelectorAll('[data-mark]')];
 let previousLabel='';
 function update(i){
  const xx=x(ts[i]),v=plotted[i].v;reveal.setAttribute('width',xx+1);cursor.setAttribute('d','M'+xx+' '+top+'V'+bottom);
  dot.setAttribute('visibility',Number.isFinite(v)&&!vol?'visible':'hidden');if(Number.isFinite(v)){dot.setAttribute('cx',xx);dot.setAttribute('cy',y(v));}
  for(const m of markEls)m.setAttribute('visibility',Number(m.dataset.mark)<=i?'visible':'hidden');
  const reached=notable.filter(c=>c.index<=i);
  const m=reached.findLast(c=>c.index===i)||reached.find(c=>c.reported)||reached.find(c=>/drawdown low/i.test(c.title))||reached.at(-1);
  const peakReady=peakIndex>0&&peakIndex<=i&&!compact&&mode==='price';
  const key=(m?.index??'-')+'/'+peakReady;
  if(key!==previousLabel){
   previousLabel=key;let labels='';
   function callout(j,title,sub,side){
    const point=plotted[j];if(!point||!Number.isFinite(point.v))return '';
    const mx=x(ts[j]),my=y(point.v),w=Math.min(right-left,Math.max(title.length*6.4,sub.length*6.05)+20),h=37;
    let cx=side?mx+12:mx-w-11;cx=Math.max(left+2,Math.min(right-w-2,cx));
    const cy=Math.max(2,Math.min(bottom-h-16,my-h-(compact?19:32)));
    const targetX=Math.max(cx+8,Math.min(mx,cx+w-8));
    return '<g class="callout"><path d="M'+mx+' '+my+'L'+targetX+' '+(cy+h)+'" fill="none" stroke="var(--annotation)"/><rect x="'+cx+'" y="'+cy+'" width="'+w+'" height="'+h+'" rx="2"/><text class="callout-title" x="'+(cx+9)+'" y="'+(cy+14)+'">'+esc(title)+'</text><text class="callout-sub" x="'+(cx+9)+'" y="'+(cy+28)+'">'+esc(sub)+'</text></g>';
   }
   if(peakReady&&(!m||Math.abs(x(ts[peakIndex])-x(ts[m.index]))>190))labels+=callout(peakIndex,'Preceding peak',fmt(p[peakIndex].v,f.unit),true);
   if(m){const title=m.reported?m.title:/drawdown low/i.test(m.title)?'Lowest after peak':m.title.replace(/^The /,'');
    const sub=m.reported?date(m.t,false):mode==='price'||mode==='candles'?fmt(p[m.index].v,f.unit)+' · '+date(m.t,false):date(m.t,false)+' · '+clock(m.t);
    labels+=callout(m.index,title,sub,false);
   }
   annotation.innerHTML=labels;
  }
 }
 function pointer(clientX){const r=svg.getBoundingClientRect(),px=(clientX-r.left)*width/r.width;return nearest(ts,start+(px-left)/(right-left)*span);}
 function inspect(i){if(i==null){probe.setAttribute('visibility','hidden');return;}const px=x(ts[i]);probe.setAttribute('d','M'+px+' '+top+'V'+bottom);probe.setAttribute('visibility','visible');return px/width;}
 return {update,pointer,inspect,timeIndex:t=>nearest(ts,t),times:ts,series,unit:comp?'%':vol?(f.volumeUnit||f.unit):f.unit};
}
