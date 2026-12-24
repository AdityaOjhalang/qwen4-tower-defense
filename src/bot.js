// The bot: plays whole games without graphics (task 15). A bot is a player:
// it only uses game.command and game.step and it reads the state; it never
// writes game.state and never changes the grid. Its own randomness comes
// from its own Rng seeded from the game seed, never from the game's rng, so
// the same input always gives the same game and its replay matches.

import { Game } from './game.js';
import { Rng } from './rng.js';
import { ENEMIES, MAX_LEVEL, START, TOWERS } from './data.js';
import {
  Maze, airCells, coverCount, lookShares, pathCells, shotPower, waveLook,
} from './botplan.js';

const SKILLS = ['none', 'random', 'arrows', 'smart'];
const NEUTRAL = { fly: 0, armor: 0, healer: 0, swarm: 0, boss: 0, fast: 0 };
const REPLAN_TICKS = 60; // plan again at least this often
const MAX_ACTIONS = 16; // the plan stays small
const MAZE_K = 0.5; // how much a longer walk is worth to the smart bot
const AIR_REACH = 0.6; // cells this close to the fly line count as "on it"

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

  // The path cells ground enemies walk now.
  _path(game) {
    return pathCells(game.grid);
  }

  // New towers. Every tower fires on its own, so overlapping coverage still
  // adds full damage. A build that would re-route the walk is scored against
  // the fresh path the enemies take after it, so a wall that pulls the way
  // away from its own tower is not worth it.
  _buildActions(game, shares) {
    const path = this._path(game);
    const grid = game.grid;
    const types = this.skill === 'arrows' ? ['arrow'] : Object.keys(TOWERS);
    const actions = [];
    const maze = this.skill === 'smart';
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (!grid.isBuildable(c, r)) continue;
        let walk = path;
        let deltaTerm = 0;
        if (maze && this._mazeCells.has(r * grid.cols + c)) {
          const ev = this._maze.eval(c, r);
          if (!Number.isFinite(ev.delta)) continue; // would seal a spawn off
          if (ev.delta > 0) {
            walk = ev.path;
            deltaTerm = Math.min(ev.delta, 8) * MAZE_K;
          }
        }
        for (const type of types) {
          const def = TOWERS[type];
          const range = def.levels[0].range;
          const cover = coverCount(walk, c, r, range);
          const airCover = this._airWeight > 0 ? coverCount(this._air, c, r, range) : 0;
          const score = (cover + this._airWeight * airCover + deltaTerm)
            * shotPower(type, shares) / def.levels[0].cost;
          if (score <= 0) continue;
          actions.push({ kind: 'build', tower: type, c, r, cost: def.levels[0].cost, value: score });
        }
      }
    }
    return actions;
  }

  // Upgrades: more power on the cells the tower already covers, per money.
  _upgradeActions(game, shares) {
    const path = this._path(game);
    const st = game.state;
    const actions = [];
    for (const t of st.towers) {
      if (t.level >= MAX_LEVEL) continue;
      const def = TOWERS[t.type];
      const cost = def.levels[t.level].cost;
      const coveredNew = coverCount(path, t.c, t.r, def.levels[t.level].range);
      const dPower = shotPower(t.type, shares, t.level) - shotPower(t.type, shares, t.level - 1);
      const value = (coveredNew * dPower) / cost;
      if (value <= 0) continue;
      actions.push({ kind: 'upgrade', id: t.id, level: t.level, cost, value });
    }
    return actions;
  }

  makePlan(game) {
    const st = game.state;
    const path = this._path(game);
    if (!path.length) return [];
    const shares = this.skill === 'arrows'
      ? NEUTRAL
      : lookShares(waveLook(st.waves, st.phase === 'wave' ? st.wave - 1 : st.wave));
    this._airWeight = this.skill === 'smart' && shares.fly > 0.03
      ? Math.min(1, shares.fly * 3) : 0;
    this._air = this.skill === 'smart' ? airCells(game.grid, AIR_REACH) : [];
    this._mazeCells = new Set();
    if (this.skill === 'smart') {
      this._maze = new Maze(game.grid);
      for (const p of path) {
        for (const [dc, dr] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (game.grid.isBuildable(p.c + dc, p.r + dr)) {
            this._mazeCells.add((p.r + dr) * game.grid.cols + p.c + dc);
          }
        }
      }
    }
    const actions = this._buildActions(game, shares)
      .concat(this._upgradeActions(game, shares));
    actions.sort(byValue);
    return actions.slice(0, MAX_ACTIONS);
  }
}