"""Normal maps for Mars, the Moon and Mercury from spacecraft altimetry, so craters catch the light.

Sources (public domain), 16 pixels per degree, put them in data/hd_cache/:
  mola16.img   MGS MOLA    https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.img
  lola16.img   LRO LOLA    https://pds-geosciences.wustl.edu/lro/lro-l-lola-3-rdr-v1/lrolol_1xxx/data/lola_gdr/cylindrical/img/ldem_16.img
  mercury.tif  MESSENGER   https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mercury_Messenger_USGS_DEM_Global_665m_v2.tif
Heights start at longitude 0; the colour maps have it in the middle, hence the half turn. The shift is
checked against the colour map and printed.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "hd_cache"
OUT = ROOT / "public" / "textures" / "hd"
# metres per count, radius in metres, how much the slopes are exaggerated
BODIES = {"mars": (1.0, 3_389_500, 5.0), "moon": (0.5, 1_737_400, 2.6), "mercury": (1.0, 2_439_700, 3.0)}


def heights(body: str) -> np.ndarray:
    if body == "mars":
        a = np.fromfile(CACHE / "mola16.img", ">i2").reshape(2880, 5760)
    elif body == "moon":
        a = np.fromfile(CACHE / "lola16.img", "<i2").reshape(2880, 5760)
    else:
        a = np.memmap(CACHE / "mercury.tif", "<i2", "r", offset=92981, shape=(11520, 23040))[1::4, 1::4]
    return np.roll(np.asarray(a, np.float32) * BODIES[body][0], 2880, axis=1)


def check(body: str, h: np.ndarray) -> None:
    """Longitude shift (degrees) at which the relief best matches the shading in the colour map."""
    small = np.asarray(Image.fromarray(h).resize((1440, 720), Image.BOX))[160:560]
    c = np.asarray(Image.open(OUT / f"{body}.jpg").convert("L").resize((1440, 720), Image.BOX), np.float32)[160:560]
    def hp(a):
        b = np.asarray(Image.fromarray(a).resize((90, 25), Image.BOX).resize((1440, 400), Image.BILINEAR))
        d = a - b
        return (d - d.mean()) / d.std()
    best = []
    for g in (small, np.gradient(small, axis=1), np.gradient(small, axis=0)):
        f = np.fft.irfft(np.fft.rfft(hp(g), axis=1).conj() * np.fft.rfft(hp(c), axis=1), axis=1).sum(0) / g.size
        k = int(np.abs(f).argmax())
        best.append((round(float(abs(f[k])), 3), ((k + 720) % 1440 - 720) / 4))
    print(body, "best match (correlation, shift in degrees):", max(best))


def normals(body: str, h: np.ndarray, w: int) -> Image.Image:
    _, radius, gain = BODIES[body]
    n = w // 2
    h = np.asarray(Image.fromarray(h).resize((w, n), Image.BOX if w < 3000 else Image.LANCZOS))
    lat = np.pi / 2 - (np.arange(n) + 0.5) / n * np.pi
    step = np.pi / n * radius
    east = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * step * np.maximum(np.cos(lat), 0.08))[:, None]
    north = -np.gradient(h, axis=0) / step
    v = np.stack([-east * gain, -north * gain, np.ones_like(h)], -1)
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    return Image.fromarray(np.clip(v * 127.5 + 128, 0, 255).astype(np.uint8))


for body in BODIES:
    h = heights(body)
    check(body, h)
    normals(body, h, 4096).save(OUT / f"{body}_n.webp", quality=82, method=4)
    normals(body, h, 2048).save(OUT / f"{body}_n2k.webp", quality=82, method=4)
