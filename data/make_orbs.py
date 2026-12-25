"""Little pictures of the Sun, the planets and the Moon for the "Куда" list, drawn from the app's own maps.
Each is a sphere lit from the upper left; run again after changing a map in public/textures."""
from pathlib import Path

import numpy as np
from PIL import Image

TEX = Path(__file__).resolve().parent.parent / "public" / "textures"
OUT = TEX / "orbs"
N = 480  # drawn large, saved small
SIZE = 120
# map, longitude in the middle (0..1 of the map), tilt of the axis, degrees, gain
BODIES = {
    "mercury": ("mercury.jpg", 0.3, 0, 1.25), "venus": ("venus_clouds.jpg", 0.4, 8, 1.05), "earth": ("earth_day.jpg", 0.55, 23, 1.45),
    "moon": ("moon.jpg", 0.5, 5, 1.3), "mars": ("mars.jpg", 0.3, 25, 1.3), "jupiter": ("jupiter.jpg", 0.72, 3, 1.15),
    "saturn": ("saturn.jpg", 0.4, 20, 1.05), "uranus": (None, 0, 0, 1.0), "neptune": ("neptune.jpg", 0.4, 28, 1.2), "sun": (None, 0, 0, 1.0),
}


def sample(img: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    h, w = img.shape[:2]
    return img[np.clip((v * h).astype(int), 0, h - 1), (u * w).astype(int) % w]


def noise(shape: tuple[int, int], rng: np.random.Generator) -> np.ndarray:
    out = np.zeros(shape)
    for k, a in ((12, 0.5), (28, 0.3), (60, 0.2)):
        small = Image.fromarray((rng.random((k, k)) * 255).astype("uint8"))
        out += a * np.asarray(small.resize(shape, Image.BICUBIC), float) / 255
    return out


def draw(name: str) -> Image.Image:
    file, lon, tilt, gain = BODIES[name]
    radius = {"saturn": 0.55, "sun": 0.74}.get(name, 0.9)
    y, x = np.mgrid[0:N, 0:N]
    x, y = (x + 0.5) / N * 2 - 1, 1 - (y + 0.5) / N * 2
    a = np.radians(tilt)
    xr, yr = x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a)
    flat = {"saturn": 0.9, "jupiter": 0.94}.get(name, 1.0)
    px, py = xr / radius, yr / radius / flat
    r = np.hypot(px, py)
    z = np.sqrt(np.clip(1 - r * r, 0, 1))
    alpha = np.clip((1 - r) * N * radius / 2 / 1.5, 0, 1)
    rgb = np.zeros((N, N, 3))
    if name == "sun":
        heat = np.clip(0.45 + 0.75 * noise((N, N), np.random.default_rng(3)) * (0.5 + 0.5 * z), 0, 1)[..., None]
        rgb = np.where(heat < 0.7, np.array([1, 0.45, 0.06]) + (heat - 0.4) / 0.3 * np.array([0, 0.25, 0.1]), np.array([1, 0.7, 0.16]) + (heat - 0.7) / 0.3 * np.array([0, 0.25, 0.5]))
        halo = np.clip(1 - (r - 1) / 0.33, 0, 1) ** 2.2 * 0.75
        rgb = np.where((r > 1)[..., None], np.array([1, 0.6, 0.18]), np.clip(rgb, 0, 1))
        alpha = np.maximum(alpha, np.where(r > 1, halo, 0))
    else:
        if file:
            tex = np.asarray(Image.open(TEX / file).convert("RGB").resize((2048, 1024), Image.LANCZOS), float) / 255
            tip = np.radians(12 if name in ("saturn", "jupiter") else 6)  # seen from slightly above the equator
            yy, zz = py * np.cos(tip) + z * np.sin(tip), z * np.cos(tip) - py * np.sin(tip)
            u = (lon + np.arctan2(px, zz) / (2 * np.pi)) % 1
            rgb = sample(tex, u, np.arccos(np.clip(yy, -1, 1)) / np.pi) ** 2.2
        else:
            rgb = np.array([0.36, 0.72, 0.76]) * (0.9 + 0.1 * py)[..., None]
        light = np.array([-0.52, 0.5, 0.69])
        lx, ly = px * np.cos(a) - py * np.sin(a), px * np.sin(a) + py * np.cos(a)
        lum = np.clip(lx * light[0] + ly * light[1] + z * light[2], 0, 1) ** 0.8
        rgb = np.clip(rgb * (gain * 1.25 * lum + 0.03)[..., None], 0, 1) ** (1 / 2.2)
        rim = {"earth": (0.35, 0.65, 1), "venus": (1, 0.9, 0.7), "uranus": (0.7, 1, 1), "neptune": (0.4, 0.6, 1), "mars": (1, 0.7, 0.5)}.get(name)
        if rim:
            rgb = np.clip(rgb + np.array(rim) * ((1 - z) ** 3 * 0.55 * lum)[..., None], 0, 1)
    if name == "saturn":
        open_ = 0.3  # how far the rings are open
        d = np.hypot(xr, yr / open_) / radius
        density = np.select([d < 1.24, d < 1.53, d < 1.95, d < 2.03, d < 2.27], [0, 0.3, 0.95, 0.12, 0.75], 0.0)
        shade = 0.86 + 0.14 * np.sin(d * 60)
        ring = np.array([0.88, 0.78, 0.6]) * shade[..., None]
        shown = density * np.where((yr > 0) & (r < 1), 0, 1)  # the far half goes behind the globe
        shown = np.where((yr > 0) & (d > 1.24) & (r >= 1) & (x > 0.12) & (r < 1.25), shown * 0.35, shown)
        rgb = rgb * (1 - shown[..., None]) + ring * shown[..., None]
        alpha = np.maximum(alpha, shown)
    rgba = np.dstack([rgb, alpha])
    pre = np.dstack([rgba[..., :3] * rgba[..., 3:], rgba[..., 3]])
    small = np.dstack([np.asarray(Image.fromarray(pre[..., k].astype("float32")).resize((SIZE, SIZE), Image.LANCZOS)) for k in range(4)])
    al = np.clip(small[..., 3:], 0, 1)
    out = np.dstack([np.where(al > 0.004, small[..., :3] / np.maximum(al, 0.004), 0), al])
    return Image.fromarray((np.clip(out, 0, 1) * 255).round().astype("uint8"), "RGBA")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for body in BODIES:
        draw(body).save(OUT / f"{body}.webp", quality=88, method=6)
    print(sum(f.stat().st_size for f in OUT.iterdir()), "bytes")
