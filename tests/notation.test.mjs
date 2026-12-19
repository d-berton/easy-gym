import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePrescription} from '../docs/import/notation.js';

const parts = raw => parsePrescription(raw).parts;

test('la "s" finale significa ripetizioni × serie', () => {
  const [p] = parts('70% (140 kg) - 7X5s');
  assert.deepEqual([p.percent, p.kgWritten, p.reps, p.sets, p.order], [70, 140, 7, 5, 'reps×serie']);
});

test('senza "s" è serie × ripetizioni (complementari)', () => {
  const [p] = parts('4X8');
  assert.deepEqual([p.sets, p.reps, p.order], [4, 8, 'serie×reps']);
  const [r] = parts('4X6/10');
  assert.deepEqual([r.sets, r.reps, r.repsMax], [4, 6, 10]);
});

test('percentuale decimale e separatore mancante', () => {
  const [p] = parts('62.5% (125 kg) 5X4s');
  assert.deepEqual([p.percent, p.kgWritten, p.reps, p.sets], [62.5, 125, 5, 4]);
  assert.equal(parts('72,5% (145 kg) - 7X5s')[0].percent, 72.5);
});

test('% isolato viene ignorato e segnalato, senza perdere la prescrizione', () => {
  const r = parsePrescription('50% (100 kg) - % 5X3s');
  assert.deepEqual([r.parts[0].percent, r.parts[0].reps, r.parts[0].sets], [50, 5, 3]);
  assert.ok(r.warnings.some(w => w.code === 'stray-percent'));
});

test('RPE come prefisso e peso scritto dall\'utente', () => {
  const [p] = parts('@7 10X3s - 80kg');
  assert.deepEqual([p.rpe, p.reps, p.sets, p.weightKg], [7, 10, 3, 80]);
  assert.equal(parts('@7 10X4s - 70KG')[0].weightKg, 70);
});

test('ripetizioni@RPE con back-off relativo alla top set', () => {
  const [top, back] = parts('5@8 105kg + 5X2s X90%');
  assert.deepEqual([top.reps, top.rpe, top.weightKg, top.role], [5, 8, 105, 'top']);
  assert.deepEqual([back.reps, back.sets, back.relPercent, back.role], [5, 2, 90, 'back-off']);
  assert.equal(back.weightKg, undefined);
});

test('più back-off e top set senza peso', () => {
  const [top, a, b] = parts('1@9 + 3X3sX85% + 5X2sX75%');
  assert.deepEqual([top.reps, top.rpe, top.weightKg], [1, 9, undefined]);
  assert.deepEqual([a.reps, a.sets, a.relPercent], [3, 3, 85]);
  assert.deepEqual([b.reps, b.sets, b.relPercent], [5, 2, 75]);
});

test('serie lenta con tempo, poi lavoro alla percentuale', () => {
  const [slow, work] = parts('75% (150 kg) - SALITA 5” 1X3s; 75% 3X2s');
  assert.deepEqual([slow.percent, slow.kgWritten, slow.tempo, slow.reps, slow.sets], [75, 150, 'SALITA 5"', 1, 3]);
  assert.deepEqual([work.percent, work.reps, work.sets], [75, 3, 2]);
  assert.equal(parts('80% (160 kg) - SALITA 3” 1X3s + 80% 3X2s').length, 2);
});

test('variante nel testo (SUMO) non genera avvisi', () => {
  const r = parsePrescription('SUMO 70% (140 kg) 5X2s');
  assert.equal(r.parts[0].label, 'SUMO');
  assert.deepEqual(r.warnings, []);
});

test('complementari composti: il peso scritto vale per tutte le serie', () => {
  const [a, b] = parts('2X10 + 2X15 - 160kg');
  assert.deepEqual([a.sets, a.reps, a.weightKg], [2, 10, 160]);
  assert.deepEqual([b.sets, b.reps, b.weightKg], [2, 15, 160]);
});

test('passi, durate e totali', () => {
  assert.deepEqual([parts('3X20 PASSI')[0].sets, parts('3X20 PASSI')[0].reps], [3, 20]);
  assert.deepEqual(parts("3X1’00+1’00")[0].durations, ["1'00", "1'00"]);
  assert.deepEqual(parsePrescription('DA 50 A 100 TOTALI').totalReps, [50, 100]);
});

test('celle speciali', () => {
  assert.equal(parsePrescription('TEST').kind, 'test');
  assert.equal(parsePrescription('SCHEMA').kind, 'schema');
  assert.equal(parsePrescription('-').kind, 'empty');
  assert.equal(parsePrescription('').kind, 'empty');
});

test('testo sconosciuto viene segnalato, mai ignorato', () => {
  const r = parsePrescription('70% (140 kg) - 5X5s SE TI SENTI BENE');
  assert.ok(r.warnings.length >= 1);
});
