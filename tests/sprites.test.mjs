// Run: node tests/sprites.test.mjs   (pure sprite-editor core: colour, bitmap, history, viewport, png, store)
import assert from 'node:assert/strict';
import * as C from '../src/sprites/color.js';
import * as B from '../src/sprites/bitmap.js';
import { createHistory } from '../src/sprites/history.js';
import * as V from '../src/sprites/viewport.js';
import { encodePng, decodePng, isPng, PngError } from '../src/sprites/png.js';
import { createSpriteStore, memoryBackend } from '../src/sprites/store.js';

// ---- colour
assert.deepEqual(C.parseHex('#ff8000'), [255, 128, 0, 255]);
assert.deepEqual(C.parseHex('f80'), [255, 136, 0, 255]);
assert.deepEqual(C.parseHex('#11223344'), [17, 34, 51, 68]);
assert.deepEqual(C.parseHex('#f808'), [255, 136, 0, 136]);
for (const bad of ['', '#12', '#12345', 'zzzzzz', '#1234567']) assert.equal(C.parseHex(bad), null);
assert.equal(C.toHex([255, 128, 0]), '#ff8000');
assert.equal(C.toHex([1, 2, 3, 128]), '#01020380');
for (const rgb of [[0, 0, 0], [255, 255, 255], [12, 200, 99], [255, 0, 0], [3, 4, 250]]) {
  assert.deepEqual(C.hsvToRgb(...C.rgbToHsv(...rgb)), rgb);
  assert.deepEqual(C.hslToRgb(...C.rgbToHsl(...rgb)), rgb);
}
assert.deepEqual(C.rgbToHsv(255, 0, 0), [0, 1, 1]);

// ---- bitmap basics
assert.throws(() => B.createBitmap(0, 5), RangeError);
assert.throws(() => B.createBitmap(B.MAX_SIZE + 1, 1), RangeError);
const R = [255, 0, 0, 255], G = [0, 255, 0, 255], CLEAR = [0, 0, 0, 0];
const bm = B.createBitmap(8, 8);
assert.deepEqual(B.getPixel(bm, 0, 0), CLEAR);
assert.equal(B.getPixel(bm, 8, 0), null);
assert.equal(B.setPixel(bm, 3, 3, R), true);
assert.equal(B.setPixel(bm, -1, 3, R), false);
assert.deepEqual(B.getPixel(bm, 3, 3), R);

// brush: size, even offset, clip, erase keeps transparency
const b2 = B.createBitmap(10, 10);
assert.deepEqual(B.stampBrush(b2, 5, 5, 3, R), { x: 4, y: 4, w: 3, h: 3 });
assert.deepEqual(B.stampBrush(b2, 0, 0, 4, G), { x: 0, y: 0, w: 2, h: 2 });   // cropped at the edge
assert.deepEqual(B.getPixel(b2, 1, 1), G);
const b3 = B.createBitmap(10, 10);
B.stampBrush(b3, 5, 5, 9, R, { clip: { x: 4, y: 4, w: 2, h: 2 } });
assert.equal(B.uniqueColors(b3)[0].count, 4);
B.stampBrush(b3, 5, 5, 1, CLEAR);
assert.deepEqual(B.getPixel(b3, 5, 5), CLEAR);
const round = B.createBitmap(10, 10);
B.stampBrush(round, 5, 5, 6, R, { shape: 'round' });
assert.deepEqual(B.getPixel(round, 2, 2), CLEAR);                              // corner cut off
assert.deepEqual(B.getPixel(round, 5, 5), R);

// line: no gaps in any direction, and a single point works
const ln = B.createBitmap(20, 20);
B.drawLine(ln, 1, 1, 18, 7, 1, R);
let count = 0; for (let x = 1; x <= 18; x++) { let col = 0; for (let y = 0; y < 20; y++) if (B.getPixel(ln, x, y)[3]) col++; assert.ok(col >= 1, `gap at x=${x}`); count += col; }
assert.ok(count >= 18);
const dot = B.createBitmap(4, 4); B.drawLine(dot, 2, 2, 2, 2, 1, R); assert.equal(B.uniqueColors(dot)[0].count, 1);

