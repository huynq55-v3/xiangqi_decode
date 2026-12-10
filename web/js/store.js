// Tiny key-value store on IndexedDB (falls back to memory when IndexedDB is unavailable).
const mem = new Map();
let dbp = null;
function open() {
  if (!dbp) dbp = new Promise(resolve => {
    try {
      const r = indexedDB.open("xq-decode", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch (e) { resolve(null); }
  });
  return dbp;
}
function tx(mode, fn) {
  return open().then(db => new Promise(resolve => {
    if (!db) return resolve(fn(null));
    try {
      const t = db.transaction("kv", mode), s = t.objectStore("kv"), r = fn(s);
      t.oncomplete = () => resolve(r && "result" in r ? r.result : undefined);
      t.onerror = t.onabort = () => resolve(undefined);
    } catch (e) { resolve(undefined); }
  }));
}
export const kv = {
  async get(k) { const v = await tx("readonly", s => (s ? s.get(k) : { result: mem.get(k) })); return v === undefined ? mem.get(k) : v; },
  async set(k, v) { mem.set(k, v); await tx("readwrite", s => s && s.put(v, k)); },
  async del(k) { mem.delete(k); await tx("readwrite", s => s && s.delete(k)); },
  async keys(prefix) {
    const all = await tx("readonly", s => (s ? s.getAllKeys() : { result: [...mem.keys()] }));
    return (all || [...mem.keys()]).filter(k => typeof k === "string" && k.startsWith(prefix));
  },
};
