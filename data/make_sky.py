"""Split the NASA Tycho star map into crisp point stars and a soft Milky Way glow.

Stretched over the whole sky, each star of the 2880x1440 map covers several screen
pixels and shows up as a square. Here every star is found as a local brightness peak
and stored as a point (RA, Dec, brightness, colour); the map with the stars removed
becomes the background glow.

Input:  public/textures/stars.jpg (RA 0h at the centre, RA growing to the right)
Output: public/data/sky_stars.json, public/textures/milkyway.jpg
Run:    python data/make_sky.py   (needs Pillow and NumPy)
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "textures" / "stars.jpg"
STARS_OUT = ROOT / "public" / "data" / "sky_stars.json"
GLOW_OUT = ROOT / "public" / "textures" / "milkyway.jpg"
MAX_STARS = 9000


def main() -> None:
    img = Image.open(SRC).convert("RGB")
    w, h = img.size
    rgb = np.asarray(img, dtype=np.float32)
    lum = rgb.mean(axis=2)

    # background = what remains after a median filter wipes out point-like stars
    glow = img.filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.GaussianBlur(2))
    bg = np.asarray(glow, dtype=np.float32).mean(axis=2)
    excess = lum - bg

    # local maxima in a 3x3 window that stand out from the background
    pad = np.pad(excess, 1, mode="edge")
    neigh = np.stack([pad[dy:dy + h, dx:dx + w] for dy in range(3) for dx in range(3) if (dy, dx) != (1, 1)])
    peaks = (excess > neigh.max(axis=0)) & (excess > 18)
    ys, xs = np.nonzero(peaks)
    flux = np.array([excess[max(0, y - 1):y + 2, max(0, x - 1):x + 2].clip(0).sum() for y, x in zip(ys, xs)])
    order = np.argsort(-flux)[:MAX_STARS]

    stars = []
    fmax = float(flux[order[0]])
    for i in order:
        y, x = int(ys[i]), int(xs[i])
        col = rgb[max(0, y - 1):y + 2, max(0, x - 1):x + 2].reshape(-1, 3).max(axis=0)
        col = col / max(col.max(), 1)
        ra = ((x + 0.5) / w - 0.5) * 360 % 360
        dec = 90 - (y + 0.5) / h * 180
        b = float(flux[i]) / fmax
        stars.append([round(ra, 3), round(dec, 3), round(b, 4), *(round(float(c), 2) for c in col)])

    STARS_OUT.parent.mkdir(parents=True, exist_ok=True)
    STARS_OUT.write_text(json.dumps(stars, separators=(",", ":")), encoding="utf-8")
    glow.save(GLOW_OUT, quality=85)
    print(f"{len(stars)} stars -> {STARS_OUT.name}; glow -> {GLOW_OUT.name}")


if __name__ == "__main__":
    main()
