// End-of-rest alert and custom rest length. Kept apart from the other modules so that a newer app.js
// never expects new exports from a file an older service worker still has cached.
export const REST_MIN = 5, REST_MAX = 3600;
export const REST_PRESETS = [0, 60, 90, 120, 180];
// A timer found expired by more than this (reload, back from the background) stays silent.
export const RING_GRACE = 3000;

export function restSeconds(minutes, seconds) {
  const read = v => /^\d{0,4}$/.test(v.trim()) ? Number(v.trim()) : NaN;
  const total = read(minutes) * 60 + read(seconds);
  return total >= REST_MIN && total <= REST_MAX ? total : null;
}

// navigator.audioSession is left alone on purpose: the iPhone silent switch must keep muting the beep.
let context = null, stale = false;
globalThis.document?.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') stale = true;
  // Back in front: some browsers allow this without a gesture. If not, the next tap unlocks.
  else if (context && context.state !== 'running') context.resume().catch(() => {});
});

// Every new countdown starts from a tap, which creates the next context, so none is kept while idle.
export function releaseAudio() {
  context?.close().catch(() => {});
  context = null;
}

// A rest that has just ended is marked once; null means there is nothing left to announce.
export function expireRest(rest, now) {
  if (rest.rang || now < rest.end) return null;
  return {rest: {...rest, rang: true}, audible: now - rest.end <= RING_GRACE};
}

// Returns the moved timer, or null when there is nothing to shorten. A new countdown may ring again.
export function shiftRest(rest, seconds, now) {
  if (seconds < 0 && rest.end <= now) return null;
  const end = Math.max(now, Math.max(now, rest.end) + seconds * 1000);
  return {...rest, end, rang: Boolean(rest.rang) && end <= now};
}

// Call from a user gesture: iOS only starts or resumes audio there.
export function unlockAudio() {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Context) return;
  try {
    // After the background iOS can leave a context interrupted, or "running" but mute: start a new one.
    if (context && (stale || context.state === 'interrupted' || context.state === 'closed')) {
      context.close().catch(() => {});
      context = null;
    }
    stale = false;
    context ??= new Context();
    if (context.state !== 'running') context.resume().catch(() => {});
    const silence = context.createBufferSource();
    silence.buffer = context.createBuffer(1, 1, context.sampleRate);
    silence.connect(context.destination);
    silence.start();
  } catch {}
}

export function ring() {
  try {
    if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(200);
    if (context?.state !== 'running') return;
    const now = context.currentTime, tone = context.createOscillator(), gain = context.createGain();
    tone.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.5, now + 0.02);
    gain.gain.setValueAtTime(0.5, now + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    tone.connect(gain).connect(context.destination);
    tone.start(now);
    tone.stop(now + 0.42);
  } catch {}
}
