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
  version: 2,
  settings: {lang: null, theme: 'system', accent: 'cyan', step: 2.5},
  plans: [], activeId: null
});

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
export const makePlan = ({name, program, maxes = {}, logs = {}, view}) => ({
  id: newId(), name, kind: program.kind === 'bb' ? 'bb' : 'pl', program, maxes, logs,
  view: view ?? {week: 1, day: program.days?.[0]?.key ?? null},
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), archived: false
});

// v1 held a single program at the top level; it becomes the first plan.
function upgrade(data) {
  if (data?.version !== 1) return data;
  const plans = data.program ? [{
    ...makePlan({name: data.program.name ?? 'Scheda', program: data.program, maxes: data.maxes ?? {}, logs: data.logs ?? {}, view: data.view}),
    createdAt: data.program.importedAt ?? new Date().toISOString()
  }] : [];
  return {version: 2, settings: data.settings, plans, activeId: plans[0]?.id ?? null};
}

export function validate(input) {
  const fail = () => { throw new Error('invalid-archive'); };
  const data = upgrade(input);
  if (!data || data.version !== 2 || typeof data.settings !== 'object' || !Array.isArray(data.plans)) fail();
  for (const plan of data.plans) {
    if (typeof plan?.id !== 'string' || !Array.isArray(plan.program?.weeks) || typeof plan.logs !== 'object' || Array.isArray(plan.logs)) fail();
    for (const [key, log] of Object.entries(plan.logs)) {
      if (!/^\d+\|/.test(key) || !['green', 'yellow', 'red', undefined, null].includes(log?.rating)) fail();
    }
  }
  const empty = emptyArchive();
  const ids = new Set(data.plans.map(p => p.id));
  if (ids.size !== data.plans.length) fail();
  return {...empty, ...data, settings: {...empty.settings, ...data.settings}, activeId: ids.has(data.activeId) ? data.activeId : null};
}

// The app works on the active plan as if it were the whole archive: program, maxes, logs and view.
export function facade(raw) {
  const plan = () => raw.plans.find(p => p.id === raw.activeId) ?? null;
  const field = (key, fallback) => ({
    enumerable: true,
    get: () => plan()?.[key] ?? fallback(),
    set: value => { const p = plan(); if (p) p[key] = value; }
  });
  return Object.defineProperties({}, {
    raw: {value: raw},
    settings: {enumerable: true, get: () => raw.settings, set: v => { raw.settings = v; }},
    plans: {enumerable: true, get: () => raw.plans, set: v => { raw.plans = v; }},
    activeId: {enumerable: true, get: () => raw.activeId, set: v => { raw.activeId = v; }},
    plan: {get: plan},
    program: field('program', () => null), maxes: field('maxes', () => null),
    logs: field('logs', () => ({})), view: field('view', () => ({week: 1, day: null}))
  });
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
