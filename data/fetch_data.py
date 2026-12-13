"""Download near-Earth object data and pack it for the web app.

Orbits come from the Minor Planet Center (NEA.txt, MPCORB format): MPC keeps
every orbit at one recent standard epoch, so two-body propagation from it stays
close to the truth. JPL SBDB adds physical data (diameter, albedo), the PHA flag
and the Earth MOID. CNEOS adds close approaches and the Sentry risk list.

Outputs (in ../public/data):
  neo.bin         Float32 records, 8 values per object:
                  a [AU], e, i, node, peri, M at ref epoch (angles in rad), H, flags
                  flags = class code (0 APO, 1 AMO, 2 ATE, 3 IEO) + 8 if PHA
  neo_info.json   names, designations and extra fields, same order as neo.bin
  approaches.json close approaches to Earth within 0.05 AU for the next 60 days
  meta.json       reference epoch, counts, timestamp

Run:  python data/fetch_data.py
"""

from __future__ import annotations

import json
import math
import struct
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

try:  # use the OS certificate store when available (corporate proxies)
    import truststore

    truststore.inject_into_ssl()
except ImportError:
    pass

K_GAUSS = 0.01720209895  # rad/day, a in AU
OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "data"
MPC_NEA = "https://minorplanetcenter.net/iau/MPCORB/NEA.txt"
SBDB_QUERY = "https://ssd-api.jpl.nasa.gov/sbdb_query.api"
CAD = "https://ssd-api.jpl.nasa.gov/cad.api"
SENTRY = "https://ssd-api.jpl.nasa.gov/sentry.api"
CLASS_CODES = {"APO": 0, "AMO": 1, "ATE": 2, "IEO": 3}
PACKED_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUV"


def http_get(url: str, params: dict | None = None) -> bytes:
    """GET with a small pause between calls and patient retries (JPL answers 429 when rushed)."""
    import urllib.error

    full = url + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(full, headers={"User-Agent": "solar-tracker/0.1"})
    for attempt in range(6):
        time.sleep(0.6)
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            if attempt == 5 or exc.code in (403, 404):  # refusals do not get better by asking again
                raise
            retry_after = exc.headers.get("Retry-After") if exc.headers else None
            wait = (int(retry_after) + 5 if retry_after and retry_after.isdigit() else 15 * (attempt + 1)) if exc.code == 429 else 3
            print(f"  retry in {wait}s after HTTP {exc.code}", file=sys.stderr)
            time.sleep(wait)
        except Exception as exc:  # noqa: BLE001
            if attempt == 5:
                raise
            wait = 20 * (attempt + 1)  # a timeout or reset usually means the server is struggling
            print(f"  retry in {wait}s after error: {exc}", file=sys.stderr)
            time.sleep(wait)
    raise RuntimeError("unreachable")


def get_json(url: str, params: dict | None = None) -> dict:
    return json.loads(http_get(url, params))


def num(value) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    return float(value)


def unpack_epoch(packed: str) -> float:
    """MPC packed date (e.g. K2669 = 2026-06-09) to JD at 0h TT."""
    century = {"I": 1800, "J": 1900, "K": 2000}[packed[0]]
    year = century + int(packed[1:3])
    month = PACKED_DIGITS.index(packed[3])
    day = PACKED_DIGITS.index(packed[4])
    return date(year, month, day).toordinal() + 1_721_424.5


def classify(a: float, e: float) -> str:
    q, big_q = a * (1 - e), a * (1 + e)
    if a < 1.0:
        return "IEO" if big_q < 0.983 else "ATE"
    return "APO" if q < 1.017 else "AMO"


def designation(readable: str) -> str:
    """'(433) Eros' -> '433'; '2026 XS' -> '2026 XS' (SBDB pdes form)."""
    readable = readable.strip()
    if readable.startswith("("):
        return readable[1:readable.index(")")]
    return readable


