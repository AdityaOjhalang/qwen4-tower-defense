// Save, load and replay. The text is deterministic: the same game always
// gives the same text, and the same text always gives the same game. Every
// text carries a checksum, so damaged text, cut-off text, text with
// something added or a single changed character is refused. A replay always
// starts from the game's original money and lives (game.startMoney,
// game.startLives) with the recorded commands, so a game whose state was
// changed by hand replays but does not match. Engine code: no DOM, no Date,
// no timers, no Math.random.

import { Game } from './game.js';

const SAVE_TAG = 'TD1SAVE';
const REPLAY_TAG = 'TD1REPLAY';
const PHASES = ['build', 'wave', 'won', 'lost'];

// FNV-1a over the string, from a given basis.
function fnv1a(str, basis) {
  let h = basis >>> 0;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  }
  return h;
}

// Checksum of the payload: two independent hashes, so any change of a
// single character is caught.
function checksum(str) {
  const a = fnv1a(str, 2166136261);
  const b = fnv1a(str, 3432918353 ^ str.length);
  return `${a.toString(36)}.${b.toString(36)}`;
}

// A copy of the value with every object's keys sorted, so equal data gives
// equal text whatever order it was built in. Arrays keep their order.
function sortDeep(v) {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v !== null && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortDeep(v[k]);
    return out;
  }
  return v;
}

// One text is three lines: tag, payload, checksum. The payload never
// contains a newline (JSON escapes them), so split always gives three lines.
function pack(tag, data) {
  const payload = JSON.stringify(sortDeep(data));
  return `${tag}\n${payload}\n${checksum(payload)}`;
}

// Throws on anything that is not exactly a text of this kind.
function unpack(text, tag, kind) {
  if (typeof text !== 'string') throw new Error(`the ${kind} must be a string`);
  const lines = text.split('\n');
  if (lines.length !== 3) throw new Error(`the ${kind} is cut off or has extra data`);
  if (lines[0] !== tag) throw new Error(`this is not a ${kind} text`);
  if (checksum(lines[1]) !== lines[2]) {
    throw new Error(`the ${kind} is damaged: the checksum does not match`);
  }
  let data;
  try {
    data = JSON.parse(lines[1]);
  } catch {
    throw new Error(`the ${kind} could not be read`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`the ${kind} payload must be an object`);
  }
  return data;
}

function isWhole(n, min = 0) {
  return Number.isInteger(n) && n >= min;
}

function need(ok, message) {
  if (!ok) throw new Error(message);
}

// The log: entries { tick, cmd }, ticks whole and not going backwards, and
// never beyond `maxTick` (the tick the game was saved or exported at).
function checkLog(log, maxTick) {
  need(Array.isArray(log), 'the log must be an array');
  let last = 0;
  for (const entry of log) {
    need(entry && typeof entry === 'object' && !Array.isArray(entry),
      'every log entry must be an object');
    need(isWhole(entry.tick), 'every log tick must be a whole number');
    need(entry.tick >= last && entry.tick <= maxTick,
      'log ticks must not go backwards or pass the end tick');
    need(entry.cmd && typeof entry.cmd === 'object' && !Array.isArray(entry.cmd),
      'every log command must be an object');
    last = entry.tick;
  }
}

function checkState(st) {
  need(st && typeof st === 'object' && !Array.isArray(st), 'state must be an object');
  need(Number.isInteger(st.seed), 'state seed must be a whole number');
  need(isWhole(st.tick), 'state tick must be a whole number');
  need(isWhole(st.rng) && st.rng <= 0xffffffff, 'state rng must be a whole number');
  need(PHASES.includes(st.phase), 'state phase must be build, wave, won or lost');
  need(isWhole(st.wave), 'state wave must be a whole number');
  need(isWhole(st.money), 'state money must be a whole number');
  need(isWhole(st.lives), 'state lives must be a whole number');
  need(isWhole(st.nextId), 'state nextId must be a whole number');
  for (const key of ['waves', 'towers', 'enemies', 'projectiles', 'spawnQueue']) {
    need(Array.isArray(st[key]), `state ${key} must be an array`);
  }
  need(st.stats && typeof st.stats === 'object' && !Array.isArray(st.stats),
    'state stats must be an object');
  for (const key of ['kills', 'leaks', 'earned', 'spent']) {
    need(isWhole(st.stats[key]), `state stats ${key} must be a whole number`);
  }
}

