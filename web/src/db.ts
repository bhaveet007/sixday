// A thin layer over IndexedDB. The name is prefixed because other sites can share this address.
const STORES = { kv: null, records: 'id', weeks: 'week', meals: 'date' } as const;
export type StoreName = keyof typeof STORES;
export type Write = { store: StoreName; put: unknown; key?: string } | { store: StoreName; remove: IDBValidKey } | { store: StoreName; clear: true };

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('sixday', 1);
    req.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES)) req.result.createObjectStore(name, keyPath ? { keyPath } : undefined);
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); opening = null; };
      resolve(req.result);
    };
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}

export async function readAll(): Promise<{ kv: Record<string, unknown>; records: unknown[]; weeks: unknown[]; meals: unknown[] }> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(Object.keys(STORES));
    const keys = tx.objectStore('kv').getAllKeys();
    const [kv, records, weeks, meals] = (['kv', 'records', 'weeks', 'meals'] as const).map((s) => tx.objectStore(s).getAll()) as [IDBRequest<unknown[]>, IDBRequest<unknown[]>, IDBRequest<unknown[]>, IDBRequest<unknown[]>];
    tx.oncomplete = () => resolve({ kv: Object.fromEntries(keys.result.map((k, i) => [String(k), kv.result[i]])), records: records.result, weeks: weeks.result, meals: meals.result });
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

/** All writes in one call succeed together or not at all. */
export async function write(writes: Write[]): Promise<void> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([...new Set(writes.map((w) => w.store))], 'readwrite');
    for (const w of writes) {
      const s = tx.objectStore(w.store);
      if ('clear' in w) s.clear();
      else if ('remove' in w) s.delete(w.remove);
      else s.put(w.put, w.key);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