// flood fill: contiguous stops at walls, tolerance, global mode, clip, no-op
const ff = B.createBitmap(6, 6);
for (let y = 0; y < 6; y++) B.setPixel(ff, 3, y, R);                           // wall
const ch = B.floodFill(ff, 0, 0, G);
assert.deepEqual(ch, { x: 0, y: 0, w: 3, h: 6 });
assert.deepEqual(B.getPixel(ff, 4, 0), CLEAR);                                 // other side untouched
assert.equal(B.floodFill(ff, 0, 0, G), null);                                  // already that colour
assert.equal(B.floodFill(ff, -1, 0, G), null);
const gl = B.createBitmap(6, 6); for (let y = 0; y < 6; y++) B.setPixel(gl, 3, y, R);
assert.ok(B.floodFill(gl, 0, 0, G, { contiguous: false }));
assert.deepEqual(B.getPixel(gl, 5, 5), G);
const tl = B.createBitmap(4, 1); B.setPixel(tl, 0, 0, [100, 100, 100, 255]); B.setPixel(tl, 1, 0, [110, 100, 100, 255]); B.setPixel(tl, 2, 0, [200, 0, 0, 255]);
B.floodFill(tl, 0, 0, G, { tolerance: 20 });
assert.deepEqual([B.getPixel(tl, 1, 0), B.getPixel(tl, 2, 0)], [G, [200, 0, 0, 255]]);
const cl = B.createBitmap(6, 6);
assert.deepEqual(B.floodFill(cl, 3, 3, R, { clip: { x: 2, y: 2, w: 3, h: 2 } }), { x: 2, y: 2, w: 3, h: 2 });
assert.equal(B.floodFill(cl, 0, 0, G, { clip: { x: 2, y: 2, w: 3, h: 2 } }), null);   // click outside the selection
const big = B.createBitmap(512, 512); const t0 = Date.now(); B.floodFill(big, 10, 10, R); assert.ok(Date.now() - t0 < 1500);

// regions, composite, flip, resize
const src = B.createBitmap(4, 4); B.stampBrush(src, 1, 1, 2, R);
const cp = B.copyRegion(src, { x: 0, y: 0, w: 2, h: 2 });
assert.deepEqual([cp.w, cp.h, B.uniqueColors(cp)[0].count], [2, 2, 4]);
assert.equal(B.copyRegion(src, { x: 9, y: 9, w: 2, h: 2 }), null);
B.clearRegion(src, { x: 0, y: 0, w: 2, h: 2 }); assert.equal(B.uniqueColors(src).length, 0);
const base = B.createBitmap(4, 4); B.setPixel(base, 1, 1, G);
const glass = B.createBitmap(2, 2); B.setPixel(glass, 0, 0, [255, 0, 0, 128]);   // half-transparent red
B.compositeOver(base, glass, 1, 1);
const mixed = B.getPixel(base, 1, 1); assert.equal(mixed[3], 255); assert.ok(mixed[0] > 100 && mixed[1] > 100);
B.compositeOver(base, glass, 2, 2);                                            // over empty: copied as is
assert.deepEqual(B.getPixel(base, 2, 2), [255, 0, 0, 128]);
B.compositeOver(base, glass, 3, 3);                                            // partly outside: cropped, no throw
const fl = B.createBitmap(3, 1); B.setPixel(fl, 0, 0, R); B.setPixel(fl, 2, 0, G);
assert.deepEqual(B.getPixel(B.flipBitmap(fl, 'h'), 0, 0), G);
assert.deepEqual(B.getPixel(B.flipBitmap(fl, 'v'), 0, 0), R);
const grown = B.resizeCanvas(fl, 5, 3, 0.5, 0.5);
assert.deepEqual(B.getPixel(grown, 1, 1), R); assert.deepEqual(B.getPixel(grown, 3, 1), G);
const shrunk = B.resizeCanvas(fl, 2, 1, 0, 0); assert.deepEqual(B.getPixel(shrunk, 0, 0), R);

