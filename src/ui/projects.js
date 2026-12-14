// Recent projects, kept in localStorage. No export or pixel data yet (later phases).
const KEY = 'gdps:projects:v1';

export function createProjectStore(storage = safeStorage(), now = () => Date.now()) {
  let memory = [];
  const read = () => {
    try {
      const v = JSON.parse(storage.getItem(KEY) || '[]');
      return Array.isArray(v) ? v.filter((p) => p && p.id && p.type) : [];
    } catch { return memory; }
  };
  const write = (list) => {
    memory = list;
    try { storage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; }
  };
  return {
    /** Newest first. */
    list: () => read().sort((a, b) => b.updatedAt - a.updatedAt),
    get: (id) => read().find((p) => p.id === id) || null,
    create({ type, icon, name }) {
      const p = { id: `p${now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name, type, icon, updatedAt: now() };
      const saved = write([...read(), p]);
      return { ...p, saved };
    },
    update(id, patch) {
      return write(read().map((p) => (p.id === id ? { ...p, ...patch, id, updatedAt: now() } : p)));
    },
    remove(id) { return write(read().filter((p) => p.id !== id)); },
  };
}

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}
