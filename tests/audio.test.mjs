import test from 'node:test';
import assert from 'node:assert/strict';

// Fake page and Web Audio, installed before the module is loaded.
const contexts = [], listeners = [];
let initial = 'running', resumes = true;
class FakeAudioContext {
  constructor() { this.state = initial; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; this.tones = []; this.resumed = 0; contexts.push(this); }
  resume() { this.resumed++; if (!resumes) return Promise.reject(new Error('gesture needed')); this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  createBuffer() { return {}; }
  createBufferSource() { return {connect() {}, start() {}}; }
  createGain() { return {gain: {setValueAtTime() {}, exponentialRampToValueAtTime() {}}, connect: to => to}; }
  createOscillator() {
    const tone = {frequency: {}, connect: to => to, start(t) { this.from = t; }, stop(t) { this.to = t; }};
    this.tones.push(tone);
    return tone;
  }
}
globalThis.AudioContext = FakeAudioContext;
if (!globalThis.navigator) globalThis.navigator = {};
globalThis.document = {visibilityState: 'visible', addEventListener: (type, fn) => listeners.push(fn)};
const {unlockAudio, releaseAudio, ring} = await import('../docs/rest.js');
const show = state => { document.visibilityState = state; listeners.forEach(fn => fn()); };
const reset = (state = 'running', allow = true) => { releaseAudio(); show('visible'); contexts.length = 0; initial = state; resumes = allow; };

test('running: un solo tono, sempre con stop', () => {
  reset();
  ring();
  assert.equal(contexts.length, 0);
  unlockAudio(); ring();
  assert.equal(contexts.length, 1);
  assert.equal(contexts[0].tones.length, 1);
  const [tone] = contexts[0].tones;
  assert.ok(tone.to > tone.from && tone.to - tone.from < 0.5);
});

test('suspended: il gesto riprende il contesto, senza gesto non suona', async () => {
  reset('suspended');
  unlockAudio();
  assert.deepEqual([contexts[0].state, contexts[0].resumed], ['running', 1]);
  contexts[0].state = 'suspended';
  ring();
  assert.equal(contexts[0].tones.length, 0);
});

test('interrupted: il gesto crea un contesto nuovo', () => {
  reset();
  unlockAudio();
  contexts[0].state = 'interrupted';
  ring();
  assert.equal(contexts[0].tones.length, 0);
  unlockAudio();
  assert.deepEqual(contexts.map(c => c.state), ['closed', 'running']);
});

test('ritorno in primo piano: tenta resume, poi il tocco sblocca comunque', async () => {
  reset();
  unlockAudio();
  show('hidden'); contexts[0].state = 'interrupted'; show('visible');
  assert.deepEqual([contexts[0].state, contexts[0].resumed], ['running', 1]);
  resumes = false;
  show('hidden'); contexts[0].state = 'suspended'; show('visible');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(contexts[0].state, 'suspended');
  resumes = true;
  unlockAudio(); ring();
  assert.deepEqual([contexts.length, contexts[1].tones.length], [2, 1]);
});

test('rilasciato: chiuso, e il gesto successivo ne crea un altro', () => {
  reset();
  unlockAudio(); releaseAudio(); ring();
  assert.deepEqual([contexts[0].state, contexts[0].tones.length], ['closed', 0]);
  unlockAudio(); ring();
  assert.deepEqual([contexts.length, contexts[1].tones.length], [2, 1]);
});
