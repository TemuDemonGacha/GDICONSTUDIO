// Lossless PNG reader/writer (8-bit RGBA out, most colour types in). The browser canvas premultiplies
// alpha and so alters soft edges; going through this codec keeps every byte, which matters for glow sprites.
// Uses CompressionStream/DecompressionStream (browsers and Node 18+).
import { crc32 } from '../ui/zip.js';
import { createBitmap } from './bitmap.js';

export class PngError extends Error {}
const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const inflate = (b) => pipe(b, new DecompressionStream('deflate'));
const deflate = (b) => pipe(b, new CompressionStream('deflate'));

const paeth = (a, b, c) => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

export const isPng = (bytes) => bytes.length > 8 && SIG.every((v, i) => bytes[i] === v);

/** bytes -> {w,h,data:Uint8ClampedArray RGBA}. Throws PngError (e.g. for interlaced files). */
export async function decodePng(bytes) {
  if (!isPng(bytes)) throw new PngError('This is not a PNG file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8, ihdr = null, palette = null, trns = null;
  const idat = [];
  while (pos + 8 <= bytes.length) {
    const len = view.getUint32(pos), type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    const body = bytes.subarray(pos + 8, pos + 8 + len);
    if (body.length < len) throw new PngError('The PNG is cut short');
    if (type === 'IHDR') ihdr = { w: view.getUint32(pos + 8), h: view.getUint32(pos + 12), depth: body[8], type: body[9], interlace: body[12] };
    else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (!ihdr || !idat.length) throw new PngError('The PNG has no image data');
  const { w, h, depth, type: ct } = ihdr;
  if (ihdr.interlace) throw new PngError('Interlaced PNG files are not supported by the exact reader');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
  if (!channels || ![1, 2, 4, 8, 16].includes(depth)) throw new PngError('Unsupported PNG colour format');
  const out = createBitmap(w, h);                       // also rejects absurd sizes
  const total = idat.reduce((s, c) => s + c.length, 0), joined = new Uint8Array(total);
  let o = 0; for (const c of idat) { joined.set(c, o); o += c.length; }
  const raw = await inflate(joined);
  const bits = channels * depth, bpp = Math.max(1, bits >> 3), stride = Math.ceil(w * bits / 8);
  if (raw.length < (stride + 1) * h) throw new PngError('The PNG image data is damaged');

  const img = new Uint8Array(stride * h);               // unfiltered scanlines
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride, up = dst - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? img[dst + i - bpp] : 0, b = y ? img[up + i] : 0, c = y && i >= bpp ? img[up + i - bpp] : 0;
      const x = raw[src + i];
      img[dst + i] = (ft === 0 ? x : ft === 1 ? x + a : ft === 2 ? x + b : ft === 3 ? x + ((a + b) >> 1) : ft === 4 ? x + paeth(a, b, c) : NaN) & 255;
      if (ft > 4) throw new PngError('The PNG uses an unknown filter');
    }
  }

  const px = out.data, max = (1 << Math.min(depth, 8)) - 1;
  const sample = (row, n) => {                          // raw sample value (16-bit stays 16-bit)
    if (depth === 8) return img[row + n];
    if (depth === 16) return (img[row + n * 2] << 8) | img[row + n * 2 + 1];
    const bit = n * depth;
    return (img[row + (bit >> 3)] >> (8 - depth - (bit & 7))) & max;
  };
  const to8 = (v) => (depth === 16 ? v >> 8 : depth === 8 ? v : Math.round(v * 255 / max));
  const key = trns && (ct === 0 ? [(trns[0] << 8) | trns[1]] : ct === 2 ? [0, 2, 4].map((i) => (trns[i] << 8) | trns[i + 1]) : null);
  for (let y = 0; y < h; y++) {
    const row = y * stride;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (ct === 6) { for (let k = 0; k < 4; k++) px[i + k] = to8(sample(row, x * 4 + k)); }
      else if (ct === 2) {
        const v = [0, 1, 2].map((k) => sample(row, x * 3 + k));
        px[i] = to8(v[0]); px[i + 1] = to8(v[1]); px[i + 2] = to8(v[2]);
        px[i + 3] = key && v.every((s, k) => s === key[k]) ? 0 : 255;
      } else if (ct === 0) {
        const v = sample(row, x), g = to8(v);
        px[i] = px[i + 1] = px[i + 2] = g; px[i + 3] = key && v === key[0] ? 0 : 255;
      } else if (ct === 4) { px[i] = px[i + 1] = px[i + 2] = to8(sample(row, x * 2)); px[i + 3] = to8(sample(row, x * 2 + 1)); }
      else {
        const idx = sample(row, x);
        if (!palette || idx * 3 + 2 >= palette.length) throw new PngError('The PNG palette is damaged');
        px[i] = palette[idx * 3]; px[i + 1] = palette[idx * 3 + 1]; px[i + 2] = palette[idx * 3 + 2];
        px[i + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
  }
  return out;
}

const chunk = (type, body) => {
  const out = new Uint8Array(12 + body.length), v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  v.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
};

/** {w,h,data} -> PNG bytes (RGBA, 8-bit, adaptive filtering). */
export async function encodePng({ w, h, data }) {
  const stride = w * 4, raw = new Uint8Array((stride + 1) * h);
  const cand = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  for (let y = 0; y < h; y++) {
    const cur = y * stride, prev = cur - stride;
    for (let i = 0; i < stride; i++) {
      const x = data[cur + i], a = i >= 4 ? data[cur + i - 4] : 0, b = y ? data[prev + i] : 0, c = y && i >= 4 ? data[prev + i - 4] : 0;
      cand[0][i] = x; cand[1][i] = x - a; cand[2][i] = x - b; cand[3][i] = x - ((a + b) >> 1); cand[4][i] = x - paeth(a, b, c);
    }
    let best = 0, bestSum = Infinity;
    for (let f = 0; f < 5; f++) {
      let s = 0;
      for (let i = 0; i < stride; i++) { const v = cand[f][i]; s += v < 128 ? v : 256 - v; }
      if (s < bestSum) { bestSum = s; best = f; }
    }
    raw[y * (stride + 1)] = best;
    raw.set(cand[best], y * (stride + 1) + 1);
  }
  const head = new Uint8Array(13), hv = new DataView(head.buffer);
  hv.setUint32(0, w); hv.setUint32(4, h); head[8] = 8; head[9] = 6;
  const parts = [Uint8Array.from(SIG), chunk('IHDR', head), chunk('IDAT', await deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of parts) { png.set(p, o); o += p.length; }
  return png;
}
