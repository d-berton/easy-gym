#!/usr/bin/env node
// Reads a .docx workout sheet and prints what Easy Gym understood. Never writes to the sheet.
import {readFile} from 'node:fs/promises';
import {inflateRawSync} from 'node:zlib';
import {extractDocx} from '../docs/import/extract-docx.js';
import {buildProgram} from '../docs/import/structure.js';

const [file, flag] = process.argv.slice(2);
if (!file) { console.error('Uso: node tools/leggi-scheda.mjs <scheda.docx> [--json]'); process.exit(1); }

const blocks = await extractDocx(new Uint8Array(await readFile(file)), inflateRawSync);
const program = buildProgram(blocks);
if (flag === '--json') { console.log(JSON.stringify(program, null, 2)); process.exit(0); }

const DAYS = {LUNEDI: 'Lunedì', MARTEDI: 'Martedì', MERCOLEDI: 'Mercoledì', GIOVEDI: 'Giovedì', VENERDI: 'Venerdì', SABATO: 'Sabato', DOMENICA: 'Domenica'};
const warn = w => ({
  'stray-percent': 'simbolo % isolato ignorato', 'no-s': `«${w.text}» senza «s»: letto come ripetizioni × serie`,
  'unknown-text': `testo non riconosciuto: «${w.word}»`, 'nothing-recognized': 'nessuna prescrizione riconosciuta'
}[w.code] ?? w.code);
const question = q => `«${q.title}» (${DAYS[q.day]}, ${q.session}) non ha il numero: assegnato per esclusione a ${q.pick}.`;
const anomaly = a => a.code === 'kg-mismatch' ? `Settimana ${a.week}, ${a.slot}: calcolato ${a.calc} kg, scritto ${a.written} kg.`
  : a.code === 'cell-warning' ? `Settimana ${a.week}, ${a.slot}: ${warn(a.warning)}` : `I kg scritti per ${a.lift} non corrispondono a un unico massimale.`;
const describe = p => [
  p.percent != null && `${p.percent}%${p.kg != null ? ` = ${p.kg} kg` : ''}`,
  p.rpe != null && `RPE ${p.rpe}`,
  p.reps != null && p.sets != null && `${p.reps}${p.repsMax ? '-' + p.repsMax : ''} rip × ${p.sets} serie`,
  p.relPercent != null && `${p.relPercent}% della top set`,
  p.tempo, p.durations && `${p.sets} × ${p.durations.join(' + ')}`, p.label,
  p.weightKg != null && !p.percent && `${p.weightKg} kg scritti`
].filter(Boolean).join(', ');

if (flag === '--celle') {
  for (const w of program.weeks) {
    console.log(`\nSETTIMANA ${w.n}${w.test ? ' (TEST)' : ''}  blocco ${w.block}`);
    for (const c of Object.values(w.cells)) {
      const detail = c.prescription.kind === 'prescription' ? c.prescription.parts.map(describe).join(' | ') : c.prescription.kind;
      console.log(`  ${c.slot.padEnd(22)} ${c.variant ? `[${c.variant}] ` : ''}${detail}   «${c.text}»`);
    }
  }
  process.exit(0);
}
const part = describe;
const dot = {green: '🟢', yellow: '🟡', red: '🔴'};

console.log(`\nSETTIMANE: ${program.weeks.length}   BLOCCHI: ${program.blocks}`);
console.log('\nMASSIMALI DEDOTTI (dai kg scritti nella scheda)');
for (const [lift, m] of Object.entries(program.maxes)) console.log(`  ${lift.padEnd(9)} ${m ? `${m.value} kg (intervallo ${m.min}-${m.max}, ${m.pairs} confronti)` : 'non dedotto'}`);

console.log('\nGIORNI');
for (const d of program.days) for (const s of d.sessions) {
  const flag = s.confidence === 'green' ? '' : `  ⚠ ${s.confidence}`;
  console.log(`  ${d.label.padEnd(10)} ${s.label.padEnd(11)} ${s.title}  →  ${s.slot ?? '?'}${flag}`);
  for (const i of s.items) console.log(`      · ${i.name}${i.kind === 'schema' ? `  (schema: ${i.slot ?? '?'})` : i.kind === 'main-ref' ? `  → ${i.slot}  ⚠ ${i.confidence}` : i.prescription ? `  ${i.prescription.parts.map(part).join(' | ') || i.prescription.raw}` : ''}`);
}

console.log('\nANDAMENTO (colori letti dalla scheda)');
const slotKeys = program.slots.map(s => s.key);
console.log('  sett ' + slotKeys.map(k => k.slice(0, 11).padEnd(12)).join(''));
for (const w of program.weeks) {
  console.log(`  ${String(w.n).padStart(2)}${w.test ? 'T' : ' '}   ` + slotKeys.map(k => (w.cells[k] ? (dot[w.cells[k].rating] ?? '·') : ' ').padEnd(11)).join(' '));
}

const count = {green: 0, yellow: 0, red: 0};
for (const w of program.weeks) for (const c of Object.values(w.cells)) if (c.rating) count[c.rating]++;
console.log(`\nCelle valutate: 🟢 ${count.green}  🟡 ${count.yellow}  🔴 ${count.red}`);
console.log(`\nDA CONFERMARE (${program.questions.length}):`); program.questions.forEach(q => console.log('  - ' + question(q)));
console.log(`\nANOMALIE (${program.anomalies.length}):`); program.anomalies.forEach(a => console.log('  - ' + anomaly(a)));
console.log(`\nGLOSSARIO riconosciuto: ${program.glossary.join(', ')}\n`);
