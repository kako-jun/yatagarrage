#!/usr/bin/env python3
"""Derive PWA icons from tools/pwa-icon-master.webp.

The master art is presented as an app-icon-style rounded rect on a pure
white background, so the four corners outside the rounded rect are white.
PWA icons must be full-bleed squares, so this script flood-fills the
border-connected near-white corner regions with the night-sky violet
sampled just inside each corner, then downscales to 192x192 and 512x512.

Interior bright spark pixels are not border-connected, so they are left
untouched.

Usage: python3 tools/make-pwa-icons.py
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MASTER = ROOT / "tools" / "pwa-icon-master.webp"
OUT_192 = ROOT / "public" / "pwa-icon-192.png"
OUT_512 = ROOT / "public" / "pwa-icon-512.png"
PREVIEW_48 = Path("/tmp/icon-48.png")

# A pixel counts as "near-white" when every channel is at least this bright.
NEAR_WHITE = 240


def is_near_white(pixel):
    return all(channel >= NEAR_WHITE for channel in pixel)


def sample_sky_color(img, corner):
    """Walk diagonally inward from a corner and return the first genuinely
    dark pixel colour (the night sky just inside the corner). Requiring a
    dark pixel skips the anti-aliased edge pixels between the white corner
    and the violet sky, which can sit just below the near-white threshold."""
    w, h = img.size
    cx, cy = corner
    dx = 1 if cx == 0 else -1
    dy = 1 if cy == 0 else -1
    pixels = img.load()
    for step in range(1, min(w, h) // 2):
        pixel = pixels[cx + dx * step, cy + dy * step]
        if max(pixel) <= 128:
            return pixel
    raise RuntimeError(f"no sky colour found inward from corner {corner}")


def fill_corner(img, corner, color):
    """Replace the near-white region connected to `corner` with `color`
    (breadth-first flood fill over near-white pixels only)."""
    w, h = img.size
    pixels = img.load()
    if not is_near_white(pixels[corner]):
        return
    stack = [corner]
    seen = {corner}
    while stack:
        x, y = stack.pop()
        pixels[x, y] = color
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen:
                if is_near_white(pixels[nx, ny]):
                    seen.add((nx, ny))
                    stack.append((nx, ny))


def main():
    img = Image.open(MASTER).convert("RGB")
    w, h = img.size
    corners = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]

    for corner in corners:
        if is_near_white(img.getpixel(corner)):
            fill_corner(img, corner, sample_sky_color(img, corner))

    # Sanity check: no corner may remain near-white after the fill.
    for corner in corners:
        assert not is_near_white(img.getpixel(corner)), f"corner {corner} still white"

    img.resize((512, 512), Image.LANCZOS).save(OUT_512)
    img.resize((192, 192), Image.LANCZOS).save(OUT_192)
    img.resize((48, 48), Image.LANCZOS).save(PREVIEW_48)
    print(f"wrote {OUT_512}, {OUT_192}, preview {PREVIEW_48}")


if __name__ == "__main__":
    main()
