import {parsePrescription, norm} from './notation.js';
import {kgFor, inferMax} from './calc.js';

const strip = s => norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['"]/g, '').toUpperCase();
const DAY_NAMES = {LUNEDI: 'Lunedì', MARTEDI: 'Martedì', MERCOLEDI: 'Mercoledì', GIOVEDI: 'Giovedì', VENERDI: 'Venerdì', SABATO: 'Sabato', DOMENICA: 'Domenica'};
const LIFTS = {SQUAT: 'squat', PANCA: 'bench', STACCO: 'deadlift'};
const MAIN = /^(SQUAT|PANCA|STACCO)\b/;

// The user colours sheet cells green / yellow / red. Anything else is ignored.
export function ratingOf(fill) {
  if (!fill) return null;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(fill.slice(i, i + 2), 16));
  if (r > 200 && g < 90 && b < 90) return 'red';
  if (g > 200 && r < 90 && b < 90) return 'green';
  if (r > 200 && g > 200 && b < 110) return 'yellow';
  return null;
}

const splitTitle = text => {
  const t = norm(text), i = t.indexOf(' - ');
  return i < 0 ? {base: t, variant: ''} : {base: t.slice(0, i).trim(), variant: t.slice(i + 3).trim()};
};
const liftOf = base => LIFTS[MAIN.exec(strip(base))?.[1]] ?? null;

function classify(table) {
  const first = table.rows[0]?.map(c => strip(c.text)) ?? [];
  if (first[0] === 'SETTIMANA') return 'weekly';
  if (first.length && first.every(t => DAY_NAMES[t])) return 'days';
  return 'other';
}

function parseWeekly(table, blockOffset) {
  const weeks = [], slots = new Map();
  let titles = [], block = blockOffset - 1, seenWeek = true;
  for (const row of table.rows) {
    const head = row[0]?.text ?? '';
    if (/^\d+$/.test(head)) {
      seenWeek = true;
      const week = {n: Number(head), block, weekRating: ratingOf(row[0].fill), cells: Object.create(null), test: false};
      titles.forEach((t, j) => {
        if (!t) return;
        const cell = row[j + 1] ?? {text: '', fill: ''};
        const prescription = parsePrescription(cell.text);
        week.cells[t.base] = {slot: t.base, variant: t.variant, text: cell.text, rating: ratingOf(cell.fill), prescription};
        if (prescription.kind === 'test') week.test = true;
      });
      weeks.push(week);
    } else if (row.slice(1).some(c => c.text)) {
      if (seenWeek) { block++; seenWeek = false; }
      titles = row.slice(1).map(c => c.text ? splitTitle(c.text) : null);
      titles.forEach(t => {
        if (!t) return;
        const slot = slots.get(t.base) ?? {key: t.base, lift: liftOf(t.base), kind: MAIN.test(strip(t.base)) ? 'main' : 'accessory', variants: {}};
        slot.variants[block] = t.variant || '';
        slots.set(t.base, slot);
      });
    }
  }
  return {weeks, slots: [...slots.values()], blocks: block - blockOffset + 1};
}

function parseItem(lines) {
  const name = lines[0] ?? '';
  const m = /^(.*?)\s+-\s+(\d+(?:[.,]\d+)?)\s*KG$/i.exec(norm(name));
  const item = {name: m ? m[1].trim() : norm(name), kgWritten: m ? Number(m[2].replace(',', '.')) : null};
  const second = lines.slice(1).join(' ');
  if (!second) return {...item, kind: 'bare'};
  const prescription = parsePrescription(second);
  return prescription.kind === 'schema' ? {...item, kind: 'schema'} : {...item, kind: 'own', prescription};
}