def fetch_sbdb_info() -> dict[str, dict]:
    print("Fetching NEO physical data from JPL SBDB...")
    data = get_json(SBDB_QUERY, {
        "fields": "pdes,full_name,diameter,albedo,pha,moid,class,spec_B,spec_T",
        "sb-group": "neo", "sb-kind": "a",
    })
    idx = {f: n for n, f in enumerate(data["fields"])}
    out = {}
    for row in data["data"]:
        out[row[idx["pdes"]]] = {
            "name": row[idx["full_name"]].strip(),
            "diameter": num(row[idx["diameter"]]),
            "albedo": num(row[idx["albedo"]]),
            "pha": row[idx["pha"]] == "Y",
            "moid": num(row[idx["moid"]]),
            "cls": row[idx["class"]],
            # spectral class (SMASSII, else Tholen): what the surface is made of
            "spec": row[idx["spec_B"]] or row[idx["spec_T"]],
        }
    print(f"  {len(out)} objects")
    return out


def fetch_neos(ref_jd: float, sbdb: dict[str, dict]) -> tuple[bytes, dict, int]:
    print("Fetching NEO orbits from MPC...")
    text = http_get(MPC_NEA).decode("ascii", errors="replace")
    records = bytearray()
    info = {"name": [], "pdes": [], "diameter": [], "albedo": [], "moid": [], "cls": [], "spec": []}
    skipped = 0
    for line in text.splitlines():
        if len(line) < 194:
            continue
        try:
            h = num(line[8:13])
            epoch = unpack_epoch(line[20:25])
            ma, peri, node, inc = (float(line[s:s + 9]) for s in (26, 37, 48, 59))
            e = float(line[70:79])
            a = float(line[92:103])
        except ValueError:
            skipped += 1
            continue
        if a <= 0 or e >= 1:
            skipped += 1
            continue
        pdes = designation(line[166:194])
        extra = sbdb.get(pdes, {})
        cls = extra.get("cls") if extra.get("cls") in CLASS_CODES else classify(a, e)
        n = K_GAUSS / a ** 1.5
        m_ref = (math.radians(ma) + n * (ref_jd - epoch)) % (2 * math.pi)
        flags = CLASS_CODES[cls] + (8 if extra.get("pha") else 0)
        records += struct.pack(
            "<8f", a, e, math.radians(inc), math.radians(node), math.radians(peri), m_ref,
            h if h is not None else 22.0, flags,
        )
        info["name"].append(extra.get("name") or line[166:194].strip())
        info["pdes"].append(pdes)
        info["diameter"].append(extra.get("diameter"))
        info["albedo"].append(extra.get("albedo"))
        info["moid"].append(extra.get("moid"))
        info["cls"].append(cls)
        info["spec"].append(extra.get("spec"))
    count = len(info["pdes"])
    matched = sum(1 for p in info["pdes"] if p in sbdb)
    print(f"  {count} objects packed ({matched} matched in SBDB), {skipped} skipped")
    return bytes(records), info, count


def fetch_approaches() -> list[dict]:
    print("Fetching close approaches from CNEOS...")
    data = get_json(CAD, {
        "date-min": "now", "date-max": "+60", "dist-max": "0.05",
        "fullname": "true", "diameter": "true", "sort": "date",
    })
    idx = {f: n for n, f in enumerate(data["fields"])}
    out = []
    for row in data.get("data", []):
        out.append({
            "des": row[idx["des"]],
            "name": row[idx["fullname"]].strip(),
            "jd": float(row[idx["jd"]]),
            "date": row[idx["cd"]],
            "dist": float(row[idx["dist"]]),
            "vRel": float(row[idx["v_rel"]]),
            "h": num(row[idx["h"]]),
            "diameter": num(row[idx["diameter"]]),
        })
    print(f"  {len(out)} approaches in the next 60 days")
    return out


