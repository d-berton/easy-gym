import test from 'node:test';
import assert from 'node:assert/strict';
import {setCount, doneSets, toggleSet, sessionState} from '../docs/session.js';
import {parsePrescription} from '../docs/import/notation.js';
import {parseSets} from '../docs/import/structure-bb.js';
import {validate, emptyArchive, makePlan} from '../docs/store.js';

const counts = raw => parsePrescription(raw).parts.map(setCount);

test('le serie seguono la notazione', () => {
  assert.deepEqual(counts('70% (140 kg) - 6X3s'), [3]);
  assert.deepEqual(counts('4X8'), [4]);
  assert.deepEqual(counts('4X6/10'), [4]);
  assert.deepEqual(counts("3X1’00+1’00"), [3]);
  assert.deepEqual(counts('5@8 105kg + 5X2s X90%'), [1, 2]);
  assert.deepEqual(counts('2X10 + 2X15 - 160kg'), [2, 2]);
  assert.equal(setCount(parseSets('3x10-12')), 3);
});

test('serie non determinabili: nessuna casella', () => {
  assert.deepEqual(counts('DA 50 A 100 TOTALI'), []);
  assert.deepEqual(counts('80%'), [0]);
  for (const part of [undefined, {}, {sets: 0}, {sets: 2.5}, {sets: 500}]) assert.equal(setCount(part), 0);
});

test('spuntare e togliere una serie', () => {
  const log = {};
  assert.equal(toggleSet(log, '0', 2), true);
  assert.equal(toggleSet(log, '0', 0), true);
  assert.deepEqual(log.done, {0: [0, 2]});
  assert.deepEqual(doneSets(log, 0, 2), [0]);
  toggleSet(log, '0', 2);
  assert.equal(toggleSet(log, '0', 0), false);
  assert.deepEqual(log, {});
});

test('la seduta è completa con ogni esercizio valutato o spuntato', () => {
  assert.equal(sessionState([]).complete, false);
  assert.equal(sessionState([{rating: null, done: 2, total: 3}]).complete, false);
  assert.equal(sessionState([{rating: null, done: 0, total: 0}]).complete, false);
  const state = sessionState([{rating: 'green', done: 0, total: 3}, {rating: null, done: 4, total: 4}]);
  assert.deepEqual([state.complete, state.done, state.total, state.unrated, state.counts.green], [true, 4, 7, 1, 1]);
});

const program = {weeks: [{n: 1, cells: {}}], days: [], slots: []};
const wrap = (log, settings = {}) => {
  const plan = makePlan({name: 'x', program, logs: {'1|X': log}});
  return {...emptyArchive(), settings, plans: [plan], activeId: plan.id};
};

test('il campo done è facoltativo e validato', () => {
  assert.equal(validate(wrap({rating: 'green'})).settings.rest, 120);
  assert.deepEqual(validate(wrap({done: {0: [0, 1]}}, {rest: 0})).plans[0].logs['1|X'].done, {0: [0, 1]});
  for (const done of [null, [], 'x', {a: [0]}, {0: 1}, {0: [-1]}, {0: [1.5]}, {0: ['0']}, {0: [1, 1]}, {0: [1000]}])
    assert.throws(() => validate(wrap({done})), /invalid-archive/, JSON.stringify(done));
  for (const rest of [-1, 1, 4, 1.5, '90', 3601]) assert.throws(() => validate(wrap({}, {rest})), /invalid-archive/);
});
