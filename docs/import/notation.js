// Parses one prescription cell, e.g. "70% (140 kg) - 7X5s", "5@8 105kg + 5X2s X90%", "2X10 + 2X15 - 160kg".
// Conventions found in the real sheet:
//   NXMs  -> N repetitions x M sets (main lifts; the trailing "s" flips the order)
//   NXM   -> N sets x M repetitions (accessories)
//   5@8   -> 5 repetitions at RPE 8;  @7 -> RPE 7;  X90% -> 90% of the top set weight
const N = '(\\d+(?:[.,]\\d+)?)';
const RE = {
  percKg: new RegExp(`${N}\\s*%\\s*\\(\\s*${N}\\s*KG\\s*\\)`, 'g'),
  rel: new RegExp(`X\\s*${N}\\s*%`, 'g'),
  perc: new RegExp(`${N}\\s*%`, 'g'),
  rpeReps: new RegExp(`(\\d+)\\s*@\\s*${N}`, 'g'),
  rpe: new RegExp(`@\\s*${N}`, 'g'),
  tempo: /(SALITA|DISCESA|FERMO)\s*(\d+)\s*"/g,
  repsSets: /(\d+)\s*X\s*(\d+)\s*S\b/g,
  setsReps: /(\d+)\s*X\s*(\d+)(?:\s*\/\s*(\d+))?/g,
  kg: new RegExp(`${N}\\s*KG\\b`, 'g')
};
const KNOWN_WORDS = new Set(['SUMO', 'REGULAR', 'PASSI']);

export const norm = s => String(s ?? '')
  .replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[“”„]/g, '"').replace(/[’‘´`]/g, "'")
  .replace(/×/g, 'X').replace(/\s+/g, ' ').trim();
const num = s => Number(String(s).replace(',', '.'));

function parseSegment(text) {
  let s = ' ' + text.toUpperCase() + ' ';
  const part = {};
  const warnings = [];
  const take = (re, fn) => { s = s.replace(re, (...m) => { fn(m); return ' '; }); };

  take(RE.percKg, m => { part.percent = num(m[1]); part.kgWritten = num(m[2]); });
  take(RE.rel, m => { part.relPercent = num(m[1]); });
  take(RE.perc, m => { part.percent = num(m[1]); });
  take(RE.rpeReps, m => { part.reps = Number(m[1]); part.sets = 1; part.rpe = num(m[2]); part.role = 'top'; });
  take(RE.rpe, m => { part.rpe = num(m[1]); });
  take(RE.tempo, m => { part.tempo = `${m[1]} ${m[2]}"`; });
  take(RE.repsSets, m => { part.reps = Number(m[1]); part.sets = Number(m[2]); part.order = 'reps×serie'; });
  take(RE.setsReps, m => {
    const mainLift = part.percent != null || part.rpe != null || part.relPercent != null;
    if (mainLift) {
      part.reps = Number(m[1]); part.sets = Number(m[2]); part.order = 'reps×serie';
      warnings.push({code: 'no-s', text: m[0].trim()});
    } else {
      part.sets = Number(m[1]); part.reps = Number(m[2]); part.order = 'serie×reps';
      if (m[3]) part.repsMax = Number(m[3]);
    }
  });
  take(RE.kg, m => { part.weightKg = num(m[1]); });

  if (part.relPercent != null) part.role = 'back-off';
  if (/%/.test(s)) { warnings.push({code: 'stray-percent'}); s = s.replace(/%/g, ' '); }
  const rest = s.replace(/[\s\-–—,:.()'"]+/g, ' ').trim();
  if (rest) {
    part.label = rest;
    for (const word of rest.split(' ')) if (!KNOWN_WORDS.has(word)) warnings.push({code: 'unknown-text', word});
  }
  if (part.reps == null && part.sets == null && part.rpe == null && part.percent == null && part.weightKg == null) {
    warnings.push({code: 'nothing-recognized'});
  }
  return {part, warnings};
}

export function parsePrescription(raw) {
  const text = norm(raw);
  const empty = {raw: text, kind: 'empty', parts: [], warnings: []};
  if (!text || /^[-–—]+$/.test(text)) return empty;
  if (/^TEST$/i.test(text)) return {...empty, kind: 'test'};
  if (/^SCHEMA$/i.test(text)) return {...empty, kind: 'schema'};
  const total = /^DA (\d+) A (\d+) TOTALI$/i.exec(text);
  if (total) return {...empty, kind: 'total', totalReps: [Number(total[1]), Number(total[2])]};
  const timed = /^(\d+)\s*X\s*((?:\d+'\d\d)(?:\s*\+\s*\d+'\d\d)*)$/i.exec(text);
  if (timed) {
    return {...empty, kind: 'prescription', parts: [{sets: Number(timed[1]), durations: timed[2].split(/\s*\+\s*/), order: 'serie×tempo'}]};
  }

  const parts = [], warnings = [];
  for (const segment of text.split(/\s*[;+]\s*/).filter(Boolean)) {
    const {part, warnings: w} = parseSegment(segment);
    parts.push(part);
    warnings.push(...w);
  }
  const weights = parts.filter(p => p.weightKg != null);
  if (weights.length === 1 && parts.length > 1 && parts.every(p => p === weights[0] || (p.percent == null && p.rpe == null && p.relPercent == null))) {
    for (const p of parts) if (p.weightKg == null) { p.weightKg = weights[0].weightKg; p.weightShared = true; }
  }
  return {raw: text, kind: 'prescription', parts, warnings, userKg: weights[0]?.weightKg ?? null};
}
