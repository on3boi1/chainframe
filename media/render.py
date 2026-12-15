"""Render a dated investigation as a local, silent optical edition."""
import argparse
from bisect import bisect_right
from datetime import datetime, timezone
from functools import lru_cache
import json
import math
import os
from pathlib import Path
import shutil
import subprocess

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SIZE, FPS = (720, 900), 24
INK, PAPER, SOFT, RULE = "#101610", "#f1f0e4", "#b2bdb0", "#344034"
LIME, TEAL, COPPER = "#d4ef8b", "#8cc7c9", "#d8ad8c"


@lru_cache(maxsize=80)
def font(size, family="sans"):
    name={"sans":"InstrumentSans-Regular.ttf","bold":"InstrumentSans-SemiBold.ttf","serif":"InstrumentSerif-Regular.ttf"}[family]
    return ImageFont.truetype(str(ROOT/"media"/"fonts"/name),size)


def instant(s):
    return datetime.fromisoformat(str(s).replace("Z","+00:00")).replace(tzinfo=timezone.utc) if len(str(s))==10 else datetime.fromisoformat(str(s).replace("Z","+00:00")).astimezone(timezone.utc)


def date(s, timed=False):
    return instant(s).strftime("%d %b %Y" + ("  ·  %H:%M UTC" if timed else ""))


def value(v, unit="", digits=None):
    if v is None or not isinstance(v,(int,float)) or not math.isfinite(v):return "Unavailable"
    if unit=="USD" and 0<abs(v)<1e-6:return "$"+format(v,".2e")
    digits=digits if digits is not None else max(2,min(9,3-int(math.floor(math.log10(abs(v)))))) if 0<abs(v)<1 else 2
    n=f"{abs(v):,.{digits}f}"
    if "." in n:n=n.rstrip("0").rstrip(".")
    return ("−" if v<0 else "")+("$" if unit=="USD" else "")+n+("%" if unit=="%" else (" "+unit) if unit and unit!="USD" else "")


def text(d,x,y,s,size=22,color=PAPER,family="sans",anchor="lt"):
    d.text((x,y),str(s),font=font(size,family),fill=color,anchor=anchor)


def block(d,x,y,s,width,size=29,color=PAPER,family="sans",max_lines=3):
    lines=[]
    for word in str(s).split():
        if lines and d.textlength(lines[-1]+" "+word,font=font(size,family))<=width:lines[-1]+=" "+word
        else:lines.append(word)
    if len(lines)>max_lines:
        lines=lines[:max_lines];lines[-1]=lines[-1].rstrip(".,")+"…"
    for line in lines:
        text(d,x,y,line,size,color,family);y+=round(size*1.13)
    return y


def mark(d,x,y,size):
    def points(coords):return [(x+(a-70)*size/260,y+(b-84)*size/260) for a,b in coords]
    d.polygon(points([(132,84),(294,84),(294,160),(252,160),(252,126),(150,126),(112,164),(112,274),(232,274),(252,254),(252,240),(294,240),(294,272),(250,316),(70,316),(70,146)]),fill=PAPER)
    d.polygon(points([(191,184),(330,184),(330,216),(159,216)]),fill=LIME)


def clamp(v):return max(0,min(1,v))


def smooth(v):
    v=clamp(v);return v*v*(3-2*v)


@lru_cache(maxsize=2)
def paper():
    image=Image.new("RGB",SIZE,INK);d=ImageDraw.Draw(image)
    for y in range(900):
        k=(1-y/900)*4
        d.line((0,y,720,y),fill=(round(14+k),round(20+k),round(16+k)))
    return image


@lru_cache(maxsize=1)
def instrument():
    with Image.open(ROOT/"static/assets/archive-reader-night-medium.webp") as im:
        photo=ImageOps.fit(im.convert("RGB"),(720,469),centering=(.84,.53))
    return Image.blend(Image.new("RGB",photo.size,INK),photo,.78)


