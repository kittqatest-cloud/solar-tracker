"""Detailed (4096 x 2048) surface maps, loaded by the app only when the camera comes close.

Sources (see public/textures/CREDITS.md):
  - Solar System Scope textures, CC BY 4.0 (Mercury, Venus, Mars, Jupiter, Saturn, Neptune, Earth's clouds)
  - NASA SVS CGI Moon Kit, LRO (the Moon), public domain
  - USGS Astrogeology global mosaics (Io, Europa, Ganymede, Callisto, Titan, Triton), public domain
  - NASA/JPL/Space Science Institute Cassini colour maps on Wikimedia Commons (Mimas, Enceladus, Tethys,
    Dione, Rhea, Iapetus), public domain

Every new map is lined up with the map the app already uses for that body (public/textures), which the
app orients correctly: a cross-correlation of their albedo features finds the longitude shift and whether
the new one is mirrored. Where the match is weak (an old map with blank areas, a hazy Titan) the known
layout of the source decides: USGS and Cassini maps run 0-360° east with 180° in the middle, so they move
by half a turn; Solar System Scope maps already have 0° in the middle. Black-and-white mosaics take their colour from the old map, so a moon keeps its tint
and only gains detail.

Downloads (about 1 GB) are cached in data/hd_cache/ (git-ignored).
Output: public/textures/hd/<id>.jpg
Run:    python -I data/fetch_hd_maps.py [id ...]
"""

import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(__file__).resolve().parent / "hd_cache"
OUT = ROOT / "public" / "textures" / "hd"
W, H = 4096, 2048

SSS = "https://www.solarsystemscope.com/textures/download/"
USGS = "https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/"
COMMONS = "https://commons.wikimedia.org/wiki/Special:FilePath/"

# id: (url, the app's current map to line up with and take colour from, or None)
SOURCES: dict[str, tuple[str, str | None]] = {
    "mercury": (SSS + "8k_mercury.jpg", None),
    "venus": (SSS + "8k_venus_surface.jpg", "venus.jpg"),
    "mars": (SSS + "8k_mars.jpg", "mars.jpg"),
    "jupiter": (SSS + "8k_jupiter.jpg", None),  # the cloud bands move; no fixed longitudes to match
    "saturn": (SSS + "8k_saturn.jpg", None),
    "neptune": (SSS + "2k_neptune.jpg", None),
    "earth_clouds": (SSS + "8k_earth_clouds.jpg", None),
    "moon": ("https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_poles_4k.tif", "moon.jpg"),
    "io": (USGS + "Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif", "moons/io.jpg"),
    "europa": (USGS + "Europa_Voyager_GalileoSSI_global_mosaic_500m.tif", "moons/europa.jpg"),
    "ganymede": (USGS + "Ganymede_Voyager_GalileoSSI_Global_ClrMosaic_1435m.tif", "moons/ganymede.jpg"),
    "callisto": (USGS + "Callisto_Voyager_GalileoSSI_global_mosaic_1km.tif", "moons/callisto.jpg"),
    "titan": (USGS + "Titan_ISS_P19658_Mosaic_Global_4km.tif", "moons/titan.jpg"),
    "triton": (USGS + "Triton_Voyager2_ClrMosaic_GlobalFill_600m.tif", "moons/triton.jpg"),
    "mimas": (COMMONS + "Mimas_Color_Map.jpg?width=4096", "moons/mimas.jpg"),
    "enceladus": (COMMONS + "Enceladus_Color_Map.jpg?width=4096", "moons/enceladus.jpg"),
    "tethys": (COMMONS + "Tethys_Color_Map.jpg?width=4096", "moons/tethys.jpg"),
    "dione": (COMMONS + "Dione_Color_Map.jpg?width=4096", "moons/dione.jpg"),
    "rhea": (COMMONS + "Rhea_Color_Map.jpg?width=4096", "moons/rhea.jpg"),
    "iapetus": (COMMONS + "Iapetus_Color_Map.jpg?width=4096", "moons/iapetus.jpg"),
}


def download(url: str, body: str) -> Path:
    CACHE.mkdir(exist_ok=True)
    # short names: the full mosaic names push Windows paths past 260 characters
    path = CACHE / (body + Path(url.split("?")[0]).suffix)
    if not path.exists():
        print(f"  downloading {url} ...", flush=True)
        req = urllib.request.Request(url, headers={"User-Agent": "solar-tracker/0.1 (hobby project)"})
        tmp = path.with_suffix(path.suffix + ".part")
        with urllib.request.urlopen(req, timeout=300) as resp, open(tmp, "wb") as f:
            while chunk := resp.read(1 << 20):
                f.write(chunk)
        tmp.rename(path)
    return path


