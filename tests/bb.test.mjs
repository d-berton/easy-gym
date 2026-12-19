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