def fetch_sentry() -> dict[str, dict]:
    print("Fetching Sentry impact-risk list...")
    data = get_json(SENTRY)
    out = {}
    for row in data.get("data", []):
        out[row["des"]] = {
            "ip": float(row["ip"]),
            "ps": float(row["ps_cum"]),
            "ts": int(row["ts_max"]) if row.get("ts_max") not in (None, "") else 0,
            "range": row.get("range", ""),
        }
    print(f"  {len(out)} objects on the risk list")
    return out


HORIZONS = "https://ssd.jpl.nasa.gov/api/horizons.api"
# Horizons id, display name (Russian UI), sampling step
SPACECRAFT = [
    ("-170", "jwst", "Джеймс Уэбб (JWST)", "6h"),
    ("-211", "roman", "Нэнси Грейс Роман (Roman)", "6h"),
    ("-680", "euclid", "Евклид (Euclid)", "6h"),
    ("-139479", "gaia", "Гайя (Gaia)", "6h"),
    ("-95", "tess", "TESS", "1h"),
    ("-151", "chandra", "Чандра (Chandra)", "1h"),
    ("-48", "hubble", "Хаббл (Hubble)", "2m"),
    ("-79", "spitzer", "Спитцер (Spitzer)", "1d"),
    ("-227", "kepler", "Кеплер (Kepler)", "1d"),
]
SPACECRAFT_DAYS = {"2m": (-1, 4)}  # LEO: short window, dense samples


def horizons_vectors(command: str, start: str, stop: str, step: str, center: str = "500@399") -> list[list[float]] | str:
    """Ecliptic J2000 positions (AU), geocentric by default. Returns rows [jd, x, y, z] or an error text."""
    text = get_json(HORIZONS, {
        "format": "json", "COMMAND": f"'{command}'", "EPHEM_TYPE": "VECTORS",
        "CENTER": f"'{center}'", "START_TIME": f"'{start}'", "STOP_TIME": f"'{stop}'",
        "STEP_SIZE": f"'{step}'", "REF_PLANE": "ECLIPTIC", "REF_SYSTEM": "J2000",
        "VEC_TABLE": "1", "OUT_UNITS": "AU-D", "CSV_FORMAT": "YES",
    })["result"]
    if "$$SOE" not in text:
        return text
    rows = []
    for line in text.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines():
        parts = [p.strip() for p in line.split(",")]
        rows.append([float(parts[0]), float(parts[2]), float(parts[3]), float(parts[4])])
    return rows


# probes leaving the Solar System: heliocentric path from launch, monthly samples
DEEP_SPACE = [
    ("-31", "voyager1", "Вояджер-1", "1977-09-06"),
    ("-32", "voyager2", "Вояджер-2", "1977-08-21"),
    ("-98", "newhorizons", "Новые горизонты", "2006-01-20"),
]


def fetch_deep_space() -> list[dict]:
    print("Fetching deep-space probes from Horizons...")
    out = []
    for hid, key, name, start in DEEP_SPACE:
        rows = horizons_vectors(hid, start, "2040-01-01", "30 d", center="500@10")
        if isinstance(rows, str):
            print(f"  {key}: no data")
            continue
        out.append({"id": key, "name": name, "samples": [[round(r[0], 3), *(round(v, 6) for v in r[1:])] for r in rows]})
        print(f"  {key}: {len(rows)} samples, now ~{math.hypot(*rows[-1][1:]):.0f} AU in 2040")
    return out