def chrome(im,frame,scene,progress):
    d=ImageDraw.Draw(im);mark(d,42,34,36);text(d,88,36,"Chainframe",31,PAPER,"bold")
    text(d,678,43,scene.upper(),16,SOFT,"bold","rt");d.line((42,91,678,91),fill=RULE)
    d.line((42,832,678,832),fill=RULE,width=2);d.line((42,832,42+636*clamp(progress),832),fill=LIME,width=2)
    text(d,42,850,"@chainframe8",18,PAPER,"bold")
    source=frame.get("source","Source records");source=source if isinstance(source,str) else source.get("name","Source records")
    text(d,678,852,source[:42],17,SOFT,"sans","rt")
    return d


def opening(f,elapsed,duration):
    im=paper().copy();im.paste(instrument(),(0,102))
    d=chrome(im,f,"Frame edition",elapsed/duration)
    text(d,42,593,(f["asset"]["symbol"]+"   /   "+str(f["asset"].get("network",""))).upper(),18,LIME,"bold")
    y=block(d,40,633-round(8*smooth(elapsed/1.3)),f["title"],642,61,PAPER,"serif",2)
    text(d,43,max(789,y+7),date(f["window"]["start"])+"  —  "+date(f["window"]["end"])+" UTC",18,SOFT)
    return im


def rows(frame):
    return sorted((p for p in frame.get("points",[]) if isinstance(p.get("v"),(int,float)) and math.isfinite(p["v"])),key=lambda p:instant(p["t"]))


