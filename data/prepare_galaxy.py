"""Split ESA's Gaia map of the Milky Way into light and dust for the volumetric galaxy of the start screen.

Source: "The best Milky Way map by Gaia", ESA/Gaia/DPAC, Stefan Payne-Wardenaar,
CC BY-SA 3.0 IGO (https://www.esa.int/ESA_Multimedia/Images/2025/01/The_best_Milky_Way_map_by_Gaia).
The derived textures keep that licence. Face-on view, the Sun at 6 o'clock from the centre,
about 0.19 of the image width away from it.

The app gives the disc real thickness (src/galaxyVolume.ts), so it needs to know what shines and what
only blocks light. Changes to the original:
- the grain of single stars is smoothed away (the app draws its own stars);
- dust: how much darker a place is than its bright surroundings;
- light: the map with that dust taken out, the colours raised, the overexposed bar taken out as well
  (the app builds the bar and bulge in 3D);
- red hydrogen clouds (star-forming regions) are picked out into a channel of their own.
Output: public/textures/galaxy_light.webp (RGB light) and galaxy_dust.webp (R dust, G hydrogen, B young stars)
Run:    python -I data/prepare_galaxy.py [path to the downloaded 5000 px jpg]
"""

import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SRC = ("https://media.esa.int/legacy/web/images/esa_multimedia/images/2025/01/"
       "the_best_milky_way_map_by_gaia/26530986-1-eng-GB/The_best_Milky_Way_map_by_Gaia.jpg")
OUT = Path(__file__).resolve().parent.parent / "public" / "textures"
SIZE = 2048


def blur(a: np.ndarray, sigma: float) -> np.ndarray:
    """Gaussian blur of a 2D float array, by Fourier transform."""
    n = a.shape[0]
    f = np.exp(-2 * (np.pi * sigma * np.fft.fftfreq(n)) ** 2)
    g = np.exp(-2 * (np.pi * sigma * np.fft.rfftfreq(n)) ** 2)
    return np.fft.irfft2(np.fft.rfft2(a) * f[:, None] * g[None], s=a.shape).astype(np.float32)


def blur3(a: np.ndarray, sigma: float) -> np.ndarray:
    return np.stack([blur(a[..., k], sigma) for k in range(a.shape[-1])], -1)


def smoothstep(lo: float, hi: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def main() -> None:
    if len(sys.argv) > 1:
        src = Path(sys.argv[1])
    else:
        src = Path(__file__).resolve().parent / "gaia_milky_way.jpg"
        if not src.exists():
            req = urllib.request.Request(SRC, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=300) as resp:
                src.write_bytes(resp.read())
    full = Image.open(src).convert("RGB")
    raw = np.asarray(full.resize((SIZE, SIZE), Image.LANCZOS), np.float32) / 255
    calm = full.filter(ImageFilter.MedianFilter(5)).resize((SIZE, SIZE), Image.LANCZOS)
    a = np.asarray(calm, np.float32) / 255
    a = np.clip(blur3(a, 1.0), 0, 1)

    # hydrogen: redder than its surroundings and not brown (blue is not below green there)
    red = np.clip(raw[..., 0] - raw[..., 1] - 0.07, 0, 1) * smoothstep(-0.03, 0.03, raw[..., 2] - raw[..., 1])
    red = np.clip(blur(red, 1.6) - 0.012, 0, 1)
    hydrogen = np.clip(blur(red, 1.2) * 14 + blur(red, 5) * 22, 0, 1)
    # young blue stars, only a guide to where the app scatters its bright blue ones
    young = np.clip(blur(np.clip(raw[..., 2] - raw[..., 0] - 0.1, 0, 1), 5) * 7, 0, 1)

    # dust: a place darker than the bright level around it, at the scale of filaments and of lanes
    lum = a @ np.array([0.3, 0.55, 0.15], np.float32)
    level = 1e-3
    dust = np.zeros_like(lum)
    for sigma, gain in ((6, 1.0), (14, 1.0), (30, 0.5)):
        mean = blur(lum, sigma)
        spread = np.sqrt(np.clip(blur((lum - mean) ** 2, sigma), 0, None))
        top = mean + 1.1 * spread + level
        dust = np.maximum(dust, gain * np.clip(1 - lum / top, 0, 1))
    dust = np.clip((dust - 0.05) * 1.9, 0, 1)
    y, x = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    dx, dy = (x + 0.5) / SIZE - 0.5, (y + 0.5) / SIZE - 0.5
    r = np.hypot(dx, dy)
    dust *= smoothstep(0.03, 0.09, lum) * (1 - smoothstep(0.36, 0.47, r))

    light = a / np.clip(1 - 0.5 * dust, 0.4, 1)[..., None]
    grey = light.mean(-1, keepdims=True)
    # blue arms and golden inner disc, as in photographs of other spirals
    light = np.clip(grey + (light - grey) * 1.9, 0, None)
    # the bar is overexposed in the map: hold the light there at the level of the inner disc
    peak = light.max(-1, keepdims=True)
    cap = 0.55
    held = np.where(peak > cap, cap + 0.1 * (1 - np.exp(-(peak - cap) / 0.1)), peak)
    light *= held / np.maximum(peak, 1e-4)
    # the smudge near the top edge is another galaxy (the Sagittarius dwarf), not part of the disc
    spot = np.exp(-(((dx + 0.066) ** 2 + (dy + 0.44) ** 2) / 0.022 ** 2))
    keep = 1 - np.clip(spot * 1.6, 0, 1)
    around = blur3(light * keep[..., None], 45) / np.maximum(blur(keep, 45), 1e-3)[..., None]
    light = light * keep[..., None] + around * (1 - keep)[..., None]
    light *= (1 - smoothstep(0.42, 0.495, r))[..., None]

    def save(rgb: np.ndarray, name: str, quality: int) -> None:
        Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT / name, quality=quality, method=6)
        print(f"wrote {name} ({(OUT / name).stat().st_size // 1024} KB)")

    save(light, "galaxy_light.webp", 86)
    save(np.stack([dust, hydrogen, young], -1), "galaxy_dust.webp", 84)


if __name__ == "__main__":
    main()
