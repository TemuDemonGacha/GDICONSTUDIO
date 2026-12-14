// Icon-editor-facing API: decoded sheet + frame lookup + drawing helpers.
// The editor depends only on this file, never on sources, URLs or caching.
import { createCache } from './cache.js';
import { createAssetLoader } from './loader.js';
import { MANIFEST, pickDefaultResolution } from './manifest.js';

export function createAssetService(opts = {}) {
  const cache = opts.cache || createCache({ name: MANIFEST.cacheName });
  const loader = createAssetLoader({ cache, ...opts });
  const decoded = new Map();          // key -> Promise<Atlas>

  /** @returns Promise<Atlas>  (decoded once per sheet/version/resolution, then reused) */
  function getAtlas({ sheet, version, resolution, resolutions } = {}) {
    const res = resolutions || [resolution || pickDefaultResolution()];
    const key = `${sheet}|${version || MANIFEST.defaults.version}|${res.join(',')}`;
    if (!decoded.has(key)) {
      const p = loader.loadSheet({ sheet, version, resolutions: res }).then(async (s) => ({
        ...s,
        image: await decode(s.png),
        frame: (name) => s.atlas.frames.get(name) || null,
        frameNames: () => [...s.atlas.frames.keys()],
        /** Draw one frame (un-rotated) to ctx at (dx,dy). Trimmed padding is not re-added. */
        drawFrame(ctx, name, dx = 0, dy = 0) {
          const f = s.atlas.frames.get(name);
          if (!f) return false;
          const { x, y, w, h } = f.region;
          if (!f.rotated) { ctx.drawImage(this.image, x, y, w, h, dx, dy, w, h); return true; }
          ctx.save();
          // Direction confirmed visually on rotated text sprites in 2.209 GJ_GameSheet02.
          ctx.translate(dx, dy + f.h);
          ctx.rotate(-Math.PI / 2);
          ctx.drawImage(this.image, x, y, w, h, 0, 0, w, h);
          ctx.restore();
          return true;
        },
      }));
      p.catch(() => decoded.delete(key));        // allow retry after failure
      decoded.set(key, p);
    }
    return decoded.get(key);
  }

  return { getAtlas, loader, cache };
}

async function decode(blob) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}
