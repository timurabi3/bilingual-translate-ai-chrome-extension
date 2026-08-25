#!/usr/bin/env python3
"""Generate extension icons with a genuine alpha channel.

The previous icons were rasterized onto a white matte and flattened, so the
rounded-rect corners shipped as opaque white pixels (255,255,255,255) and
showed as white edges on Chrome's dark toolbar. Everything here is drawn on a
fully transparent canvas at 4x and downsampled with LANCZOS, so corners keep
alpha 0 and edges stay clean.

Usage:  python3 tools/make_icons.py
"""
from PIL import Image, ImageDraw

SIZES = [16, 32, 48, 64, 96, 128, 256, 512]
SS = 4                      # supersample factor
RADIUS_RATIO = 0.22         # matches the original rx=112/512
GRAD_TOP = (67, 56, 202)    # indigo  #4338CA
GRAD_BOT = (124, 58, 237)   # violet  #7C3AED
INK = (255, 255, 255)       # original text
ACCENT = (94, 234, 212)     # mint #5EEAD4 — the translated line

# (y_center, width, colour, alpha) as fractions of the canvas
BARS = [
    (0.355, 0.60, INK, 255),
    (0.495, 0.44, INK, 140),
    (0.680, 0.54, ACCENT, 255),
]
BAR_H = 0.085
BAR_X = 0.20


def diagonal_gradient(n):
    """Small gradient, later scaled up — far faster than a per-pixel loop at 2048px."""
    g = Image.new("RGB", (256, 256))
    px = g.load()
    for y in range(256):
        for x in range(256):
            t = (x + y) / 510.0
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(GRAD_TOP, GRAD_BOT))
    return g.resize((n, n), Image.BILINEAR)


def make_icon(size):
    n = size * SS
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))   # transparent — this is the fix

    mask = Image.new("L", (n, n), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, n - 1, n - 1], radius=int(n * RADIUS_RATIO), fill=255
    )
    img.paste(diagonal_gradient(n).convert("RGBA"), (0, 0), mask)

    bars = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(bars)
    h = BAR_H * n
    for ycenter, width, colour, alpha in BARS:
        x0 = BAR_X * n
        x1 = x0 + width * n
        y0 = ycenter * n - h / 2
        d.rounded_rectangle([x0, y0, x1, y0 + h], radius=h / 2, fill=(*colour, alpha))
    img = Image.alpha_composite(img, bars)

    return img.resize((size, size), Image.LANCZOS)


def main():
    for s in SIZES:
        icon = make_icon(s)
        out = f"icons/icon-{s}.png"
        icon.save(out)
        corner = icon.getpixel((0, 0))
        centre = icon.getpixel((s // 2, s // 2))
        assert corner[3] == 0, f"{out}: corner alpha {corner[3]}, expected 0"
        assert centre[3] == 255, f"{out}: centre alpha {centre[3]}, expected 255"
        print(f"{out}  corner={corner}  centre={centre}")


if __name__ == "__main__":
    main()
