// All sounds are made in code with the Web Audio API: no files. The parts
// that need no page -- which event makes which sound, how often a sound may
// play, what every sound is made of, reading and writing the stored choice --
// are pure functions or plain data, so test/sound.test.js can check them in
// Node. createSound() is the page side: it is only called from main.js, never
// at import time, and every browser call is guarded so the game runs silently
// without errors when audio is missing, blocked or broken.

import { TOWERS } from '../data.js';

export const MAX_ACTIVE = 12; // at most 12 sounds at the same time
export const MIN_GAP_MS = 50; // the same sound at most every 50 ms
export const LOG_SIZE = 50; // td.sound.log keeps the last 50 names
export const STORAGE_KEY = 'td.sound';

// One piece of a sound: a tone from f0 Hz to f1 Hz (f1 null: steady), starting
// t seconds after the sound begins, lasting dur seconds, peaking at peak gain.
// The engine always ramps the gain up from silence over attack seconds and
// back down to silence, so nothing ever starts or ends with a click.
function part(wave, f0, f1, t, dur, peak, attack = 0.006) {
  return { wave, f0, f1, t, dur, peak, attack };
}

// What every sound is. Frequencies stay in a pleasant 40..1600 Hz range and
// the peaks are low, so hundreds of shots through the master gain and the
// compressor stay quiet. `spread` is the random pitch change per play, so
// repeated shots do not sound like a machine.
export const RECIPES = {
  'shot-arrow': { spread: 0.06, parts: [part('triangle', 900, 600, 0, 0.06, 0.10)] },
  'shot-cannon': { spread: 0.05, parts: [part('sine', 200, 70, 0, 0.14, 0.18)] },
  'shot-frost': { spread: 0.07, parts: [part('sine', 1100, 1500, 0, 0.08, 0.07)] },
  'shot-venom': { spread: 0.06, parts: [part('square', 480, 300, 0, 0.07, 0.06)] },
  'shot-sniper': { spread: 0.05, parts: [part('square', 1500, 250, 0, 0.09, 0.08)] },
  'shot-tesla': { spread: 0.08, parts: [part('sawtooth', 280, 900, 0, 0.08, 0.07)] },
  splash: { spread: 0.05, parts: [
    part('sine', 160, 55, 0, 0.30, 0.20),
    part('sine', 90, 45, 0.02, 0.24, 0.12),
  ] },
  kill: { spread: 0.08, parts: [part('triangle', 620, 160, 0, 0.12, 0.13)] },
  'boss-kill': { spread: 0.03, parts: [
    part('sine', 130, 40, 0, 0.40, 0.24),
    part('square', 95, 60, 0.05, 0.30, 0.08),
  ] },
  leak: { spread: 0.02, parts: [
    part('square', 440, 430, 0, 0.12, 0.11),
    part('square', 330, 320, 0.16, 0.12, 0.11),
  ] },
  build: { spread: 0.04, parts: [
    part('sine', 190, 130, 0, 0.10, 0.16),
    part('triangle', 520, 420, 0.03, 0.07, 0.07),
  ] },
  upgrade: { spread: 0.02, parts: [
    part('triangle', 440, null, 0, 0.07, 0.11),
    part('triangle', 550, null, 0.08, 0.07, 0.11),
    part('triangle', 660, null, 0.16, 0.09, 0.11),
  ] },
  sell: { spread: 0.02, parts: [
    part('triangle', 500, null, 0, 0.07, 0.11),
    part('triangle', 370, null, 0.08, 0.09, 0.11),
  ] },
  refused: { spread: 0.02, parts: [part('square', 150, 140, 0, 0.16, 0.09)] },
  'wave-start': { spread: 0.03, parts: [
    part('sawtooth', 180, 360, 0, 0.35, 0.12),
    part('sine', 90, 180, 0, 0.35, 0.10),
  ] },
  'wave-clear': { spread: 0.02, parts: [
    part('triangle', 660, null, 0, 0.10, 0.12),
    part('triangle', 880, null, 0.11, 0.18, 0.12),
  ] },
  won: { spread: 0.01, parts: [
    part('triangle', 523, null, 0, 0.12, 0.14),
    part('triangle', 659, null, 0.12, 0.12, 0.14),
    part('triangle', 784, null, 0.24, 0.12, 0.14),
    part('triangle', 1046, null, 0.36, 0.80, 0.14),
  ] },
  lost: { spread: 0.01, parts: [
    part('triangle', 392, null, 0, 0.15, 0.14),
    part('triangle', 330, null, 0.15, 0.15, 0.14),
    part('triangle', 262, null, 0.30, 0.70, 0.14),
  ] },
};

export function isSoundName(name) {
  return typeof name === 'string' && Object.hasOwn(RECIPES, name);
}

// How long a sound lasts in seconds (the task: most 0.05..0.4, won and lost
// up to 1.5). 0 for an unknown name.
export function soundDuration(name) {
  const rec = isSoundName(name) ? RECIPES[name] : null;
  if (!rec) return 0;
  let end = 0;
  for (const p of rec.parts) end = Math.max(end, p.t + p.dur);
  return end;
}

