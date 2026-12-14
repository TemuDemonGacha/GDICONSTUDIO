// Pure sprite-sheet helpers: trim, pack, and write a Cocos2d format-3 plist.

/** Opaque bounding box of RGBA data, or null when fully transparent. */
export function trimBox(rgba, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!rgba[(y * w + x) * 4 + 3]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Shelf-pack [{w,h}] (no rotation). Returns {width,height,places:[{x,y}]} in input order. */
export function packRects(rects, pad = 2) {
  const area = rects.reduce((s, r) => s + (r.w + pad) * (r.h + pad), 0);
  const max = Math.max(...rects.map((r) => r.w));
  const width = Math.max(max + 2 * pad, Math.ceil(Math.sqrt(area)) + 2 * pad);
  const places = [];
  let x = pad, y = pad, row = 0;
  for (const i of rects.map((_, i) => i).sort((a, b) => rects[b].h - rects[a].h)) {
    const r = rects[i];
    if (x + r.w + pad > width) { x = pad; y += row + pad; row = 0; }
    places[i] = { x, y };
    x += r.w + pad;
    row = Math.max(row, r.h);
  }
  return { width, height: y + row + pad, places };
}

/** frames: [{name,x,y,w,h,ox,oy,sw,sh}] */
export function plistText(frames, { width, height, textureName }) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const str = (k, v) => `<key>${k}</key><string>${esc(v)}</string>`;
  const body = frames.map((f) => `<key>${esc(f.name)}</key><dict><key>aliases</key><array/>`
    + str('spriteOffset', `{${f.ox},${f.oy}}`) + str('spriteSize', `{${f.w},${f.h}}`)
    + str('spriteSourceSize', `{${f.sw},${f.sh}}`) + str('textureRect', `{{${f.x},${f.y}},{${f.w},${f.h}}}`)
    + '<key>textureRotated</key><false/></dict>').join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple Computer//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>frames</key><dict>
${body}
</dict>
<key>metadata</key><dict><key>format</key><integer>3</integer>${str('realTextureFileName', textureName)}${str('size', `{${width},${height}}`)}${str('textureFileName', textureName)}</dict>
</dict></plist>
`;
}
