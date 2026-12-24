import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ACTIVE, MIN_GAP_MS, LOG_SIZE, STORAGE_KEY, RECIPES, isSoundName, soundDuration,
  eventSoundName, canPlay, addToLog, readEnabled, writeEnabled, createSound,
} from '../src/ui/sound.js';
import { TOWERS } from '../src/data.js';

// The names the contract lists, all of them.
const NAMES = [
  'shot-arrow', 'shot-cannon', 'shot-frost', 'shot-venom', 'shot-sniper', 'shot-tesla',
  'splash', 'kill', 'boss-kill', 'leak', 'build', 'upgrade', 'sell', 'refused',
  'wave-start', 'wave-clear', 'won', 'lost',
];

// --- which sound an event makes ------------------------------------------------

test('every game event maps to its sound, and only to its sound', () => {
  for (const kind of Object.keys(TOWERS)) {
    assert.equal(eventSoundName({ type: 'shot', kind }), `shot-${kind}`);
  }
  assert.equal(eventSoundName({ type: 'hit', kind: 'cannon', radius: 1.2 }), 'splash');
  assert.equal(eventSoundName({ type: 'hit', kind: 'arrow', radius: 0 }), null);
  assert.equal(eventSoundName({ type: 'kill', enemy: 'grunt' }), 'kill');
  assert.equal(eventSoundName({ type: 'kill', enemy: 'boss' }), 'boss-kill');
  assert.equal(eventSoundName({ type: 'leak' }), 'leak');
  assert.equal(eventSoundName({ type: 'waveClear', wave: 1 }), 'wave-clear');
  assert.equal(eventSoundName({ type: 'won' }), 'won');
  assert.equal(eventSoundName({ type: 'lost' }), 'lost');
  // These make no sound at all.
  assert.equal(eventSoundName({ type: 'spawn' }), null);
  assert.equal(eventSoundName({ type: 'chain' }), null);
  assert.equal(eventSoundName({ type: 'heal' }), null);
  assert.equal(eventSoundName(null), null);
  assert.equal(eventSoundName({}), null);
  assert.equal(eventSoundName({ type: 'shot', kind: 'nope' }), null);
});

// --- the recipes: real numbers, no clicks, pleasant -----------------------------

test('every contract name has a recipe and nothing else does', () => {
  for (const name of NAMES) assert.ok(isSoundName(name), name);
  assert.deepEqual(Object.keys(RECIPES).sort(), [...NAMES].sort());
  assert.equal(isSoundName('nope'), false);
  assert.equal(isSoundName(null), false);
});

test('sounds are short: 0.05 to 0.4 s, won and lost up to 1.5 s', () => {
  for (const name of NAMES) {
    const d = soundDuration(name);
    if (name === 'won' || name === 'lost') {
      assert.ok(d > 0.4 && d <= 1.5, `${name} is ${d} s`);
    } else {
      assert.ok(d >= 0.05 && d <= 0.4, `${name} is ${d} s`);
    }
  }
  assert.equal(soundDuration('nope'), 0);
});

test('frequencies stay pleasant, gains stay low, every part ramps in and out', () => {
  for (const [name, rec] of Object.entries(RECIPES)) {
    assert.ok(rec.spread > 0 && rec.spread <= 0.1, `${name} pitch spread`);
    assert.ok(rec.parts.length >= 1, name);
    for (const p of rec.parts) {
      assert.ok(['sine', 'square', 'sawtooth', 'triangle'].includes(p.wave), name);
      assert.ok(p.f0 >= 40 && p.f0 <= 1600, `${name} f0 ${p.f0}`);
      if (p.f1 !== null) assert.ok(p.f1 >= 40 && p.f1 <= 1600, `${name} f1 ${p.f1}`);
      assert.ok(p.peak > 0 && p.peak <= 0.3, `${name} peak ${p.peak}`);
      assert.ok(p.attack > 0 && p.attack <= p.dur / 2, `${name} attack`);
      assert.ok(p.dur >= 0.05, `${name} part too short`);
      assert.ok(p.t >= 0 && p.t < p.dur + 0.5, name);
    }
  }
});

// --- the limits per time ----------------------------------------------------------

