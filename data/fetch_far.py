"""Pack the rest of the Minor Planet Center catalog: the main belt and the outer Solar System.

Reads MPCORB.DAT.gz (all ~1.6 million numbered and unnumbered minor planets, orbits at one
recent epoch). Near-Earth objects are skipped: data/fetch_data.py handles them.

Outputs (public/data), Float32 records of 8 values like neo.bin
(a, e, i, node, peri, M at ref epoch, H, group):
  outer.bin + outer_info.json  Hildas (0), Jupiter Trojans (1), Centaurs (2), trans-Neptunian (3)
  belt.bin  + belt_info.json   main belt, H <= 15 (the ~64,000 largest), with names
  belt_full.bin                the whole main belt (~1.5 million), no names; loaded on request

Run:  python data/fetch_far.py [path/to/MPCORB.DAT.gz]   (downloads the file when no path is given)
"""

from __future__ import annotations

import gzip
import json
import math
import struct
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_data import K_GAUSS, OUT_DIR, designation, unpack_epoch  # noqa: E402

MPCORB = "https://minorplanetcenter.net/iau/MPCORB/MPCORB.DAT.gz"
BELT_H_MAX = 15.0


def group_of(a: float, e: float) -> str | None:
    q = a * (1 - e)
    if q < 1.3:
        return None  # near-Earth: in neo.bin
    if a > 30:
        return "tno"
    if 5.05 < a < 5.35:
        return "trojan"
    if 5.5 <= a <= 30:
        return "centaur"
    if 3.7 < a < 4.2:
        return "hilda"
    return "belt"


def main() -> None:
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent / "MPCORB.DAT.gz"
    if not src.exists():
        print(f"Downloading {MPCORB} ...")
        req = urllib.request.Request(MPCORB, headers={"User-Agent": "solar-tracker/0.1"})
        with urllib.request.urlopen(req, timeout=600) as resp:
            src.write_bytes(resp.read())
    ref_jd = json.loads((OUT_DIR / "meta.json").read_text())["refJd"]

    outer_codes = {"hilda": 0, "trojan": 1, "centaur": 2, "tno": 3}
    outer = bytearray(); outer_names: list[str] = []
    belt = bytearray(); belt_names: list[str] = []
    full = bytearray()
    started = False
    with gzip.open(src, "rt", encoding="ascii", errors="replace") as f:
        for line in f:
            if not started:
                started = line.startswith("-----")
                continue
            if len(line) < 103:
                continue
            try:
                h = float(line[8:13]) if line[8:13].strip() else 18.0
                epoch = unpack_epoch(line[20:25])
                ma, peri, node, inc = (float(line[s:s + 9]) for s in (26, 37, 48, 59))
                e = float(line[70:79])
                a = float(line[92:103])
            except (ValueError, IndexError):
                continue
            if a <= 0 or e >= 1:
                continue
            g = group_of(a, e)
            if g is None:
                continue
            n = K_GAUSS / a ** 1.5
            m_ref = (math.radians(ma) + n * (ref_jd - epoch)) % (2 * math.pi)
            code = 0 if g == "belt" else outer_codes[g]
            rec = struct.pack("<8f", a, e, math.radians(inc), math.radians(node), math.radians(peri), m_ref, h, code)
            name = line[166:194].strip() if len(line) >= 194 else designation(line[:7])
            if g == "belt":
                full += rec
                if h <= BELT_H_MAX:
                    belt += rec
                    belt_names.append(name)
            else:
                outer += rec
                outer_names.append(name)

    (OUT_DIR / "outer.bin").write_bytes(outer)
    (OUT_DIR / "outer_info.json").write_text(json.dumps({"name": outer_names}, separators=(",", ":")), encoding="utf-8")
    (OUT_DIR / "belt.bin").write_bytes(belt)
    (OUT_DIR / "belt_info.json").write_text(json.dumps({"name": belt_names}, separators=(",", ":")), encoding="utf-8")
    (OUT_DIR / "belt_full.bin").write_bytes(full)
    print(f"outer: {len(outer_names)}, belt (H<={BELT_H_MAX}): {len(belt_names)}, belt full: {len(full) // 32}")


if __name__ == "__main__":
    main()
