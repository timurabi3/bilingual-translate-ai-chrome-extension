// Minimal PNG reader: enough to check pixels in tests without adding a dependency.
// Handles 8-bit RGBA/RGB non-interlaced, which is what our generator emits.
import { inflateSync } from "node:zlib";

const FILTER = { NONE: 0, SUB: 1, UP: 2, AVERAGE: 3, PAETH: 4 };

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");

  let pos = 8;
  let width = 0;
  let height = 0;
  let colourType = 0;
  let bitDepth = 0;
  const idat = [];

  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colourType = data[9];
      if (bitDepth !== 8) throw new Error(`unsupported bit depth ${bitDepth}`);
      if (data[12] !== 0) throw new Error("interlaced PNGs unsupported");
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + len;
  }

  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colourType];
  if (!channels) throw new Error(`unsupported colour type ${colourType}`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);

  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const row = out.subarray(y * stride, (y + 1) * stride);
    raw.copy(row, 0, src, src + stride);
    src += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      switch (filter) {
        case FILTER.NONE: break;
        case FILTER.SUB: row[x] = (row[x] + a) & 0xff; break;
        case FILTER.UP: row[x] = (row[x] + b) & 0xff; break;
        case FILTER.AVERAGE: row[x] = (row[x] + ((a + b) >> 1)) & 0xff; break;
        case FILTER.PAETH: row[x] = (row[x] + paeth(a, b, c)) & 0xff; break;
        default: throw new Error(`unknown filter ${filter}`);
      }
    }
  }

  return {
    width,
    height,
    channels,
    /** @returns {[number,number,number,number]} RGBA; alpha is 255 when the image has none. */
    pixel(x, y) {
      const o = (y * width + x) * channels;
      if (channels === 4) return [out[o], out[o + 1], out[o + 2], out[o + 3]];
      if (channels === 3) return [out[o], out[o + 1], out[o + 2], 255];
      throw new Error(`pixel() unsupported for ${channels} channels`);
    },
  };
}
