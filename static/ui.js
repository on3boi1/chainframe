export const $=(selector,root=document)=>root.querySelector(selector);
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const url=s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password?esc(u.href):null;}catch{return null;}};
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sept','Oct','Nov','Dec'];
const numberFormats=new Map();
export function date(s,year=true){
  const d=new Date(s);if(!Number.isFinite(d.getTime()))return 'Unavailable';
  return String(d.getUTCDate()).padStart(2,'0')+' '+months[d.getUTCMonth()]+(year?' '+d.getUTCFullYear():'');
}
export function clock(s){
  const d=new Date(s);return Number.isFinite(d.getTime())?d.toISOString().slice(11,16):'Unavailable';
}
export function preciseClock(s){
  const d=new Date(s);if(!Number.isFinite(d.getTime()))return 'Unavailable';
  const end=d.getUTCMilliseconds()?23:d.getUTCSeconds()?19:16;
  return d.toISOString().slice(11,end);
}
export const shortAddr=s=>s?s.slice(0,5)+'…'+s.slice(-5):'';
export function fmt(v,u='',digits=2){
  if(v==null||!Number.isFinite(Number(v)))return 'Unavailable';
  if(Math.abs(v)>0&&Math.abs(v)<1e-6&&!['count','%','pp','×','events'].includes(u))return (u==='USD'?'$':'')+Number(v).toExponential(2)+(u&&u!=='USD'?' '+u:'');
  const x=Number(v),abs=Math.abs(x);const places=u==='count'?0:u==='USD'&&abs>0&&abs<1?Math.min(8,Math.max(4,Math.ceil(-Math.log10(abs))+3)):digits;
  if(!numberFormats.has(places))numberFormats.set(places,new Intl.NumberFormat('en-US',{maximumFractionDigits:places}));
  const n=numberFormats.get(places).format(x);
  return u==='USD'?'$'+n:u==='%'?n+'%':u==='×'?n+'×':['','count'].includes(u)?n:n+' '+u;
}
export const signed=(n,s='%')=>n==null?'Unavailable':(n>0?'+':'')+fmt(n,s);
export const labels={market:'Market replay',nft:'NFT collection',wallet:'Wallet investigation',transaction:'Transaction',pool:'Liquidity pool',sector:'Market sector'};
const paths={
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
 play:'<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
 pause:'<path d="M8 5v14m8-14v14" stroke-width="3.4"/>',restart:'<path d="M3 10a9 9 0 1 1 1.5 7M3 4v6h6"/>',
 expand:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',link:'<path d="m10 13 4-4m-5 8-1.7 1.7a4 4 0 0 1-5.6-5.6L7 8.8m10-2 1-1a4 4 0 0 0-5.6-5.6L8.9 3.6" transform="translate(2 2)"/>',
 copy:'<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 5H4v11"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>',
 plus:'<path d="M12 4v16M4 12h16"/>', chevron:'<path d="m9 5 7 7-7 7"/>', book:'<path d="M4 4h6l2 2 2-2h6v15h-6l-2 2-2-2H4zM12 6v14"/>',
 pulse:'<path d="M2 13h5l3-8 4 14 3-6h5"/>',filter:'<path d="M3 7h18M3 17h18"/><circle cx="8" cy="7" r="2" fill="currentColor"/><circle cx="16" cy="17" r="2" fill="currentColor"/>',
 scan:'<path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m4-3h10"/>', close:'<path d="m5 5 14 14M19 5 5 19"/>', stack:'<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 1v4m0 14v4M1 12h4m14 0h4M4 4l3 3m10 10 3 3M20 4l-3 3M7 17l-3 3"/>',moon:'<path d="M19 16A8.5 8.5 0 0 1 8 5a8.5 8.5 0 1 0 11 11Z"/>'
};
export const icon=(name,size=18)=>'<svg class="icon" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||'')+'</svg>';
export async function api(path,data,signal){
  const controller=new AbortController(),stop=()=>controller.abort();
  const timer=setTimeout(stop,path.endsWith('/export')?165000:30000);
  if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});
  try{
    const r=await fetch(path,{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),signal:controller.signal});
    const out=await r.json();
    if(!r.ok)throw Object.assign(new Error(out.message||'The studio could not complete this request. Please try again.'),{choices:out.choices||[],status:r.status});
    return out;
  }catch(error){
    if(error.status||signal?.aborted)throw error;
    throw new Error(controller.signal.aborted?'The studio took too long to respond. Try again or open a saved case.':'Unable to reach the local studio. Check that it is running and try again.');
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
}
export function makeTrace(values,w=320,h=84,pad=6){
  if(!values||values.length<2)return '';
  const min=Math.min(...values),max=Math.max(...values);return values.map((v,i)=>[(pad+i*(w-pad*2)/(values.length-1)).toFixed(2),(h-pad-(v-min)/(max-min||1)*(h-2*pad)).toFixed(2)].join(',')).join(' ');
}
export const safeLink=(href,label,klass='')=>url(href)?'<a class="'+klass+'" href="'+url(href)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+'</a>':'';
export async function copyText(text,button){
  const label=button.innerHTML;
  button.disabled=true;
  try{
    await navigator.clipboard.writeText(text);
    button.textContent='Copied';
    setTimeout(()=>{if(button.isConnected){button.innerHTML=label;button.disabled=false;}},1400);
  }catch{
    button.disabled=false;
    const area=document.createElement('input');
    area.value=text;area.readOnly=true;area.setAttribute('aria-label','Select and copy this text');
    button.after(area);area.select();area.onblur=()=>area.remove();
  }
}

export function networkName(name=''){
  return ({solana:'Solana',base:'Base',ethereum:'Ethereum',bsc:'BNB Smart Chain',arbitrum:'Arbitrum',polygon:'Polygon',avalanche:'Avalanche'})[name.toLowerCase()]||name;
}
