import test from 'node:test';
import assert from 'node:assert/strict';
import {kgFor, roundTo, inferMax} from '../docs/import/calc.js';

test('arrotondamento al disco minimo da 2,5 kg', () => {
  assert.equal(roundTo(96), 95);
  assert.equal(roundTo(84), 85);
  assert.equal(roundTo(87), 87.5);
  assert.equal(roundTo(139.5), 140);
});

test('kg dalla percentuale e dal massimale', () => {
  assert.equal(kgFor(200, 70), 140);
  assert.equal(kgFor(120, 80), 95);
  assert.equal(kgFor(120, 72.5), 87.5);
  assert.equal(kgFor(200, 62.5), 125);
});

test('massimale dedotto dai kg scritti', () => {
  const m = inferMax([{percent: 70, kg: 85}, {percent: 80, kg: 95}, {percent: 85, kg: 102.5}, {percent: 72.5, kg: 87.5}]);
  assert.equal(m.value, 120);
});

test('nessun massimale se i kg scritti sono incoerenti', () => {
  assert.equal(inferMax([{percent: 70, kg: 140}, {percent: 70, kg: 100}]), null);
});

test('il passo di arrotondamento è configurabile', () => {
  assert.equal(kgFor(120, 70, 1), 84);
  assert.equal(kgFor(120, 70, 5), 85);
});
