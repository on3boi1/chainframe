"""Build frozen Frames from digest-checked source files. All dates are UTC."""
import argparse
from pathlib import Path
from capture import HERE, CUTOFF, MINT, iso, load_sources, write

NOS_START = "2026-12-01T00:00:00Z"
FTX_START = "2022-11-05T00:00:00Z"
FTX_END = "2022-11-15T00:00:00Z"
COURT = "https://document.epiq11.com/document/getdocumentbycode?docId=4200225&projectCode=FTX&source=DM"
NOS_DOCS = "https://learn.nosana.com/programs/token.html"

def cg_points(payload):
    volumes = dict(payload["total_volumes"])
    points = []
    for ms,price in sorted(payload["prices"]):
        if price is None or price <= 0:
            continue
        row = {"t":iso(ms/1000),"v":price}
        if volumes.get(ms) is not None:
            row["volume"]=volumes[ms]
        points.append(row)
    return points

def cb_points(payload):
    return [
        {"t":iso(t+21600),"openedAt":iso(t),"v":c,"o":o,"h":h,"l":l,"c":c,"volumeBase":v}
        for t,l,h,o,c,v in sorted(payload) if c>0 and o>0
    ]

def window(points,start,end):
    return [pt for pt in points if start <= pt["t"] <= end]

def evidence(manifest,key,label,detail):
    ref=manifest[key]
    return {"kind":"observed","label":label,"url":ref["url"],"observedAt":ref["fetchedAt"],
            "detail":detail,"sha256":ref["sha256"]}

def comparison(name,symbol,method,raw,start,end,evidence_idx):
    return {"name":name,"symbol":symbol,"role":method,"evidenceIndex":evidence_idx,
            "points":[{"t":p["t"],"v":p["v"]} for p in window(raw,start,end)]}

def assemble_nos(manifest,raw):
    meta=raw["nosana-id"]
    assert meta["platforms"]["solana"] == MINT and meta["id"] == "nosana"
    prices=cg_points(raw["nosana-market"])
    rows=window(prices,NOS_START,CUTOFF)
    assert len(rows)==169
    evidence_rows=[
        evidence(manifest,"nosana-market","NOS hourly USD observations",
                 "CoinGecko market-wide USD price and trailing 24-hour USD volume, sampled hourly. The 21 preceding days are retained for baseline calculations."),
        evidence(manifest,"solana-market","SOL network benchmark",
                 "SOL is the native asset of Nosana's settlement network. Both USD series use the same hourly timestamps."),
        evidence(manifest,"render-market","RENDER compute-sector peer",
                 "Render is an independently selected distributed-compute peer. Asset size, trading venues and liquidity differ."),
        evidence(manifest,"nosana-id","CoinGecko asset-to-mint mapping",
                 "The Solana contract in CoinGecko's platforms record equals Nosana's published token mint."),
        {"kind":"reported","label":"Nosana token documentation","url":NOS_DOCS,
         "detail":"The issuer identifies the NOS Solana mint. An identity mapping alone establishes no specific transfer, trade, or cause for a price change."}
    ]
    return {
        "slug":"nosana-market","kind":"market","category":"Token market","title":"Nosana’s December drawdown",
        "subtitle":"A week of hourly NOS observations, set against Solana and a distributed-compute peer.",
        "asset":{"name":"Nosana","symbol":"NOS","network":"Solana","coinId":"nosana","address":MINT},
        "window":{"start":rows[0]["t"],"end":rows[-1]["t"]},
        "observedAt":manifest["nosana-market"]["fetchedAt"],"intervalSeconds":3600,"currency":"USD",
        "source":"CoinGecko","chartUrl":"https://www.coingecko.com/en/coins/nosana",
        "explorerUrl":"https://solscan.io/token/"+MINT,
        "volumeKind":"rolling-24h-usd","points":rows,
        "baseline":[p for p in prices if p["t"]<NOS_START],
        "comparisons":[comparison("Solana","SOL","Network benchmark",cg_points(raw["solana-market"]),NOS_START,CUTOFF,1),
                       comparison("Render","RENDER","Compute-sector peer",cg_points(raw["render-market"]),NOS_START,CUTOFF,2)],
        "evidence":evidence_rows,"coverage":[
            "CoinGecko aggregates prices across trading venues. These observations do not identify a particular pool or trade.",
            "Volume is trailing 24-hour USD volume at each sample and cannot be summed across overlapping observations.",
            "This frozen capture has no Helius transaction receipt. The seller, liquidity path and cause of the price movement remain unknown."
        ]
    }

def assemble_ftx(manifest,raw):
    sol=cb_points(raw["sol-ftx"])
    rows=window(sol,FTX_START,FTX_END)
    assert len(rows)==41
    return {
        "slug":"solana-ftx","kind":"market","category":"Historical event","title":"Solana through the FTX collapse",
        "subtitle":"Six-hour SOL and BTC trading records bracket the Chapter 11 filing.",
        "asset":{"name":"Solana","symbol":"SOL","network":"Solana","coinId":"solana","address":None},
        "window":{"start":rows[0]["t"],"end":rows[-1]["t"]},
        "observedAt":manifest["sol-ftx"]["fetchedAt"],"intervalSeconds":21600,"currency":"USD",
        "source":"Coinbase Exchange","chartUrl":"https://www.coinbase.com/advanced-trade/spot/SOL-USD",
        "volumeKind":"interval-base-units","volumeUnit":"SOL","points":rows,"baseline":[p for p in sol if p["t"]<FTX_START],
        "comparisons":[comparison("Bitcoin","BTC","Same-venue market benchmark",cb_points(raw["btc-ftx"]),FTX_START,FTX_END,1)],
        "evidence":[evidence(manifest,"sol-ftx","SOL-USD six-hour candles","Coinbase Exchange SOL-USD candles with base-asset trading volume. Each observation is stamped at the closing boundary of its six-hour bucket."),
                    evidence(manifest,"btc-ftx","BTC-USD six-hour benchmark","Coinbase Exchange BTC-USD six-hour closing prices, compared over precisely the same UTC window."),
                    {"kind":"reported","label":"FTX Chapter 11 court notice","url":COURT,
                     "observedAt":"2022-11-22","eventDate":"2022-11-11","datePrecision":"day",
                     "detail":"A notice filed November 22 records voluntary Chapter 11 petitions on November 11 and 14. These calendar dates supply context for the observed trades."}],
        "events":[{"t":"2022-11-11T00:00:00Z","precision":"day","label":"FTX files for Chapter 11","kind":"reported","evidenceIndex":2}],
        "coverage":[
            "Prices are USD spot trades on Coinbase Exchange only. Every close is timestamped at its bucket end in UTC.",
            "Volume is SOL traded per six-hour candle. The archive does not estimate USD turnover from closing prices.",
            "The court filing fixes an event date. Coincident market moves neither identify individual sellers nor prove that a specific action caused the price change."
        ]
    }

def main(root):
    manifest,raw=load_sources(root)
    for builder in (assemble_nos,assemble_ftx):
        value=builder(manifest,raw)
        write(root/(value["slug"]+".json"),value)
        print(value["slug"],len(value["points"]),"observations;",len(value["baseline"]),"baseline points")
if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",type=Path,default=HERE)
    main(parser.parse_args().root)
