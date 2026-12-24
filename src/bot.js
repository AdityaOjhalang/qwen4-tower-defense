// The bot: plays whole games without graphics (task 15). A bot is a player:
// it only uses game.command and game.step and it reads the state; it never
// writes game.state and never changes the grid. Its own randomness comes
// from its own Rng seeded from the game seed, never from the game's rng, so
// the same input always gives the same game and its replay matches.

import { Game } from './game.js';
import { Rng } from './rng.js';
import { ENEMIES, MAX_LEVEL, START, TOWERS } from './data.js';
import {
  Maze, airCells, coverCount, pathCells, slowGain, towerPower, waveProfile,
} from './botplan.js';

const SKILLS = ['none', 'random', 'arrows', 'smart'];
const REPLAN_TICKS = 60; // plan again at least this often
const MAX_ACTIONS = 16; // the plan stays small
const MAZE_K = 0.25; // how much a longer walk is worth to the smart bot
const AIR_REACH = 0.6; // cells this close to the fly line count as "on it"
const WAVE_SPAN = 4; // waves ahead the smart bot reads
const OVERLAP_K = 1.0; // diminishing worth per tower already covering a cell
const SLOW_K = 0.25; // how much of the neighbour power a slow passes on
const SLOW_REACH = 1; // cells past the range where a slow keeps helping
const SLOW_STACK_K = 1.5; // discount per other slow tower within reach

// Plays one whole game and returns a summary. `towers` is the number of
// towers standing at the end. maxTicks is a hard limit on the ticks played.
export function playBot(opts = {}) {
  const {
    map, seed = 1, skill = 'smart', waves, money = START.money, lives = START.lives,
    maxTicks = 400000,
  } = opts;
  if (!SKILLS.includes(skill)) throw new Error(`unknown skill '${String(skill)}'`);
  const game = new Game({ map, seed, waves, money, lives });
  const rng = new Rng(Math.imul(seed, 7919) + 104729); // the bot's own generator
  const brain = skill === 'none' ? new NoneBot()
    : skill === 'random' ? new RandomBot()
    : new PlannerBot(skill);
  let ticks = 0;
  while (game.state.phase !== 'won' && game.state.phase !== 'lost' && ticks < maxTicks) {
    brain.act(game, rng);
    game.step();
    ticks += 1;
  }
  const st = game.state;
  return {
    phase: st.phase,
    wave: st.wave,
    lives: st.lives,
    ticks: st.tick,
    towers: st.towers.length,
    game,
  };
}

// Cells in use by ground enemies, like game._build checks them.
function walkers(game) {
  const w = [];
  for (const e of game.state.enemies) {
    if (ENEMIES[e.type].flying) continue;
    w.push({ c: e.c, r: e.r });
    if (e.nc !== null) w.push({ c: e.nc, r: e.nr });
  }
  return w;
}

// Builds nothing, starts every wave.
class NoneBot {
  act(game) {
    if (game.state.phase === 'build') game.command({ type: 'startWave' });
  }
}

// Builds random towers at random places while the waves run.
class RandomBot {
  act(game, rng) {
    const st = game.state;
    if (st.phase === 'build') {
      game.command({ type: 'startWave' });
      return;
    }
    if (rng.next() >= 0.02) return;
    const grid = game.grid;
    const spots = [];
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (grid.isBuildable(c, r)) spots.push({ c, r });
      }
    }
    if (!spots.length) return;
    const type = rng.pick(Object.keys(TOWERS));
    const spot = rng.pick(spots);
    if (st.money >= TOWERS[type].levels[0].cost) {
      game.command({ type: 'build', tower: type, c: spot.c, r: spot.r });
    }
  }
}

// Deterministic order: value first, then position, id and type, so the same
// plan always comes out the same.
function byValue(a, b) {
  return b.value - a.value
    || (a.c ?? 0) - (b.c ?? 0)
    || (a.r ?? 0) - (b.r ?? 0)
    || (a.id ?? 0) - (b.id ?? 0)
    || String(a.tower ?? '').localeCompare(String(b.tower ?? ''));
}

// Raw damage rate of a tower level: the arrows skill does not read the waves,
// one arrow tower is worth exactly what its numbers say.
function rawPower(def, levelIdx) {
  const lvl = def.levels[levelIdx];
  return lvl.damage / lvl.cooldown;
}

// The base for the planning bots: 'arrows' (only knows the arrow tower, no
// wave reading) and 'smart' (covers the path, builds a maze, mixes towers
// for the coming waves, upgrades, builds during waves). Both plan a list of
// actions and play the best affordable one each tick.
class PlannerBot {
  constructor(skill) {
    this.skill = skill;
    this.plan = [];
    this.planTick = -1;
    this.sig = '';
  }

