// Persistent asset cache (Cache Storage) + short-lived negative cache (localStorage).
// Keys are the final, commit-pinned URLs, so a cached entry never goes stale.
// Falls back to memory when Cache Storage is unavailable (insecure context, private mode).

const NEG_KEY = 'gdps:neg:v1';

export function createCache({
  name,
  cachesApi = globalThis.caches,
  storage = safeStorage(),
  now = () => Date.now(),
} = {}) {
  const memory = new Map();          // url -> {blob, meta}
  let cachePromise = null;
  const open = () =>
    (cachePromise ||= cachesApi
      ? cachesApi.open(name).catch(() => null)
      : Promise.resolve(null));

  return {
    async get(url) {
      const hit = memory.get(url);
      if (hit) return { ...hit, tier: 'memory' };
      const c = await open();
      if (!c) return null;
      try {
        const res = await c.match(url);
        if (!res) return null;
        const blob = await res.blob();
        const meta = {
          sourceId: res.headers.get('x-gdps-source'),
          fetchedAt: Number(res.headers.get('x-gdps-fetched')) || 0,
        };
        memory.set(url, { blob, meta });
        return { blob, meta, tier: 'persistent' };
      } catch { return null; }
    },

    async put(url, blob, meta) {
      memory.set(url, { blob, meta });
      const c = await open();
      if (!c) return false;
      try {
        await c.put(url, new Response(blob, {
          headers: {
            'content-type': blob.type || 'application/octet-stream',
            'x-gdps-source': meta.sourceId,
            'x-gdps-fetched': String(meta.fetchedAt),
          },
        }));
        return true;
      } catch { return false; }        // quota exceeded etc.: memory copy still works
    },

    // ---- negative cache: remember failures briefly so we don't hammer a dead URL ----
    isNegative(url) {
      const rec = readNeg(storage)[url];
      if (!rec) return null;
      if (rec.until <= now()) return null;
      return rec;
    },
    markNegative(url, kind, ttlMs) {
      const all = pruneNeg(readNeg(storage), now());
      all[url] = { kind, until: now() + ttlMs };
      writeNeg(storage, all);
    },
    clearNegative() { writeNeg(storage, {}); },

    async stats() {
      const c = await open();
      let entries = 0, bytes = 0;
      if (c) {
        for (const req of await c.keys()) {
          entries++;
          const res = await c.match(req);
          if (res) bytes += (await res.blob()).size;
        }
      }
      return { entries, bytes, persistent: !!c };
    },

    async clear() {
      memory.clear();
      writeNeg(storage, {});
      if (cachesApi) await cachesApi.delete(name).catch(() => {});
      cachePromise = null;
    },
  };
}

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}
function readNeg(s) {
  try { return JSON.parse(s?.getItem(NEG_KEY) || '{}') || {}; } catch { return {}; }
}
function writeNeg(s, obj) { try { s?.setItem(NEG_KEY, JSON.stringify(obj)); } catch { /* ignore */ } }
function pruneNeg(obj, t) {
  for (const k of Object.keys(obj)) if (obj[k].until <= t) delete obj[k];
  return obj;
}
