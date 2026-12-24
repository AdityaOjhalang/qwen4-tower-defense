// The game core: state, commands and the tick. Engine code: no DOM, no Date,
// no timers, no Math.random. `state` is plain JSON-safe data and holds the
// full truth; the grid is rebuilt from the map and the towers when loading.

import { Rng } from './rng.js';
import { Grid } from './grid.js';
import {
  MAX_LEVEL, SELL_RATE, TARGET_MODES, START, TOWERS, ENEMIES, WAVES, waveBonus,
} from './data.js';
import { tickEffects } from './effects.js';
import { aimAndFire, moveProjectiles } from './combat.js';
import { makeEnemy, moveAll, removeDead, rerouteWalkers, tickHealers } from './enemies.js';

// Exact command key sets: junk fields are refused too.
const CMD_KEYS = {
  build: ['type', 'tower', 'c', 'r'],
  upgrade: ['type', 'id'],
  sell: ['type', 'id'],
  target: ['type', 'id', 'mode'],
  startWave: ['type'],
};

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function exactKeys(obj, allowed) {
  const keys = Object.keys(obj);
  if (keys.length !== allowed.length) return false;
  return allowed.every((k) => hasOwn(obj, k));
}

// A defensive copy of the caller's waves, normalised to { type, count, gap,
// delay }. Throws on anything that is not a valid wave list.
function copyWaves(waves) {
  if (!Array.isArray(waves) || waves.length === 0) {
    throw new Error('waves must be a non-empty array');
  }
  return waves.map((wave, wi) => {
    if (!Array.isArray(wave)) throw new Error(`wave ${wi} must be an array of groups`);
    return wave.map((g, gi) => {
      const where = `wave ${wi} group ${gi}`;
      if (!g || typeof g !== 'object' || Array.isArray(g)) {
        throw new Error(`${where} must be an object`);
      }
      const type = g.type;
      if (typeof type !== 'string' || !hasOwn(ENEMIES, type)) {
        throw new Error(`${where}: unknown enemy type`);
      }
      const { count, gap, delay } = g;
      const whole = (n, min) => Number.isInteger(n) && n >= min;
      if (!whole(count, 1) || !whole(gap, 0) || !whole(delay, 0)) {
        throw new Error(`${where}: count, gap and delay must be whole numbers >= 0`);
      }
      return { type, count, gap, delay };
    });
  });
}

// Canonical text of a value: object keys sorted, so equal states give equal
// text whatever order they were built in.
function canonical(v) {
  if (v === null) return 'n';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'x';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 't' : 'f';
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const keys = Object.keys(v).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

// FNV-1a over the string, from a given basis.
function fnv1a(str, basis) {
  let h = basis >>> 0;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
  }
  return h;
}

export class Game {
  constructor(opts = {}) {
    if (!opts || typeof opts !== 'object' || Array.isArray(opts)) {
      throw new Error('options must be an object');
    }
    const {
      map, seed = 1, waves = WAVES, money = START.money, lives = START.lives,
    } = opts;
    if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('map must be an object');
    this.grid = new Grid(map); // validates the map, throws on a bad one
    this.map = { name: map.name, tiles: [...map.tiles] }; // our own copy
    if (!Number.isInteger(seed)) throw new Error('seed must be an integer');
    if (!Number.isInteger(money) || money < 0) throw new Error('money must be a whole number >= 0');
    if (!Number.isInteger(lives) || lives < 0) throw new Error('lives must be a whole number >= 0');
    // Remembered for save and replay (src/save.js): a replay always starts
    // from the original money and lives, not from the current ones.
    this.startMoney = money;
    this.startLives = lives;
    this.rng = new Rng(seed);
    this.state = {
      seed,
      tick: 0,
      rng: this.rng.getState(),
      phase: 'build',
      wave: 0,
      money,
      lives,
      nextId: 1,
      waves: copyWaves(waves),
      towers: [],
      enemies: [],
      projectiles: [], // task 6 fills this
      spawnQueue: [],
      stats: { kills: 0, leaks: 0, earned: 0, spent: 0 },
    };
    this.log = [];
  }

  // { ok: true, id? } or { ok: false, error: 'text' }. A refused command
  // changes nothing, not even the rng, nextId or log. Never throws.
  command(cmd) {
    try {
      return this._command(cmd);
    } catch {
      return { ok: false, error: 'command could not be read' };
    }
  }

