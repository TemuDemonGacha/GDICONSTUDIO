// RGBA pixel buffers and the editing operations on them. Pure: runs in Node, so it is unit-tested.
// Every operation works on straight (non-premultiplied) alpha and returns the rectangle it touched.
import { rgbToHsl, hslToRgb, clamp } from './color.js';

export const MAX_SIZE = 4096;

export function createBitmap(w, h, data) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > MAX_SIZE || h > MAX_SIZE) {
    throw new RangeError(`Sprite size must be between 1 and ${MAX_SIZE} px`);
  }
  if (data && data.length !== w * h * 4) throw new RangeError('Pixel data does not match the size');
  const px = !data ? new Uint8ClampedArray(w * h * 4)
    : data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  return { w, h, data: px };
}
export const cloneBitmap = (b) => ({ w: b.w, h: b.h, data: b.data.slice() });

// ---------- rectangles ----------
/** Clip r to a w×h area. null when nothing is left. */
export function clipRect(r, w, h) {
  const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y), x1 = Math.min(w, r.x + r.w), y1 = Math.min(h, r.y + r.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
export function unionRect(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
  return { x: x0, y: y0, w: Math.max(a.x + a.w, b.x + b.w) - x0, h: Math.max(a.y + a.h, b.y + b.h) - y0 };
}
const inside = (r, x, y) => !r || (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);

// ---------- reading ----------
export function getPixel(b, x, y) {
  if (x < 0 || y < 0 || x >= b.w || y >= b.h) return null;
  const i = (y * b.w + x) * 4;
  return [b.data[i], b.data[i + 1], b.data[i + 2], b.data[i + 3]];
}

/** Do the pixel at index i and `seed` count as the same colour? Transparent pixels all match each other. */
function matchAt(d, i, seed, tol) {
  const a = d[i + 3];
  if (!seed[3] || !a) return Math.abs(a - seed[3]) <= tol;
  return Math.abs(d[i] - seed[0]) <= tol && Math.abs(d[i + 1] - seed[1]) <= tol
    && Math.abs(d[i + 2] - seed[2]) <= tol && Math.abs(a - seed[3]) <= tol;
}

/** Distinct visible colours, most used first: [{color:[r,g,b,a], count}] */
export function uniqueColors(b, limit = 64) {
  const counts = new Map();
  const d = b.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const key = ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts].sort((p, q) => q[1] - p[1]).slice(0, limit)
    .map(([k, count]) => ({ color: [k >>> 24, (k >>> 16) & 255, (k >>> 8) & 255, k & 255], count }));
}

// ---------- drawing (replace mode: the pixel becomes exactly `c`; erase = [0,0,0,0]) ----------
const put = (d, i, c) => { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] ?? 255; };

export function setPixel(b, x, y, c, clip = null) {
  if (x < 0 || y < 0 || x >= b.w || y >= b.h || !inside(clip, x, y)) return false;
  put(b.data, (y * b.w + x) * 4, c);
  return true;
}

/** Square or round brush of `size` px centred on (cx,cy) (even sizes lean up-left). */
export function stampBrush(b, cx, cy, size, c, { shape = 'square', clip = null } = {}) {
  const n = Math.max(1, Math.floor(size));
  const x0 = cx - (n >> 1), y0 = cy - (n >> 1), r2 = (n / 2) ** 2;
  const xa = Math.max(x0, 0, clip ? clip.x : 0), xb = Math.min(x0 + n, b.w, clip ? clip.x + clip.w : b.w);
  const ya = Math.max(y0, 0, clip ? clip.y : 0), yb = Math.min(y0 + n, b.h, clip ? clip.y + clip.h : b.h);
  for (let y = ya; y < yb; y++) {
    for (let x = xa; x < xb; x++) {
      if (shape === 'round' && n > 2) {
        const dx = x + 0.5 - (x0 + n / 2), dy = y + 0.5 - (y0 + n / 2);
        if (dx * dx + dy * dy > r2) continue;
      }
      put(b.data, (y * b.w + x) * 4, c);
    }
  }
  return clipRect({ x: x0, y: y0, w: n, h: n }, b.w, b.h);
}

/** Bresenham line with the brush stamped on every step: no gaps however fast the pointer moves. */
export function drawLine(b, x0, y0, x1, y1, size, c, opts) {
  let dirty = null;
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    dirty = unionRect(dirty, stampBrush(b, x0, y0, size, c, opts));
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return dirty;
}

