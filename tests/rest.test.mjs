import test from 'node:test';
import assert from 'node:assert/strict';
import {restSeconds, unlockAudio, ring, expireRest, shiftRest, RING_GRACE} from '../docs/rest.js';
import {validate, emptyArchive} from '../docs/store.js';

test('tempo personalizzato: minuti e secondi entro i limiti', () => {
  assert.equal(restSeconds('2', '30'), 150);
  assert.equal(restSeconds('', '45'), 45);
  assert.equal(restSeconds('60', ''), 3600);
  assert.equal(restSeconds('0', '90'), 90);
  for (const [m, s] of [['', ''], ['0', '4'], ['60', '1'], ['-1', '0'], ['1.5', '0'], ['a', '10'], ['1e2', '']]) assert.equal(restSeconds(m, s), null, `${m}:${s}`);
});

test('il bip è facoltativo, validato e attivo nei backup vecchi', () => {
  const wrap = settings => ({...emptyArchive(), settings});
  assert.equal(validate(wrap({})).settings.sound, true);
  assert.equal(validate(wrap({rest: 90})).settings.sound, true);
  assert.equal(validate({version: 1, settings: {}, logs: {}}).settings.sound, true);
  assert.equal(validate(wrap({sound: false})).settings.sound, false);
  assert.equal(validate(wrap({rest: 150})).settings.rest, 150);
  for (const sound of [null, 0, 'no', {}]) assert.throws(() => validate(wrap({sound})), /invalid-archive/);
});

test('senza Web Audio non succede nulla', () => {
  assert.doesNotThrow(() => { unlockAudio(); ring(); });
});

test('un recupero suona una sola volta', () => {
  const rest = {end: 10000, by: 'x'};
  assert.equal(expireRest(rest, 9999), null);
  const ended = expireRest(rest, 10200);
  assert.deepEqual([ended.audible, ended.rest.rang], [true, true]);
  assert.equal(expireRest(ended.rest, 10700), null);
  assert.equal(expireRest(rest, 10000 + RING_GRACE + 1).audible, false);
});

test('allungare dopo la fine apre un nuovo conto, accorciare no', () => {
  const ended = {end: 10000, rang: true};
  assert.equal(shiftRest(ended, -15, 20000), null);
  assert.deepEqual(shiftRest(ended, 15, 20000), {end: 35000, rang: false});
  const running = {end: 30000};
  assert.deepEqual(shiftRest(running, 15, 20000), {end: 45000, rang: false});
  assert.deepEqual(shiftRest(running, -15, 20000), {end: 20000, rang: false});
  assert.equal(expireRest(shiftRest(running, -15, 20000), 20000).audible, true);
});