  _command(cmd) {
    if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) {
      return this._refuse('command must be an object');
    }
    const st = this.state;
    if (st.phase === 'won' || st.phase === 'lost') {
      return this._refuse('the game is over');
    }
    const type = cmd.type;
    if (typeof type !== 'string' || !hasOwn(CMD_KEYS, type)) {
      return this._refuse('unknown command');
    }
    if (!exactKeys(cmd, CMD_KEYS[type])) {
      return this._refuse('command has missing or unknown fields');
    }
    let result;
    if (type === 'build') result = this._build(cmd);
    else if (type === 'upgrade') result = this._upgrade(cmd);
    else if (type === 'sell') result = this._sell(cmd);
    else if (type === 'target') result = this._target(cmd);
    else result = this._startWave();
    if (result.ok) {
      const copy = {};
      for (const k of Object.keys(cmd)) copy[k] = cmd[k]; // all primitives
      this.log.push({ tick: st.tick, cmd: copy });
      st.rng = this.rng.getState();
    }
    return result;
  }

  _refuse(error) {
    return { ok: false, error };
  }

  _build(cmd) {
    const st = this.state;
    const { tower, c, r } = cmd;
    if (typeof tower !== 'string' || !hasOwn(TOWERS, tower)) {
      return this._refuse('unknown tower type');
    }
    if (!Number.isInteger(c) || !Number.isInteger(r)) {
      return this._refuse('c and r must be whole numbers');
    }
    const cost = TOWERS[tower].levels[0].cost;
    if (st.money < cost) return this._refuse('not enough money');
    if (!this.grid.canPlace(c, r, this._walkers())) {
      return this._refuse('cannot build here');
    }
    st.money -= cost;
    st.stats.spent += cost;
    const id = st.nextId++;
    st.towers.push({ id, type: tower, c, r, level: 1, mode: 'first', cooldown: 0, spent: cost });
    this.grid.setTower(c, r, true);
    rerouteWalkers(this);
    return { ok: true, id };
  }

  _upgrade(cmd) {
    const st = this.state;
    const t = this._towerById(cmd.id);
    if (!t) return this._refuse('no such tower');
    if (t.level >= MAX_LEVEL) return this._refuse('tower is already at max level');
    const cost = TOWERS[t.type].levels[t.level].cost;
    if (st.money < cost) return this._refuse('not enough money');
    st.money -= cost;
    st.stats.spent += cost;
    t.level += 1;
    t.spent += cost;
    return { ok: true, id: t.id };
  }

  _sell(cmd) {
    const st = this.state;
    const t = this._towerById(cmd.id);
    if (!t) return this._refuse('no such tower');
    const refund = Math.floor(t.spent * SELL_RATE);
    st.money += refund;
    st.stats.earned += refund;
    st.towers = st.towers.filter((x) => x.id !== t.id);
    this.grid.setTower(t.c, t.r, false);
    rerouteWalkers(this);
    return { ok: true, id: t.id };
  }

  _target(cmd) {
    const t = this._towerById(cmd.id);
    if (!t) return this._refuse('no such tower');
    if (typeof cmd.mode !== 'string' || !TARGET_MODES.includes(cmd.mode)) {
      return this._refuse('unknown target mode');
    }
    t.mode = cmd.mode;
    return { ok: true, id: t.id };
  }

  _startWave() {
    const st = this.state;
    if (st.phase !== 'build') return this._refuse('waves start only in the build phase');
    st.wave += 1;
    const startTick = st.tick;
    const queue = [];
    for (const g of st.waves[st.wave - 1]) {
      for (let i = 0; i < g.count; i++) {
        queue.push({ tick: startTick + g.delay + i * g.gap, type: g.type });
      }
    }
    queue.sort((a, b) => a.tick - b.tick); // stable: same tick keeps group order
    st.spawnQueue = queue;
    st.phase = 'wave';
    return { ok: true };
  }

  _towerById(id) {
    if (!Number.isInteger(id)) return null;
    return this.state.towers.find((t) => t.id === id) ?? null;
  }

  // Cells in use by ground enemies: their cell and their next one. Flyers are
  // never blocked by a tower.
  _walkers() {
    const w = [];
    for (const e of this.state.enemies) {
      if (ENEMIES[e.type].flying) continue;
      w.push({ c: e.c, r: e.r });
      if (e.nc !== null) w.push({ c: e.nc, r: e.nr });
    }
    return w;
  }

  // One tick. Returns a list of events. In 'won' or 'lost' nothing changes.
  step() {
    const st = this.state;
    if (st.phase === 'won' || st.phase === 'lost') return [];
    const events = [];
    st.tick += 1; // 1
    this._spawnDue(events); // 2
    moveAll(this, events); // 3, leaks handled inside
    for (const e of st.enemies) tickEffects(e); // 4
    tickHealers(this, events); // 5
    for (const t of st.towers) { // cooldown bookkeeping for task 6
      if (t.cooldown > 0) t.cooldown -= 1;
    }
    aimAndFire(this, events); // 6
    moveProjectiles(this, events); // 7
    removeDead(this, events); // 8
    this._endOfTick(events); // 9
    st.rng = this.rng.getState();
    return events;
  }

  _spawnDue(events) {
    const st = this.state;
    while (st.spawnQueue.length > 0 && st.spawnQueue[0].tick <= st.tick) {
      const entry = st.spawnQueue.shift();
      const e = makeEnemy(this, entry.type, st.wave - 1);
      st.enemies.push(e);
      events.push({ type: 'spawn', id: e.id, enemy: e.type });
    }
  }

  _endOfTick(events) {
    const st = this.state;
    if (st.lives <= 0) {
      // Lost even if it was the last enemy of the last wave.
      st.phase = 'lost';
      events.push({ type: 'lost' });
      return;
    }
    if (st.phase === 'wave' && st.spawnQueue.length === 0 && st.enemies.length === 0) {
      const bonus = waveBonus(st.wave - 1);
      st.money += bonus;
      st.stats.earned += bonus;
      st.projectiles = [];
      st.phase = 'build';
      events.push({ type: 'waveClear', wave: st.wave, bonus });
      if (st.wave === st.waves.length) {
        st.phase = 'won';
        events.push({ type: 'won' });
      }
    }
  }

  // Short string from the whole state. Equal states give equal hashes, any
  // change gives a different one.
  hash() {
    const s = canonical(this.state);
    const a = fnv1a(s, 2166136261);
    const b = fnv1a(s, 3432918353 ^ s.length);
    return `${a.toString(36)}-${b.toString(36)}`;
  }
}

