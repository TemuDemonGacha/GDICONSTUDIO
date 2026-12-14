// Asset loader: manifest-driven, source fallback, persistent cache, typed failures.
//
// Rules enforced here (never silently relaxed):
//  * version must match exactly (no silent version substitution)
//  * resolution must match exactly unless the caller passes `resolutions: [...]` explicitly;
//    the result then reports `substituted: true` and the real resolution
//  * a plist is only ever paired with a PNG from the SAME source, version and resolution,
//    and the PNG's pixel size must equal the plist's metadata size
import { MANIFEST, sheetFile, buildUrl, sourceCanServe, validateManifest } from './manifest.js';
import { AssetError, FailureKind as K } from './errors.js';
import { parseSheetPlist } from './plist.js';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function createAssetLoader({
  manifest = MANIFEST,
  cache,
  fetchImpl = globalThis.fetch?.bind(globalThis),
  pageProtocol = globalThis.location?.protocol,
  isOnline = () => globalThis.navigator?.onLine !== false,
  now = () => Date.now(),
} = {}) {
  if (!cache) throw new Error('createAssetLoader: cache is required');
  const problems = validateManifest(manifest);
  if (problems.length) throw new Error('Invalid manifest: ' + problems.join('; '));

  const sources = Object.entries(manifest.sources)
    .map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => a.priority - b.priority);
  const inflight = new Map();         // url -> Promise (dedupe concurrent requests)
  const corsProbe = new Map();        // origin -> Promise<boolean reachable>

  // ---------- planning ----------
  function plan(req) {
    const r = normalize(req);
    return sources.map((source) => {
      const can = sourceCanServe(source, r);
      const file = sheetFile(r.sheet, r.resolution, r.ext);
      const url = can.ok ? buildUrl(source, { version: r.version, file }) : null;
      return { source, url, file, skip: can.ok ? null : can.reason };
    });
  }

  // ---------- single file ----------
  async function loadFile(req) {
    const r = normalize(req);
    const attempts = [];
    const tried = r.resolutions;
    for (const resolution of tried) {
      const rr = { ...r, resolution, resolutions: [resolution] };
      const cands = plan(rr);
      for (const c of cands) if (c.skip) attempts.push(skipRec(c));
      const live = cands.filter((c) => !c.skip);
      // Pass 1: any cached copy wins over any network request.
      for (const c of live) {
        const hit = await fromCache(c, rr);
        if (hit) return finish(hit, r, resolution);
      }
      // Pass 2: network in priority order.
      for (const c of live) {
        const out = await fromNetwork(c, rr);
        if (out.ok) return finish(out, r, resolution);
        attempts.push(out.attempt);
      }
    }
    throw new AssetError(
      `Could not load ${r.sheet}.${r.ext} (${r.version}, ${tried.join('/')})`, attempts);
  }

  // ---------- matched png + plist ----------
  async function loadSheet(req) {
    const r = normalize({ ...req, ext: 'png' });
    const attempts = [];
    for (const resolution of r.resolutions) {
      const base = { sheet: r.sheet, version: r.version, resolution };
      const cands = plan({ ...base, ext: 'png' }).filter((c) => {
        if (c.skip) { attempts.push(skipRec(c)); return false; }
        if (c.source.pngOnly || !c.source.provides.plist) {
          attempts.push({ sourceId: c.source.id, url: c.url, kind: K.SKIPPED,
            detail: 'source has no plist; PNG alone is not usable as an atlas' });
          return false;
        }
        return true;
      });
      for (const pass of ['cache', 'network']) {
        for (const c of cands) {
          const get = (ext) => {
            const cc = plan({ ...base, ext }).find((x) => x.source.id === c.source.id);
            return !cc || cc.skip ? Promise.resolve({ ok: false, attempt: skipRec(cc || c) })
              : pass === 'cache'
                ? fromCache(cc, { ...base, ext }).then((h) => h || { ok: false, attempt: null })
                : fromNetwork(cc, { ...base, ext });
          };
          const plistRes = await get('plist');
          if (!plistRes.ok) { if (plistRes.attempt) attempts.push(plistRes.attempt); continue; }
          const pngRes = await get('png');
          if (!pngRes.ok) { if (pngRes.attempt) attempts.push(pngRes.attempt); continue; }
          // Consistency check: PNG pixels must match plist metadata.
          let atlas;
          try { atlas = parseSheetPlist(await plistRes.blob.text()); }
          catch (e) { attempts.push({ sourceId: c.source.id, url: plistRes.url, kind: K.INVALID, detail: e.message }); continue; }
          const dim = await pngSize(pngRes.blob);
          if (atlas.meta.width && (dim.width !== atlas.meta.width || dim.height !== atlas.meta.height)) {
            attempts.push({ sourceId: c.source.id, url: pngRes.url, kind: K.MISMATCH,
              detail: `png ${dim.width}x${dim.height} vs plist ${atlas.meta.width}x${atlas.meta.height}` });
            continue;
          }
          return {
            sheet: r.sheet, version: r.version, requestedResolution: r.resolutions[0],
            resolution, substituted: resolution !== r.resolutions[0],
            sourceId: c.source.id, png: pngRes.blob, atlas, width: dim.width, height: dim.height,
            fromCache: pngRes.fromCache && plistRes.fromCache, urls: { png: pngRes.url, plist: plistRes.url },
          };
        }
      }
    }
    throw new AssetError(`Could not load sheet ${r.sheet} (${r.version}, ${r.resolutions.join('/')})`, attempts);
  }

  // ---------- internals ----------
  async function fromCache(c, r) {
    const hit = await cache.get(c.url);
    if (!hit) return null;
    return { ok: true, blob: hit.blob, url: c.url, sourceId: c.source.id, fromCache: true, tier: hit.tier,
      fetchedAt: hit.meta.fetchedAt, ext: r.ext };
  }

  async function fromNetwork(c, r) {
    const rec = (kind, detail) => ({ ok: false, attempt: { sourceId: c.source.id, url: c.url, kind, detail } });
    if (!c.url) return rec(K.SKIPPED, 'could not build URL');
    const neg = cache.isNegative(c.url);
    if (neg) return rec(K.NEG_CACHED, `failed earlier (${neg.kind}); retry after ${new Date(neg.until).toLocaleTimeString()}`);
    if (pageProtocol === 'https:' && c.url.startsWith('http://')) {
      return rec(K.MIXED_CONTENT, 'http source blocked from an https page');
    }
    if (!isOnline()) return rec(K.OFFLINE, 'device is offline');

    let p = inflight.get(c.url);
    if (!p) {
      p = download(c.url, r.ext, c.source.id).finally(() => inflight.delete(c.url));
      inflight.set(c.url, p);
    }
    const out = await p;
    if (!out.ok) {
      const ttl = out.kind === K.NOT_FOUND ? manifest.defaults.negativeTtlMs.notFound
        : manifest.defaults.negativeTtlMs.network;
      cache.markNegative(c.url, out.kind, ttl);
      return rec(out.kind, out.detail);
    }
    return { ok: true, blob: out.blob, url: c.url, sourceId: c.source.id, fromCache: false, tier: 'network',
      fetchedAt: out.fetchedAt, ext: r.ext };
  }

  async function download(url, ext, sourceId, attempt = 0) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), manifest.defaults.timeoutMs);
    try {
      const res = await fetchImpl(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
      if (!res.ok) {
        if (res.status >= 500 && attempt === 0) { await sleep(600); return download(url, ext, sourceId, 1); }
        return { ok: false, kind: [403, 404, 410].includes(res.status) ? K.NOT_FOUND : K.HTTP, detail: `HTTP ${res.status}` };
      }
      const blob = await res.blob();
      const bad = await validate(blob, ext);
      if (bad) return { ok: false, kind: K.INVALID, detail: bad };
      const fetchedAt = now();
      await cache.put(url, blob, { sourceId, fetchedAt });
      return { ok: true, blob, fetchedAt };
    } catch (e) {
      if (e && e.name === 'AbortError') return { ok: false, kind: K.TIMEOUT, detail: `no response in ${manifest.defaults.timeoutMs} ms` };
      return await classifyNetworkFailure(url);
    } finally { clearTimeout(timer); }
  }

  // A rejected fetch() hides whether it was CORS or connectivity. A no-cors HEAD resolves
  // (opaque) if the server is reachable, which tells the two apart.
  async function classifyNetworkFailure(url) {
    if (!isOnline()) return { ok: false, kind: K.OFFLINE, detail: 'device is offline' };
    const origin = new URL(url).origin;
    if (!corsProbe.has(origin)) {
      corsProbe.set(origin, fetchImpl(url, { method: 'HEAD', mode: 'no-cors', credentials: 'omit' })
        .then(() => true, () => false));
    }
    return (await corsProbe.get(origin))
      ? { ok: false, kind: K.CORS, detail: `${origin} is reachable but sends no CORS headers for this request` }
      : { ok: false, kind: K.NETWORK, detail: `${origin} is unreachable` };
  }

  async function validate(blob, ext) {
    if (!blob.size) return 'empty response';
    if (ext === 'png') {
      const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      return PNG_SIG.every((b, i) => head[i] === b) ? null : 'not a PNG (bad signature)';
    }
    const head = (await blob.slice(0, 512).text()).trimStart();
    return head.startsWith('<?xml') || head.startsWith('<plist') ? null : 'not a plist (bad header)';
  }

  function finish(hit, r, resolution) {
    return { ...hit, sheet: r.sheet, version: r.version, requestedResolution: r.resolutions[0],
      resolution, substituted: resolution !== r.resolutions[0] };
  }

  function normalize(req) {
    const version = req.version || manifest.defaults.version;
    const resolutions = req.resolutions?.length ? req.resolutions : [req.resolution || manifest.defaults.resolution];
    return { sheet: req.sheet, ext: req.ext, version, resolution: resolutions[0], resolutions };
  }

  const skipRec = (c) => ({ sourceId: c.source.id, url: c.url, kind: K.SKIPPED, detail: c.skip });

  return { plan, loadFile, loadSheet, cache, sources };
}

export async function pngSize(blob) {
  const b = new DataView(await blob.slice(0, 24).arrayBuffer());
  return { width: b.getUint32(16), height: b.getUint32(20) };   // IHDR, big-endian
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
