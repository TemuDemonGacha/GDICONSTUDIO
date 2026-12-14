// Saved sprites. Pixel data is too big for localStorage, so it lives in IndexedDB (PNG bytes) with a
// small metadata record beside it. A memory backend is used when IndexedDB is unavailable.
export function memoryBackend() {
  const meta = new Map(), data = new Map();
  return {
    persistent: false,
    async list() { return [...meta.values()]; },
    async getMeta(id) { return meta.get(id) || null; },
    async getData(id) { return data.get(id) || null; },
    async save(m, bytes) { meta.set(m.id, m); data.set(m.id, bytes); },
    async saveMeta(m) { meta.set(m.id, m); },
    async remove(id) { meta.delete(id); data.delete(id); },
  };
}

export async function idbBackend(idb = globalThis.indexedDB, name = 'gdps-sprites') {
  if (!idb) throw new Error('IndexedDB is not available');
  const db = await new Promise((resolve, reject) => {
    const r = idb.open(name, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('data'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('IndexedDB is blocked'));
  });
  const done = (tx) => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); });
  const ask = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
  return {
    persistent: true,
    list: () => ask(db.transaction('meta').objectStore('meta').getAll()),
    getMeta: async (id) => (await ask(db.transaction('meta').objectStore('meta').get(id))) || null,
    getData: async (id) => (await ask(db.transaction('data').objectStore('data').get(id))) || null,
    async save(m, bytes) { const tx = db.transaction(['meta', 'data'], 'readwrite'); tx.objectStore('meta').put(m); tx.objectStore('data').put(bytes, m.id); await done(tx); },
    async saveMeta(m) { const tx = db.transaction('meta', 'readwrite'); tx.objectStore('meta').put(m); await done(tx); },
    async remove(id) { const tx = db.transaction(['meta', 'data'], 'readwrite'); tx.objectStore('meta').delete(id); tx.objectStore('data').delete(id); await done(tx); },
  };
}

export function createSpriteStore(backend, now = () => Date.now()) {
  let pending = backend ? Promise.resolve(backend) : idbBackend().catch(() => memoryBackend());
  const be = () => pending;
  const newId = () => `s${now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return {
    get persistent() { return pending.persistent ?? null; },
    async isPersistent() { return (await be()).persistent; },
    /** Newest first. */
    async list() { return (await (await be()).list()).sort((a, b) => b.updatedAt - a.updatedAt); },
    async meta(id) { return (await be()).getMeta(id); },
    /** {meta, bytes} or null */
    async load(id) {
      const b = await be(), meta = await b.getMeta(id);
      const bytes = meta && await b.getData(id);
      return meta && bytes ? { meta, bytes } : null;
    },
    /** rec: {id?, name, w, h, bytes, thumb?, source?} -> meta */
    async save({ id = newId(), name, w, h, bytes, thumb, source }) {
      const meta = { id, name, w, h, updatedAt: now(), ...(thumb ? { thumb } : {}), ...(source ? { source } : {}) };
      await (await be()).save(meta, bytes);
      return meta;
    },
    async rename(id, name) {
      const b = await be(), m = await b.getMeta(id);
      if (!m) return null;
      const next = { ...m, name, updatedAt: now() };
      await b.saveMeta(next);
      return next;
    },
    async remove(id) { await (await be()).remove(id); },
  };
}