# spacecraft working at other worlds: Horizons id, key, name, centre, step, days before/after now
MISSION_CRAFT = [
    ("-74", "mro", "Mars Reconnaissance Orbiter", "mars", "5m", (-1, 4)),
    ("-53", "odyssey", "Mars Odyssey", "mars", "5m", (-1, 4)),
    ("-143", "tgo", "ExoMars TGO", "mars", "5m", (-1, 4)),
    ("-41", "mex", "Mars Express", "mars", "15m", (-3, 10)),
    ("-62", "hope", "Hope (Аль-Амаль)", "mars", "1h", (-10, 30)),
    ("-61", "juno", "Juno", "jupiter", "2h", (-40, 120)),
    ("-85", "lro", "LRO", "moon", "5m", (-1, 4)),
    ("-152", "chandrayaan2", "Чандраян-2", "moon", "5m", (-1, 4)),
    ("-155", "danuri", "Danuri", "moon", "5m", (-1, 4)),
    ("-121", "bepi", "BepiColombo", "sun", "1d", (-365, 730)),
    ("-28", "juice", "JUICE", "sun", "1d", (-365, 730)),
    ("-159", "clipper", "Europa Clipper", "sun", "1d", (-365, 730)),
    ("-49", "lucy", "Lucy", "sun", "1d", (-365, 730)),
    ("-255", "psyche", "Psyche", "sun", "1d", (-365, 730)),
    ("-91", "hera", "Hera", "sun", "1d", (-365, 730)),
    ("-96", "parker", "Parker Solar Probe", "sun", "6h", (-120, 240)),
    ("-144", "solo", "Solar Orbiter", "sun", "1d", (-365, 730)),
]
CENTERS = {"mars": "500@499", "jupiter": "500@599", "moon": "500@301", "sun": "500@10"}


def fetch_mission_craft(now: datetime) -> list[dict]:
    import re
    from datetime import timedelta

    print("Fetching spacecraft at other worlds from Horizons...")
    fmt = "%Y-%m-%d %H:%M"
    out = []
    for hid, key, name, center, step, (before, after) in MISSION_CRAFT:
        start, stop = now + timedelta(days=before), now + timedelta(days=after)
        rows = horizons_vectors(hid, start.strftime(fmt), stop.strftime(fmt), step, center=CENTERS[center])
        for _ in range(2):  # ephemerides can end early or start late: clip to what exists
            if not isinstance(rows, str):
                break
            m_after = re.search(r"after A\.D\. (\d{4}-[A-Z]{3}-\d{2} \d{2}:\d{2})", rows)
            m_before = re.search(r"prior to A\.D\. (\d{4}-[A-Z]{3}-\d{2} \d{2}:\d{2})", rows)
            if m_after:
                stop = datetime.strptime(m_after.group(1).title(), "%Y-%b-%d %H:%M") - timedelta(hours=1)
            if m_before:
                start = datetime.strptime(m_before.group(1).title(), "%Y-%b-%d %H:%M") + timedelta(hours=1)
            if not (m_after or m_before):
                break
            rows = horizons_vectors(hid, start.strftime(fmt), stop.strftime(fmt), step, center=CENTERS[center])
        if isinstance(rows, str):
            print(f"  {key}: no data")
            continue
        out.append({"id": key, "name": name, "center": center,
                    "samples": [[round(r[0], 6), *(round(v, 10) for v in r[1:])] for r in rows]})
        print(f"  {key}: {len(rows)} samples around {center}")
    return out


CELESTRAK = "https://celestrak.org/NORAD/elements/gp.php"
# working satellites, crewed stations, and the debris clouds of three big break-ups
DEBRIS_GROUPS = [
    ("active", "active"), ("stations", "stations"),
    ("fengyun-1c-debris", "debris_fy1c"), ("iridium-33-debris", "debris_iridium"), ("cosmos-2251-debris", "debris_cosmos"),
]


DERELICTS = [27386, 33500, 22220]

OMM_KEYS = ["OBJECT_NAME", "OBJECT_ID", "EPOCH", "MEAN_MOTION", "ECCENTRICITY", "INCLINATION", "RA_OF_ASC_NODE",
            "ARG_OF_PERICENTER", "MEAN_ANOMALY", "EPHEMERIS_TYPE", "CLASSIFICATION_TYPE", "NORAD_CAT_ID",
            "ELEMENT_SET_NO", "REV_AT_EPOCH", "BSTAR", "MEAN_MOTION_DOT", "MEAN_MOTION_DDOT"]


