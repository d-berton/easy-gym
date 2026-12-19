// Single place that touches storage. The archive is small, so it lives as one record in IndexedDB.
const DB = 'easy-gym', STORE = 'kv', KEY = 'archive';

const open = () => new Promise((resolve, reject) => {
  const request = indexedDB.open(DB, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const run = async (mode, action) => {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
};

export const emptyArchive = () => ({
  version: 1,
  settings: {lang: null, theme: 'system', accent: 'cyan', step: 2.5},
  maxes: null, program: null, logs: {}, view: {week: 1, day: null}
});

export function validate(data) {
  const fail = () => { throw new Error('invalid-archive'); };
  if (!data || data.version !== 1 || typeof data.settings !== 'object' || typeof data.logs !== 'object' || Array.isArray(data.logs)) fail();
  if (data.program !== null && !Array.isArray(data.program?.weeks)) fail();
  for (const [key, log] of Object.entries(data.logs)) {
    if (!/^\d+\|/.test(key) || !['green', 'yellow', 'red', undefined, null].includes(log?.rating)) fail();
  }
  return {...emptyArchive(), ...data, settings: {...emptyArchive().settings, ...data.settings}};
}

export async function load() {
  const stored = await run('readonly', s => s.get(KEY));
  return stored ? validate(stored) : emptyArchive();
}

let asked = false;
export async function save(archive) {
  await run('readwrite', s => s.put(structuredClone(archive), KEY));
  // Ask once so the browser does not evict the archive when space runs low.
  if (!asked && navigator.storage?.persist) { asked = true; navigator.storage.persist().catch(() => {}); }
}

export const persisted = () => navigator.storage?.persisted?.() ?? Promise.resolve(false);
