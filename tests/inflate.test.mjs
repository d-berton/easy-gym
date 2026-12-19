import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {inflateJs} from '../docs/import/inflate.js';

test('pure-JS inflate matches zlib on text, repeats and random data', () => {
  const text = Buffer.from('SQUAT 1 3x7s 77,5% '.repeat(500) + 'fine');
  const random = Buffer.from(Array.from({length: 5000}, (_, i) => (i * 7919 + (i >> 3) * 31) % 251));
  for (const data of [text, random, Buffer.alloc(0), Buffer.from('a')]) {
    for (const level of [0, 1, 9]) {
      assert.deepEqual(Buffer.from(inflateJs(deflateRawSync(data, {level}))), data);
    }
  }
});