  act(game) {
    const st = game.state;
    if (st.phase === 'build') game.command({ type: 'startWave' });
    const sig = st.towers.map((t) => `${t.id}:${t.level}`).join(',');
    if (sig !== this.sig || st.tick - this.planTick >= REPLAN_TICKS) {
      this.plan = this.makePlan(game);
      this.sig = sig;
      this.planTick = st.tick;
    }
    this._execute(game);
  }

  _execute(game) {
    const st = game.state;
    for (const a of this.plan) {
      if (st.money < a.cost) continue;
      let ok;
      if (a.kind === 'build') {
        if (!game.grid.isBuildable(a.c, a.r)) continue;
        if (!game.grid.canPlace(a.c, a.r, walkers(game))) continue;
        ok = game.command({ type: 'build', tower: a.tower, c: a.c, r: a.r }).ok;
      } else {
        const t = st.towers.find((x) => x.id === a.id);
        if (!t || t.level !== a.level) continue;
        ok = game.command({ type: 'upgrade', id: a.id }).ok;
      }
      if (ok) return; // one action per tick; the plan refreshes after a build
    }
  }

  // The arrows plan: cover the walk with arrow towers, upgrade them where the
  // extra cells and power pay. No maze, no wave reading, same as before.
  _arrowsPlan(game) {
    const path = pathCells(game.grid);
    if (!path.length) return [];
    const grid = game.grid;
    const def = TOWERS.arrow;
    const actions = [];
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (!grid.isBuildable(c, r)) continue;
        const cover = coverCount(path, c, r, def.levels[0].range);
        const value = (cover * rawPower(def, 0)) / def.levels[0].cost;
        if (value <= 0) continue;
        actions.push({
          kind: 'build', tower: 'arrow', c, r,
          cost: def.levels[0].cost, value,
        });
      }
    }
    const st = game.state;
    for (const t of st.towers) {
      if (t.level >= MAX_LEVEL) continue;
      const d = TOWERS[t.type];
      const cost = d.levels[t.level].cost;
      const coveredNew = coverCount(path, t.c, t.r, d.levels[t.level].range);
      const dPower = rawPower(d, t.level) - rawPower(d, t.level - 1);
      const value = (coveredNew * dPower) / cost;
      if (value <= 0) continue;
      actions.push({ kind: 'upgrade', id: t.id, level: t.level, cost, value });
    }
    actions.sort(byValue);
    return actions.slice(0, MAX_ACTIONS);
  }

  // The smart plan. Every tower is worth what it adds to the towers already
  // standing and to the waves that come next:
  // - cover counts only cells the coming enemies actually walk (the ground
  //   path for ground enemies, the fly corridor for flyers), weighted by the
  //   share of enemies that take that way, and every cell already covered by
  //   a standing tower discounts it: a tenth sniper on the same stretch adds
  //   less than the first;
  // - the shot worth comes from src/botplan.js: armor subtracts, overkill
  //   does not count, splash and chain scale with how close the enemies walk;
  // - a slow is worth the power of the neighbours it buys time for, and less
  //   when other slow towers already cover the stretch (slows do not stack);
  // - a build that lengthens the walk is worth the longer walk for the
  //   ground enemies, scored against the fresh path after it.
  _smartPlan(game) {
    const st = game.state;
    const grid = game.grid;
    const path = pathCells(grid);
    if (!path.length) return [];
    const from = st.phase === 'wave' ? st.wave - 1 : st.wave;
    const profile = waveProfile(st.waves, from, WAVE_SPAN);
    const cols = grid.cols;

    // The walk cells and the fly corridor cells, with their grid index.
    const pathPts = path.map((p) => ({ c: p.c, r: p.r, idx: p.r * cols + p.c }));
    const airPts = profile.flyCountShare > 0
      ? airCells(grid, AIR_REACH).map((p) => ({ c: p.c, r: p.r, idx: p.r * cols + p.c }))
      : [];

    // What stands now: power per tick, the walk cells it covers, and how many
    // towers reach every walk and corridor cell.
    const reachAt = new Array(cols * grid.rows).fill(0);
    const airReachAt = new Array(cols * grid.rows).fill(0);
    const powerCache = new Map();
    const powerOf = (type, levelIdx) => {
      const key = `${type}:${levelIdx}`;
      if (!powerCache.has(key)) powerCache.set(key, towerPower(type, levelIdx, profile));
      return powerCache.get(key);
    };
    const standing = [];
    for (const t of st.towers) {
      const def = TOWERS[t.type];
      const lvl = def.levels[t.level - 1];
      const r2 = lvl.range * lvl.range;
      const cells = [];
      for (const p of pathPts) {
        const dx = p.c - t.c;
        const dy = p.r - t.r;
        if (dx * dx + dy * dy > r2) continue;
        cells.push(p);
        reachAt[p.idx] += 1;
      }
      if (def.air) {
        for (const p of airPts) {
          const dx = p.c - t.c;
          const dy = p.r - t.r;
          if (dx * dx + dy * dy <= r2) airReachAt[p.idx] += 1;
        }
      }
      standing.push({
        def, c: t.c, r: t.r, range: lvl.range, cells,
        power: powerOf(t.type, t.level - 1),
        slow: lvl.slow ? lvl.slow.factor : 0,
      });
    }

    // The buildable cells next to the walk, for the maze term.
    const mazeCells = new Set();
    for (const p of pathPts) {
      for (const [dc, dr] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (grid.isBuildable(p.c + dc, p.r + dr)) mazeCells.add((p.r + dr) * cols + p.c + dc);
      }
    }
    const maze = new Maze(grid);

    // Walk and corridor cover of (c, r) at `range`, discounted by the towers
    // already standing on those cells.
    const coverOf = (c, r, range, pts, reachArr) => {
      const r2 = range * range;
      let sum = 0;
      for (const p of pts) {
        const dx = p.c - c;
        const dy = p.r - r;
        if (dx * dx + dy * dy > r2) continue;
        sum += 1 / (1 + OVERLAP_K * reachArr[p.idx]);
      }
      return sum;
    };

    // What one slow tower at (c, r) buys: the power of the neighbours whose
    // cover lies in the zone the slow reaches, times the extra walk time,
    // discounted while other slow towers are within reach (slows do not
    // stack).
    const slowWorth = (c, r, range, factor) => {
      let neighbor = 0;
      const zr = range + SLOW_REACH;
      const zr2 = zr * zr;
      for (const t of standing) {
        if (!t.cells.length || t.power <= 0) continue;
        let shared = 0;
        for (const p of t.cells) {
          const dx = p.c - c;
          const dy = p.r - r;
          if (dx * dx + dy * dy <= zr2) shared += 1;
        }
        if (shared > 0) neighbor += t.power * (shared / t.cells.length);
      }
      if (neighbor <= 0) return 0;
      let others = 0;
      for (const t of standing) {
        if (!t.slow) continue;
        if (Math.hypot(t.c - c, t.r - r) <= t.range + range) others += 1;
      }
      return (SLOW_K * neighbor * slowGain(profile, factor)) / (1 + SLOW_STACK_K * others);
    };

    // The whole worth of one tower of `type` at `levelIdx` on (c, r), over
    // the walk `walkPts` and the maze term `deltaTerm`.
    const valueOf = (c, r, type, levelIdx, walkPts, deltaTerm) => {
      const def = TOWERS[type];
      const lvl = def.levels[levelIdx];
      const power = powerOf(type, levelIdx);
      let value = 0;
      if (power > 0) {
        const ground = coverOf(c, r, lvl.range, walkPts, reachAt);
        let cover = profile.groundCountShare * ground;
        if (def.air && airPts.length) {
          cover += profile.flyCountShare * coverOf(c, r, lvl.range, airPts, airReachAt);
        }
        value = (cover + deltaTerm) * power;
      }
      if (lvl.slow) value += slowWorth(c, r, lvl.range, lvl.slow.factor);
      return value;
    };

    const actions = [];
    const types = Object.keys(TOWERS);
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (!grid.isBuildable(c, r)) continue;
        let walkPts = pathPts;
        let deltaTerm = 0;
        if (mazeCells.has(r * cols + c)) {
          const ev = maze.eval(c, r);
          if (!Number.isFinite(ev.delta)) continue; // would seal a spawn off
          if (ev.delta > 0) {
            walkPts = ev.path.map((p) => ({ c: p.c, r: p.r, idx: p.r * cols + p.c }));
            deltaTerm = Math.min(ev.delta, 8) * MAZE_K * profile.groundCountShare;
          }
        }
        for (const type of types) {
          const cost = TOWERS[type].levels[0].cost;
          const value = valueOf(c, r, type, 0, walkPts, deltaTerm) / cost;
          if (value <= 0) continue;
          actions.push({ kind: 'build', tower: type, c, r, cost, value });
        }
      }
    }
    // Upgrades: what the next level adds, on the cells the tower stands on.
    for (const t of st.towers) {
      if (t.level >= MAX_LEVEL) continue;
      const cost = TOWERS[t.type].levels[t.level].cost;
      const up = valueOf(t.c, t.r, t.type, t.level, pathPts, 0);
      const now = valueOf(t.c, t.r, t.type, t.level - 1, pathPts, 0);
      const value = (up - now) / cost;
      if (value <= 0) continue;
      actions.push({ kind: 'upgrade', id: t.id, level: t.level, cost, value });
    }
    actions.sort(byValue);
    return actions.slice(0, MAX_ACTIONS);
  }

  makePlan(game) {
    return this.skill === 'arrows' ? this._arrowsPlan(game) : this._smartPlan(game);
  }
}