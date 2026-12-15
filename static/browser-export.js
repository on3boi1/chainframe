// A self-contained export of the open report. No image, price or account requests.
import {date,preciseClock,fmt,signed,shortAddr} from './ui.js';

const ink='#101610',paper='#f1f0e4',soft='#b2bdb0',rule='#364337',lime='#d4ef8b',teal='#8cc7c9';
const sans='"Instrument Sans",Arial,sans-serif',serif='"Instrument Serif",Georgia,serif';
const stamp=t=>t?date(t)+'  ·  '+preciseClock(t)+' UTC':'Time unavailable';
const valid=Number.isFinite;
const clamp=n=>Math.min(1,Math.max(0,n));

function layout(ctx,frame){
  const mark=new Path2D('M132 84H294V160H252V126H150L112 164V274H232L252 254V240H294V272L250 316H70V146Z');
  const signal=new Path2D('M191 184H330V216H159Z');
  const source=typeof frame.source==='string'?frame.source:frame.source?.name||frame.source?.label||'Saved data';
  // Keep full numeric values intact. Only truncate long names and other free text.
  function text(value,x,y,size,width=636,color=paper,style='normal',right=false){
    let str=String(value??'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,180);
    const font=()=>{ctx.font=(style==='bold'?'600 ':'400 ')+size+'px '+(style==='title'?serif:sans);};
    font();
    const length=ctx.measureText(str).width;
    if(length>width){size=Math.max(16,Math.floor(width*size/length));font();}
    if(ctx.measureText(str).width>width){
      while(str.length&&ctx.measureText(str+'…').width>width)str=str.slice(0,-1);
      str+='…';
    }
    ctx.textAlign=right?'right':'left';ctx.fillStyle=color;ctx.fillText(str,x,y);
  }
  function line(x1,y1,x2,y2,color=rule,width=1){
    ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function dot(x,y,r,color){
    ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();
  }
  function base(kind,progress,sources=source){
    ctx.fillStyle=ink;ctx.fillRect(0,0,720,900);
    ctx.save();ctx.translate(32,23);ctx.scale(.14,.14);ctx.fillStyle=paper;ctx.fill(mark);ctx.fillStyle=lime;ctx.fill(signal);ctx.restore();
    text('Chainframe',89,62,31,240,paper,'bold');
    text(kind.toUpperCase(),678,58,17,337,soft,'bold',true);
    line(42,91,678,91);line(42,832,678,832,rule,2);line(42,832,42+636*progress,832,lime,2);
    text('@chainframe8',42,872,19,200,paper,'bold');
    text(sources,678,872,19,415,soft,'normal',true);
  }
  return {ctx,text,line,dot,base,source};
}

function market(page,f){
  const {ctx,text,line,dot,base}=page;
  const points=f.points.filter(p=>valid(p.v)&&valid(Date.parse(p.t))).map(p=>({...p,ms:Date.parse(p.t)})).sort((a,b)=>a.ms-b.ms);
  if(!points.length)throw new Error('This report has no dated values to download.');
  const first=points[0],last=points.at(-1),span=last.ms-first.ms,nft=f.kind==='nft',accent=nft?teal:lime;
  const unit=f.unit||'',measure=nft?'Lowest asking price':f.kind==='sector'?'Market capitalization':f.kind==='pool'?'Closing price':'Recorded price';
  const low=points.reduce((a,b)=>a.v<b.v?a:b),high=points.reduce((a,b)=>a.v>b.v?a:b);
  const x=p=>span?54+612*(p.ms-first.ms)/span:360;
  const y=p=>high.v===low.v?504:603-198*(p.v-low.v)/(high.v-low.v);
  const price=v=>fmt(v,unit,unit==='USD'?2:6);
  const path=new Path2D();
  points.forEach((p,i)=>{
    const prev=points[i-1];
    if(!i||f.analysis?.cadence&&p.ms-prev.ms>1.65*f.analysis.cadence)path.moveTo(x(p),y(p));
    else{if(nft)path.lineTo(x(p),y(prev));path.lineTo(x(p),y(p));}
  });
  return progress=>{
    const t=clamp((progress-.05)/.82),until=first.ms+t*span;
    let index=0;
    while(index+1<points.length&&points[index+1].ms<=until)index++;
    const current=points[index];
    base(nft?'Collection replay':points.length>1?'Market replay':'Market snapshot',progress);
    text(measure.toUpperCase()+(unit?'   /   '+unit:''),42,142,17,636,accent,'bold');
    text(f.asset.name,42,215,62,636,paper,'title');
    text(price(current.v),42,303,74,470,accent,'title');
    if(points.length>1&&first.v>0){
      text('Since start',678,260,18,148,soft,'normal',true);
      text(signed(100*(current.v/first.v-1)),678,301,34,148,paper,'normal',true);
    }
    text(stamp(current.t),42,346,21,636,soft);
    for(let i=0;i<5;i++)line(42,380+i*62,678,380+i*62);
    ctx.save();ctx.beginPath();ctx.rect(40,370,14+612*t+2,270);ctx.clip();
    ctx.lineWidth=3.6;ctx.strokeStyle=accent;ctx.lineJoin='round';ctx.stroke(path);ctx.restore();
    line(x(current),y(current),x(current),628,soft);
    dot(x(current),y(current),11,ink);dot(x(current),y(current),6,accent);
    if(points.length>1){
      const tick=p=>date(first.t)===date(last.t)?preciseClock(p.t)+' UTC':date(p.t);
      text(tick(first),42,663,18,285,soft);text(tick(last),678,663,18,285,soft,'normal',true);
    }
    if(points.length===1){
      text('Single recorded value',42,735,32,636,paper,'bold');
      text('There is no price history for this period.',42,781,22,636,soft);
    }else{
      const end=t===1;
      text(end?'Period low':'Opening value',42,731,19,300,soft);
      text(end?'Period high':'Recorded values',678,731,19,300,soft,'normal',true);
      text(price(end?low.v:first.v),42,779,34,300,paper,'bold');
      text(end?price(high.v):String(index+1)+' / '+points.length,678,779,34,300,paper,'bold',true);
    }
  };
}

function portfolio(page,f){
  const {text,line,base,source}=page;
  const holdings=f.holdings||[],tokens=holdings.filter(h=>h.fungible&&!h.suspectedSpam);
  const priced=tokens.filter(h=>valid(h.usd)).sort((a,b)=>b.usd-a.usd);
  const hasPrice=valid(f.nativeUsd)||priced.length>0;
  const subtotal=priced.reduce((sum,h)=>sum+h.usd,f.nativeUsd??0);
  const rows=[['SOL balance',fmt(f.nativeBalance,'SOL',9)]];
  for(const h of [...priced,...tokens.filter(h=>!valid(h.usd))].slice(0,4)){
    rows.push([h.symbol||h.name||shortAddr(h.mint),valid(h.usd)?fmt(h.usd,'USD'):fmt(h.amount,'tokens',6)]);
  }
  return ()=>{
    base('Wallet snapshot',1,hasPrice&&!source.includes('CoinGecko')?source+'  ·  CoinGecko':source);
    text('VALUE OF PRICED ASSETS',42,148,17,636,lime,'bold');
    text(hasPrice?fmt(subtotal,'USD'):'Prices unavailable',42,244,80,636,paper,'title');
    text('Solana   /   '+shortAddr(f.asset.address),42,305,25,636,paper,'bold');
    text(stamp(f.inventoryAt||f.observedAt),42,345,21,636,soft);
    line(42,383,678,383);
    rows.forEach(([label,amount],i)=>{
      const y=426+i*55;
      text(label,42,y,23,290);text(amount,678,y,23,325,lime,'bold',true);line(42,y+14,678,y+14);
    });
    text(priced.length+' of '+tokens.length+' eligible tokens priced   ·   '+holdings.filter(h=>!h.fungible).length+' NFTs recorded',42,722,21);
    text('The subtotal excludes unpriced assets, NFTs and flagged tokens.',42,765,20,636,soft);
    if(holdings.length>=100)text('Only the first 100 holdings were checked.',42,797,19,636,soft);
    else if(!valid(f.nativeUsd))text('SOL has no recorded dollar price.',42,797,19,636,soft);
  };
}

function activity(page,f,receipts){
  const {text,line,dot,base}=page;
  const sorted=[...receipts].sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
  // Keep the first and last records, plus a swap if one was identified.
  const indices=new Set(Array.from({length:5},(_,i)=>Math.round(i*(sorted.length-1)/4)));
  const swap=sorted.findIndex(tx=>/swap/i.test(tx.kind));
  if(swap>=0)indices.add(swap);
  const scenes=[...indices].sort((a,b)=>a-b).map(i=>sorted[i]);
  return progress=>{
    const step=progress*scenes.length,index=Math.min(Math.floor(step),scenes.length-1),tx=scenes[index];
    const legs=f.receipt?.nativeTransfers||tx?.transfers||[];
    base(f.kind==='transaction'?'Transaction':'Wallet activity',progress);
    text((f.receipt?f.asset.name:shortAddr(f.asset.address))+'   /   SOLANA',42,144,18,636,lime,'bold');
    text(tx?.kind||'Account record',42,214,61,636,paper,'title');
    text(stamp(tx?tx.time:f.observedAt),42,258,21,636,soft);
    const sale=valid(tx?.amount),net=valid(tx?.netChange);
    const label=sale?'Sale price':net?'Wallet balance change':tx?'Transaction fee':'SOL balance';
    const value=sale?fmt(tx.amount,tx.unit||'SOL',9):net?fmt(tx.netChange,'SOL',9):fmt(tx?tx.fee:f.nativeBalance,'SOL',9);
    text(label,42,316,20,625,soft);text(value,42,379,57,636,lime,'title');
    line(42,410,678,410);
    if(legs.length){
      text('Transfers'+(legs.length>5?'   ·   First 5 of '+legs.length:''),42,455,23,636,paper,'bold');
      legs.slice(0,5).forEach((leg,i)=>{
        const y=502+i*43,amount=leg.fromUserAccount?fmt(leg.amount/1e9,'SOL',9):leg.amount!=null?leg.amount+' '+(leg.unit||''):'Amount unavailable';
        text(shortAddr(leg.fromUserAccount||leg.source),42,y,19,128,soft);
        text(shortAddr(leg.toUserAccount||leg.destination),274,y,19,128,soft);
        const head=183+71*clamp((step-index)*2.2-i*.16);
        line(183,y-7,254,y-7);line(183,y-7,head,y-7,lime,2);dot(head,y-7,4,lime);
        text(amount,678,y,20,257,paper,'bold',true);
      });
    }else{
      text(tx?.succeeded===false?'Transaction failed':'No itemized transfers in this record.',42,490,24);
    }
    if(tx?.signature)text('Receipt  '+shortAddr(tx.signature),42,742,19,290,soft);
    if(tx?.slot)text('Slot  '+tx.slot,678,742,19,300,soft,'normal',true);
    if(sale&&net)text('Buyer’s balance change   '+fmt(tx.netChange,'SOL',9),42,792,21);
    else if(tx)text('Scene '+(index+1)+' of '+scenes.length+'   ·   '+sorted.length+' saved receipt'+(sorted.length===1?'':'s'),42,792,21);
  };
}

function record(canvas,draw,duration,onStatus){
  const mimeType=['video/mp4;codecs=avc1.42001f','video/mp4','video/webm;codecs=vp8','video/webm'].find(type=>MediaRecorder.isTypeSupported(type));
  if(!mimeType||document.hidden)return null;
  const stream=canvas.captureStream(24);
  return new Promise(resolve=>{
    const chunks=[];
    let recorder,timer,limit,finished=false,previous=-1,complete=false;
    const finish=blob=>{
      if(finished)return;
      finished=true;clearTimeout(timer);clearTimeout(limit);
      document.removeEventListener('visibilitychange',visibility);
      if(recorder?.state==='recording')recorder.stop();
      stream.getTracks().forEach(track=>track.stop());
      resolve(blob);
    };
    const visibility=()=>{if(document.hidden)finish(null);};
    try{
      recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:4500000});
      recorder.ondataavailable=e=>{if(!finished&&e.data.size)chunks.push(e.data);};
      recorder.onerror=()=>finish(null);
      recorder.onstop=()=>finish(complete&&chunks.length?new Blob(chunks,{type:mimeType.split(';')[0]}):null);
      document.addEventListener('visibilitychange',visibility);
      limit=setTimeout(()=>finish(null),duration+6000);
      recorder.start();
      const start=performance.now();
      function tick(){
        if(finished)return;
        const t=clamp((performance.now()-start)/duration),percent=Math.floor(t*10)*10;
        draw(t);
        if(percent!==previous){onStatus('Creating video on this device · '+percent+'% · Keep this tab open');previous=percent;}
        if(t<1)timer=setTimeout(tick,1000/24);
        else{complete=true;timer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},180);}
      }
      tick();
    }catch{finish(null);}
  });
}

export async function browserExport(f,format,onStatus=()=>{}){
  await document.fonts?.ready;
  const canvas=document.createElement('canvas');
  canvas.width=720;canvas.height=900;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw new Error('Your browser cannot create this image. Try a different browser.');
  const page=layout(ctx,f),wallet=['wallet','transaction'].includes(f.kind),tx=f.transactions||[];
  const animated=format!=='portfolio'&&(f.kind==='wallet'&&!f.receipt?tx.length>=2:f.points.length>2);
  const card=f.kind==='wallet'&&!f.receipt&&f.inventoryKnown&&!animated;
  const draw=card?portfolio(page,f):wallet?activity(page,f,tx):market(page,f);
  if(animated){
    if(globalThis.MediaRecorder?.isTypeSupported&&canvas.captureStream){
      draw(0);
      const duration=wallet?Math.min(15000,Math.max(8000,tx.length*2500)):10000;
      let video;
      try{video=await record(canvas,draw,duration,onStatus);}catch{/* A browser can advertise a codec it cannot encode. */}
      if(video?.size)return video;
    }
    onStatus('Video recording is unavailable. Creating a PNG instead.');
  }
  draw(1);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('The image could not be saved. Try again.')),'image/png'));
}
