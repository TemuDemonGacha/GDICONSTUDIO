// Zoom and pan maths. screen = image * zoom + (x,y). Pure, so it is unit-tested.
import { clamp } from './color.js';

export const ZOOM_MIN = 0.05;
export const ZOOM_MAX = 64;

export const createViewport = () => ({ zoom: 1, x: 0, y: 0 });

/** Zoom by `factor` keeping the image point under screen (sx,sy) fixed. */
export function zoomAt(vp, factor, sx, sy) {
  const zoom = clamp(vp.zoom * factor, ZOOM_MIN, ZOOM_MAX), k = zoom / vp.zoom;
  return { zoom, x: sx - (sx - vp.x) * k, y: sy - (sy - vp.y) * k };
}

export const toImage = (vp, sx, sy) => ({ x: (sx - vp.x) / vp.zoom, y: (sy - vp.y) / vp.zoom });
export const toScreen = (vp, ix, iy) => ({ x: ix * vp.zoom + vp.x, y: iy * vp.zoom + vp.y });
export const panBy = (vp, dx, dy) => ({ ...vp, x: vp.x + dx, y: vp.y + dy });

/** Centre the image in the view. Whole-number zooms (crisp pixels) are preferred above 100 %. */
export function fitView(imgW, imgH, viewW, viewH, pad = 24) {
  const raw = Math.min((viewW - pad * 2) / imgW, (viewH - pad * 2) / imgH);
  const zoom = clamp(raw >= 1 ? Math.floor(raw) : Math.max(raw, ZOOM_MIN), ZOOM_MIN, ZOOM_MAX);
  return centre({ zoom, x: 0, y: 0 }, imgW, imgH, viewW, viewH);
}

export function centre(vp, imgW, imgH, viewW, viewH) {
  return { ...vp, x: (viewW - imgW * vp.zoom) / 2, y: (viewH - imgH * vp.zoom) / 2 };
}

/** Never lose the image: keep at least `keep` screen px of it inside the view. */
export function clampPan(vp, imgW, imgH, viewW, viewH, keep = 48) {
  const w = imgW * vp.zoom, h = imgH * vp.zoom;
  return { ...vp,
    x: clamp(vp.x, keep - w, viewW - keep),
    y: clamp(vp.y, keep - h, viewH - keep) };
}