// The sound a game event makes, or null when it makes none.
export function eventSoundName(ev) {
  if (ev === null || typeof ev !== 'object') return null;
  switch (ev.type) {
    case 'shot':
      return TOWERS[ev.kind] ? `shot-${ev.kind}` : null;
    case 'hit':
      return ev.radius > 0 ? 'splash' : null; // only a splash explodes
    case 'kill':
      return ev.enemy === 'boss' ? 'boss-kill' : 'kill';
    case 'leak': return 'leak';
    case 'waveClear': return 'wave-clear';
    case 'won': return 'won';
    case 'lost': return 'lost';
    default:
      return null; // spawn, chain, heal: no sound
  }
}

// May `name` play right now? `lastAt` maps names to the ms of their last
// play, `active` counts the sounds playing. Not finite: no.
export function canPlay(name, nowMs, lastAt, active) {
  if (!isSoundName(name)) return false;
  if (!Number.isFinite(nowMs)) return false;
  if (!(active < MAX_ACTIVE)) return false;
  const last = lastAt[name];
  return last === undefined || nowMs - last >= MIN_GAP_MS;
}

// Adds a name to the log, keeping only the last LOG_SIZE entries.
export function addToLog(log, name) {
  log.push(name);
  if (log.length > LOG_SIZE) log.splice(0, log.length - LOG_SIZE);
  return log;
}

// The stored choice. Only the exact string '0' means muted; a missing value,
// nonsense or a throwing storage all mean "on", the friendly default.
export function readEnabled(storage) {
  let value;
  try {
    value = storage.getItem(STORAGE_KEY);
  } catch {
    return true;
  }
  return value !== '0';
}

export function writeEnabled(storage, enabled) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch { /* full, blocked or private mode: the choice just is not kept */ }
}

// The page side. `getContext` makes an AudioContext (only ever called from a
// user gesture, via unlock()), `isMuted` says paused or hidden, `now` gives
// ms for the limits, `storage` keeps the choice. Returns the object main.js
// puts on window.td.sound (through getters) plus play and unlock.
export function createSound(opts = {}) {
  const {
    getContext = () => null,
    isMuted = () => false,
    now = () => Date.now(),
    storage = null,
  } = opts;

  let ctx = null;
  let master = null;
  let active = 0;
  let enabled = readEnabled(storage ?? { getItem: () => null });
  const voices = []; // { osc, gain } of everything sounding now
  const lastAt = Object.create(null);
  const log = [];

  function ensure() {
    if (ctx) return ctx;
    try {
      ctx = getContext();
      const comp = ctx.createDynamicsCompressor();
      comp.connect(ctx.destination);
      master = ctx.createGain();
      master.gain.value = 0.55; // one master volume for everything
      master.connect(comp);
    } catch {
      ctx = null;
      master = null;
    }
    return ctx;
  }

  function tryResume() {
    if (!ctx) return;
    try {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => { /* stays quiet */ });
    } catch { /* resume not allowed yet */ }
  }

  // Called from the first click, tap or key: makes the context then.
  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') tryResume();
  }

  function play(name) {
    if (!enabled || isMuted() || !isSoundName(name)) return false;
    if (!ctx) return false; // nothing played before the first gesture
    const t = now();
    if (!canPlay(name, t, lastAt, active)) return false;
    if (ctx.state === 'suspended') tryResume();
    lastAt[name] = t;
    active++;
    let remaining = 0;
    try {
      const start = ctx.currentTime + 0.005;
      for (const p of RECIPES[name].parts) {
        const when = start + p.t;
        const jitter = 1 + (Math.random() * 2 - 1) * (RECIPES[name].spread ?? 0.03);
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = p.wave;
        osc.frequency.setValueAtTime(Math.max(20, p.f0 * jitter), when);
        if (p.f1 !== null) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, p.f1 * jitter), when + p.dur);
        }
        // Ramp up from silence, then down to silence: no clicks, ever.
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.exponentialRampToValueAtTime(p.peak, when + Math.min(p.attack, p.dur / 2));
        gain.gain.exponentialRampToValueAtTime(0.0001, when + p.dur);
        osc.connect(gain);
        gain.connect(master);
        osc.start(when);
        osc.stop(when + p.dur + 0.02);
        remaining++;
        const voice = { osc, gain };
        voices.push(voice);
        osc.onended = () => {
          try { osc.disconnect(); gain.disconnect(); } catch { /* already gone */ }
          const i = voices.indexOf(voice);
          if (i >= 0) voices.splice(i, 1);
          if (--remaining <= 0) active = Math.max(0, active - 1);
        };
      }
    } catch {
      active = Math.max(0, active - 1); // broken node: stay silent, go on
    }
    addToLog(log, name);
    return true;
  }

  // Stops everything sounding now, with a short fade so muting does not click.
  function stopAll() {
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const v of voices.slice()) {
      try {
        v.gain.gain.cancelScheduledValues(t);
        v.gain.gain.setValueAtTime(Math.max(0.0001, v.gain.gain.value), t);
        v.gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
        v.osc.stop(t + 0.04);
      } catch { /* this voice already ended */ }
    }
  }

  function setEnabled(on) {
    const next = Boolean(on);
    if (next === enabled) return;
    enabled = next;
    writeEnabled(storage, enabled);
    if (!enabled) stopAll();
  }

  function playEvent(ev) {
    const name = eventSoundName(ev);
    return name !== null && play(name);
  }

  return {
    get enabled() { return enabled; },
    get active() { return active; },
    log,
    play,
    playEvent,
    unlock,
    setEnabled,
    toggle() { setEnabled(!enabled); },
  };
}