"""Verify original bytes and compare the recorded market editions with a rebuild."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
market = ROOT / "data" / "market"
sys.path.insert(0, str(market))
from capture import load_sources
from normalise import assemble_nos, assemble_ftx

manifest, sources = load_sources(market)
for builder in (assemble_nos, assemble_ftx):
    rebuilt = builder(manifest, sources)
    saved = json.loads((market / (rebuilt["slug"] + ".json")).read_bytes())
    if rebuilt != saved:
        raise ValueError(rebuilt["slug"] + " differs from the original capture")
    print(rebuilt["slug"], len(rebuilt["points"]), "observations reproduced")
for path, field, expected in [
    ("nft/mad-lads-november-2026.json", "points", "observationsSha256"),
    ("wallet/fox-7637-settlement.json", "receipt", "receiptSha256"),
]:
    record = json.loads((ROOT / "data" / path).read_bytes())
    payload = json.dumps(record[field], sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()
    if hashlib.sha256(payload).hexdigest() != record[expected]:
        raise ValueError(path + " differs from its recorded data digest")
    print(record["slug"], field, "checksum verified")
