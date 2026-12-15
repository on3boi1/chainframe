"""Capture bounded public market observations for Chainframe's frozen example Frames.

Run with --fetch into a new or empty directory. Run normalise.py separately to
build the Frames from the frozen source files. All network requests are public GETs.
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

HERE = Path(__file__).resolve().parent
CG = "https://api.coingecko.com/api/v3"
CB = "https://api.exchange.coinbase.com"
MINT = "nosXBVoaCTtYdLvKY6Csb4AC8JCdQKKAaWYtx2ZMoo7"
DOLLAR = "usd"
CUTOFF = "2026-12-08T00:00:00Z"

def timestamp(value):
    return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp())

def iso(unix):
    return datetime.fromtimestamp(unix, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")

def chart_url(coin, start, end):
    params = {"vs_currency": DOLLAR, "from": timestamp(start), "to": timestamp(end)}
    return f"{CG}/coins/{coin}/market_chart/range?{urlencode(params)}"

def coinbase_url(symbol):
    # 180 six-hour candles fit in one Coinbase Exchange response.
    q = {"start":"2022-10-01T00:00:00Z","end":"2022-11-15T00:00:00Z","granularity":21600}
    return f"{CB}/products/{symbol}-USD/candles?{urlencode(q)}"

SOURCES = {
    "nosana-id":f"{CG}/coins/nosana?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false",
    "nosana-market":chart_url("nosana","2026-11-10T00:00:00Z",CUTOFF),
    "solana-market":chart_url("solana","2026-11-10T00:00:00Z",CUTOFF),
    "render-market":chart_url("render-token","2026-11-10T00:00:00Z",CUTOFF),
    "sol-ftx":coinbase_url("SOL"),
    "btc-ftx":coinbase_url("BTC"),
    "nosana-pools":f"{CG}/onchain/networks/solana/tokens/{MINT}/pools?page=1",
}
def write(path, data):
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n",encoding="utf-8")

def fetch(root):
    raw = root / "sources"
    raw.mkdir(parents=True,exist_ok=True)
    if list(raw.iterdir()):
        raise SystemExit("Choose a fresh capture directory. Original evidence is immutable.")
    manifest = {}
    for name, url in SOURCES.items():
        out = raw / (name+".json")
        cmd = [shutil.which("curl") or "curl", "--silent", "--show-error", "--fail",
               "--connect-timeout","10","--max-time","25","--proto","=https",
               "--header","Accept: application/json","--output",str(out),
               "--write-out","%{http_code}",url]
        result = subprocess.run(cmd,capture_output=True,text=True)
        observed = iso(time.time())
        if result.returncode:
            if out.exists():
                out.unlink()
            print(name,"HTTP",result.stdout or "connection failed",flush=True)
            manifest[name] = {"url":url,"fetchedAt":observed,"status":result.stdout or "network error"}
        else:
            payload = json.loads(out.read_bytes())
            if not payload:
                raise ValueError(f"No observations from {name}")
            manifest[name]={"url":url,"fetchedAt":observed,"status":"200","sha256":hashlib.sha256(out.read_bytes()).hexdigest()}
            print(name,len(out.read_bytes()),"bytes",flush=True)
        write(raw/"manifest.json",manifest)
        time.sleep(.5)

def load_sources(root):
    directory = root / "sources"
    manifest = json.loads((directory/"manifest.json").read_text(encoding="utf-8"))
    raw = {}
    for key, record in manifest.items():
        if record.get("status")=="200":
            inp = (directory/(key+".json")).read_bytes()
            if hashlib.sha256(inp).hexdigest()!=record["sha256"]:
                raise ValueError("Evidence digest mismatch for "+key)
            raw[key]=json.loads(inp)
    return manifest,raw

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch",action="store_true",help="Issue at most seven unauthenticated GETs, then stop.")
    parser.add_argument("--root",type=Path,default=HERE,help="Capture directory; must be empty when fetching.")
    args=parser.parse_args()
    if args.fetch:
        fetch(args.root)
    else:
        manifest,raw=load_sources(args.root)
        for k,body in raw.items():
            print(k, (len(body["prices"]) if "prices" in body else len(body)))
