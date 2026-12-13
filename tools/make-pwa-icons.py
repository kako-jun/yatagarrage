#!/usr/bin/env python3
"""Derive PWA icons from two master images.

Two-master structure (same fix amanuma got in its PR #233):

- Detailed master ``tools/pwa-icon-master.webp`` -> ``pwa-icon-512.png``.
  The master art is presented as an app-icon-style rounded rect on a pure
  white background, so the four corners outside the rounded rect are white.
  PWA icons must be full-bleed squares, so this script flood-fills the
  border-connected near-white corner regions with the night-sky violet
  sampled just inside each corner, then downscales to 512x512. Interior
  bright spark pixels are not border-connected, so they are left untouched.
- Small master ``tools/pwa-icon-master-small.webp`` -> ``pwa-icon-192.png``
  and ``pwa-icon-maskable-512.png``. The detailed art's many fine firework
  rays and sparkles collapse into sparkle noise at small sizes, so the
  small master is a separate image-generated bold/simplified artwork: the
  crow is larger in the frame, the firework is reduced to thick glowing
  trails, and there is no fine sparkle detail. It is already full-bleed
  (deep violet sky reaches all four corners, verified in the artwork), so
  no corner flood-fill is applied to it; it is downscaled directly.
  The maskable icon is the small master scaled to 80% and centred on the
  night-sky violet sampled from the small master itself, so platform
  masks that crop the edges never cut into the artwork.

Requirements: Python 3 with Pillow installed (e.g. `pip install Pillow`).

Usage: python3 tools/make-pwa-icons.py [--preview]
  --preview  also write a 48x48 preview (from the small master, the size
             class it is designed for) to /tmp/icon-48.png
             (opt-in; by default no preview is written)
"""

import argparse
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MASTER = ROOT / "tools" / "pwa-icon-master.webp"
MASTER_SMALL = ROOT / "tools" / "pwa-icon-master-small.webp"
OUT_192 = ROOT / "public" / "pwa-icon-192.png"
OUT_512 = ROOT / "public" / "pwa-icon-512.png"
OUT_MASKABLE_512 = ROOT / "public" / "pwa-icon-maskable-512.png"
PREVIEW_48 = Path("/tmp/icon-48.png")

# Fraction of the maskable canvas the artwork occupies (safe zone).
MASKABLE_SCALE = 0.8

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


def corner_fixed(img):
    """Flood-fill any near-white corners of `img` (in place) with the sky
    colour sampled just inside each corner, and assert none remain."""
    w, h = img.size
    corners = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]

    for corner in corners:
        if is_near_white(img.getpixel(corner)):
            fill_corner(img, corner, sample_sky_color(img, corner))

    # Sanity check: no corner may remain near-white after the fill.
    for corner in corners:
        assert not is_near_white(img.getpixel(corner)), f"corner {corner} still white"
    return img


def make_maskable(img, sky):
    """Return `img` scaled to MASKABLE_SCALE and centred on a canvas of
    the sampled night-sky violet `sky`."""
    w, h = img.size
    canvas = Image.new("RGB", (w, h), sky)
    scaled_size = (round(w * MASKABLE_SCALE), round(h * MASKABLE_SCALE))
    scaled = img.resize(scaled_size, Image.LANCZOS)
    offset = ((w - scaled_size[0]) // 2, (h - scaled_size[1]) // 2)
    canvas.paste(scaled, offset)
    return canvas


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--preview",
        action="store_true",
        help="also write a 48x48 preview to /tmp/icon-48.png",
    )
    args = parser.parse_args()

    # Detailed master -> 512 (any). Corner-fill + downscale, unchanged
    # from the original single-master pipeline.
    img = corner_fixed(Image.open(MASTER).convert("RGB"))
    img.resize((512, 512), Image.LANCZOS).save(OUT_512)

    # Small master -> 192 (any) and maskable 512. Full-bleed artwork, so
    # no corner fill; the maskable background is the sky colour sampled
    # from the small master itself (its top-left corner area).
    small = Image.open(MASTER_SMALL).convert("RGB")
    sw, sh = small.size
    small_corners = [(0, 0), (sw - 1, 0), (0, sh - 1), (sw - 1, sh - 1)]
    for corner in small_corners:
        assert not is_near_white(small.getpixel(corner)), (
            f"small master corner {corner} is near-white; it must be "
            "full-bleed — apply the corner-fill treatment if the art changes"
        )
    small.resize((192, 192), Image.LANCZOS).save(OUT_192)
    sky = sample_sky_color(small, (0, 0))
    make_maskable(small, sky).resize((512, 512), Image.LANCZOS).save(OUT_MASKABLE_512)

    written = [str(OUT_512), str(OUT_192), str(OUT_MASKABLE_512)]
    if args.preview:
        small.resize((48, 48), Image.LANCZOS).save(PREVIEW_48)
        written.append(f"preview {PREVIEW_48}")
    print(f"wrote {', '.join(written)}")


if __name__ == "__main__":
    main()
