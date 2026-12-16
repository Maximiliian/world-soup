#!/usr/bin/env python3
"""Download the ETOPO 2022 60 arc-second ice-surface GeoTIFF (CC0-1.0).

Resumable and resilient: stores data in
maps/raw/ETOPO_2022_v1_60s_N90W180_surface.tif (part file *.part).
Data is fetched in Range chunks (default 8 MiB) with retries and backoff,
so an interrupted connection only loses the current chunk.
Verifies Content-Length and prints SHA-256 when complete.
"""
from __future__ import annotations

import hashlib
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

URL = (
    "https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/data/60s/"
    "60s_surface_elev_gtif/ETOPO_2022_v1_60s_N90W180_surface.tif"
)
EXPECTED = 465969062
CHUNK = 8 * 1024 * 1024
ROOT = Path(__file__).resolve().parent.parent
DST = ROOT / "maps" / "raw" / "ETOPO_2022_v1_60s_N90W180_surface.tif"
HEADERS = {"User-Agent": "Mozilla/5.0 (WorldSoupMapBuild/1.0)", "Accept": "*/*"}


def fetch_chunk(start: int, end: int) -> bytes:
    """Fetch bytes [start, end] inclusive with retries."""
    last_err: Exception | None = None
    for attempt in range(1, 9):
        try:
            req = urllib.request.Request(
                URL, headers={**HEADERS, "Range": f"bytes={start}-{end}"}
            )
            with urllib.request.urlopen(req, timeout=45) as resp:
                if resp.status not in (200, 206):
                    raise RuntimeError(f"unexpected HTTP status {resp.status}")
                data = resp.read(end - start + 1)
            if len(data) == end - start + 1:
                return data
            last_err = RuntimeError(f"short read {len(data)} != {end - start + 1}")
        except Exception as exc:  # noqa: BLE001 - keep retrying any network error
            last_err = exc
        print(f"  retry chunk {start}-{end} attempt {attempt}: {last_err}", flush=True)
        time.sleep(min(15.0, 1.5 * attempt))
    raise RuntimeError(f"failed to fetch chunk {start}-{end}: {last_err}")


def main() -> int:
    DST.parent.mkdir(parents=True, exist_ok=True)
    part = DST.with_suffix(DST.suffix + ".part")
    if DST.exists() and DST.stat().st_size == EXPECTED:
        print("already downloaded", DST.stat().st_size)
        print("sha256", hashlib.sha256(DST.read_bytes()).hexdigest())
        return 0
    have = part.stat().st_size if part.exists() else 0
    if have > EXPECTED:
        print("part file larger than expected; removing", have)
        part.unlink()
        have = 0
    t0 = time.time()
    start_have = have
    while have < EXPECTED:
        end = min(EXPECTED - 1, have + CHUNK - 1)
        data = fetch_chunk(have, end)
        with open(part, "ab") as f:
            f.write(data)
        have += len(data)
        dt = max(time.time() - t0, 0.001)
        rate = (have - start_have) / dt / 1048576
        if have % (CHUNK * 2) < CHUNK or have >= EXPECTED:
            print(
                f"{have / 1048576:.1f} / {EXPECTED / 1048576:.1f} MiB  ({rate:.2f} MiB/s)",
                flush=True,
            )
    size = part.stat().st_size
    print("downloaded bytes", size)
    if size != EXPECTED:
        print("SIZE MISMATCH expected", EXPECTED)
        return 1
    os.replace(part, DST)
    h = hashlib.sha256()
    with open(DST, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    print("sha256", h.hexdigest())
    return 0


if __name__ == "__main__":
    sys.exit(main())