/** Bucket fill. Returns the changed rectangle, or null when nothing changes. */
export function floodFill(b, x, y, c, { tolerance = 0, contiguous = true, clip = null } = {}) {
  if (x < 0 || y < 0 || x >= b.w || y >= b.h || !inside(clip, x, y)) return null;
  const { w, h, data: d } = b;
  const s = (y * w + x) * 4, seed = [d[s], d[s + 1], d[s + 2], d[s + 3]], tol = tolerance | 0;
  const fill = [c[0], c[1], c[2], c[3] ?? 255];
  if (seed[3] === 0 && fill[3] === 0) return null;
  if (fill.every((v, k) => v === seed[k])) return null;
  const minX = clip ? clip.x : 0, maxX = clip ? clip.x + clip.w : w, minY = clip ? clip.y : 0, maxY = clip ? clip.y + clip.h : h;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  const paint = (px, py) => {
    put(d, (py * w + px) * 4, fill);
    if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
  };
  if (!contiguous) {
    const snap = d.slice();
    for (let py = minY; py < maxY; py++) for (let px = minX; px < maxX; px++) if (matchAt(snap, (py * w + px) * 4, seed, tol)) paint(px, py);
  } else {
    const seen = new Uint8Array(w * h);
    const stack = [[x, y]];
    while (stack.length) {
      const [px, py] = stack.pop();
      if (seen[py * w + px] || !matchAt(d, (py * w + px) * 4, seed, tol)) continue;
      let lx = px, rx = px;
      while (lx > minX && !seen[py * w + lx - 1] && matchAt(d, (py * w + lx - 1) * 4, seed, tol)) lx--;
      while (rx < maxX - 1 && !seen[py * w + rx + 1] && matchAt(d, (py * w + rx + 1) * 4, seed, tol)) rx++;
      for (let i = lx; i <= rx; i++) { seen[py * w + i] = 1; paint(i, py); }
      for (const ny of [py - 1, py + 1]) {
        if (ny < minY || ny >= maxY) continue;
        let run = false;
        for (let i = lx; i <= rx; i++) {
          const k = ny * w + i;
          if (!seen[k] && matchAt(d, k * 4, seed, tol)) { if (!run) { stack.push([i, ny]); run = true; } } else run = false;
        }
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// ---------- regions ----------
/** Copy of the part of r that lies inside b (null when outside). */
export function copyRegion(b, r) {
  const c = clipRect(r, b.w, b.h);
  if (!c) return null;
  const out = createBitmap(c.w, c.h);
  for (let j = 0; j < c.h; j++) out.data.set(b.data.subarray(((c.y + j) * b.w + c.x) * 4, ((c.y + j) * b.w + c.x + c.w) * 4), j * c.w * 4);
  return out;
}

export function clearRegion(b, r) {
  const c = clipRect(r, b.w, b.h);
  if (!c) return null;
  for (let j = 0; j < c.h; j++) b.data.fill(0, ((c.y + j) * b.w + c.x) * 4, ((c.y + j) * b.w + c.x + c.w) * 4);
  return c;
}

/** Write src into dst at (dx,dy) replacing the pixels (parts outside dst are cropped). */
export function blit(dst, src, dx, dy) {
  const c = clipRect({ x: dx, y: dy, w: src.w, h: src.h }, dst.w, dst.h);
  if (!c) return null;
  for (let j = 0; j < c.h; j++) {
    const from = ((c.y - dy + j) * src.w + (c.x - dx)) * 4;
    dst.data.set(src.data.subarray(from, from + c.w * 4), ((c.y + j) * dst.w + c.x) * 4);
  }
  return c;
}

/** Alpha-composite src over dst at (dx,dy): transparent parts of src leave dst alone. */
export function compositeOver(dst, src, dx, dy) {
  const c = clipRect({ x: dx, y: dy, w: src.w, h: src.h }, dst.w, dst.h);
  if (!c) return null;
  const s = src.data, d = dst.data;
  for (let y = c.y; y < c.y + c.h; y++) {
    for (let x = c.x; x < c.x + c.w; x++) {
      const si = ((y - dy) * src.w + (x - dx)) * 4, di = (y * dst.w + x) * 4;
      const sa = s[si + 3];
      if (!sa) continue;
      const da = d[di + 3];
      if (sa === 255 || !da) { d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = sa; continue; }
      const k = da * (255 - sa) / 255, oa = sa + k;
      for (let ch = 0; ch < 3; ch++) d[di + ch] = Math.round((s[si + ch] * sa + d[di + ch] * k) / oa);
      d[di + 3] = Math.round(oa);
    }
  }
  return c;
}

export function flipBitmap(b, axis) {
  const out = createBitmap(b.w, b.h);
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const sx = axis === 'h' ? b.w - 1 - x : x, sy = axis === 'v' ? b.h - 1 - y : y;
      out.data.set(b.data.subarray((sy * b.w + sx) * 4, (sy * b.w + sx) * 4 + 4), (y * b.w + x) * 4);
    }
  }
  return out;
}

/** New bitmap nw×nh with the old content placed by anchor (0..1 on each axis; 0.5 = centred). */
export function resizeCanvas(b, nw, nh, ax = 0.5, ay = 0.5) {
  const out = createBitmap(nw, nh);
  blit(out, b, Math.round((nw - b.w) * ax), Math.round((nh - b.h) * ay));
  return out;
}

// ---------- colour changes (restricted to `clip` when given) ----------
/** Turn every pixel close to `from` into `to`. Returns how many pixels changed. */
export function replaceColor(b, from, to, tolerance = 0, clip = null) {
  const d = b.data, seed = [from[0], from[1], from[2], from[3] ?? 255], fill = [to[0], to[1], to[2], to[3] ?? 255];
  const r = clip ? clipRect(clip, b.w, b.h) : { x: 0, y: 0, w: b.w, h: b.h };
  let n = 0;
  if (!r) return 0;
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const i = (y * b.w + x) * 4;
      if (matchAt(d, i, seed, tolerance) && !(d[i] === fill[0] && d[i + 1] === fill[1] && d[i + 2] === fill[2] && d[i + 3] === fill[3])) { put(d, i, fill); n++; }
    }
  }
  return n;
}