def fetch_debris() -> dict:
    """Orbit Mean-Elements Messages from CelesTrak (NORAD data), propagated with SGP4 in the browser.

    CelesTrak refuses (HTTP 403) the same query more than once per update cycle (~2 h);
    the daily build is far below that.
    """
    print("Fetching satellites and debris from CelesTrak...")
    out: dict[str, list[dict]] = {}
    for group, key in DEBRIS_GROUPS:
        try:
            data = get_json(CELESTRAK, {"GROUP": group, "FORMAT": "json"})
        except Exception as exc:  # noqa: BLE001 - one refused group must not drop the others
            print(f"  {key}: skipped ({exc})")
            continue
        out[key] = [{k: o[k] for k in OMM_KEYS if k in o} for o in data]
        print(f"  {key}: {len(out[key])}")
    # big dead objects for the debris-removal mission: Envisat, the H-IIA stage that ADRAS-J inspected,
    # and a Zenit-2 (SL-16) upper stage
    out["derelicts"] = []
    for cat in DERELICTS:
        try:
            data = get_json(CELESTRAK, {"CATNR": cat, "FORMAT": "json"})
            out["derelicts"] += [{k: o[k] for k in OMM_KEYS if k in o} for o in data]
        except Exception as exc:  # noqa: BLE001 - the app falls back to a stored snapshot
            print(f"  derelict {cat}: skipped ({exc})")
    print(f"  derelicts: {len(out['derelicts'])}")
    return out


def fetch_spacecraft(now: datetime) -> list[dict]:
    import re
    from datetime import timedelta

    print("Fetching space telescope positions from Horizons...")
    fmt = "%Y-%m-%d %H:%M"
    out = []
    for hid, key, name, step in SPACECRAFT:
        before, after = SPACECRAFT_DAYS.get(step, (-30, 120))
        start, stop = now + timedelta(days=before), now + timedelta(days=after)
        rows = horizons_vectors(hid, start.strftime(fmt), stop.strftime(fmt), step)
        if isinstance(rows, str):  # ephemeris ends earlier: retry up to its end
            m = re.search(r"after A\.D\. (\d{4}-[A-Z]{3}-\d{2} \d{2}:\d{2})", rows)
            if m:
                end = datetime.strptime(m.group(1).title(), "%Y-%b-%d %H:%M") - timedelta(hours=1)
                rows = horizons_vectors(hid, start.strftime(fmt), end.strftime(fmt), step)
        if isinstance(rows, str):
            print(f"  {key}: no data ({rows.strip().splitlines()[-1][:100]})")
            continue
        out.append({"id": key, "name": name, "horizonsId": hid, "samples": [
            [round(r[0], 6), *(round(v, 9) for v in r[1:])] for r in rows
        ]})
        print(f"  {key}: {len(rows)} samples")
    return out


def sentry_date_to_jd(text: str) -> float:
    """'2880-03-16.99' (UTC, fractional day) to JD."""
    y, m, d = text.split("-")
    day = float(d)
    return date(int(y), int(m), int(day)).toordinal() + 1_721_424.5 + (day - int(day))


