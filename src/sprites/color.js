// Colour maths shared by the sprite editor and the (coming) texture-pack colour tools. No DOM.
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** '#rgb', '#rgba', '#rrggbb', '#rrggbbaa' (the # is optional) -> [r,g,b,a], or null. */
export function parseHex(text) {
  const s = String(text).trim().replace(/^#/, '');
  if (!/^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return null;
  const full = s.length <= 4 ? [...s].map((c) => c + c).join('') : s;
  const n = (i) => parseInt(full.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), full.length === 8 ? n(6) : 255];
}

/** [r,g,b,a] -> '#rrggbb' (or '#rrggbbaa' when not opaque). */
export function toHex([r, g, b, a = 255], alpha = a < 255) {
  const x = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${x(r)}${x(g)}${x(b)}${alpha ? x(a) : ''}`;
}

export const sameColor = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2] && (p[3] ?? 255) === (q[3] ?? 255);

/** r,g,b 0-255 -> [h 0-360, s 0-1, v 0-1] */
export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, max ? d / max : 0, max];
}

export function hsvToRgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map((c) => Math.round(c * 255));
}

/** r,g,b 0-255 -> [h 0-360, s 0-1, l 0-1] */
export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

export function hslToRgb(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)].map((c) => Math.round(clamp(c, 0, 1) * 255));
}