/** Replace a sampled RGB colour while preserving each matching pixel's alpha. */
export function replaceRgbColor(b, from, to, tolerance = 0, clip = null) {
  const d = b.data, r = clip ? clipRect(clip, b.w, b.h) : { x: 0, y: 0, w: b.w, h: b.h };
  if (!r) return 0;
  const threshold = Math.max(0, tolerance | 0);
  let changed = 0;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const i = (y * b.w + x) * 4;
    if (!d[i + 3] || Math.abs(d[i] - from[0]) > threshold
      || Math.abs(d[i + 1] - from[1]) > threshold || Math.abs(d[i + 2] - from[2]) > threshold) continue;
    if (d[i] === to[0] && d[i + 1] === to[1] && d[i + 2] === to[2]) continue;
    d[i] = to[0]; d[i + 1] = to[1]; d[i + 2] = to[2];
    changed++;
  }
  return changed;
}

/** Apply ordered RGB replacement rules in one pass, preserving each matching pixel's alpha. */
export function replaceRgbColors(b, rules) {
  const d = b.data;
  const exact = new Map(), fuzzy = [];
  rules.forEach((rule, order) => {
    const tolerance = Math.max(0, rule.tolerance | 0);
    if (tolerance) {
      fuzzy.push({ ...rule, tolerance, order });
      return;
    }
    const key = (rule.from[0] << 16) | (rule.from[1] << 8) | rule.from[2];
    if (!exact.has(key)) exact.set(key, { ...rule, order });
  });
  let changed = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    let match = exact.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    for (const rule of fuzzy) {
      if (match && rule.order >= match.order) break;
      if (Math.abs(d[i] - rule.from[0]) <= rule.tolerance
        && Math.abs(d[i + 1] - rule.from[1]) <= rule.tolerance
        && Math.abs(d[i + 2] - rule.from[2]) <= rule.tolerance) {
        match = rule;
        break;
      }
    }
    if (match) {
      if (d[i] !== match.to[0] || d[i + 1] !== match.to[1] || d[i + 2] !== match.to[2]) {
        d[i] = match.to[0]; d[i + 1] = match.to[1]; d[i + 2] = match.to[2];
        changed++;
      }
    }
  }
  return changed;
}

/** Scale RGB brightness from 0 to 200 percent, without changing alpha. */
export function adjustBrightness(b, percent, clip = null) {
  const d = b.data, r = clip ? clipRect(clip, b.w, b.h) : { x: 0, y: 0, w: b.w, h: b.h };
  if (!r) return 0;
  const scale = clamp(Number(percent), 0, 200) / 100;
  let changed = 0;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const i = (y * b.w + x) * 4;
    if (!d[i + 3]) continue;
    let pixelChanged = false;
    for (let channel = 0; channel < 3; channel++) {
      const next = Math.round(d[i + channel] * scale);
      if (next !== d[i + channel]) pixelChanged = true;
      d[i + channel] = next;
    }
    if (pixelChanged) changed++;
  }
  return changed;
}

/** Hue shift (degrees), saturation and lightness (-100..100 %). Alpha is never touched. */
export function adjustHsl(b, { hue = 0, sat = 0, light = 0 }, clip = null) {
  const d = b.data;
  const r = clip ? clipRect(clip, b.w, b.h) : { x: 0, y: 0, w: b.w, h: b.h };
  let n = 0;
  if (!r) return 0;
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const i = (y * b.w + x) * 4;
      if (!d[i + 3]) continue;
      let [hh, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
      hh = (hh + hue + 360) % 360;
      s = clamp(s * (1 + sat / 100), 0, 1);
      l = light > 0 ? l + (1 - l) * light / 100 : l * (1 + light / 100);
      const [nr, ng, nb] = hslToRgb(hh, s, clamp(l, 0, 1));
      if (nr !== d[i] || ng !== d[i + 1] || nb !== d[i + 2]) { d[i] = nr; d[i + 1] = ng; d[i + 2] = nb; n++; }
    }
  }
  return n;
}

/** Bounding box of the pixels that differ between two same-sized bitmaps, or null. */
export function diffRect(a, b) {
  if (a.w !== b.w || a.h !== b.h) return null;
  const { w, h } = a, p = a.data, q = b.data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = row + x * 4;
      if (p[i] !== q[i] || p[i + 1] !== q[i + 1] || p[i + 2] !== q[i + 2] || p[i + 3] !== q[i + 3]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
