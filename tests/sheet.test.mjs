import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {inflateRawSync} from 'node:zlib';
import {extractDocx} from '../docs/import/extract-docx.js';
import {buildProgram} from '../docs/import/structure.js';

// La scheda reale è personale: non è nel repository. Il test gira solo se il file esiste.
const SAMPLE = process.env.EASY_GYM_SAMPLE ?? '/home/dberton/Documents/Personal/Scheda-Split-Completa.docx';
const skip = !existsSync(SAMPLE) && 'scheda di esempio non disponibile (imposta EASY_GYM_SAMPLE)';

let program;
test.before(async () => {
  if (skip) return;
  program = buildProgram(await extractDocx(new Uint8Array(await readFile(SAMPLE)), inflateRawSync));
});

test('13 settimane in 4 blocchi, la 13 è il test', {skip}, () => {
  assert.equal(program.weeks.length, 13);
  assert.equal(program.blocks, 4);
  assert.deepEqual(program.weeks.filter(w => w.test).map(w => w.n), [13]);
});

test('massimali dedotti dalla scheda', {skip}, () => {
  assert.deepEqual([program.maxes.squat.value, program.maxes.bench.value, program.maxes.deadlift.value], [200, 120, 200]);
});

test('i kg scritti coincidono con quelli ricalcolati', {skip}, () => {
  assert.deepEqual(program.anomalies.filter(a => a.code === 'kg-mismatch'), []);
});

test('mattina e pomeriggio dall\'ordine delle tabelle; stacco assegnato per esclusione', {skip}, () => {
  const day = k => program.days.find(d => d.key === k);
  assert.deepEqual(day('LUNEDI').sessions.map(s => [s.label, s.slot]), [['mattina', 'SQUAT 1'], ['pomeriggio', 'PANCA 1']]);
  assert.deepEqual(day('GIOVEDI').sessions.map(s => [s.label, s.slot]), [['mattina', 'PANCA 3'], ['pomeriggio', 'STACCO 2']]);
  assert.equal(day('LUNEDI').sessions[1].items[0].slot, 'STACCO 1');
  assert.equal(program.questions.length, 2);
});

test('colori del semaforo letti per cella', {skip}, () => {
  const cell = (n, slot) => program.weeks[n - 1].cells[slot].rating;
  assert.equal(cell(6, 'SQUAT 1'), 'green');
  assert.equal(cell(6, 'PRESSA'), 'red');
  assert.equal(cell(8, 'PANCA 2'), 'yellow');
  assert.equal(cell(4, 'STACCO 2'), 'red');
  assert.equal(cell(10, 'SQUAT 1'), null);
});

test('serie dipendenti dalla top set', {skip}, () => {
  const [top, back] = program.weeks[6].cells['PANCA 3'].prescription.parts;
  assert.deepEqual([top.reps, top.rpe, top.weightKg], [5, 8, 105]);
  assert.deepEqual([back.reps, back.sets, back.relPercent], [5, 2, 90]);
});
