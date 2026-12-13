"""Fill the never-imaged (black) parts of partial moon maps with a flat mean surface colour.

Voyager 2 saw only the sunlit southern halves of the Uranian moons (1986) and part of
Triton (1989); NASA's maps leave the rest black. Keeps the originals in moons/original/.
Run: python data/fill_moon_maps.py
"""

from pathlib import Path
import shutil

import numpy as np
from PIL import Image, ImageFilter

DIR = Path(__file__).resolve().parent.parent / "public" / "textures" / "moons"
PARTIAL = ["ariel", "miranda", "oberon", "titania", "umbriel", "triton"]

for name in PARTIAL:
    src = DIR / f"{name}.jpg"
    orig = DIR / "original" / f"{name}.jpg"
    if not orig.exists():
        shutil.copy(src, orig)
    img = np.asarray(Image.open(orig).convert("RGB"), dtype=np.float32)
    lum = img.mean(axis=2)
    unknown = np.asarray(Image.fromarray((lum < 10).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(5))) > 0
    mean = img[~unknown].mean(axis=0) * 0.8
    rng = np.random.default_rng(1)
    noise = rng.normal(0, 4, img.shape[:2])[..., None]
    fill = np.clip(mean + noise, 0, 255)
    mask = np.asarray(Image.fromarray(unknown.astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(6)), dtype=np.float32)[..., None] / 255
    out = img * (1 - mask) + fill * mask
    Image.fromarray(out.astype(np.uint8)).save(src, quality=88)
    print(f"{name}: {unknown.mean() * 100:.0f}% of the map was never imaged")
