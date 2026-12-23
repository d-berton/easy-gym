// Set tracking and rest timer state. No DOM.
// The number of sets is the one the parser read ("6x3s" = 3, "4x8" = 4, a top set "5@8" = 1); 0 means no boxes.
export const setCount = part => Number.isInteger(part?.sets) && part.sets > 0 && part.sets <= 30 ? part.sets : 0;

export const doneSets = (log, part, total) => (log?.done?.[part] ?? []).filter(i => i < total);

export function toggleSet(log, part, set) {
  const done = {...log.done}, list = done[part] ?? [];
  const next = list.includes(set) ? list.filter(i => i !== set) : [...list, set].sort((a, b) => a - b);
  if (next.length) done[part] = next; else delete done[part];
  if (Object.keys(done).length) log.done = done; else delete log.done;
  return next.includes(set);
}

export const validDone = done => done !== null && typeof done === 'object' && !Array.isArray(done) &&
  Object.entries(done).every(([part, sets]) => /^\d+$/.test(part) && Array.isArray(sets) && new Set(sets).size === sets.length && sets.every(i => Number.isInteger(i) && i >= 0 && i < 100));

// A card is finished once it is rated or all its sets are ticked.
export function sessionState(cards) {
  const counts = {green: 0, yellow: 0, red: 0};
  let done = 0, total = 0, unrated = 0;
  for (const card of cards) {
    done += card.done; total += card.total;
    if (counts[card.rating] !== undefined) counts[card.rating]++; else unrated++;
  }
  const complete = cards.length > 0 && cards.every(c => c.rating || (c.total > 0 && c.done >= c.total));
  return {done, total, counts, unrated, complete};
}

// The running rest timer is kept apart from the archive: it is throwaway state, never part of a backup.
const REST = 'easy-gym.rest';
export const loadRest = () => {
  try { const r = JSON.parse(localStorage.getItem(REST)); return Number.isFinite(r?.end) ? r : null; } catch { return null; }
};
export const saveRest = rest => {
  try { if (rest) localStorage.setItem(REST, JSON.stringify(rest)); else localStorage.removeItem(REST); } catch {}
};
