"""Fill the never-imaged (black) parts of partial moon maps with a plausible surface.

Voyager 2 saw only the sunlit southern halves of the Uranian moons (1986) and part of
Triton (1989); NASA's maps leave the rest black, which looks like a moon cut in half.
Each unknown point takes the surface of its antipode (longitude + 180°, latitude mirrored),
which on these moons is mostly inside the imaged south; what is still unknown takes the
point mirrored across the equator, and anything left a mean colour. The seams are blended.
This is a reconstruction for the look of the globe, not a map: the card says so.
Keeps the originals in moons/original/.
Run: python data/fill_moon_maps.py
"""

from pathlib import Path
import shutil

import numpy as np
from PIL import Image, ImageFilter

DIR = Path(__file__).resolve().parent.parent / "public" / "textures" / "moons"
PARTIAL = ["ariel", "miranda", "oberon", "titania", "umbriel", "triton"]


def blur(mask: np.ndarray, r: float) -> np.ndarray:
    return np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255


for name in PARTIAL:
    src = DIR / f"{name}.jpg"
    orig = DIR / "original" / f"{name}.jpg"
    if not orig.exists():
        shutil.copy(src, orig)
    img = np.asarray(Image.open(orig).convert("RGB"), dtype=np.float32)
    h, w = img.shape[:2]
    lum = img.mean(axis=2)
    unknown = np.asarray(Image.fromarray((lum < 10).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(7))) > 0
    known = ~unknown
    # take surface only from well inside the imaged part: its ragged edge is dark and smeared
    src_ok = ~(np.asarray(Image.fromarray(unknown.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(15))) > 0)
    # candidate sources, in order: the antipode (latitude flipped, longitude half a turn round),
    # the mirror across the equator, then the imaged band moved round in longitude and down in
    # latitude, so even the equatorial gap gets real-looking terrain
    cands = [(img[::-1], src_ok[::-1])]
    cands[0] = (np.roll(cands[0][0], w // 2, axis=1), np.roll(cands[0][1], w // 2, axis=1))
    cands.append((img[::-1], src_ok[::-1]))
    for dy in (-h // 6, -h // 4, -h // 3, h // 6, h // 4):
        for dx in (w // 4, w // 2, 3 * w // 4):
            cands.append((np.roll(np.roll(img, dy, axis=0), dx, axis=1), np.roll(np.roll(src_ok, dy, axis=0), dx, axis=1)))
    mean = img[known].mean(axis=0)
    fill = np.broadcast_to(mean, img.shape).copy()
    done = np.zeros((h, w), bool)
    for c_img, c_ok in cands:
        take = ~done & c_ok
        fill[take] = c_img[take]
        done |= take
    mirr_ok = known[::-1]
    anti_ok = np.roll(known[::-1], w // 2, axis=1)
    # match the brightness of the imaged part, then blend the edge
    m = blur(unknown.astype(np.float32), 5)[..., None]
    out = img * (1 - m) + fill * m
    Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(src, quality=88)
    print(f"{name}: {unknown.mean() * 100:.0f}% never imaged; "
          f"{(unknown & anti_ok).mean() * 100:.0f}% filled from the antipode, "
          f"{(unknown & ~anti_ok & mirr_ok).mean() * 100:.0f}% from the mirror")
