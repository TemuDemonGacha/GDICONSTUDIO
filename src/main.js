import { MANIFEST, RESOLUTIONS, pickDefaultResolution, createAssetService, AssetError } from './assets/index.js';

const $ = (id) => document.getElementById(id);
const gh = MANIFEST.sources['github-gdimagebrowser'];
const svc = createAssetService();

const fill = (el, items, sel) => { el.innerHTML = ''; for (const [v, t] of items) { const o = new Option(t, v); o.selected = v === sel; el.add(o); } };
fill($('ver'), Object.keys(gh.versions).map((v) => [v, gh.versions[v].sheets ? `${v}` : `${v} (not inspected)`]), MANIFEST.defaults.version);
fill($('sheet'), gh.versions[MANIFEST.defaults.version].sheets.map((s) => [s, s]), 'GJ_GameSheet02');
fill($('res'), Object.entries(RESOLUTIONS).map(([k, r]) => [k, r.label]), pickDefaultResolution());

const out = $('out');
const li = (cls, text) => { const e = document.createElement('li'); if (cls) e.className = cls; e.textContent = text; return e; };
const kb = (n) => (n / 1024 / 1024 >= 1 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB');

$('go').onclick = async () => {
  out.textContent = 'Loading…';
  const req = { sheet: $('sheet').value, version: $('ver').value, resolution: $('res').value };
  try {
    const a = await svc.getAtlas(req);
    out.textContent = '';
    const ul = document.createElement('ul');
    ul.append(
      li('ok', `Loaded ${req.sheet} ${a.version} ${a.resolution.toUpperCase()} from ${a.sourceId}`),
      li('', a.fromCache ? 'Served from cache, no download.' : 'Downloaded and cached.'),
      li('', `${a.width}×${a.height}px, ${a.atlas.frames.size} frames, plist format ${a.atlas.meta.format}`),
    );
    out.append(ul);
    const c = document.createElement('canvas'); c.width = a.width; c.height = a.height;
    c.getContext('2d').drawImage(a.image, 0, 0); out.append(c);
  } catch (e) {
    out.textContent = '';
    const ul = document.createElement('ul');
    ul.append(li('bad', e.message));
    for (const t of e.attempts || []) ul.append(li(t.kind === 'skipped' ? '' : 'warn', `${t.sourceId}: ${t.kind}${t.detail ? ' – ' + t.detail : ''}`));
    if (!(e instanceof AssetError)) ul.append(li('bad', String(e)));
    out.append(ul);
  }
};
$('stats').onclick = async () => { const s = await svc.cache.stats(); out.textContent = `${s.entries} cached files, ${kb(s.bytes)}${s.persistent ? '' : ' (memory only)'}`; };
$('clear').onclick = async () => { await svc.cache.clear(); out.textContent = 'Cache cleared.'; };
