// Bodybuilding-style sheet: one table per day, with columns such as ESERCIZIO | RIPETIZIONI | CARICO.
// Builds the same program shape as buildProgram, with a single starting week and no maxes.
// Tolerant of header wording, column order, extra columns (notes, rest) and of the day title being
// either the first row of the table or the paragraph just before it.
import {norm} from './notation.js';

const num = s => Number(String(s).replace(',', '.'));
const COLUMNS = {
  name: /^(ESERCIZIO|ESERCIZI|EXERCISE|MOVIMENTO|NOME)\b/i,
  sets: /^(RIPETIZIONI|RIPS?|REPS?|SERIE|SETS?|SERIE\s*[x×]\s*RIP\w*|S\s*[x×]\s*R)\b/i,
  load: /^(CARICO|CARICHI|PESO|PESI|KG|LOAD|WEIGHT)\b/i,
  note: /^(NOTE|NOTA|NOTES|RECUPERO|REST|RIPOSO|TEMPO|TECNICA)\b/i
};

const headerMap = cells => {
  const map = {};
  cells.forEach((c, i) => { for (const [key, re] of Object.entries(COLUMNS)) if (map[key] === undefined && re.test(norm(c.text))) map[key] = i; });
  return map.name !== undefined && (map.sets !== undefined || map.load !== undefined) ? map : null;
};

export function parseSets(raw) {
  const text = norm(raw);
  let m = text.match(/(\d+)\s*[xX×]\s*(\d+)(?:\s*[-–/]\s*(\d+))?/);
  if (!m) m = text.match(/(\d+)\s*serie\s*(?:da|di|x)?\s*(\d+)(?:\s*[-–/]\s*(\d+))?/i);
  if (!m) return null;
  return {sets: Number(m[1]), reps: Number(m[2]), ...(m[3] ? {repsMax: Number(m[3])} : {}), order: 'serie×reps'};
}

export function parseLoad(raw) {
  const text = norm(raw);
  const withUnit = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:kg|kili|chili)\b/gi)].map(m => num(m[1]));
  const kgs = withUnit.length ? withUnit : /^\d+(?:[.,]\d+)?$/.test(text) ? [num(text)] : [];
  return {text, kg: kgs[0] ?? null, ambiguous: kgs.length > 1 || /doppi|per lato|each|x\s*2\b/i.test(text)};
}

const titleOf = (text, fallback) => {
  const m = norm(text).match(/^(?:GIORNO|DAY)\s*(\d+)\b\s*(.*)$/i);
  return m ? {label: `GIORNO ${m[1]}`, extra: m[2]} : {label: norm(text) || `GIORNO ${fallback}`, extra: ''};
};

export function buildBbProgram(blocks) {
  const days = [], questions = [], anomalies = [], initial = {};
  let lastParagraph = '';
  for (const block of blocks) {
    if (block.type === 'p') { lastParagraph = block.text; continue; }
    const rows = block.rows.filter(r => r.some(c => norm(c.text)));
    let columns = null, title = null, items = [];
    const flush = () => {
      if (title && items.length) {
        const key = `G${days.length + 1}`;
        items.forEach((item, index) => { if (item.kgWritten != null) initial[`item:${key}:unico:${index}`] = {0: item.kgWritten}; });
        days.push({key, label: title.label, sessions: [{label: 'unico', slot: null, items}]});
      }
      items = [];
    };
    for (const [rowIndex, cells] of rows.entries()) {
      const filled = cells.filter(c => norm(c.text));
      if (filled.length === 1 && !headerMap(cells) && (cells.length === 1 || rowIndex === 0)) {
        if (title && items.length) flush();
        title = titleOf(filled[0].text, days.length + 1); columns = null; continue;
      }
      const map = headerMap(cells);
      if (map) { columns = map; if (!title) title = titleOf(lastParagraph, days.length + 1); continue; }
      const cols = columns ?? {name: 0, sets: 1, load: 2};
      if (!title) title = titleOf(lastParagraph, days.length + 1);
      const name = norm(cells[cols.name]?.text);
      if (!name) continue;
      const setsText = cols.sets !== undefined ? cells[cols.sets]?.text : '';
      const parsed = parseSets(setsText);
      const load = parseLoad(cols.load !== undefined ? cells[cols.load]?.text : '');
      const note = cols.note !== undefined ? norm(cells[cols.note]?.text) : '';
      if (!parsed) anomalies.push({code: 'no-sets', name, text: norm(setsText)});
      if (load.ambiguous) questions.push({code: 'load-text', name, text: load.text, kg: load.kg});
      const part = {...(parsed ?? {}), ...(load.kg != null ? {weightKg: load.kg} : {})};
      items.push({kind: 'own', name, note: note || null, prescription: parsed ? {kind: 'prescription', parts: [part], warnings: []} : {kind: 'empty'}, kgWritten: load.kg, loadText: load.text || null});
    }
    flush();
    lastParagraph = '';
  }
  return {kind: 'bb', weeks: days.length ? [{n: 1, test: false, cells: {}}] : [], slots: [], blocks: 1, days, maxes: {}, questions, anomalies, glossary: [], initial};
}