// A fresh Game that continues exactly from the saved data. The state is
// taken over as it is (a fresh object from JSON.parse); the grid is rebuilt
// from the map and the towers.
function buildGame(map, seed, waves, st, startMoney, startLives, log) {
  const game = new Game({ map, seed, waves, money: st.money, lives: st.lives });
  game.state = st;
  game.startMoney = startMoney;
  game.startLives = startLives;
  game.rng.setState(st.rng);
  for (const t of st.towers) game.grid.setTower(t.c, t.r, true);
  game.log = log;
  return game;
}

// The string form of a game: map, state, log and the starting money and
// lives. Never changes the game.
export function saveGame(game) {
  return pack(SAVE_TAG, {
    v: 1,
    map: game.map,
    startMoney: game.startMoney,
    startLives: game.startLives,
    state: game.state,
    log: game.log,
  });
}

// { ok: true, game } or { ok: false, error }. Never throws. The loaded game
// is the same as the original in every way and continues exactly like it.
export function loadGame(text) {
  try {
    const data = unpack(text, SAVE_TAG, 'save');
    need(data.v === 1, 'unknown save version');
    checkState(data.state);
    checkLog(data.log, data.state.tick);
    need(isWhole(data.startMoney), 'start money must be a whole number');
    need(isWhole(data.startLives), 'start lives must be a whole number');
    const game = buildGame(
      data.map, data.state.seed, data.state.waves, data.state,
      data.startMoney, data.startLives, data.log,
    );
    return { ok: true, game };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// A replay player: feeds the recorded commands back at the ticks they were
// given, one tick per step(). `done` is true once the end tick and all
// commands are reached; then step() returns [] and changes nothing.
class ReplayPlayer {
  constructor(game, log, endTick, expected) {
    this.game = game;
    this.log = log;
    this.endTick = endTick;
    this.expected = expected; // the hash of the game when it was exported
    this.index = 0;
    this.done = false;
    this._deliver();
    this.done = this._atEnd();
  }

  // Every recorded command whose tick is reached (several can share a tick,
  // and commands of tick 0 happen before the first step).
  _deliver() {
    const tick = this.game.state.tick;
    while (this.index < this.log.length && this.log[this.index].tick <= tick) {
      this.game.command(this.log[this.index].cmd);
      this.index += 1;
    }
  }

  _atEnd() {
    const st = this.game.state;
    return st.phase === 'won' || st.phase === 'lost' || st.tick >= this.endTick;
  }

  // One tick with the commands recorded for it. Returns the events.
  step() {
    if (this.done) return [];
    this._deliver();
    if (this._atEnd()) {
      this.done = true;
      return [];
    }
    const events = this.game.step();
    this._deliver(); // commands given right after this tick
    if (this._atEnd()) this.done = true;
    return events;
  }
}

// { ok: true, player } or { ok: false, error }. Never throws.
export function openReplay(text) {
  try {
    const data = unpack(text, REPLAY_TAG, 'replay');
    need(data.v === 1, 'unknown replay version');
    need(Number.isInteger(data.seed), 'replay seed must be a whole number');
    need(isWhole(data.tick), 'replay end tick must be a whole number');
    need(isWhole(data.money), 'replay money must be a whole number');
    need(isWhole(data.lives), 'replay lives must be a whole number');
    need(typeof data.hash === 'string', 'replay hash must be a string');
    checkLog(data.log, data.tick);
    const game = new Game({
      map: data.map,
      seed: data.seed,
      waves: data.waves,
      money: data.money,
      lives: data.lives,
    });
    const player = new ReplayPlayer(game, data.log, data.tick, data.hash);
    return { ok: true, player };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// The string form of a game: everything needed to play it again from tick
// 0 (the setup, every command with its tick, and the final hash). Never
// changes the game.
export function exportReplay(game) {
  const st = game.state;
  return pack(REPLAY_TAG, {
    v: 1,
    map: game.map,
    seed: st.seed,
    waves: st.waves,
    money: game.startMoney,
    lives: game.startLives,
    tick: st.tick,
    log: game.log,
    hash: game.hash(),
  });
}

// { ok: true, game, match } or { ok: false, error }. Never throws. `match`
// says whether the final hash of the replay is the same as the recorded
// one: a game that was played honestly matches, a cheated one does not.
export function runReplay(text) {
  const opened = openReplay(text);
  if (!opened.ok) return opened;
  const player = opened.player;
  // Every step either advances the tick (bounded by the end tick) or ends
  // the run, so this bound is never reached in practice.
  const limit = player.endTick + player.log.length + 5;
  let steps = 0;
  while (!player.done && steps <= limit) {
    player.step();
    steps += 1;
  }
  const game = player.game;
  const match = player.done && game.hash() === player.expected;
  return { ok: true, game, match };
}