def plot(d,series,window,until,unit="",step=False,cadence=None,depth=False,markers=()):
    left,right,top,bottom=84,674,347,608
    t0,t1=window
    vals=[p["v"] for _,ps,_ in series for p in ps]
    if not vals:return
    lo,hi=min(vals),max(vals);pad=(hi-lo)*.09 or abs(hi)*.045 or 1;lo-=pad;hi+=pad
    def x(t):return round(left+(t-t0)/(t1-t0 or 1)*(right-left))
    def y(v):return round(bottom-(v-lo)/(hi-lo)*(bottom-top))
    for i in range(4):
        v=lo+(hi-lo)*i/3;yy=y(v);d.line((left,yy,right,yy),fill=RULE)
        text(d,left-9,yy,value(v,"%" if unit=="%" else "",digits=3 if hi<1 else 1),14,SOFT,"sans","rm")
    for i in range(5):
        xx=left+(right-left)*i/4;d.line((xx,bottom,xx,bottom+5),fill=SOFT)
    for name,ps,color in series:
        segments=[];segment=[];previous=None
        for p in ps:
            if p["sec"]>until:break
            if previous and cadence and p["sec"]-previous>cadence*1.65:
                segments.append(segment);segment=[]
            pt=(x(p["sec"]),y(p["v"]))
            if step and segment:segment.append((pt[0],segment[-1][1]))
            segment.append(pt);previous=p["sec"]
        if segment:segments.append(segment)
        for seg in segments:
            if len(seg)<2:continue
            if depth:
                # Extrude the single observed line into a ribbon. Only its bright top edge is the price.
                dx,dy=8,17
                for k in range(6,0,-1):
                    t=k/6
                    tone=tuple(round(a+(b-a)*(1-t)) for a,b in zip((34,56,49),(124,147,91)))
                    d.line([(xx+round(dx*t),yy+round(dy*t)) for xx,yy in seg],fill=tone,width=3)
                for xx,yy in seg[::3]:
                    d.line((xx+1,yy+2,xx+dx,yy+dy),fill="#516c55",width=1)
            d.line(seg,fill=color,width=3,joint="curve")
        if segments:
            xx,yy=segments[-1][-1];d.ellipse((xx-5,yy-5,xx+5,yy+5),fill=color,outline=INK,width=1)
    reached=[m for m in markers if t0<=m[0]<=until]
    if reached:
        sec,level,label=reached[-1];xx,yy=x(sec),y(level)
        d.line((xx,yy,xx,max(top-14,yy-47)),fill="#a1b999",width=1)
        d.polygon([(xx,yy-5),(xx+5,yy),(xx,yy+5),(xx-5,yy)],fill=PAPER)
        tw=math.ceil(d.textlength(label,font=font(15,"bold")))+16
        bx=max(left,min(right-tw,xx-tw//2));by=max(top-28,yy-68)
        d.rectangle((bx,by,bx+tw,by+24),fill=INK,outline=RULE);text(d,bx+8,by+5,label,15,LIME,"bold")
    for xx,sec,anchor in [(left,t0,"lt"),(right,t1,"rt")]:
        fmt="%H:%M" if t1-t0<36*3600 else "%d %b"
        text(d,xx,bottom+12,datetime.fromtimestamp(sec,timezone.utc).strftime(fmt),16,SOFT,"sans",anchor)


def prepared(f):
    p=[dict(q,sec=instant(q["t"]).timestamp()) for q in rows(f)]
    comps=[]
    peers=f["analysis"].get("comparisons",[])[:2]
    lookup=[{instant(q["t"]).timestamp():q["v"] for q in c["points"]} for c in peers]
    common=[q["sec"] for q in p if all(q["sec"] in group for group in lookup)]
    if len(common)>=2:
        for c,group in zip(peers,lookup):
            initial=group[common[0]]
            if initial>0:comps.append((c["name"],[{"sec":t,"v":100*(group[t]/initial-1)} for t in common],(TEAL,COPPER)[len(comps)]))
    return p,comps


def liquidity_scene(f,progress,film_position):
    events=f["liquidityEvents"]
    im=paper().copy()
    d=chrome(im,f,"Pool liquidity",film_position)
    text(d,42,126,"PRICED LIQUIDITY RECORDS",17,LIME,"bold")
    # Keep each featured amount on screen long enough to read. The viewer lists the complete sample.
    featured=[]
    for kind in ("add","remove"):
        candidates=[i for i,event in enumerate(events) if event["kind"]==kind]
        if candidates:featured.append(max(candidates,key=lambda i:events[i]["usd"]))
    featured.sort()
    index=featured[min(len(featured)-1,int(clamp(progress)*len(featured)))]
    event=events[index]
    added=event["kind"]=="add"
    text(d,40,178,value(event["usd"],"USD"),74,PAPER,"serif")
    text(d,43,272,"Largest recorded addition" if added else "Largest recorded removal",26,LIME if added else COPPER,"bold")
    text(d,43,321,date(event["t"],True),21,SOFT)
    d.line((360,385,360,605),fill=RULE,width=1)
    maximum=max(e["usd"] for e in events)
    for row,point in enumerate(events[max(0,index-3):index+1]):
        y=415+row*52
        extent=286*point["usd"]/maximum
        color=LIME if point["kind"]=="add" else COPPER
        end=360+(extent if point["kind"]=="add" else -extent)
        d.line((360,y,end,y),fill=color,width=4)
        d.ellipse((end-3,y-3,end+3,y+3),fill=color)
    text(d,42,639,"Removed",19,COPPER);text(d,678,639,"Added",19,LIME,"sans","rt")
    text(d,42,718,f"Record {index+1} of {len(events)}",24,PAPER,"bold")
    block(d,42,757,"USD value of both tokens at the event.",636,21,SOFT, max_lines=2)
    return im


def market_scene(f,p,times,comp,elapsed,duration):
    e=elapsed/duration
    if e<.11:return opening(f,elapsed,duration)
    im=paper().copy();analysis=f["analysis"];unit=f.get("unit","USD");symbol=f["asset"]["symbol"]
    until=(times[0]+clamp((e-.11)/.59)*(times[-1]-times[0]))
    idx=max(0,bisect_right(times,until)-1);q=p[idx]
    if e>=.90:
        d=chrome(im,f,"Frame Proof",e);text(d,42,145,"THE EVIDENCE",18,LIME,"bold")
        y=block(d,40,195,f["title"],640,60,PAPER,"serif",2);y=max(360,y+25)
        if len(p)>1:
            outcome=analysis.get("metrics",[{}])[0]
            text(d,42,y,value(outcome.get("value"),outcome.get("unit","")),70,LIME,"serif");text(d,42,y+85,outcome.get("name","Window result"),20,SOFT)
        d.line((42,568,678,568),fill=RULE);text(d,42,591,str(len(p))+" observations",28,PAPER,"bold")
        text(d,42,635,str(len(f.get("evidence",[])))+" source records",24,SOFT)
        text(d,42,698,"FRAME DIGEST  /  SHA-256",16,LIME,"bold");text(d,42,735,str(f.get("digest",""))[:28]+"…",24,PAPER)
        return im
    if e>=.70 and f.get("liquidityEvents"):
        return liquidity_scene(f,(e-.70)/.19,e)
    compare=e>=.70 and bool(comp)
    phase="Benchmark comparison" if compare else "Collection floor" if f["kind"]=="nft" else "Historical record" if f.get("events") else "Pool candles" if f["kind"]=="pool" else "Market replay"
    d=chrome(im,f,phase,e);text(d,42,124,symbol.upper()+"   /   "+("RELATIVE RETURN" if compare else unit.upper()),17,LIME,"bold")
    if compare:
        grid=comp[0][1];aligned={q["sec"] for q in grid}
        matched=[q for q in p if q["sec"] in aligned];peer_times=[q["sec"] for q in matched]
        progress=smooth((e-.70)/.145);until=peer_times[0]+(peer_times[-1]-peer_times[0])*progress
        idx=max(0,bisect_right(peer_times,until)-1);base=matched[0]["v"] or 1
        fractional=[{"sec":t["sec"],"v":100*(t["v"]/base-1)} for t in matched]
        text(d,40,166,value(fractional[idx]["v"],"%"),78,PAPER,"serif")
        text(d,43,268,symbol+" return from the first matched observation",21,SOFT)
        plot(d,[(symbol,fractional,LIME),*comp],(peer_times[0],peer_times[-1]),until,"%")
        xx=44
        for name,_,tone in [(symbol,[],LIME),*comp]:
            d.line((xx,685,xx+24,685),fill=tone,width=3);text(d,xx+32,674,name,21,PAPER);xx+=int(d.textlength(name,font=font(21)))+69
        block(d,43,732,"Returns use matched observations. Shared movement alone cannot establish a cause.",633,24,SOFT,max_lines=2)
    else:
        text(d,40,166,value(q["v"],unit),75,PAPER,"serif");text(d,43,267,date(q["t"],True),21,SOFT)
        change=(q["v"]/p[0]["v"]-1)*100 if p[0]["v"] else None
        text(d,677,182,value(change,"%"),41,LIME,"serif","rt");text(d,677,241,"FROM OPEN",15,SOFT,"bold","rt")
        marks=[(times[c["index"]],p[c["index"]]["v"],c["title"].replace("The ","").upper()) for c in analysis.get("chapters",[]) if c["title"] in ("Before the decline","The drawdown low","The sharpest interval") and c["index"]<len(p)]
        for evt in f.get("events",[]):
            t=instant(evt["t"]).timestamp();j=bisect_right(times,t)-1
            if j>=0:marks.append((t,p[j]["v"],evt["label"][:33]))
        marks.sort()
        plot(d,[(symbol,p,LIME)],(times[0],times[-1]),until,unit,f["kind"]=="nft",(analysis.get("cadence") or 0)/1000,True,marks)
        chapters=[c for c in analysis.get("chapters",[]) if c["index"]<=idx];title,caption="Opening observation","The first priced observation sets the base of this replay."
        if chapters:title,caption=chapters[-1]["title"],chapters[-1]["caption"]
        events=[evt for evt in f.get("events",[]) if instant(evt["t"]).timestamp()<=until]
        if events:title,caption=events[-1]["label"],"Reported event. The cited record gives "+str(events[-1].get("precision","timestamp"))+" precision."
        if f["kind"]=="nft":caption="Each step is a recorded collection ask in "+unit+". Gaps mark missing observation windows."
        if f["kind"]=="pool":caption="Single-venue base-token closing observations. The source provides OHLCV for each completed candle."
        text(d,42,663,title.upper()[:52],19,LIME,"bold");block(d,42,706,caption,634,26,PAPER,max_lines=3)
    return im


def portfolio_card(f):
    im=paper().copy();d=chrome(im,f,"Portfolio snapshot",1)
    holdings=f.get("holdings",[])
    priced=sorted([x for x in holdings if x.get("usd") is not None and not x.get("suspectedSpam")],key=lambda x:x["usd"],reverse=True)
    native=f.get("nativeUsd")
    subtotal=(native or 0)+sum(x["usd"] for x in priced)
    text(d,42,133,"COINGECKO  /  PRICED SUBTOTAL",17,LIME,"bold")
    text(d,40,178,value(subtotal,"USD") if priced or native is not None else "Unpriced",76,PAPER,"serif")
    text(d,42,279,f["asset"]["address"][:8]+"…"+f["asset"]["address"][-8:],23,SOFT)
    text(d,42,322,date(f.get("inventoryAt") or f["observedAt"],True),20,SOFT)
    d.line((42,382,678,382),fill=RULE)
    rows=[("Native SOL",value(f.get("nativeBalance"),"SOL",8))]
    rows += [(str(h.get("symbol") or h["name"])[:27],value(h["usd"],"USD")) for h in priced[:4]]
    for i,(label,amount) in enumerate(rows):
        y=418+i*51;text(d,42,y,label,23,PAPER);text(d,678,y,amount,23,LIME,"sans","rt")
        d.line((42,y+35,678,y+35),fill=RULE)
    nft=sum(not h.get("fungible") for h in holdings)
    text(d,42,697,f"{len(holdings)} indexed positions   /   {nft} NFT records",21,PAPER)
    block(d,42,743,"USD covers priced fungible balances. NFTs and flagged holdings are excluded.",630,21,SOFT,max_lines=2)
    return im


def wallet_card(f,tx,elapsed=1,total=1,scene_progress=None):
    im=paper().copy();d=chrome(im,f,"Wallet record",elapsed/total);txt=tx or {}
    text(d,42,126,(txt.get("kind") or "Public wallet").upper(),17,LIME,"bold")
    y=block(d,40,171,f["title"],640,55,PAPER,"serif",2)
    amount=txt.get("amount",txt.get("netChange") if tx else f.get("nativeBalance"));unit=txt.get("unit","SOL")
    if tx and txt.get("amount") is None and amount is not None:text(d,43,346,"WALLET NET SOL CHANGE",15,LIME,"bold")
    text(d,40,max(y+25,266),value(amount,unit) if amount is not None else "Account activity",67,LIME,"serif")
    text(d,43,369,date(txt.get("time") or f["observedAt"],True),19,SOFT)
    legs=f.get("receipt",{}).get("nativeTransfers",[]) or txt.get("transfers",[])
    d.line((42,417,678,417),fill=RULE)
    if legs:
        text(d,42,440,"Transfer legs",25,PAPER,"bold");visible=min(5,len(legs))
        for i,leg in enumerate(legs[:visible]):
            yy=507+i*43
            is_raw="fromUserAccount" in leg
            src=leg.get("fromUserAccount") or leg.get("source") or "";dst=leg.get("toUserAccount") or leg.get("destination") or ""
            def short(a):return a[:4]+"…"+a[-4:] if len(a)>12 else a
            text(d,42,yy,short(src),17,SOFT,"sans","lm");text(d,338,yy,short(dst),17,SOFT,"sans","lm")
            progress=elapsed/total if scene_progress is None else scene_progress
            t=clamp(progress*2.2-.13*i) if total>1 else 1
            d.line((153,yy,302,yy),fill=RULE,width=1);d.line((153,yy,153+149*t,yy),fill=LIME,width=2);d.ellipse((150+149*t,yy-3,156+149*t,yy+3),fill=LIME)
            amount=leg.get("amount")
            number=value(amount/1e9,"SOL",7) if is_raw and isinstance(amount,(int,float)) else str(amount or "0")+" "+str(leg.get("unit",""))
            text(d,677,yy,number[:23],18,PAPER,"sans","rm")
    elif f.get("holdings") and not tx:
        text(d,42,440,"Indexed holdings",25,PAPER,"bold")
        for i,h in enumerate(f["holdings"][:4]):
            yy=506+i*45;text(d,42,yy,str(h.get("symbol") or h.get("name") or "Indexed asset")[:26],20,PAPER);text(d,677,yy,value(h.get("usd"),"USD") if h.get("usd") is not None else "Unpriced",19,SOFT,"sans","rt")
    else:block(d,42,460,txt.get("detail") or f.get("subtitle",""),632,29,PAPER,max_lines=4)
    if txt.get("slot"):text(d,42,759,"Slot "+format(txt["slot"],","),21,PAPER,"bold")
    if txt.get("fee") is not None:text(d,677,762,"Fee "+value(txt["fee"],"SOL",8),18,SOFT,"sans","rt")
    return im


def binary(override):
    for path in [override,os.environ.get("CHAINFRAME_FFMPEG"),str(ROOT/".runtime"/"studio"/"tools"/"ffmpeg.exe"),shutil.which("ffmpeg")]:
        if path and Path(path).is_file():return str(path)
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError as error:raise RuntimeError("Set CHAINFRAME_FFMPEG to an FFmpeg executable.") from error


def main():
    parser=argparse.ArgumentParser();parser.add_argument("--frame",required=True,type=Path);parser.add_argument("--output",required=True,type=Path);parser.add_argument("--ffmpeg");args=parser.parse_args()
    f=json.loads(args.frame.read_text(encoding="utf-8-sig"));args.output.parent.mkdir(parents=True,exist_ok=True)
    p,comp=prepared(f);times=[q["sec"] for q in p];wallet=f["kind"] in ("wallet","transaction")
    transactions=sorted(f.get("transactions",[]),key=lambda tx:tx.get("time") or "")
    if args.output.suffix.lower()==".png":
        if f["kind"]=="wallet" and f.get("inventoryKnown") and not f.get("receipt"):im=portfolio_card(f)
        elif wallet:im=wallet_card(f,transactions[-1] if transactions else None)
        elif f.get("liquidityEvents"):im=liquidity_scene(f,1,1)
        elif p:
            im=paper().copy();d=chrome(im,f,"Intelligence card",1);block(d,42,165,f["title"],632,60,PAPER,"serif",2);text(d,42,363,value(p[-1]["v"],f["unit"]),79,LIME,"serif");text(d,42,477,date(p[-1]["t"],True),22,SOFT);block(d,42,612,f.get("subtitle",""),634,32,PAPER)
        else:im=opening(f,0,1)
        im.save(args.output,optimize=True);return
    if args.output.suffix.lower()!=".mp4" or (len(transactions) if wallet else len(p))<2:raise ValueError("An animated edition requires multiple observations.")
    seconds=min(26,max(18,15+len(p)//30));count=seconds*FPS
    ff=[binary(args.ffmpeg),"-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s","720x900","-r",str(FPS),"-i","-","-an","-c:v","libx264","-preset","veryfast","-crf","19","-threads","2","-pix_fmt","yuv420p","-movflags","+faststart",str(args.output)]
    selected=[]
    if wallet:
        indexes={round(i*(len(transactions)-1)/4) for i in range(5)}
        swap=next((i for i,tx in enumerate(transactions) if "swap" in tx["kind"].lower()),None)
        if swap is not None:indexes.add(swap)
        selected=[transactions[i] for i in sorted(indexes)]
    encoder=subprocess.Popen(ff,stdin=subprocess.PIPE)
    try:
        previous=None
        for i in range(count):
            elapsed=i/FPS;frac=i/(count-1)
            if wallet:
                position=frac*len(selected);index=min(len(selected)-1,int(position))
                im=wallet_card(f,selected[index],elapsed,seconds,position-index)
                d=ImageDraw.Draw(im);text(d,42,795,f"Scene {index+1}/{len(selected)}   ·   {len(transactions)} finalized receipts in Frame",17,SOFT)
            else:
                im=market_scene(f,p,times,comp,elapsed,seconds)
                # Dissolve only at measured scene boundaries. The figure itself always uses an observed sample.
                for cut in ([.11,.70,.90] if comp or f.get("liquidityEvents") else [.11,.90]):
                    if cut<=elapsed/seconds<cut+.018:
                        if previous is None or previous[0]!=cut:previous=(cut,market_scene(f,p,times,comp,(cut-.0001)*seconds,seconds))
                        im=Image.blend(previous[1],im,smooth((elapsed/seconds-cut)/.018))
            encoder.stdin.write(im.tobytes())
        encoder.stdin.close()
        if encoder.wait()!=0:raise RuntimeError("Local video encoding failed.")
    finally:
        if encoder.poll() is None:encoder.kill();encoder.wait()


if __name__=="__main__":main()
