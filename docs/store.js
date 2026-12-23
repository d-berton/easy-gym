import {validDone} from './session.js';
import {REST_MIN, REST_MAX} from './rest.js';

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
  settings: {lang: null, theme: 'system', design: 'glass', accent: 'cyan', step: 2.5, rest: 120, sound: true},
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
  return {version: 2, settings: data.settings ?? {}, plans, activeId: plans[0]?.id ?? null};
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const REASONS = ['pain', 'fatigue', 'technique', 'reduced', 'time', 'other'];

export function validate(input) {
  const fail = () => { throw new Error('invalid-archive'); };
  const data = upgrade(input);
  if (!isObject(data) || data.version !== 2 || !isObject(data.settings) || !Array.isArray(data.plans)) fail();
  const step = data.settings.step;
  if (step !== undefined && !(Number.isFinite(step) && step > 0)) fail();
  const rest = data.settings.rest;
  if (rest !== undefined && !(rest === 0 || (Number.isInteger(rest) && rest >= REST_MIN && rest <= REST_MAX))) fail();
  if (data.settings.sound !== undefined && typeof data.settings.sound !== 'boolean') fail();
  for (const plan of data.plans) {
    if (!isObject(plan) || typeof plan.id !== 'string' || typeof plan.name !== 'string' || !['pl', 'bb'].includes(plan.kind)) fail();
    const program = plan.program;
    if (!isObject(program) || !Array.isArray(program.weeks) || !program.weeks.length || !Array.isArray(program.days) || !Array.isArray(program.slots)) fail();
    if (!program.weeks.every(w => isObject(w) && Number.isInteger(w.n) && w.n > 0 && isObject(w.cells))) fail();
    if (!program.days.every(d => isObject(d) && typeof d.key === 'string' && /^[A-Z0-9]+$/.test(d.key) && Array.isArray(d.sessions))) fail();
    if (!isObject(plan.logs) || !isObject(plan.maxes ?? {}) || !isObject(plan.view)) fail();
    if (typeof plan.createdAt !== 'string' || typeof plan.updatedAt !== 'string') fail();
    for (const [key, log] of Object.entries(plan.logs)) {
      if (!/^\d+\|/.test(key) || !isObject(log) || !['green', 'yellow', 'red', undefined, null].includes(log.rating)) fail();
      if (log.reason != null && !REASONS.includes(log.reason)) fail();
      if (log.weights != null && (!isObject(log.weights) || !Object.values(log.weights).every(Number.isFinite))) fail();
      if (log.note != null && typeof log.note !== 'string') fail();
      if (log.done !== undefined && !validDone(log.done)) fail();
    }
    plan.maxes ??= {};
    plan.archived = Boolean(plan.archived);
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

// Returns {archive, upgraded}. A stored archive that cannot be read throws, and the caller must not overwrite it.
export async function load() {
  const stored = await run('readonly', s => s.get(KEY));
  if (!stored) return {archive: emptyArchive(), upgraded: false};
  const archive = validate(stored);
  const upgraded = stored.version !== archive.version;
  if (upgraded) await run('readwrite', s => s.put(structuredClone(archive), KEY));
  return {archive, upgraded};
}

export const readRaw = () => run('readonly', s => s.get(KEY));

let asked = false;
export async function save(archive) {
  await run('readwrite', s => s.put(structuredClone(archive), KEY));
  // Ask once so the browser does not evict the archive when space runs low.
  if (!asked && navigator.storage?.persist) { asked = true; navigator.storage.persist().catch(() => {}); }
}

export const persisted = () => navigator.storage?.persisted?.() ?? Promise.resolve(false);