def fetch_impact_scenarios(sentry: dict[str, dict], catalog: set[str], top: int = 40) -> list[dict]:
    """Virtual impactors of the most significant Sentry objects that have an orbit in our catalog."""
    print("Fetching Sentry virtual impactors...")
    ranked = sorted((d for d in sentry if d in catalog), key=lambda d: -sentry[d]["ps"])[:top]
    out = []
    for des in ranked:
        try:
            data = get_json(SENTRY, {"des": des})
        except Exception as exc:  # noqa: BLE001
            print(f"  {des}: {exc}")
            continue
        s = data.get("summary", {})
        vis = []
        for row in data.get("data", []):
            try:
                vis.append({
                    "jd": round(sentry_date_to_jd(row["date"]), 4), "date": row["date"],
                    "ip": float(row["ip"]), "energy": float(row["energy"]),
                    "ps": float(row["ps"]), "ts": int(row["ts"]) if row.get("ts") not in (None, "") else 0,
                })
            except (KeyError, ValueError):
                continue
        # most likely first; keep the list short for the app
        vis.sort(key=lambda v: -v["ip"])
        out.append({
            "des": des, "name": s.get("fullname", des).strip(),
            "vInf": num(s.get("v_inf")), "vImp": num(s.get("v_imp")),
            "diameter": num(s.get("diameter")), "mass": num(s.get("mass")),
            "ipTotal": num(s.get("ip")), "psCum": num(s.get("ps_cum")),
            "nImp": int(s.get("n_imp") or len(vis)), "lastObs": s.get("last_obs"),
            "vis": vis[:12],
        })
    print(f"  {len(out)} objects with impact scenarios")
    return out


# Asteroids found before they hit Earth: Horizons has their trajectory down to the ground.
REAL_IMPACTS = [
    ("2008 TC3", "2008-10-04"), ("2014 AA", "2013-12-30"), ("2018 LA", "2018-05-30"),
    ("2019 MO", "2019-06-19"), ("2022 EB5", "2022-03-08"), ("2022 WJ1", "2022-11-16"),
    ("2023 CX1", "2023-02-10"), ("2024 BX1", "2024-01-18"), ("2024 RW1", "2024-09-01"),
    ("2024 XA1", "2024-11-30"),
]
FIREBALL = "https://ssd-api.jpl.nasa.gov/fireball.api"


def tdb_minus_utc_days(jd: float) -> float:
    """TDB - UTC (≈ TT - UTC) for the 2008-2026 range, in days."""
    leaps = [(2454832.5, 34), (2456109.5, 35), (2457204.5, 36), (2457754.5, 37)]  # 2009, 2012-07, 2015-07, 2017
    n = 33
    for start, value in leaps:
        if jd >= start:
            n = value
    return (n + 32.184) / 86400


def horizons_track(des: str, start: str) -> list[list[float]]:
    """Geocentric ecliptic positions (AU) from `start` until the ephemeris ends at impact.

    Coarse 10-minute samples for days, then 5-second samples for the last 3 hours
    (Horizons takes a plain count as "that many equal steps").
    Times are converted to UTC JD.
    """
    import re
    from datetime import timedelta

    def query(t0: str, t1: str, step: str) -> list[list[float]] | str:
        return horizons_vectors(f"DES={des};", t0, t1, step)

    first = query(start, (datetime.fromisoformat(start) + timedelta(days=6)).strftime("%Y-%m-%d"), "10m")
    if isinstance(first, str):
        m = re.search(r"after A\.D\. (\d{4}-[A-Z]{3}-\d{2} \d{2}:\d{2}:\d{2})", first)
        if not m:
            raise RuntimeError(f"{des}: {first.strip().splitlines()[-1]}")
        end = datetime.strptime(m.group(1).title(), "%Y-%b-%d %H:%M:%S")
        coarse = query(start, (end - timedelta(hours=3)).strftime("%Y-%m-%d %H:%M"), "10m")
        fine = query((end - timedelta(hours=3)).strftime("%Y-%m-%d %H:%M"), (end - timedelta(seconds=1)).strftime("%Y-%m-%d %H:%M:%S"), "2160")  # 2160 equal steps = 5 s
        if isinstance(coarse, str) or isinstance(fine, str):
            raise RuntimeError(f"{des}: track query failed")
        rows = coarse + fine
    else:
        rows = first
    out = []
    for jd_tdb, x, y, z in rows:
        out.append([round(jd_tdb - tdb_minus_utc_days(jd_tdb), 7), x, y, z])
    return out