def load_rgb(path: Path) -> np.ndarray:
    img = Image.open(path)
    if img.mode in ("I;16", "I;16B", "I", "F"):
        a = np.asarray(img, np.float32)
        lo, hi = np.percentile(a[a > 0], [0.5, 99.5]) if (a > 0).any() else (0, 1)
        img = Image.fromarray((np.clip((a - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8))
    img = img.convert("RGB")
    if img.size[0] > 2 * W:
        img.thumbnail((2 * W, 2 * H), Image.BILINEAR)  # cheap first step for the huge mosaics
    return np.asarray(img.resize((W, H), Image.LANCZOS), np.float32) / 255


def detail(rgb: np.ndarray) -> np.ndarray:
    """Albedo features (a band-pass of the luminance), 720 x 360, for lining maps up."""
    g = Image.fromarray((rgb.mean(-1) * 255).astype(np.uint8)).resize((720, 360), Image.BILINEAR)
    a = np.asarray(g.filter(ImageFilter.GaussianBlur(4)), np.float32)
    b = np.asarray(g.filter(ImageFilter.GaussianBlur(40)), np.float32)
    d = a - b
    d[:60] = d[-60:] = 0  # polar regions are stretched and often missing
    return d


def align(new: np.ndarray, ref: np.ndarray, fallback_deg: float) -> tuple[np.ndarray, str]:
    """Shift (and mirror if needed) new so its longitudes match ref."""
    r = detail(ref)
    best = (-np.inf, 0, False)
    scores = []
    for mirror in (False, True):
        n = detail(new[:, ::-1] if mirror else new)
        corr = np.fft.ifft(np.fft.fft(r, axis=1) * np.conj(np.fft.fft(n, axis=1)), axis=1).real.sum(0)
        corr /= np.linalg.norm(r) * np.linalg.norm(n) + 1e-9
        k = int(np.argmax(corr))
        scores.append(corr.max())
        if corr[k] > best[0]:
            best = (corr[k], k, mirror)
    score, k, mirror = best
    if score < 0.3:  # no reliable match: fall back to the source's known layout
        return np.roll(new, round(fallback_deg / 360 * W), axis=1), f"weak match (corr={score:.2f}), shifted by the layout: {fallback_deg}°"
    out = new[:, ::-1] if mirror else new
    out = np.roll(out, k * W // 720, axis=1)
    return out, f"shift {k / 2:.1f}° mirror={mirror} corr={score:.2f} (other orientation {min(scores):.2f})"


def colourise(new: np.ndarray, ref: np.ndarray) -> np.ndarray:
    """Detail from new, colour from ref (for black-and-white mosaics)."""
    lum = new.mean(-1, keepdims=True)
    blur = np.asarray(Image.fromarray((ref * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(10)), np.float32) / 255
    chroma = blur / (blur.mean(-1, keepdims=True) + 1e-3)
    out = lum * chroma
    return np.clip(out * (ref.mean() / max(out.mean(), 1e-3)), 0, 1)


def is_grey(a: np.ndarray) -> bool:
    return float(np.abs(a - a.mean(-1, keepdims=True)).mean()) < 0.01


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    ids = sys.argv[1:] or list(SOURCES)
    for body in ids:
        url, ref_name = SOURCES[body]
        print(body, flush=True)
        try:
            new = load_rgb(download(url, body))
        except Exception as exc:  # noqa: BLE001
            print(f"  FAILED: {exc}")
            continue
        if ref_name:
            ref = np.asarray(Image.open(ROOT / "public" / "textures" / ref_name).convert("RGB").resize((W, H), Image.BICUBIC), np.float32) / 255
            new, note = align(new, ref, 0.0 if url.startswith(SSS) else 180.0)
            print("  " + note)
            if is_grey(new):
                new = colourise(new, ref)
                print("  coloured from the current map")
        Image.fromarray((new * 255).astype(np.uint8)).save(OUT / f"{body}.jpg", quality=85, optimize=True)
        print(f"  wrote hd/{body}.jpg ({(OUT / f'{body}.jpg').stat().st_size // 1024} KB)", flush=True)


if __name__ == "__main__":
    main()
