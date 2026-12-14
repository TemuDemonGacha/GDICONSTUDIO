// Run: node tests/ui.test.mjs
import assert from 'node:assert/strict';
import { createProjectStore } from '../src/ui/projects.js';
import { CATEGORIES, validIcon, layersOf } from '../src/ui/icons.js';
import { MANIFEST, ICON_VERSION, iconSheet, sourceCanServe, buildUrl } from '../src/assets/manifest.js';

// every category is servable, and only the icon source serves it
for (const c of CATEGORIES) {
  const req = { sheet: iconSheet(c.type, c.count), ext: 'png', version: ICON_VERSION, resolution: 'uhd' };
  const ok = Object.entries(MANIFEST.sources).filter(([, s]) => sourceCanServe(s, req).ok).map(([id]) => id);
  assert.deepEqual(ok, ['github-gavatar']);
  assert.ok(!validIcon(c.type, 0) && !validIcon(c.type, c.count + 1));
}
assert.match(buildUrl(MANIFEST.sources['github-gavatar'], { file: 'icons/player_01-hd.png' }), /\/assets\/icons\/player_01-hd\.png$/);

const fake = { frame: (n) => ['swing_01_001.png', 'swing_01_2_001.png', 'robot_01_02_001.png'].includes(n) };
assert.deepEqual(layersOf(fake, 'swing', 1).map((l) => l.key), ['secondary', 'primary']);
assert.deepEqual(layersOf(fake, 'robot', 1, 2).map((l) => l.key), ['primary']);

const mem = {}; let t = 0;
const store = createProjectStore({ getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } }, () => ++t);
const a = store.create({ type: 'player', icon: 1, name: 'A' });
const b = store.create({ type: 'ship', icon: 2, name: 'B' });
assert.deepEqual(store.list().map((p) => p.name), ['B', 'A']);
store.update(a.id, { name: 'A2' });
assert.equal(store.list()[0].name, 'A2');
store.remove(b.id);
assert.equal(store.list().length, 1);
mem['gdps:projects:v1'] = 'not json';
assert.doesNotThrow(() => store.list());
// blocked storage: no crash, reports unsaved
assert.equal(createProjectStore(null).create({ type: 'player', icon: 1, name: 'x' }).saved, false);
console.log('ui tests passed');

// sheet + zip + fill
const { trimBox, packRects, plistText } = await import('../src/ui/sheet.js');
const { makeZip, crc32 } = await import('../src/ui/zip.js');
const { floodFill } = await import('../src/ui/paint.js');
const { parseSheetPlist } = await import('../src/assets/plist.js');
const px = new Uint8ClampedArray(4 * 4 * 4); px[(1 * 4 + 2) * 4 + 3] = 255;
assert.deepEqual(trimBox(px, 4, 4), { x: 2, y: 1, w: 1, h: 1 });
assert.equal(trimBox(new Uint8ClampedArray(16), 2, 2), null);
const rects = [{ w: 10, h: 5 }, { w: 40, h: 40 }, { w: 7, h: 30 }];
const pk = packRects(rects);
pk.places.forEach((a, i) => {
  assert.ok(a.x + rects[i].w <= pk.width && a.y + rects[i].h <= pk.height);
  pk.places.forEach((b, j) => i < j && assert.ok(a.x + rects[i].w <= b.x || b.x + rects[j].w <= a.x || a.y + rects[i].h <= b.y || b.y + rects[j].h <= a.y));
});
const back = parseSheetPlist(plistText([{ name: 'a_001.png', x: 2, y: 2, w: 10, h: 5, ox: -1.5, oy: 2, sw: 13, sh: 9 }],
  { width: 20, height: 9, textureName: 'icons/a.png' }));
assert.deepEqual(back.frames.get('a_001.png').offset, { x: -1.5, y: 2 });
assert.equal(back.meta.width, 20);
assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
assert.ok(makeZip([{ name: 'a', data: new Uint8Array([1]) }]).length > 22);
const d = new Uint8ClampedArray(3 * 1 * 4); d[7] = 255;           // solid pixel in the middle
assert.ok(floodFill(d, 3, 1, 0, 0, [255, 0, 0]));
assert.deepEqual([d[0], d[3], d[11]], [255, 255, 0]);             // does not leak past it
console.log('editor tests passed');
