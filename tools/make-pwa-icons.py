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
  The maskable icon is the small master scaled to 77% (see
  MASKABLE_SCALE_SMALL) and centred on the night-sky violet sampled from
  the small master itself, so platform masks that crop the edges never
  cut into the artwork.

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

# Fraction used for the maskable icon derived from the SMALL master.
# At MASKABLE_SCALE (0.8) the crow's wingtips reach a radial distance of
# 0.411 of the canvas width from the centre — just outside the r <= 0.40
# safe circle maskable masks may crop to. At 0.77 the measured maximum
# radial distance of near-black pixels (every channel < 50, which
# excludes the violet sky whose blue channel is ~60) is 0.397, with no
# near-black pixel outside r = 0.40.
MASKABLE_SCALE_SMALL = 0.77

# A pixel counts as "near-white" when every channel is at least this bright.
NEAR_WHITE = 240

# Edge length (px) of the square block examined at each corner by the
# full-bleed guard for the small master.
CORNER_BLOCK = 16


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


def assert_full_bleed_corners(img, label):
    """Assert `img` is full-bleed at its corners: NO pixel in the
    CORNER_BLOCK x CORNER_BLOCK block at any corner may be near-white.
    Checking a whole block (not just the exact corner pixel) also catches
    a white patch that starts a few pixels in from the corner, e.g. if
    regenerated art gains a small white margin along one edge."""
    w, h = img.size
    block_origins = [
        (0, 0),
        (w - CORNER_BLOCK, 0),
        (0, h - CORNER_BLOCK),
        (w - CORNER_BLOCK, h - CORNER_BLOCK),
    ]
    for bx, by in block_origins:
        for y in range(by, by + CORNER_BLOCK):
            for x in range(bx, bx + CORNER_BLOCK):
                pixel = img.getpixel((x, y))
                assert not is_near_white(pixel), (
                    f"{label} corner block at ({bx}, {by}) contains "
                    f"near-white pixel ({x}, {y}) = {pixel}; the master "
                    "must be full-bleed — apply the corner-fill treatment "
                    "if the art changes"
                )


def make_maskable(img, sky, scale=MASKABLE_SCALE):
    """Return `img` scaled to `scale` and centred on a canvas of
    the sampled night-sky violet `sky`."""
    w, h = img.size
    canvas = Image.new("RGB", (w, h), sky)
    scaled_size = (round(w * scale), round(h * scale))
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

    # Load and validate BOTH masters before writing any output, so a
    # master that fails validation cannot leave a half-updated set of
    # icons behind.
    #
    # Detailed master -> 512 (any). Corner-fill + downscale, unchanged
    # from the original single-master pipeline.
    img = corner_fixed(Image.open(MASTER).convert("RGB"))
    # Small master -> 192 (any) and maskable 512. Full-bleed artwork, so
    # no corner fill; instead the corner blocks are asserted free of
    # near-white pixels.
    small = Image.open(MASTER_SMALL).convert("RGB")
    assert_full_bleed_corners(small, "small master")

    # Derive every output in memory before saving any of them. The
    # maskable background is the sky colour sampled from the small
    # master itself (its top-left corner area).
    out_512 = img.resize((512, 512), Image.LANCZOS)
    out_192 = small.resize((192, 192), Image.LANCZOS)
    sky = sample_sky_color(small, (0, 0))
    out_maskable = make_maskable(small, sky, MASKABLE_SCALE_SMALL).resize(
        (512, 512), Image.LANCZOS
    )
    preview = small.resize((48, 48), Image.LANCZOS) if args.preview else None

    out_512.save(OUT_512)
    out_192.save(OUT_192)
    out_maskable.save(OUT_MASKABLE_512)

    written = [str(OUT_512), str(OUT_192), str(OUT_MASKABLE_512)]
    if preview is not None:
        preview.save(PREVIEW_48)
        written.append(f"preview {PREVIEW_48}")
    print(f"wrote {', '.join(written)}")


if __name__ == "__main__":
    main()
