/**
 * Browser storage for the reply loop: IndexedDB first, localStorage as a fallback.
 * Never throws: every call resolves to { ok, ... } so a full or blocked store cannot crash the app.
 * Nothing here talks to the server.
 */
export const STORE_KEY = 'briefready.replyLoop.v1';
const DB_NAME = 'briefready';
const DB_STORE = 'kv';

function isQuotaError(err) {
  return Boolean(err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014));
}

function safeLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null; // e.g. blocked by browser privacy settings
  }
}

function idbRequest(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function makeIdbBackend(indexedDB) {
  let dbPromise = null;
  const open = () => {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('blocked'));
      });
    }
    return dbPromise;
  };
  const tx = async (mode, fn) => {
    const db = await open();
    const t = db.transaction(DB_STORE, mode);
    const result = await idbRequest(fn(t.objectStore(DB_STORE)));
    await new Promise((resolve, reject) => {
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('aborted'));
    });
    return result;
  };
  return {
    name: 'indexedDB',
    get: (key) => tx('readonly', (s) => s.get(key)),
    set: (key, value) => tx('readwrite', (s) => s.put(value, key)),
    remove: (key) => tx('readwrite', (s) => s.delete(key)),
  };
}

function makeLocalBackend(ls) {
  return {
    name: 'localStorage',
    get: async (key) => {
      const raw = ls.getItem(key);
      return raw ? JSON.parse(raw) : null;
    },
    set: async (key, value) => ls.setItem(key, JSON.stringify(value)),
    remove: async (key) => ls.removeItem(key),
  };
}

/**
 * @param {object} [deps] injectable for tests: { indexedDB, localStorage }
 */
export function createLocalStore(deps = {}) {
  const idb = 'indexedDB' in deps ? deps.indexedDB : typeof indexedDB !== 'undefined' ? indexedDB : null;
  const ls = 'localStorage' in deps ? deps.localStorage : safeLocalStorage();
  const backends = [idb && makeIdbBackend(idb), ls && makeLocalBackend(ls)].filter(Boolean);

  async function run(op) {
    let lastError = null;
    for (const b of backends) {
      try {
        return { ok: true, backend: b.name, value: await op(b) };
      } catch (err) {
        lastError = err;
        if (isQuotaError(err)) return { ok: false, error: 'full', backend: b.name };
      }
    }
    return { ok: false, error: backends.length ? 'unavailable' : 'unavailable', detail: lastError ? String(lastError.message || lastError) : 'no storage' };
  }

  return {
    available: backends.length > 0,
    async load() {
      // First backend that holds data wins (a save may have fallen back to localStorage).
      let anyOk = false;
      for (const b of backends) {
        try {
          const value = await b.get(STORE_KEY);
          anyOk = true;
          if (value != null) return { ok: true, backend: b.name, data: value };
        } catch {
          // try the next backend
        }
      }
      return anyOk ? { ok: true, data: null } : { ok: false, error: 'unavailable' };
    },
    save(data) {
      return run((b) => b.set(STORE_KEY, data));
    },
    async clear() {
      // Remove from every backend, so a fallback copy cannot reappear.
      let ok = true;
      for (const b of backends) {
        try {
          await b.remove(STORE_KEY);
        } catch {
          ok = false;
        }
      }
      return { ok };
    },
  };
}
