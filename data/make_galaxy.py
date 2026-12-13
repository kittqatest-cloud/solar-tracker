"""Paint a face-on Milky Way for the start screen, in the warm style of ESA's Gaia visualisations.

Structure after the published picture of our Galaxy: a bar ~27° from the Sun-centre line,
two major arms (Perseus, Scutum-Centaurus) and two minor ones, logarithmic spirals with a
~12° pitch, dust lanes on the inner edges of the arms, clumpy star-forming regions, a disc
about 100,000 light-years across. Illustrative, not a map.

Output: public/textures/galaxy.jpg (2048 x 2048, the disc spans 110,000 ly edge to edge)
Run:    python data/make_galaxy.py
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

N = 2048
HALF = 55.0  # thousand light-years from the centre to the image edge
OUT = Path(__file__).resolve().parent.parent / "public" / "textures" / "galaxy.jpg"
rng = np.random.default_rng(7)


def value_noise(n: int, cells: int) -> np.ndarray:
    grid = rng.random((cells + 1, cells + 1))
    img = Image.fromarray((grid * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC)
    return np.asarray(img, dtype=np.float32) / 255


def fbm(n: int) -> np.ndarray:
    total = np.zeros((n, n), np.float32)
    amp, norm = 0.5, 0.0
    for cells in (6, 12, 24, 48, 96, 192):
        total += amp * value_noise(n, cells)
        norm += amp
        amp *= 0.55
    return total / norm


def main() -> None:
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    x = (x / N * 2 - 1) * HALF
    y = (y / N * 2 - 1) * HALF
    r = np.hypot(x, y) + 1e-3
    th = np.arctan2(y, x)

    bar_angle = 0.47
    k = np.tan(np.radians(17))  # looser than the textbook 12°, reads better at this scale
    arms = np.zeros_like(r)
    dust = np.zeros_like(r)
    for start, strength, width in ((bar_angle, 1.0, 3.6), (bar_angle + np.pi, 1.0, 3.6),
                                   (bar_angle + np.pi / 2, 0.3, 3.0), (bar_angle + 1.5 * np.pi, 0.3, 3.0)):
        # angular offset from the spiral at this radius, wrapped to [-pi, pi]
        spiral = start + np.log(np.maximum(r, 4) / 10) / k
        d = np.angle(np.exp(1j * (th - spiral)))
        dist = d * r  # along the circle, in kly
        w = width + r * 0.09  # arms widen and fray outward
        arms += strength * np.exp(-(dist / w) ** 2) * np.clip((r - 8) / 4, 0, 1)
        # dust lane slightly inside (trailing) the arm
        dust += strength * np.exp(-((dist + 0.8 * w) / (0.8 * w)) ** 2) * np.clip((r - 7) / 5, 0, 1) * (r < 45)

    disc = np.exp(-r / 13.0)
    bulge = np.exp(-(r / 3.2) ** 2)
    along = x * np.cos(bar_angle) + y * np.sin(bar_angle)
    across = -x * np.sin(bar_angle) + y * np.cos(bar_angle)
    bar = np.exp(-(along / 10.5) ** 2 - (across / 2.6) ** 2)

    clump = fbm(N)
    fine = fbm(N)
    edge = np.clip((52 - r) / 8, 0, 1)

    lum = (1.0 * disc + 1.3 * bulge + 1.0 * bar + 0.55 * disc ** 0.35 * arms * (0.3 + 1.4 * clump ** 2)) * edge
    lum *= 0.65 + 0.7 * fine  # mottled, like resolved star clouds
    lum *= 1 - 0.45 * np.clip(dust, 0, 1) * (0.4 + 0.8 * clump)
    # fine dark filaments across the disc
    fil = np.asarray(Image.fromarray((value_noise(N, 90) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)), np.float32) / 255
    lum *= 1 - 0.12 * np.clip((fil - 0.6) * 3, 0, 1) * (r > 5)

    # colours: warm cream core, beige-brown disc, bluish arms with pink star-forming knots
    core_w = np.clip(bulge * 1.6 + bar * 0.9, 0, 1)
    arm_w = np.clip(arms * 0.8, 0, 1)
    rgb = np.stack([np.full_like(r, 0.86), np.full_like(r, 0.76), np.full_like(r, 0.62)], -1)
    rgb = rgb * (1 - core_w[..., None]) + np.array([1.0, 0.9, 0.72]) * core_w[..., None]
    rgb = rgb * (1 - 0.45 * arm_w[..., None]) + np.array([0.78, 0.82, 0.95]) * (0.45 * arm_w[..., None])
    knots = (fine > 0.68) & (arms > 0.45) & (rng.random(r.shape) < 0.02)
    rgb[knots] = [1.0, 0.55, 0.7]
    img = np.clip(rgb * lum[..., None] * 1.35, 0, 1)

    # star grain: countless faint points, the look of a galaxy resolved into stars
    grain = rng.random(r.shape).astype(np.float32) ** 6
    img = np.clip(img + (grain * 0.35 * np.clip(lum, 0, 1.2))[..., None], 0, 1)
    # scattered bright stars
    stars = rng.random(r.shape) < 0.006 * edge
    img[stars] = np.clip(img[stars] + 0.35, 0, 1)

    out = Image.fromarray((img ** 0.85 * 255).astype(np.uint8))
    glow = out.filter(ImageFilter.GaussianBlur(6))
    out = Image.blend(out, glow, 0.35)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    out.save(OUT, quality=88)
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