function parseDays(tables, slots, sessionLabels) {
  const mainKeys = slots.filter(s => s.kind === 'main').map(s => s.key);
  const accessorySlots = slots.filter(s => s.kind === 'accessory');
  const used = new Set(), questions = [], days = new Map();
  const labels = tables.length >= 2 ? sessionLabels : ['unico'];

  const resolveMain = (title, where) => {
    if (mainKeys.includes(title)) { used.add(title); return {slot: title, confidence: 'green'}; }
    const root = strip(title);
    const pick = mainKeys.find(k => !used.has(k) && strip(k).startsWith(root + ' '));
    if (!pick) return {slot: null, confidence: 'red'};
    used.add(pick);
    questions.push({code: 'bare-lift', title, day: where.day, session: where.session, pick});
    return {slot: pick, confidence: 'amber'};
  };
  const accessoryFor = name => {
    const words = strip(name).split(' ');
    const head = words.slice(0, Math.min(2, words.length)).join(' ');
    return accessorySlots.find(s => strip(s.key) === strip(name) || strip(s.key).startsWith(head))?.key ?? null;
  };

  const grids = tables.map(t => t.rows);
  const dayKeys = grids[0][0].map(c => strip(c.text));
  dayKeys.forEach((key, col) => {
    const day = {key, label: DAY_NAMES[key], sessions: []};
    grids.forEach((rows, g) => {
      const titleCell = rows[1]?.[col];
      if (!titleCell?.text) return;
      const where = {day: key, session: labels[g]};
      const main = resolveMain(norm(titleCell.lines[0]), where);
      const session = {label: labels[g], title: norm(titleCell.lines[0]), slot: main.slot, confidence: main.confidence, items: []};
      for (const row of rows.slice(2)) {
        const cell = row[col];
        if (!cell?.lines.length) continue;
        const item = parseItem(cell.lines);
        if (item.kind === 'bare' && LIFTS[strip(item.name)]) {
          const r = resolveMain(item.name, where);
          session.items.push({...item, kind: 'main-ref', slot: r.slot, confidence: r.confidence});
        } else if (item.kind === 'schema') {
          session.items.push({...item, slot: accessoryFor(item.name), confidence: accessoryFor(item.name) ? 'green' : 'red'});
        } else session.items.push({...item, confidence: item.prescription?.warnings.length ? 'amber' : 'green'});
      }
      day.sessions.push(session);
    });
    days.set(key, day);
  });
  return {days: [...days.values()], questions};
}

export function buildProgram(blocks, {sessionLabels = ['mattina', 'pomeriggio'], step = 2.5} = {}) {
  const tables = blocks.filter(b => b.type === 'table');
  const byWeek = new Map(), slotMap = new Map();
  let blockCount = 0;
  // Each weekly table (squat, bench, deadlift) covers the same weeks: merge them by week number.
  for (const t of tables.filter(t => classify(t) === 'weekly')) {
    const parsed = parseWeekly(t, 1);
    blockCount = Math.max(blockCount, parsed.blocks);
    for (const w of parsed.weeks) {
      const merged = byWeek.get(w.n);
      if (!merged) byWeek.set(w.n, w);
      else {
        Object.assign(merged.cells, w.cells);
        merged.test ||= w.test;
        merged.weekRating ??= w.weekRating;
      }
    }
    for (const s of parsed.slots) slotMap.set(s.key, {...(slotMap.get(s.key) ?? {}), ...s, variants: {...(slotMap.get(s.key)?.variants ?? {}), ...s.variants}});
  }
  const weeks = [...byWeek.values()].sort((a, b) => a.n - b.n);
  const slots = [...slotMap.values()];
  const dayTables = tables.filter(t => classify(t) === 'days');
  const {days, questions} = dayTables.length ? parseDays(dayTables, slots, sessionLabels) : {days: [], questions: []};

  // Maxes: the sheet prints "percent (kg)"; the max that explains them all is the athlete's.
  const pairs = {squat: [], bench: [], deadlift: []}, anomalies = [];
  for (const w of weeks) for (const c of Object.values(w.cells)) {
    const lift = slots.find(s => s.key === c.slot)?.lift;
    for (const p of c.prescription.parts ?? []) if (lift && p.percent != null && p.kgWritten != null) pairs[lift].push({percent: p.percent, kg: p.kgWritten, week: w.n, slot: c.slot});
  }
  const maxes = {};
  for (const [lift, list] of Object.entries(pairs)) {
    const inferred = inferMax(list, step);
    maxes[lift] = inferred;
    if (list.length && !inferred) anomalies.push({code: 'no-single-max', lift});
  }
  for (const w of weeks) for (const c of Object.values(w.cells)) {
    const lift = slots.find(s => s.key === c.slot)?.lift;
    for (const p of c.prescription.parts ?? []) {
      if (!lift || !maxes[lift]) continue;
      if (p.percent != null) p.kg = kgFor(maxes[lift].value, p.percent, step);
      if (p.percent != null && p.kgWritten != null && p.kg !== p.kgWritten) anomalies.push({code: 'kg-mismatch', week: w.n, slot: c.slot, calc: p.kg, written: p.kgWritten});
    }
    for (const warning of c.prescription.warnings) anomalies.push({code: 'cell-warning', week: w.n, slot: c.slot, warning});
  }

  const glossary = blocks.filter(b => b.type === 'p').map(b => /^([A-ZÀ-Ü0-9°" %.\-]{1,40}):/.exec(b.text)?.[1].trim()).filter(t => t && !/^DEFINIZIONI/.test(t));
  return {weeks, slots, blocks: blockCount, days, maxes, anomalies, questions, glossary};
}
