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
