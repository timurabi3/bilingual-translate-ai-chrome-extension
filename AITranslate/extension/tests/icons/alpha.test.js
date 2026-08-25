import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { decodePng } from "../../tools/png.mjs";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../icons");
const SIZES = [16, 32, 48, 64, 96, 128, 256, 512];

describe("icon alpha channel", () => {
  it.each(SIZES)("icon-%i.png has fully transparent corners", (size) => {
    const { width, height, pixel } = decodePng(readFileSync(join(ICONS_DIR, `icon-${size}.png`)));
    expect(width).toBe(size);
    expect(height).toBe(size);
    for (const [x, y] of [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
    ]) {
      expect(pixel(x, y)[3], `corner (${x},${y}) of icon-${size}.png must be transparent`).toBe(0);
    }
  });

  it.each(SIZES)("icon-%i.png is opaque at the centre", (size) => {
    const { width, height, pixel } = decodePng(readFileSync(join(ICONS_DIR, `icon-${size}.png`)));
    expect(pixel(Math.floor(width / 2), Math.floor(height / 2))[3]).toBe(255);
  });
});
