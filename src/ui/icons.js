// Icon categories and layered drawing. Depends only on the asset service.
import { createAssetService, ICON_VERSION, ICON_COUNTS, iconSheet } from '../assets/index.js';

export const CATEGORIES = Object.freeze([
  ['player', 'Cube'], ['ship', 'Ship'], ['player_ball', 'Ball'], ['bird', 'UFO'], ['dart', 'Wave'],
  ['robot', 'Robot'], ['spider', 'Spider'], ['swing', 'Swing'], ['jetpack', 'Jetpack'],
].map(([type, label]) => Object.freeze({ type, label, count: ICON_COUNTS[type] })));

export const categoryOf = (type) => CATEGORIES.find((c) => c.type === type) || null;
export const validIcon = (type, id) => {
  const c = categoryOf(type);
  return !!c && Number.isInteger(id) && id >= 1 && id <= c.count;
};

// Preview tint only (the game's starting colours). Colour editing is Phase 3.
export const PREVIEW_COLORS = Object.freeze({ primary: '#7dff00', secondary: '#00ffff' });

export const service = createAssetService();
export const loadIcon = (type, id, resolution = 'hd') =>
  service.getAtlas({ sheet: iconSheet(type, id), version: ICON_VERSION, resolution });

/** Layers of one icon, bottom first. Robot and spider expose their parts separately. */
export function layersOf(atlas, type, id, part = 1) {
  let base = `${type}_${String(id).padStart(2, '0')}`;
  if (type === 'robot' || type === 'spider') base += `_${String(part).padStart(2, '0')}`;
  return [
    { key: 'glow', label: 'Glow', name: `${base}_glow_001.png`, tint: null, hidden: true },
    { key: 'dome', label: 'Dome', name: `${base}_3_001.png`, tint: null },
    { key: 'secondary', label: 'Secondary', name: `${base}_2_001.png`, tint: PREVIEW_COLORS.secondary },
    { key: 'primary', label: 'Primary', name: `${base}_001.png`, tint: PREVIEW_COLORS.primary },
    { key: 'detail', label: 'Detail', name: `${base}_extra_001.png`, tint: null },
  ].filter((l) => atlas.frame(l.name));
}

export const partsOf = (type) => (type === 'robot' || type === 'spider' ? [1, 2, 3, 4] : [1]);

/** Box (in sheet pixels) that holds every layer, centred on the icon origin. */
export function boundsOf(atlas, layers) {
  let w = 1, h = 1;
  for (const l of layers) {
    const f = atlas.frame(l.name);
    w = Math.max(w, f.w + 2 * Math.abs(f.offset.x));
    h = Math.max(h, f.h + 2 * Math.abs(f.offset.y));
  }
  return { w: Math.ceil(w), h: Math.ceil(h) };
}

/** Composite the visible layers into a new canvas. Offsets are y-up (Cocos2d). */
export function compose(atlas, layers, visible = (l) => !l.hidden) {
  const { w, h } = boundsOf(atlas, layers);
  const out = makeCanvas(w, h);
  const ctx = out.getContext('2d');
  for (const l of layers.filter(visible)) {
    const f = atlas.frame(l.name);
    const c = makeCanvas(f.w, f.h);
    const cx = c.getContext('2d');
    atlas.drawFrame(cx, l.name);
    if (l.tint) {
      cx.globalCompositeOperation = 'multiply';
      cx.fillStyle = l.tint;
      cx.fillRect(0, 0, f.w, f.h);
      cx.globalCompositeOperation = 'destination-in';   // restore the sprite's alpha
      atlas.drawFrame(cx, l.name);
    }
    ctx.drawImage(c, Math.round((w - f.w) / 2 + f.offset.x), Math.round((h - f.h) / 2 - f.offset.y));
  }
  return out;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
