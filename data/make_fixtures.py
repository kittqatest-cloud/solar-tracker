"""Fetch reference positions from JPL Horizons for the orbit unit tests.

Writes src/__fixtures__/horizons.json: heliocentric ecliptic J2000 vectors (AU).
Run:  python data/make_fixtures.py
"""

from __future__ import annotations

import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

try:
    import truststore

    truststore.inject_into_ssl()
except ImportError:
    pass

API = "https://ssd.jpl.nasa.gov/api/horizons.api"
OUT = Path(__file__).resolve().parent.parent / "src" / "__fixtures__" / "horizons.json"

PLANETS = {"mercury": "199", "venus": "299", "earth": "3", "mars": "499",
           "jupiter": "599", "saturn": "699", "uranus": "799", "neptune": "899"}
ASTEROIDS = {"433": "433;", "99942": "99942;", "101955": "101955;"}
PLANET_JDS = [2461387.5, 2466000.5]
ASTEROID_DT = [0, 800]  # days after the catalog reference epoch


def vector(command: str, jd: float) -> list[float]:
    params = {
        "format": "json", "COMMAND": f"'{command}'", "EPHEM_TYPE": "VECTORS",
        "CENTER": "'500@10'", "TLIST": f"'{jd}'", "REF_PLANE": "ECLIPTIC",
        "REF_SYSTEM": "J2000", "VEC_TABLE": "1", "OUT_UNITS": "AU-D", "CSV_FORMAT": "NO",
    }
    url = API + "?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(url, timeout=60) as resp:
        text = json.load(resp)["result"]
    block = text.split("$$SOE")[1].split("$$EOE")[0]
    nums = re.findall(r"([XYZ]) =\s*([-+0-9.E]+)", block)
    vals = {k: float(v) for k, v in nums}
    return [vals["X"], vals["Y"], vals["Z"]]


def main() -> None:
    meta = json.loads((OUT.parent.parent.parent / "public" / "data" / "meta.json").read_text())
    ref = meta["refJd"]
    out = {"refJd": ref, "planets": [], "asteroids": []}
    for name, cmd in PLANETS.items():
        for jd in PLANET_JDS:
            out["planets"].append({"id": name, "jd": jd, "pos": vector(cmd, jd)})
    for pdes, cmd in ASTEROIDS.items():
        for dt in ASTEROID_DT:
            jd = ref + dt
            out["asteroids"].append({"pdes": pdes, "jd": jd, "pos": vector(cmd, jd)})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()
