// Bodybuilding-style sheet: one table per day with columns ESERCIZIO | RIPETIZIONI | CARICO.
// Builds the same program shape as buildProgram, with a single starting week and no maxes.
import {norm} from './notation.js';

const num = s => Number(String(s).replace(',', '.'));
const isHeader = cells => /^ESERCIZIO\b/i.test(norm(cells[0]?.text));
const dayTitle = cells => norm(cells[0]?.text).match(/^(?:GIORNO|DAY)\s*(\d+)\b/i);

export function parseSets(raw) {
  const m = norm(raw).match(/(\d+)\s*[xX]\s*(\d+)(?:\s*[-–/]\s*(\d+))?/);
  if (!m) return null;
  return {sets: Number(m[1]), reps: Number(m[2]), ...(m[3] ? {repsMax: Number(m[3])} : {}), order: 'serie×reps'};
}

export function parseLoad(raw) {
  const text = norm(raw);
  const kgs = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*kg/gi)].map(m => num(m[1]));
  return {text, kg: kgs[0] ?? null, ambiguous: kgs.length > 1 || /doppi|per lato|each|x2/i.test(text)};
}

export function buildBbProgram(blocks) {
  const days = [], questions = [], anomalies = [], initial = {};
  for (const block of blocks) {
    if (block.type !== 'table') continue;
    let title = null, items = [];
    const flush = () => {
      if (title && items.length) days.push({key: `G${title}`, label: `GIORNO ${title}`, sessions: [{label: 'unico', slot: null, items}]});
      items = [];
    };
    for (const cells of block.rows) {
      const first = dayTitle(cells);
      if (first) { flush(); title = first[1]; continue; }
      if (isHeader(cells) || !title) continue;
      const name = norm(cells[0]?.text);
      if (!name) continue;
      const parsed = parseSets(cells[1]?.text);
      const load = parseLoad(cells[2]?.text);
      const index = items.length, day = `G${title}`;
      if (!parsed) anomalies.push({code: 'no-sets', day, name, text: norm(cells[1]?.text)});
      if (load.ambiguous) questions.push({code: 'load-text', name, text: load.text, kg: load.kg});
      const part = {...(parsed ?? {}), ...(load.kg != null ? {weightKg: load.kg} : {})};
      items.push({kind: 'own', name, prescription: parsed ? {kind: 'prescription', parts: [part], warnings: []} : {kind: 'empty'}, kgWritten: load.kg, loadText: load.text || null});
      if (load.kg != null) initial[`item:G${title}:unico:${index}`] = {0: load.kg};
    }
    flush();
  }
  return {
    kind: 'bb', weeks: days.length ? [{n: 1, test: false, cells: {}}] : [], slots: [], blocks: 1,
    days, maxes: {}, questions, anomalies, glossary: [], initial
  };
}
