import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSets, parseLoad, buildBbProgram} from '../docs/import/structure-bb.js';

test('sets and rep ranges', () => {
  assert.deepEqual(parseSets('3x10-12'), {sets: 3, reps: 10, repsMax: 12, order: 'serie×reps'});
  assert.deepEqual(parseSets('4x8'), {sets: 4, reps: 8, order: 'serie×reps'});
  assert.equal(parseSets(''), null);
});

test('loads, ambiguous ones are flagged', () => {
  assert.deepEqual(parseLoad('30 kg'), {text: '30 kg', kg: 30, ambiguous: false});
  assert.equal(parseLoad('17.5 kg / 20 kg').ambiguous, true);
  assert.equal(parseLoad('10kg + 5kg').kg, 10);
  assert.equal(parseLoad('8kg (doppi)').ambiguous, true);
  assert.equal(parseLoad('').kg, null);
});

test('day tables become days with one workout', () => {
  const c = t => ({text: t, lines: [t], fill: ''});
  const program = buildBbProgram([{type: 'table', rows: [[c('GIORNO 1')], [c('ESERCIZIO'), c('RIPETIZIONI'), c('CARICO')], [c('LAT MACHINE'), c('3x10-12'), c('30 kg')], [c('LEG EXTENSION'), c('3x8'), c('')]]}]);
  assert.equal(program.kind, 'bb');
  assert.equal(program.days.length, 1);
  assert.equal(program.days[0].sessions[0].items.length, 2);
  assert.deepEqual(program.initial, {'item:G1:unico:0': {0: 30}});
});

const c = t => ({text: t, lines: [t], fill: ''});
const row = (...v) => v.map(c);

test('other wording, column order, extra columns, title in a paragraph', () => {
  const program = buildBbProgram([
    {type: 'p', text: 'PUSH'},
    {type: 'table', rows: [row('Exercise', 'Kg', 'Sets x Reps', 'Note'), row('Panca piana', '60', '4 x 8', 'recupero 2 min'), row('Croci', '12 kg', '3×12-15', ''), row('Solo nome', '', '', '')]},
    {type: 'table', rows: [row('GIORNO B'), row('ESERCIZIO', 'SERIE', 'CARICO'), row('Squat', '4 serie da 6', '80 kg')]}
  ]);
  assert.equal(program.days.length, 2);
  assert.equal(program.days[0].label, 'PUSH');
  const [bench, flyes, bare] = program.days[0].sessions[0].items;
  assert.deepEqual(bench.prescription.parts[0], {sets: 4, reps: 8, order: 'serie×reps', weightKg: 60});
  assert.equal(bench.note, 'recupero 2 min');
  assert.equal(flyes.prescription.parts[0].repsMax, 15);
  assert.equal(bare.name, 'Solo nome');
  assert.equal(program.days[1].sessions[0].items[0].prescription.parts[0].sets, 4);
  assert.equal(program.days[1].sessions[0].items[0].kgWritten, 80);
});

test('a sheet with no recognisable table gives no weeks', () => {
  assert.equal(buildBbProgram([{type: 'p', text: 'ciao'}]).weeks.length, 0);
});
