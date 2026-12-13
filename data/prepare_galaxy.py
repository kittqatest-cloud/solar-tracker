"""Prepare the Milky Way texture for the start screen from ESA's Gaia map of our Galaxy.

Source: "The best Milky Way map by Gaia", ESA/Gaia/DPAC, Stefan Payne-Wardenaar,
CC BY-SA 3.0 IGO (https://www.esa.int/ESA_Multimedia/Images/2025/01/The_best_Milky_Way_map_by_Gaia).
The derived texture keeps that licence. Face-on view, the Sun at 6 o'clock from the centre,
about 0.19 of the image width away from it.

Changes: scaled to 3072 px, colour saturation and contrast raised a little, stars sharpened, the
over-exposed core compressed and nudged toward white, a soft fade at the edge.
Output: public/textures/galaxy.jpg (and galaxy_2k.jpg for phones and tablets)
Run:    python -I data/prepare_galaxy.py [path to the downloaded 5000 px jpg]
"""

import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

SRC = ("https://media.esa.int/legacy/web/images/esa_multimedia/images/2025/01/"
       "the_best_milky_way_map_by_gaia/26530986-1-eng-GB/The_best_Milky_Way_map_by_Gaia.jpg")
OUT = Path(__file__).resolve().parent.parent / "public" / "textures" / "galaxy.jpg"
SIZE = 3072


def main() -> None:
    if len(sys.argv) > 1:
        src = Path(sys.argv[1])
    else:
        src = Path(__file__).resolve().parent / "gaia_milky_way.jpg"
        if not src.exists():
            req = urllib.request.Request(SRC, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=300) as resp:
                src.write_bytes(resp.read())
    img = Image.open(src).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)
    img = ImageEnhance.Color(img).enhance(1.45)
    img = ImageEnhance.Contrast(img).enhance(1.08)
    img = img.filter(ImageFilter.UnsharpMask(radius=1.5, percent=90, threshold=3))  # crisper stars
    a = np.asarray(img, np.float32) / 255
    # the bulge is blown out to a flat cream blob: compress the highlights (soft knee) so the bar
    # and the inner ring show, and pull its colour a little toward neutral white
    lum = a.mean(-1, keepdims=True)
    core = np.clip((lum - 0.4) / 0.35, 0, 1)
    a = np.clip(a * (1 + 0.15 * (1 - core)), 0, None)  # a little brighter arms and stars
    lum = a.mean(-1, keepdims=True)
    knee = 0.58
    over = np.clip(lum - knee, 0, None)
    lum2 = np.where(lum > knee, knee + over / (1 + 1.6 * over), lum)
    a = a * (lum2 / np.maximum(lum, 1e-4))
    a = a * (1 - 0.3 * core) + a.mean(-1, keepdims=True) * 0.3 * core
    # local contrast in the bulge, so the bar stands out of the glow
    hp = a - np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(25)), np.float32) / 255
    a = np.clip(a + 0.9 * hp * core, 0, 1) * 255
    # fade the square edge to black so the plane has no visible border in 3D
    y, x = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    r = np.hypot(x - SIZE / 2, y - SIZE / 2) / (SIZE / 2)
    a *= np.clip((1.0 - r) / 0.12, 0, 1)[..., None]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    final = Image.fromarray(a.astype(np.uint8))
    final.save(OUT, quality=84)
    # phones and tablets: a lighter copy, so the start screen fits in their graphics memory
    final.resize((2048, 2048), Image.LANCZOS).save(OUT.with_name("galaxy_2k.jpg"), quality=84)
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