// colour changes
const rc = B.createBitmap(3, 1); B.setPixel(rc, 0, 0, R); B.setPixel(rc, 1, 0, [250, 5, 5, 255]); B.setPixel(rc, 2, 0, G);
assert.equal(B.replaceColor(rc, R, [0, 0, 255, 255], 10), 2);
assert.deepEqual(B.getPixel(rc, 2, 0), G);
assert.equal(B.replaceColor(rc, G, [1, 1, 1, 255], 0, { x: 0, y: 0, w: 2, h: 1 }), 0);   // restricted to a selection
const alphaRecolour = B.createBitmap(3, 1);
B.setPixel(alphaRecolour, 0, 0, [90, 40, 20, 255]);
B.setPixel(alphaRecolour, 1, 0, [92, 42, 18, 96]);
B.setPixel(alphaRecolour, 2, 0, [0, 0, 0, 0]);
assert.equal(B.replaceRgbColor(alphaRecolour, [90, 40, 20], [5, 120, 210], 2), 2);
assert.deepEqual(B.getPixel(alphaRecolour, 0, 0), [5, 120, 210, 255]);
assert.deepEqual(B.getPixel(alphaRecolour, 1, 0), [5, 120, 210, 96]);
assert.deepEqual(B.getPixel(alphaRecolour, 2, 0), [0, 0, 0, 0]);
const mapped = B.createBitmap(4, 1);
B.setPixel(mapped, 0, 0, [255, 0, 0, 128]);
B.setPixel(mapped, 1, 0, [0, 255, 0, 255]);
B.setPixel(mapped, 2, 0, [0, 0, 0, 0]);
B.setPixel(mapped, 3, 0, [0, 0, 255, 255]);
assert.equal(B.replaceRgbColors(mapped, [
  { from: [255, 0, 0], to: [0, 255, 0] },
  { from: [0, 255, 0], to: [0, 0, 255] },
]), 2);
assert.deepEqual(B.getPixel(mapped, 0, 0), [0, 255, 0, 128]);
assert.deepEqual(B.getPixel(mapped, 1, 0), [0, 0, 255, 255]);
assert.deepEqual(B.getPixel(mapped, 2, 0), [0, 0, 0, 0]);
assert.deepEqual(B.getPixel(mapped, 3, 0), [0, 0, 255, 255]);
const orderedMap = B.createBitmap(2, 1);
B.setPixel(orderedMap, 0, 0, [10, 0, 0, 255]);
B.setPixel(orderedMap, 1, 0, [20, 0, 0, 255]);
B.replaceRgbColors(orderedMap, [
  { from: [9, 0, 0], to: [0, 0, 255], tolerance: 2 },
  { from: [10, 0, 0], to: [0, 255, 0] },
  { from: [20, 0, 0], to: [255, 0, 0] },
]);
assert.deepEqual(B.getPixel(orderedMap, 0, 0), [0, 0, 255, 255]);
assert.deepEqual(B.getPixel(orderedMap, 1, 0), [255, 0, 0, 255]);
assert.equal(B.adjustBrightness(alphaRecolour, 50), 2);
assert.deepEqual(B.getPixel(alphaRecolour, 0, 0), [3, 60, 105, 255]);
assert.deepEqual(B.getPixel(alphaRecolour, 1, 0), [3, 60, 105, 96]);
const hue = B.createBitmap(2, 1); B.setPixel(hue, 0, 0, R);
B.adjustHsl(hue, { hue: 120 }); assert.deepEqual(B.getPixel(hue, 0, 0), G);
assert.equal(B.getPixel(hue, 1, 0)[3], 0);                                     // transparency untouched
B.adjustHsl(hue, { light: -100 }); assert.deepEqual(B.getPixel(hue, 0, 0), [0, 0, 0, 255]);
assert.deepEqual(B.diffRect(B.createBitmap(4, 4), (() => { const x = B.createBitmap(4, 4); B.setPixel(x, 1, 2, R); B.setPixel(x, 3, 3, R); return x; })()), { x: 1, y: 2, w: 3, h: 2 });
assert.equal(B.diffRect(B.createBitmap(2, 2), B.createBitmap(2, 2)), null);

// ---- history
const hb = B.createBitmap(6, 6), hh = createHistory();
let snap = B.cloneBitmap(hb); B.stampBrush(hb, 1, 1, 2, R); assert.ok(hh.record(snap, hb));
snap = B.cloneBitmap(hb); B.floodFill(hb, 5, 5, G); assert.ok(hh.record(snap, hb));
assert.equal(hh.record(B.cloneBitmap(hb), hb), false);                         // nothing changed: nothing recorded
let cur = hh.undo(hb); assert.equal(cur, hb); assert.deepEqual(B.getPixel(hb, 5, 5), CLEAR); assert.deepEqual(B.getPixel(hb, 1, 1), R);
cur = hh.undo(hb); assert.equal(B.uniqueColors(hb).length, 0);
assert.equal(hh.undo(hb), null); assert.ok(hh.canRedo());
hh.redo(hb); hh.redo(hb); assert.deepEqual(B.getPixel(hb, 5, 5), G);
hh.undo(hb); snap = B.cloneBitmap(hb); B.setPixel(hb, 0, 5, R); hh.record(snap, hb);
assert.equal(hh.canRedo(), false);                                             // a new edit drops the redo branch
const before = B.cloneBitmap(hb), after = B.resizeCanvas(hb, 9, 9, 0, 0);       // size change is undoable too
hh.record(before, after);
const back = hh.undo(after); assert.deepEqual([back.w, back.h], [6, 6]); assert.deepEqual(B.getPixel(back, 0, 5), R);
const fwd = hh.redo(back); assert.deepEqual([fwd.w, fwd.h], [9, 9]);
const tiny = createHistory(20); const tb = B.createBitmap(8, 8);
for (let i = 0; i < 8; i++) { const s = B.cloneBitmap(tb); B.setPixel(tb, i, 0, R); tiny.record(s, tb); }
let n = 0; while (tiny.undo(tb)) n++; assert.ok(n < 8 && n >= 1, 'history is capped by memory');

