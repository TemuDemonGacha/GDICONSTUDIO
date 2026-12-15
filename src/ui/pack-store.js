function memoryBackend() {
  const packs = new Map();
  return {
    persistent: false,
    async list() { return [...packs.values()].map(({ meta }) => meta); },
    async load(id) { return packs.get(id) || null; },
    async save(pack) { packs.set(pack.meta.id, pack); },
    async remove(id) { packs.delete(id); },
  };
}

async function idbBackend(idb = globalThis.indexedDB) {
  if (!idb) throw new Error('IndexedDB is not available');
  const db = await new Promise((resolve, reject) => {
    const request = idb.open('gdps-texture-packs', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('packs', { keyPath: 'meta.id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Texture Pack storage is blocked'));
  });
  const done = (transaction) => new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
  const all = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return {
    persistent: true,
    list: () => all(db.transaction('packs').objectStore('packs').getAll()).then((packs) => packs.map(({ meta }) => meta)),
    load: (id) => all(db.transaction('packs').objectStore('packs').get(id)).then((pack) => pack || null),
    async save(pack) {
      const tx = db.transaction('packs', 'readwrite');
      tx.objectStore('packs').put(pack);
      await done(tx);
    },
    async remove(id) {
      const tx = db.transaction('packs', 'readwrite');
      tx.objectStore('packs').delete(id);
      await done(tx);
    },
  };
}

export function memoryPackBackendForTests() {
  return memoryBackend();
}

export function createPackStore(backend, now = () => Date.now()) {
  let pending = backend ? Promise.resolve(backend) : idbBackend().catch(() => memoryBackend());
  const getBackend = () => pending;
  const newId = () => `t${now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  return {
    async isPersistent() { return (await getBackend()).persistent; },
    async list() { return (await (await getBackend()).list()).sort((a, b) => b.updatedAt - a.updatedAt); },
    async load(id) { return (await getBackend()).load(id); },
    async save({ meta = {}, ...data }) {
      const previous = meta.id ? await (await getBackend()).load(meta.id) : null;
      const nextMeta = {
        ...previous?.meta, ...meta,
        id: meta.id || newId(),
        updatedAt: now(),
        frameCount: data.frames?.length ?? previous?.frames?.length ?? 0,
      };
      const pack = { ...previous, ...data, meta: nextMeta };
      await (await getBackend()).save(pack);
      return pack;
    },
    async remove(id) { await (await getBackend()).remove(id); },
  };
}