def fetch_fireballs() -> list[dict]:
    """All CNEOS fireballs with a location since 2008, in one request."""
    data = get_json(FIREBALL, {"date-min": "2008-01-01", "req-loc": "true"})
    idx = {f: n for n, f in enumerate(data["fields"])}
    out = []
    for r in data.get("data", []):
        out.append({
            "date": r[idx["date"]],
            "lat": float(r[idx["lat"]]) * (1 if r[idx["lat-dir"]] == "N" else -1),
            "lon": float(r[idx["lon"]]) * (1 if r[idx["lon-dir"]] == "E" else -1),
            "alt": num(r[idx["alt"]]), "vel": num(r[idx["vel"]]), "energyKt": num(r[idx["impact-e"]]),
        })
    return out


def fetch_real_impacts(fireballs: list[dict]) -> list[dict]:
    print("Fetching real impacts (Horizons tracks, CNEOS fireballs)...")
    out = []
    for des, start in REAL_IMPACTS:
        try:
            track = horizons_track(des, start)
        except Exception as exc:  # noqa: BLE001
            print(f"  {des}: {exc}")
            continue
        end_jd = track[-1][0]
        day = datetime(2000, 1, 1) + timedelta_days(end_jd - 2451544.5)
        # the fireball record within 2 hours of the end of the track, if the sensors saw it
        fireball = None
        for f in fireballs:
            dt = abs((datetime.fromisoformat(f["date"]) - day).total_seconds())
            if dt < 7200 and (fireball is None or dt < fireball[0]):
                fireball = (dt, f)
        fireball = fireball[1] if fireball else None
        sb = get_json("https://ssd-api.jpl.nasa.gov/sbdb.api", {"sstr": des, "discovery": "true", "phys-par": "true"})
        h = None
        for par in sb.get("phys_par", []):
            if par.get("name") == "H":
                h = num(par.get("value"))
        out.append({
            "des": des, "track": [[r[0], round(r[1], 12), round(r[2], 12), round(r[3], 12)] for r in track],
            "fireball": fireball, "h": h, "discovery": (sb.get("discovery") or {}).get("date"),
        })
        print(f"  {des}: {len(track)} samples, fireball {'yes' if fireball else 'no'}")
    return out


def timedelta_days(days: float):
    from datetime import timedelta
    return timedelta(days=days)


# major moons: Horizons id, key, parent planet, mean radius km
MOONS = [
    ("401", "phobos", "mars", 11.08), ("402", "deimos", "mars", 6.2),
    ("501", "io", "jupiter", 1821.6), ("502", "europa", "jupiter", 1560.8),
    ("503", "ganymede", "jupiter", 2634.1), ("504", "callisto", "jupiter", 2410.3),
    ("601", "mimas", "saturn", 198.2), ("602", "enceladus", "saturn", 252.1),
    ("603", "tethys", "saturn", 531.1), ("604", "dione", "saturn", 561.4),
    ("605", "rhea", "saturn", 763.8), ("606", "titan", "saturn", 2574.7),
    ("608", "iapetus", "saturn", 734.5),
    ("705", "miranda", "uranus", 235.8), ("701", "ariel", "uranus", 578.9),
    ("702", "umbriel", "uranus", 584.7), ("703", "titania", "uranus", 788.9),
    ("704", "oberon", "uranus", 761.4),
    ("801", "triton", "neptune", 1353.4),
]
PLANET_IDS = {"mars": "499", "jupiter": "599", "saturn": "699", "uranus": "799", "neptune": "899"}