// ---- viewport
let vp = { zoom: 2, x: 10, y: 20 };
const pt = V.toImage(vp, 100, 100), z = V.zoomAt(vp, 1.5, 100, 100);
const pt2 = V.toImage(z, 100, 100);
assert.ok(Math.abs(pt.x - pt2.x) < 1e-9 && Math.abs(pt.y - pt2.y) < 1e-9);       // point under the cursor stays put
assert.equal(V.zoomAt({ zoom: 60, x: 0, y: 0 }, 10, 0, 0).zoom, V.ZOOM_MAX);
assert.equal(V.zoomAt({ zoom: 0.06, x: 0, y: 0 }, 0.01, 0, 0).zoom, V.ZOOM_MIN);
const fit = V.fitView(16, 16, 400, 300);
assert.equal(fit.zoom, Math.floor((300 - 48) / 16)); assert.equal(fit.x, (400 - 16 * fit.zoom) / 2);
assert.ok(V.fitView(4000, 4000, 400, 300).zoom < 1);
const cp2 = V.clampPan({ zoom: 1, x: -5000, y: 5000 }, 100, 100, 400, 300);
assert.ok(cp2.x >= 48 - 100 && cp2.y <= 300 - 48);
const tsc = V.toScreen(vp, 3, 4); assert.deepEqual(V.toImage(vp, tsc.x, tsc.y), { x: 3, y: 4 });

// ---- PNG: lossless round trip incl. transparent pixels that still hold colour
const rnd = B.createBitmap(37, 19); let seed = 7;
for (let i = 0; i < rnd.data.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; rnd.data[i] = seed >> 16; }
for (let i = 0; i < rnd.data.length; i += 16) rnd.data[i + 3] = 0;               // some alpha 0 with leftover RGB
const png = await encodePng(rnd);
assert.ok(isPng(png));
const dec = await decodePng(png);
assert.deepEqual([dec.w, dec.h], [37, 19]);
assert.ok(Buffer.compare(Buffer.from(dec.data), Buffer.from(rnd.data)) === 0, 'PNG round trip is byte exact');
const flat = B.createBitmap(64, 64); B.stampBrush(flat, 30, 30, 20, R);
assert.ok((await encodePng(flat)).length < 600, 'flat art compresses');
await assert.rejects(() => decodePng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])), PngError);
await assert.rejects(() => decodePng(png.subarray(0, 40)), PngError);

// ---- store (memory backend; IndexedDB is covered by the browser test)
let tick = 0; const st = createSpriteStore(memoryBackend(), () => ++tick);
const a = await st.save({ name: 'A', w: 2, h: 2, bytes: new Uint8Array([1]) });
const b = await st.save({ name: 'B', w: 3, h: 3, bytes: new Uint8Array([2]), source: { kind: 'icon-layer', projectId: 'p1', name: 'x.png' } });
assert.deepEqual((await st.list()).map((m) => m.name), ['B', 'A']);
await st.save({ id: a.id, name: 'A', w: 2, h: 2, bytes: new Uint8Array([9]) });
assert.deepEqual((await st.list()).map((m) => m.name), ['A', 'B']);
assert.deepEqual([...(await st.load(a.id)).bytes], [9]);
assert.equal((await st.rename(b.id, 'B2')).name, 'B2'); assert.equal((await st.meta(b.id)).source.kind, 'icon-layer');
await st.remove(a.id); assert.equal(await st.load(a.id), null); assert.equal((await st.list()).length, 1);
console.log('sprite core tests passed');