test('at most 12 sounds at the same time', () => {
  const lastAt = Object.create(null);
  const twelve = NAMES.slice(0, MAX_ACTIVE);
  for (const name of twelve) {
    assert.ok(canPlay(name, 1000, lastAt, 0), name);
    lastAt[name] = 1000;
  }
  assert.equal(canPlay('sell', 1000, lastAt, MAX_ACTIVE), false); // 12 already play
  assert.equal(canPlay('sell', 1000, lastAt, MAX_ACTIVE - 1), true); // room for one more
});

test('the same sound at most every 50 ms, other names unaffected', () => {
  const lastAt = { 'shot-arrow': 1000 };
  assert.equal(canPlay('shot-arrow', 1049, lastAt, 0), false);
  assert.equal(canPlay('shot-arrow', 1050, lastAt, 0), true); // exactly 50 ms: yes
  assert.equal(canPlay('shot-cannon', 1000, lastAt, 0), true);
  assert.equal(canPlay('nope', 1000, lastAt, 0), false); // unknown name
  assert.equal(canPlay('kill', NaN, lastAt, 0), false); // broken clock: no
});

test('the log keeps the last 50 names', () => {
  const log = [];
  for (let i = 1; i <= 60; i++) addToLog(log, `n${i}`);
  assert.equal(log.length, LOG_SIZE);
  assert.equal(log[0], 'n11');
  assert.equal(log[49], 'n60');
});

// --- the stored choice -------------------------------------------------------------

test('only the exact string 0 mutes; nonsense, missing and throwing mean on', () => {
  const store = (v) => ({ getItem: (k) => { assert.equal(k, STORAGE_KEY); return v; } });
  assert.equal(readEnabled(store('0')), false);
  assert.equal(readEnabled(store('1')), true);
  assert.equal(readEnabled(store(null)), true);
  assert.equal(readEnabled(store('banana')), true);
  assert.equal(readEnabled({ getItem() { throw new Error('blocked'); } }), true);
  assert.equal(readEnabled(undefined ?? { getItem: () => null }), true);
});

test('writing never throws, whatever the storage does', () => {
  const saved = new Map();
  const ok = {
    getItem: (k) => saved.get(k) ?? null,
    setItem: (k, v) => saved.set(k, v),
  };
  writeEnabled(ok, false);
  assert.equal(saved.get(STORAGE_KEY), '0');
  writeEnabled(ok, true);
  assert.equal(saved.get(STORAGE_KEY), '1');
  writeEnabled({ setItem() { throw new Error('quota'); } }, false); // no throw
  writeEnabled(null, false); // no storage at all: no throw
});

// --- a fake AudioContext, so the page side can be tested in Node ---------------------

function fakeParam() {
  return {
    value: 0.5,
    calls: [],
    setValueAtTime(v, t) { this.calls.push(['set', v, t]); },
    exponentialRampToValueAtTime(v, t) { this.calls.push(['exp', v, t]); },
    cancelScheduledValues() {},
  };
}

function fakeCtx() {
  const ctx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    oscs: [],
    gains: [],
    disconnects: 0,
    resumes: 0,
    created: 0,
    createDynamicsCompressor() {
      ctx.created++;
      return { connect() {} };
    },
    createGain() {
      ctx.created++;
      const gain = {
        gain: fakeParam(),
        connect() {},
        disconnect() { ctx.disconnects++; },
      };
      ctx.gains.push(gain);
      return gain;
    },
    createOscillator() {
      ctx.created++;
      const osc = {
        type: '',
        frequency: fakeParam(),
        connect() {},
        disconnect() { ctx.disconnects++; },
        start(t) { osc.startedAt = t; },
        stop(t) { osc.stoppedAt = t; },
        onended: null,
      };
      ctx.oscs.push(osc);
      return osc;
    },
    resume() {
      ctx.resumes++;
      return ctx.resumeResult ?? Promise.resolve();
    },
  };
  return ctx;
}

function setup(over = {}) {
  let nowMs = 1000;
  const ctx = over.ctx ?? fakeCtx();
  const state = { muted: false, store: over.store ?? null };
  const sound = createSound({
    getContext: over.getContext ?? (() => ctx),
    isMuted: () => state.muted,
    now: () => nowMs,
    storage: state.store,
  });
  return { sound, ctx, state, tick: (ms) => { nowMs += ms; } };
}

