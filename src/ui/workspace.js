// The editable form of one icon: every layer on a canvas centred on the icon origin,
// with room to draw outside the original shape. Also builds the Texture Loader zip.
import { partsOf, boundsOf } from './icons.js';
import { trimBox, packRects, plistText } from './sheet.js';
import { makeZip } from './zip.js';

export const DEFAULT_COLORS = Object.freeze({ primary: '#7dff00', secondary: '#00ffff', glow: '#00ffff' });

// bottom to top
const SLOTS = [
  ['glow', 'Glow', '_glow'], ['dome', 'Dome', '_3'], ['secondary', 'Colour 2', '_2'],
  ['primary', 'Colour 1', ''], ['detail', 'Detail (keeps its colour)', '_extra'],
];
const TINT = { glow: 'glow', secondary: 'secondary', primary: 'primary' };

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

const upright = (atlas, name) => {
  const f = atlas.frame(name);
  const c = canvas(f.w, f.h);
  atlas.drawFrame(c.getContext('2d'), name);
  return c;
};

export async function createWorkspace(atlas, type, id, edits = {}) {
  const base = `${type}_${String(id).padStart(2, '0')}`;
  const parts = [];
  for (const n of partsOf(type)) {
    const stem = type === 'robot' || type === 'spider' ? `${base}_${String(n).padStart(2, '0')}` : base;
    const slots = SLOTS.map(([key, label, sfx]) => ({ key, label, name: `${stem}${sfx}_001.png` }))
      .filter((l) => atlas.frame(l.name) || l.key === 'detail' || edits[l.name]);
    const box = boundsOf(atlas, slots.filter((l) => atlas.frame(l.name)));
    const margin = Math.ceil(Math.max(box.w, box.h) * 0.2);
    const w = box.w + margin * 2, h = box.h + margin * 2;
    for (const l of slots) {
      l.canvas = canvas(w, h);
      const ctx = l.canvas.getContext('2d', { willReadFrequently: true });
      if (edits[l.name]) {
        const img = new Image();
        img.src = edits[l.name];
        await img.decode();
        ctx.drawImage(img, 0, 0);
      } else if (atlas.frame(l.name)) {
        const f = atlas.frame(l.name);
        ctx.drawImage(upright(atlas, l.name), Math.round((w - f.w) / 2 + f.offset.x), Math.round((h - f.h) / 2 - f.offset.y));
      }
    }
    parts.push({ w, h, layers: slots });
  }
  return { atlas, type, base, parts };
}

/** Draw a part into `out`, tinting the colour layers like the game does. */
export function render(out, part, colors, hidden) {
  out.width = part.w; out.height = part.h;
  const ctx = out.getContext('2d');
  const tmp = canvas(part.w, part.h);
  const t = tmp.getContext('2d');
  for (const l of part.layers) {
    if (hidden.has(l.key)) continue;
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, part.w, part.h);
    t.drawImage(l.canvas, 0, 0);
    if (TINT[l.key]) {
      t.globalCompositeOperation = 'multiply';
      t.fillStyle = colors[TINT[l.key]];
      t.fillRect(0, 0, part.w, part.h);
      t.globalCompositeOperation = 'destination-in';
      t.drawImage(l.canvas, 0, 0);
    }
    ctx.drawImage(tmp, 0, 0);
  }
}

/** Every frame of the icon at UHD: edited ones from the canvas, the rest untouched. */
function framesOf(ws, edits) {
  const names = new Set([...ws.atlas.frameNames(), ...Object.keys(edits)]);
  const layers = new Map(ws.parts.flatMap((p) => p.layers.map((l) => [l.name, l])));
  const out = [];
  for (const name of names) {
    const orig = ws.atlas.frame(name);
    if (!edits[name]) {
      out.push({ name, image: upright(ws.atlas, name), ox: orig.offset.x, oy: orig.offset.y,
        sw: orig.sourceSize.w, sh: orig.sourceSize.h });
      continue;
    }
    const src = layers.get(name)?.canvas;
    if (!src) continue;
    const { width: w, height: h } = src;
    const b = trimBox(src.getContext('2d').getImageData(0, 0, w, h).data, w, h)
      || { x: Math.floor(w / 2), y: Math.floor(h / 2), w: 1, h: 1 };   // erased layer
    const image = canvas(b.w, b.h);
    image.getContext('2d').drawImage(src, -b.x, -b.y);
    const ox = b.x + b.w / 2 - w / 2, oy = h / 2 - (b.y + b.h / 2);
    out.push({ name, image, ox, oy,
      sw: Math.max(orig?.sourceSize.w || 0, Math.ceil(b.w + 2 * Math.abs(ox))),
      sh: Math.max(orig?.sourceSize.h || 0, Math.ceil(b.h + 2 * Math.abs(oy))) });
  }
  return out;
}

const pngBytes = (c) => new Promise((resolve, reject) => c.toBlob(
  (b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a))) : reject(new Error('Could not write the PNG'))), 'image/png'));

export async function buildPack(ws, edits, name) {
  const enc = new TextEncoder();
  const files = [{ name: 'pack.json', data: enc.encode(JSON.stringify({
    textureldr: '1.11.0', name, id: `gdpackstudio.${ws.base.replace(/_/g, '-')}`, version: '1.0.0', author: 'GD Pack Studio',
  }, null, 2)) }];
  const frames = framesOf(ws, edits);
  for (const [suffix, k] of [['-uhd', 1], ['-hd', 0.5], ['', 0.25]]) {
    const scaled = frames.map((f) => {
      const w = Math.max(1, Math.round(f.image.width * k)), h = Math.max(1, Math.round(f.image.height * k));
      const image = canvas(w, h);
      const ctx = image.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(f.image, 0, 0, w, h);
      return { name: f.name, image, w, h, ox: f.ox * k, oy: f.oy * k,
        sw: Math.max(w, Math.round(f.sw * k)), sh: Math.max(h, Math.round(f.sh * k)) };
    });
    const { width, height, places } = packRects(scaled);
    const sheet = canvas(width, height);
    scaled.forEach((f, i) => sheet.getContext('2d').drawImage(f.image, places[i].x, places[i].y));
    const textureName = `icons/${ws.base}${suffix}.png`;
    files.push({ name: textureName, data: await pngBytes(sheet) },
      { name: `icons/${ws.base}${suffix}.plist`,
        data: enc.encode(plistText(scaled.map((f, i) => ({ ...f, ...places[i] })), { width, height, textureName })) });
  }
  return makeZip(files);
}