def fetch_moons(ref_jd: float) -> list[dict]:
    """Planet-centred osculating elements (ecliptic J2000) at the reference epoch."""
    print("Fetching moon orbits from Horizons...")
    out = []
    for hid, key, parent, radius in MOONS:
        text = get_json(HORIZONS, {
            "format": "json", "COMMAND": f"'{hid}'", "EPHEM_TYPE": "ELEMENTS",
            "CENTER": f"'500@{PLANET_IDS[parent]}'", "TLIST": f"'{ref_jd}'", "REF_PLANE": "ECLIPTIC",
            "REF_SYSTEM": "J2000", "OUT_UNITS": "AU-D", "CSV_FORMAT": "YES",
        })["result"]
        if "$$SOE" not in text:
            print(f"  {key}: no data")
            continue
        row = [p.strip() for p in text.split("$$SOE")[1].split("$$EOE")[0].strip().split(",")]
        ec, inc, om, w, n, ma, a = (float(row[i]) for i in (2, 4, 5, 6, 8, 9, 11))
        out.append({
            "id": key, "parent": parent, "radiusKm": radius,
            "a": a, "e": ec, "i": math.radians(inc), "node": math.radians(om), "peri": math.radians(w),
            "m0": math.radians(ma), "n": math.radians(n), "epoch": ref_jd,
        })
    print(f"  {len(out)} moons")
    return out


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    jd_now = now.timestamp() / 86400.0 + 2440587.5
    ref_jd = math.floor(jd_now - 0.5) + 0.5  # last midnight UTC

    sbdb = fetch_sbdb_info()
    records, info, count = fetch_neos(ref_jd, sbdb)
    approaches = fetch_approaches()
    sentry = fetch_sentry()
    info["sentry"] = {des: sentry[des] for des in info["pdes"] if des in sentry}
    impacts = fetch_impact_scenarios(sentry, set(info["pdes"]))
    (OUT_DIR / "impacts.json").write_text(json.dumps(impacts, separators=(",", ":")), encoding="utf-8")
    fireballs = fetch_fireballs()
    print(f"  {len(fireballs)} fireballs with locations")
    real = fetch_real_impacts(fireballs)
    (OUT_DIR / "real_impacts.json").write_text(json.dumps(real, separators=(",", ":")), encoding="utf-8")
    chelyabinsk = next((f for f in fireballs if f["date"].startswith("2013-02-15 03:")), None)
    if chelyabinsk:
        (OUT_DIR / "chelyabinsk_fireball.json").write_text(json.dumps(chelyabinsk), encoding="utf-8")
    moons = fetch_moons(ref_jd)
    (OUT_DIR / "moons.json").write_text(json.dumps(moons, separators=(",", ":")), encoding="utf-8")
    try:
        (OUT_DIR / "debris.json").write_text(json.dumps(fetch_debris(), separators=(",", ":")), encoding="utf-8")
    except Exception as exc:  # noqa: BLE001 - keep the rest of the data; the app hides an empty layer
        print(f"  CelesTrak unavailable ({exc}); satellites layer skipped")
    spacecraft = fetch_spacecraft(now)
    (OUT_DIR / "mission_craft.json").write_text(json.dumps(fetch_mission_craft(now), separators=(",", ":")), encoding="utf-8")
    (OUT_DIR / "deep_space.json").write_text(json.dumps(fetch_deep_space(), separators=(",", ":")), encoding="utf-8")
    (OUT_DIR / "spacecraft.json").write_text(json.dumps(spacecraft, separators=(",", ":")), encoding="utf-8")

    (OUT_DIR / "neo.bin").write_bytes(records)
    (OUT_DIR / "neo_info.json").write_text(json.dumps(info, separators=(",", ":")), encoding="utf-8")
    (OUT_DIR / "approaches.json").write_text(json.dumps(approaches, indent=1), encoding="utf-8")
    (OUT_DIR / "meta.json").write_text(json.dumps({
        "refJd": ref_jd,
        "count": count,
        "stride": 8,
        "updated": now.isoformat(timespec="seconds"),
        "source": "MPC NEA orbits, JPL SBDB, CNEOS CAD, CNEOS Sentry",
    }, indent=1), encoding="utf-8")
    print(f"Done: {OUT_DIR}")


if __name__ == "__main__":
    main()
