"""Fallback for a build day when a data source is down: copy the data files of the live site.

The site then shows the previous day's data (meta.json keeps its own update date, so the
page says honestly how old it is) instead of the whole build failing on one outage.

Run: python data/restore_live.py <site url> near|far
"""

import sys
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "data"
GROUPS = {
    "near": ["meta.json", "neo.bin", "neo_info.json", "approaches.json", "impacts.json", "real_impacts.json",
             "chelyabinsk_fireball.json", "moons.json", "debris.json", "spacecraft.json", "deep_space.json",
             "mission_craft.json"],
    "far": ["outer.bin", "outer_info.json", "belt.bin", "belt_info.json", "belt_full.bin"],
}
REQUIRED = {"meta.json", "neo.bin", "neo_info.json", "outer.bin", "belt.bin"}


def main() -> None:
    site, group = sys.argv[1].rstrip("/"), sys.argv[2]
    OUT.mkdir(parents=True, exist_ok=True)
    missing = []
    for name in GROUPS[group]:
        target = OUT / name
        if target.exists() and target.stat().st_size > 0:
            continue  # fetched fresh before the source went down
        try:
            req = urllib.request.Request(f"{site}/data/{name}", headers={"User-Agent": "solar-tracker/0.1"})
            with urllib.request.urlopen(req, timeout=120) as resp:
                target.write_bytes(resp.read())
            print(f"restored {name} from the live site")
        except Exception as exc:  # noqa: BLE001
            print(f"could not restore {name}: {exc}", file=sys.stderr)
            missing.append(name)
    if REQUIRED & set(missing):
        sys.exit(f"required files missing: {sorted(REQUIRED & set(missing))}")


if __name__ == "__main__":
    main()
