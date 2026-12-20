import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {inflateJs} from '../docs/import/inflate.js';

test('the JS inflater stops at its output limit', () => {
  const bomb = deflateRawSync(Buffer.alloc(200000));
  assert.throws(() => inflateJs(bomb, 1000), /too-large/);
  assert.equal(inflateJs(bomb, 1000000).length, 200000);
});