test('import and create need no page; no context means silence, not errors', () => {
  const { sound } = setup({ getContext: () => null });
  sound.unlock(); // must not throw
  assert.equal(sound.play('shot-arrow'), false);
  assert.equal(sound.active, 0);
  assert.equal(sound.log.length, 0);
  // A context that cannot be made at all: still silent, still no errors.
  const broken = setup({ getContext: () => { throw new Error('no audio'); } });
  broken.sound.unlock();
  assert.equal(broken.sound.play('kill'), false);
  assert.equal(broken.sound.active, 0);
});

test('the context is made at unlock (the first gesture), never before', () => {
  const ctx = fakeCtx();
  const { sound } = setup({ ctx });
  assert.equal(ctx.created, 0); // importing and creating made nothing
  assert.equal(sound.play('shot-arrow'), false); // no gesture yet: nothing
  sound.unlock();
  assert.ok(ctx.created >= 2); // compressor + master gain
  sound.unlock();
  const after = ctx.created;
  sound.unlock();
  assert.equal(ctx.created, after); // only ever one context
});

test('a playing sound: nodes, ramps from and to silence, pitch jitter, log, active', () => {
  const ctx = fakeCtx();
  const { sound } = setup({ ctx });
  sound.unlock();
  const gainsBefore = ctx.gains.length; // the master gain is already there
  const real = Math.random;
  Math.random = () => 1; // jitter at its highest: 1 + spread
  try {
    assert.equal(sound.play('shot-arrow'), true);
  } finally {
    Math.random = real;
  }
  assert.equal(sound.active, 1);
  assert.deepEqual([...sound.log], ['shot-arrow']);
  const osc = ctx.oscs[0];
  assert.equal(osc.type, 'triangle');
  const f0 = osc.frequency.calls[0][1];
  assert.ok(Math.abs(f0 - 900 * 1.06) < 0.001, `jittered f0 is ${f0}`); // 900 * (1 + 0.06)
  assert.ok(osc.frequency.calls.length >= 2); // it glides down to f1
  assert.ok(osc.stoppedAt > osc.startedAt); // it stops after it starts
  // Its gain envelope: set to silence, ramp up to the peak, ramp back to silence.
  const env = ctx.gains[gainsBefore].gain.calls;
  assert.equal(env[0][0], 'set');
  assert.equal(env[0][1], 0.0001);
  assert.equal(env[1][0], 'exp');
  assert.ok(env[1][1] > 0.09 && env[1][1] <= 0.1); // the recipe peak 0.10
  assert.equal(env[2][0], 'exp');
  assert.equal(env[2][1], 0.0001);
  assert.equal(sound.play('shot-arrow'), false); // same sound again: too soon
});

test('every part of a multi-part sound has its own click-free envelope', () => {
  const ctx = fakeCtx();
  const { sound } = setup({ ctx });
  sound.unlock();
  const gainsBefore = ctx.gains.length;
  sound.play('won'); // four parts, each with its own envelope
  assert.equal(ctx.oscs.length, 4);
  assert.equal(sound.active, 1); // one sound, not four
  for (let i = 0; i < 4; i++) {
    const env = ctx.gains[gainsBefore + i].gain.calls;
    assert.equal(env.length, 3);
    assert.equal(env[0][1], 0.0001); // starts at silence
    assert.equal(env[2][0], 'exp');
    assert.equal(env[2][1], 0.0001); // ends at silence
    assert.ok(env[1][1] > 0); // ramps up to the peak
  }
});

test('active goes back to 0 after the last sound ended, nodes are cleaned up', () => {
  const ctx = fakeCtx();
  const { sound } = setup({ ctx });
  sound.unlock();
  sound.play('won');
  assert.equal(sound.active, 1);
  const before = ctx.disconnects;
  for (const o of ctx.oscs) o.onended();
  assert.equal(sound.active, 0);
  assert.ok(ctx.disconnects >= before + ctx.oscs.length); // osc and gain each
  sound.play('kill'); // and it plays again afterwards
  assert.equal(sound.active, 1);
});

