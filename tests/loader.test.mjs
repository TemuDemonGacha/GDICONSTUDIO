// Run: node tests/loader.test.mjs   (no network; fetch is mocked)
import assert from 'node:assert/strict';
import { createCache } from '../src/assets/cache.js';
import { createAssetLoader } from '../src/assets/loader.js';
import { parseSheetPlist } from '../src/assets/plist.js';
import { MANIFEST, validateManifest, sheetFile } from '../src/assets/manifest.js';

const png = (w, h) => {
  const b = new Uint8Array(33); b.set([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
  const v = new DataView(b.buffer); v.setUint32(16, w); v.setUint32(20, h); return new Blob([b], { type: 'image/png' });
};
const plist = (w, h) => new Blob([`<?xml version="1.0"?><plist version="1.0"><dict>
<key>frames</key><dict><key>a.png</key><dict><key>aliases</key><array/>
<key>spriteOffset</key><string>{5,0}</string><key>spriteSize</key><string>{870,413}</string>
<key>spriteSourceSize</key><string>{880,413}</string><key>textureRect</key><string>{{1,1},{870,413}}</string>
<key>textureRotated</key><true/></dict></dict>
<key>metadata</key><dict><key>format</key><integer>3</integer><key>size</key><string>{${w},${h}}</string>
<key>textureFileName</key><string>X.png</string></dict></dict></plist>`]);

function mk(routes, extra = {}) {
  const calls = [];
  const fetchImpl = async (url, o = {}) => {
    calls.push(`${o.method || 'GET'} ${url}`);
    const r = routes(url, o);
    if (r instanceof Error) throw r;
    return r;
  };
  const cache = createCache({ name: 't', cachesApi: null, storage: mem() });
  return { calls, cache, loader: createAssetLoader({ cache, fetchImpl, pageProtocol: 'https:', isOnline: () => true, ...extra }) };
}
const mem = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const ok = (blob) => ({ ok: true, status: 200, blob: async () => blob });
const st = (s) => ({ ok: false, status: s });

assert.deepEqual(validateManifest(MANIFEST), []);
assert.equal(sheetFile('GJ_GameSheet02', 'uhd', 'png'), 'GJ_GameSheet02-uhd.png');

// plist parsing (rotated frame, empty <array/>)
const a = parseSheetPlist(await plist(987, 978).text());
assert.equal(a.meta.width, 987);
assert.deepEqual(a.frames.get('a.png').region, { x: 1, y: 1, w: 413, h: 870 });

// 1. success + cache: second load makes no network call
{
  const t = mk((u) => u.endsWith('.plist') ? ok(plist(987, 978)) : ok(png(987, 978)));
  const s1 = await t.loader.loadSheet({ sheet: 'WorldSheet', resolution: 'hd' });
  assert.equal(s1.sourceId, 'github-gdimagebrowser'); assert.equal(s1.fromCache, false);
  const n = t.calls.length;
  const s2 = await t.loader.loadSheet({ sheet: 'WorldSheet', resolution: 'hd' });
  assert.equal(s2.fromCache, true); assert.equal(t.calls.length, n, 'no repeat download');
}
// 2. size mismatch (uhd png served for hd plist) is rejected, not accepted
{
  const t = mk((u) => u.endsWith('.plist') ? ok(plist(987, 978)) : ok(png(1974, 1956)));
  await assert.rejects(t.loader.loadSheet({ sheet: 'WorldSheet', resolution: 'hd' }), (e) => e.attempts.some(x => x.kind === 'size-mismatch'));
}
// 3. 404 then negative cache => no second request
{
  const t = mk(() => st(404));
  await assert.rejects(t.loader.loadFile({ sheet: 'WorldSheet', ext: 'png', resolution: 'hd' }));
  const n = t.calls.length;
  await assert.rejects(t.loader.loadFile({ sheet: 'WorldSheet', ext: 'png', resolution: 'hd' }), (e) => e.attempts.some(x => x.kind === 'recently-failed'));
  assert.equal(t.calls.length, n);
}
// 4. CORS detection: GET rejects, no-cors HEAD resolves => cors-blocked
{
  const t = mk((u, o) => o.mode === 'no-cors' ? ok(new Blob([])) : new TypeError('Failed to fetch'));
  await assert.rejects(t.loader.loadFile({ sheet: 'WorldSheet', ext: 'png', resolution: 'hd' }), (e) => e.attempts.some(x => x.kind === 'cors-blocked'));
}
// 5. RobTop: png-only never used as atlas; http skipped on https page; unlisted sheet not requested
{
  const t = mk(() => st(404));
  await assert.rejects(t.loader.loadSheet({ sheet: 'GJ_GameSheet', version: 'unknown', resolution: 'uhd' }),
    (e) => e.attempts.some(x => x.sourceId === 'robtop' && x.kind === 'skipped'));
  assert.ok(!t.calls.some(c => c.includes('robtopgames')), 'robtop must not be requested for atlas');
  await assert.rejects(t.loader.loadFile({ sheet: 'GJ_GameSheet', ext: 'png', version: 'unknown', resolution: 'uhd' }),
    (e) => e.attempts.some(x => x.sourceId === 'robtop' && x.kind === 'mixed-content'));
  const plan = t.loader.plan({ sheet: 'WorldSheet', ext: 'png', version: '2.209', resolution: 'uhd' });
  assert.match(plan.find(p => p.source.id === 'robtop').skip, /not offered/);
}
// 6. invalid body (HTML with 200) rejected
{
  const t = mk(() => ok(new Blob(['<html>oops</html>'])));
  await assert.rejects(t.loader.loadFile({ sheet: 'WorldSheet', ext: 'png', resolution: 'hd' }), (e) => e.attempts.some(x => x.kind === 'invalid-file'));
}
// 7. no silent resolution substitution unless requested
{
  const t = mk((u) => u.includes('-uhd') ? st(404) : ok(png(10, 10)));
  await assert.rejects(t.loader.loadFile({ sheet: 'WorldSheet', ext: 'png', resolution: 'uhd' }));
  const r = await t.loader.loadFile({ sheet: 'WorldSheet', ext: 'png', resolutions: ['uhd', 'hd'] });
  assert.equal(r.resolution, 'hd'); assert.equal(r.substituted, true);
}
console.log('all tests passed');
