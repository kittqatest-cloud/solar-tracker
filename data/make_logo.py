"""The app's logo: the real Solar System seen at a tilt.

Planets in their real order on orbits whose radii are the square root of the real distances
(Mercury 0.39 AU ... Jupiter 5.2 AU), so the order and the gaps are true and Jupiter still fits;
Earth in blue; the main belt (2.2-3.3 AU) as dots; one near-Earth asteroid on an orbit that
crosses Earth's (0.75-1.1 AU, like Apophis). Planet sizes are symbolic.

Output: public/logo.svg (start screen, browser tab) and public/icons/icon-192.png,
icon-512.png, icon-maskable-512.png (home-screen icon).
Run:    python data/make_logo.py
"""

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
AU = {"mercury": 0.387, "venus": 0.723, "earth": 1.0, "mars": 1.524, "belt0": 2.2, "belt1": 3.3, "jupiter": 5.2}
K = 56 / math.sqrt(AU["jupiter"])
SY = 0.42  # the tilt: circles seen as ellipses
ROT = math.radians(-14)
PLANETS = [  # AU, angle on the orbit (deg), dot radius, colour
    (AU["mercury"], 200, 1.4, "#a9a39a"),
    (AU["venus"], 120, 2.2, "#e3c38f"),
    (AU["earth"], 25, 3.0, "#5aa9ff"),
    (AU["mars"], 300, 2.0, "#e07a4f"),
    (AU["jupiter"], 215, 4.2, "#d9b48a"),
]
ORBITS = [("mercury", "#6f7887", 0.7), ("venus", "#6f7887", 0.7), ("earth", "#5aa9ff", 1.3), ("mars", "#6f7887", 0.7), ("jupiter", "#6f7887", 0.8)]


def R(a: float) -> float:
    return K * math.sqrt(a)


def rot(x: float, y: float, ang: float = ROT) -> tuple[float, float]:
    return x * math.cos(ang) - y * math.sin(ang), x * math.sin(ang) + y * math.cos(ang)


def on_orbit(a: float, deg: float) -> tuple[float, float]:
    t = math.radians(deg)
    return rot(R(a) * math.cos(t), R(a) * SY * math.sin(t))


def asteroid_orbit() -> tuple[float, float, float]:
    q, Q = R(0.75), R(1.1)
    a = (q + Q) / 2
    c = (Q - q) / 2
    return a, math.sqrt(a * a - c * c) * SY, c


def belt_points() -> list[tuple[float, float, float]]:
    rnd = random.Random(3)
    pts = []
    for _ in range(150):
        ang = rnd.random() * 360
        a = AU["belt0"] + rnd.random() * (AU["belt1"] - AU["belt0"])
        x, y = on_orbit(a, ang)
        pts.append((x, y, 0.35 + rnd.random() * 0.5))
    return pts


def svg() -> str:
    s = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="-62 -62 124 124">', f'<g transform="rotate({math.degrees(ROT):.1f})">']
    # belt dots are placed already rotated; draw them outside the rotated group
    s.append("</g>")
    for x, y, o in belt_points():
        s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="0.55" fill="#9ea0ad" opacity="{o:.2f}"/>')
    s.append(f'<g transform="rotate({math.degrees(ROT):.1f})">')
    for key, col, w in ORBITS:
        r = R(AU[key])
        s.append(f'<ellipse rx="{r:.1f}" ry="{r * SY:.1f}" fill="none" stroke="{col}" stroke-width="{w}"/>')
    a, b, c = asteroid_orbit()
    s.append(f'<ellipse cx="{-c:.1f}" rx="{a:.1f}" ry="{b:.1f}" fill="none" stroke="#f7c15e" stroke-width="1" stroke-dasharray="2.5 2" transform="rotate(35)"/>')
    s.append('<circle r="6" fill="#f7c15e"/>')
    s.append("</g>")
    for a_, deg, size, col in PLANETS:
        x, y = on_orbit(a_, deg)
        s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{size}" fill="{col}"/>')
    s.append("</svg>")
    return "\n".join(s) + "\n"


def png(size: int, pad: float, round_bg: bool) -> Image.Image:
    ss = 4
    n = size * ss
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if round_bg:
        d.rounded_rectangle((0, 0, n - 1, n - 1), radius=int(n * 0.22), fill="#05070a")
    else:
        d.rectangle((0, 0, n, n), fill="#05070a")
    scale = n * (1 - 2 * pad) / 124

    def P(x: float, y: float) -> tuple[float, float]:
        return n / 2 + x * scale, n / 2 + y * scale

    for x, y, o in belt_points():
        cx, cy = P(x, y)
        rr = 0.7 * scale
        g = int(158 * o + 5 * (1 - o))
        d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=(g, g, int(g * 1.08)))
    for key, col, w in ORBITS:
        r = R(AU[key])
        pts = [P(*rot(r * math.cos(t), r * SY * math.sin(t))) for t in [i * 2 * math.pi / 360 for i in range(361)]]
        d.line(pts, fill=col, width=max(1, int(w * scale * 1.1)))
    a, b, c = asteroid_orbit()
    a35 = math.radians(35)
    for i in range(0, 360, 6):  # dashed
        seg = []
        for k in range(4):
            t = math.radians(i + k)
            x, y = -c + a * math.cos(t), b * math.sin(t)
            x, y = rot(x, y, a35)
            seg.append(P(*rot(x, y)))
        d.line(seg, fill="#f7c15e", width=max(1, int(1.0 * scale)))
    cx, cy = P(0, 0)
    rr = 6 * scale
    d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill="#f7c15e")
    for a_, deg, sz, col in PLANETS:
        x, y = on_orbit(a_, deg)
        cx, cy = P(x, y)
        rr = sz * scale
        d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=col)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    (ROOT / "public" / "logo.svg").write_text(svg(), encoding="utf-8")
    icons = ROOT / "public" / "icons"
    png(192, 0.06, True).save(icons / "icon-192.png")
    png(512, 0.06, True).save(icons / "icon-512.png")
    png(512, 0.14, False).save(icons / "icon-maskable-512.png")  # safe zone for round masks
    print("wrote public/logo.svg and icons")


if __name__ == "__main__":
    main()