test('the 12-sound limit and the 50 ms rule hold inside play()', () => {
  const ctx = fakeCtx();
  const { sound, tick } = setup({ ctx });
  sound.unlock();
  for (const name of NAMES.slice(0, MAX_ACTIVE)) {
    assert.equal(sound.play(name), true, name);
  }
  assert.equal(sound.active, MAX_ACTIVE);
  assert.equal(sound.play('kill'), false); // 13th: refused
  assert.equal(sound.log.length, MAX_ACTIVE);
  tick(MIN_GAP_MS);
  sound.play('shot-arrow'); // its 50 ms has passed now
  assert.equal(sound.active, MAX_ACTIVE); // still capped
  for (const o of ctx.oscs) o.onended();
  assert.equal(sound.active, 0);
  assert.equal(sound.play('kill'), true); // room again
});

test('muted: no nodes are created or started and the log does not grow', () => {
  const ctx = fakeCtx();
  const { sound, state } = setup({ ctx });
  sound.unlock();
  const created = ctx.created;
  state.muted = true; // paused or hidden page
  for (const name of NAMES) assert.equal(sound.play(name), false, name);
  assert.equal(sound.playEvent({ type: 'won' }), false);
  assert.equal(ctx.created, created); // not one node more
  assert.equal(ctx.oscs.length, 0);
  assert.equal(sound.log.length, 0);
  assert.equal(sound.active, 0);
  state.muted = false;
  assert.equal(sound.play('kill'), true);
});

test('off: nothing plays, the choice is stored, and sounds stop with a fade', () => {
  const saved = new Map();
  const ctx = fakeCtx();
  const { sound } = setup({ ctx, store: {
    getItem: (k) => saved.get(k) ?? null,
    setItem: (k, v) => saved.set(k, v),
  } });
  sound.unlock();
  sound.play('won');
  assert.equal(sound.enabled, true);
  sound.toggle();
  assert.equal(sound.enabled, false);
  assert.equal(saved.get(STORAGE_KEY), '0');
  const playing = ctx.oscs.filter((o) => o.onended);
  assert.ok(playing.length > 0);
  // Muting stops what sounds with a short fade, never an abrupt cut.
  for (const o of ctx.oscs) {
    assert.ok(o.stoppedAt !== undefined && o.stoppedAt <= o.startedAt + 1.5);
  }
  for (const o of ctx.oscs) o.onended();
  assert.equal(sound.active, 0);
  const created = ctx.created;
  assert.equal(sound.play('kill'), false);
  assert.equal(ctx.created, created); // not one node for a muted sound
  assert.equal(sound.log.length, 1); // only the one before muting
  // A storage that throws on write: the toggle still works.
  const thrower = setup({ store: { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } } });
  thrower.sound.toggle();
  assert.equal(thrower.sound.enabled, false);
});

test('a rejected resume() and a suspended context never break the game', async () => {
  const ctx = fakeCtx();
  ctx.state = 'suspended';
  ctx.resumeResult = Promise.reject(new Error('not allowed'));
  const { sound } = setup({ ctx });
  sound.unlock(); // resume rejected: caught inside, no unhandled rejection
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(sound.play('leak'), true); // still tries, still schedules
  assert.ok(ctx.resumes >= 1);
  assert.equal(sound.active, 1);
});

test('playEvent plays the mapped sound and ignores the silent ones', () => {
  const ctx = fakeCtx();
  const { sound, tick } = setup({ ctx });
  sound.unlock();
  assert.equal(sound.playEvent({ type: 'shot', kind: 'tesla' }), true);
  assert.equal(sound.playEvent({ type: 'spawn' }), false);
  tick(MIN_GAP_MS);
  assert.equal(sound.playEvent({ type: 'hit', kind: 'cannon', radius: 1 }), true);
  assert.deepEqual([...sound.log], ['shot-tesla', 'splash']);
});

test('M toggles the sound once per key press', async () => {
  const { keyAction } = await import('../src/ui/hud.js');
  const key = (o) => ({ ctrlKey: false, metaKey: false, altKey: false, ...o });
  assert.equal(keyAction(key({ key: 'm' })).action, 'sound');
  assert.equal(keyAction(key({ key: 'M' })).action, 'sound');
  const acts = [key({ key: 'm' }), key({ key: 'm', repeat: true }), key({ key: 'm', repeat: true })]
    .map(keyAction).filter((a) => a !== null && a.action === 'sound').length;
  assert.equal(acts, 1); // held M acts once
});