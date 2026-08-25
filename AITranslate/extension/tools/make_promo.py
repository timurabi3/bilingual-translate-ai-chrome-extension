#!/usr/bin/env python3
"""Generate the Chrome Web Store small promo tile (440x280).

Reuses the exact gradient function and palette constants from make_icons.py
(same indigo -> violet background, same mint accent) and pastes the real
shipped icon (icons/icon-256.png) onto it, so the tile matches the extension's
actual icon pixel-for-pixel instead of a redrawn approximation.

Usage:  python3 tools/make_promo.py
"""
import os

from PIL import Image, ImageDraw, ImageFont

W, H = 440, 280

# --- palette, copied verbatim from make_icons.py -----------------------------
GRAD_TOP = (67, 56, 202)    # indigo  #4338CA
GRAD_BOT = (124, 58, 237)   # violet  #7C3AED
INK = (255, 255, 255)       # original text
ACCENT = (94, 234, 212)     # mint #5EEAD4 — the translated line

HERE = os.path.dirname(os.path.abspath(__file__))
ICON_PATH = os.path.join(HERE, "..", "icons", "icon-256.png")
OUT_PATH = os.path.join(HERE, "..", "..", "..", "screenshots", "promo-440x280.png")

FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_REGULAR = "/System/Library/Fonts/Supplemental/Arial.ttf"


def diagonal_gradient(w, h):
    """Same approach as make_icons.py: small gradient, scaled up — far faster
    than a per-pixel loop at full size."""
    g = Image.new("RGB", (256, 256))
    px = g.load()
    for y in range(256):
        for x in range(256):
            t = (x + y) / 510.0
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(GRAD_TOP, GRAD_BOT))
    return g.resize((w, h), Image.BILINEAR)


def wrap_text(draw, text, font, max_width):
    words = text.split(" ")
    lines = []
    cur = ""
    for w in words:
        trial = f"{cur} {w}".strip()
        if draw.textlength(trial, font=font) <= max_width or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def main():
    img = diagonal_gradient(W, H).convert("RGBA")
    draw = ImageDraw.Draw(img)

    # Icon, pasted straight from the real shipped asset (already has its own
    # rounded-rect gradient card + bars, alpha-clean corners).
    icon_size = 100
    icon = Image.open(ICON_PATH).convert("RGBA").resize((icon_size, icon_size), Image.LANCZOS)
    icon_x, icon_y = 26, (H - icon_size) // 2
    img.alpha_composite(icon, (icon_x, icon_y))

    text_x = icon_x + icon_size + 20
    text_max_w = W - text_x - 22

    kicker_font = ImageFont.truetype(FONT_BOLD, 13)
    pitch_font = ImageFont.truetype(FONT_REGULAR, 16)

    kicker = "FREE · PRIVATE BY DEFAULT"
    title = "Bilingual Translate"

    # Shrink-to-fit: the title must clear the tile's right edge regardless of
    # small font-metric differences across environments.
    title_size = 30
    while title_size > 18:
        title_font = ImageFont.truetype(FONT_BOLD, title_size)
        if draw.textlength(title, font=title_font) <= text_max_w:
            break
        title_size -= 1

    pitch_lines = wrap_text(draw, "Read any page in two languages at once.", pitch_font, text_max_w)

    y = H / 2 - 58
    draw.text((text_x, y), kicker, font=kicker_font, fill=(*ACCENT, 255))
    y += 24
    draw.text((text_x, y), title, font=title_font, fill=(*INK, 255))
    y += 42
    for line in pitch_lines:
        draw.text((text_x, y), line, font=pitch_font, fill=(255, 255, 255, 224))
        y += 22

    out = img.convert("RGB")
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    out.save(OUT_PATH)
    print(f"{OUT_PATH}  size={out.size}")


if __name__ == "__main__":
    main()
