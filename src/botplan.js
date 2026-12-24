// Planning helpers for the bot (src/bot.js): the path enemies walk now, how
// much of it a cell covers, the air corridors flyers take, what the coming
// waves bring, how much a cell would lengthen the walk, and what one tower
// is worth against the mix it will actually face. Everything here is pure
// analysis: it reads a grid and wave data (never writes) and works on its own
// copies. Engine code: no DOM, no Date, no timers, no Math.random.

import { ENEMIES, TICK_RATE, TOWERS, enemyHp } from './data.js';

const WALK = new Set(['.', '_', 'S', 'G']);

// The value model reads the numbers of src/data.js and turns them into worth.
// The constants were picked by hand and checked with tools/balance.js.
const POISON_K = 0.7; // poison spread over its ticks is worth less than one dose
const SPLASH_EXTRA = 0.75; // average splash damage past the first enemy

// Distance from a point to the segment a-b.
function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

// The cells ground enemies walk right now: from every spawn, follow nextStep
// to the goal. Unique cells, the spawns first. Reads the grid only.
export function pathCells(grid) {
  const out = [];
  const seen = new Set();
  const limit = grid.cols * grid.rows + 1;
  for (const s of grid.spawns) {
    let cur = s;
    let guard = 0;
    while (guard++ <= limit) {
      const key = cur.r * grid.cols + cur.c;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ c: cur.c, r: cur.r });
      }
      if (grid.dist(cur.c, cur.r) === 0) break;
      const ns = grid.nextStep(cur.c, cur.r);
      if (!ns) break; // cannot really happen on a valid grid
      cur = ns;
    }
  }
  return out;
}

// The cells within `reach` of the straight line from any spawn to the goal:
// what flyers do, ignoring towers and rocks.
export function airCells(grid, reach) {
  const out = [];
  const gx = grid.goal.c + 0.5;
  const gy = grid.goal.r + 0.5;
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      if (!WALK.has(grid.cells[r * grid.cols + c])) continue;
      const x = c + 0.5;
      const y = r + 0.5;
      let near = false;
      for (const s of grid.spawns) {
        const d = distToSeg(x, y, s.c + 0.5, s.r + 0.5, gx, gy);
        if (d <= reach) { near = true; break; }
      }
      if (near) out.push({ c, r });
    }
  }
  return out;
}

// How many of `cells` are within `range` of (c, r).
export function coverCount(cells, c, r, range) {
  let n = 0;
  const r2 = range * range;
  for (const p of cells) {
    const dx = p.c - c;
    const dy = p.r - r;
    if (dx * dx + dy * dy <= r2) n += 1;
  }
  return n;
}

// What the coming waves bring, from `fromWave` (0-based index of the wave
// being played, or the next one) over `span` waves, as a profile the value
// model reads. Every group keeps its own spacing: the cells between two
// consecutive enemies of that group, so splash and chain are worth more when
// the enemies walk close together. The shares say which traits dominate:
// flyCount and groundCount place the towers, the rest value their shots.
export function waveProfile(waves, fromWave, span = 4) {
  const start = Math.max(0, fromWave);
  const end = Math.min(waves.length, start + span);
  const groups = [];
  let total = 0;
  let totalHp = 0;
  let flyCount = 0;
  let armorCount = 0;
  let healerCount = 0;
  let swarmCount = 0;
  let bossCount = 0;
  let fastCount = 0;
  for (let i = start; i < end; i++) {
    for (const g of waves[i]) {
      const def = ENEMIES[g.type];
      const hp = enemyHp(g.type, i);
      const spacing = Math.max(0.05, (g.gap * def.speed) / TICK_RATE);
      groups.push({ type: g.type, def, count: g.count, hp, spacing });
      total += g.count;
      totalHp += g.count * hp;
      if (def.flying) flyCount += g.count;
      if (def.armor > 0) armorCount += g.count;
      if (def.heal) healerCount += g.count;
      if (g.type === 'mini' || g.type === 'splitter') swarmCount += g.count;
      if (g.type === 'boss') bossCount += g.count;
      if (g.type === 'mini' || g.type === 'runner') fastCount += g.count;
    }
  }
  for (const g of groups) {
    g.countShare = total > 0 ? g.count / total : 0;
    g.hpShare = totalHp > 0 ? (g.count * g.hp) / totalHp : 0;
  }
  const safe = total || 1;
  return {
    groups,
    total,
    totalHp,
    flyCountShare: flyCount / safe,
    groundCountShare: (total - flyCount) / safe,
    armorCountShare: armorCount / safe,
    healerCountShare: healerCount / safe,
    swarmCountShare: swarmCount / safe,
    bossCountShare: bossCount / safe,
    fastCountShare: fastCount / safe,
  };
}

// How much longer a slowed enemy walks, as a factor: 0.667 means twice the
// time in range. Only bosses resist slows (slowResist 0.5), so the resist is
// weighted by the share of bosses in the mix.
export function slowGain(profile, factor) {
  const resist = 0.5 * profile.bossCountShare;
  const eff = 1 - (1 - factor) * (1 - resist);
  return 1 / Math.max(0.2, eff) - 1;
}

// Expected hp one shot of `type` at `levelIdx` takes off the mix that is
// coming. Armor subtracts from every hit unless the tower pierces, and a hit
// never counts above the hp of its enemy: a 40 damage shot on a 10 hp mini is
// worth 10, the rest is wasted. Splash and chain count the extra enemies the
// spacing of the coming groups lets them reach; a ground-only tower is worth
// nothing to a group it cannot hit, so its shares are renormalised over the
// groups it can.
export function shotWorth(type, levelIdx, profile) {
  const def = TOWERS[type];
  const lvl = def.levels[levelIdx];
  let hittable = 0;
  for (const g of profile.groups) {
    if (def.air || !g.def.flying) hittable += g.countShare;
  }
  if (hittable <= 0) return 0; // a ground-only tower against only flyers
  let worth = 0;
  for (const g of profile.groups) {
    if (!def.air && g.def.flying) continue;
    const share = g.countShare / hittable;
    const perHit = def.pierce ? lvl.damage : Math.max(1, lvl.damage - g.def.armor);
    let v;
    if (lvl.splash) {
      const hits = Math.min(g.count, 1 + (2 * lvl.splash) / g.spacing);
      v = Math.min(perHit, g.hp)
        + (hits - 1) * Math.min(SPLASH_EXTRA * perHit, g.hp);
    } else if (lvl.chain) {
      const { jumps, radius, falloff } = lvl.chain;
      const reach = Math.min(g.count, 1 + Math.min(jumps, (2 * radius) / g.spacing));
      v = 0;
      let amount = lvl.damage;
      for (let j = 0; j < reach; j++) {
        v += Math.min(def.pierce ? amount : Math.max(1, amount - g.def.armor), g.hp);
        amount *= falloff;
      }
    } else {
      v = Math.min(perHit, g.hp);
    }
    worth += share * v;
  }
  return worth;
}

// Expected hp `type` at `levelIdx` takes off the mix per tick: the shot worth
// over its cooldown, plus poison. Poison ignores armor and keeps hurting over
// its whole duration, but one dose is capped by the hp of its enemy and a
// steady stream of doses is worth less than the sum (enemies die first).
export function towerPower(type, levelIdx, profile) {
  const def = TOWERS[type];
  const lvl = def.levels[levelIdx];
  let rate = shotWorth(type, levelIdx, profile) / lvl.cooldown;
  if (lvl.poison) {
    const dose = (lvl.poison.dps * lvl.poison.ticks) / TICK_RATE;
    let hittable = 0;
    for (const g of profile.groups) {
      if (def.air || !g.def.flying) hittable += g.countShare;
    }
    let poison = 0;
    for (const g of profile.groups) {
      if (!def.air && g.def.flying) continue;
      poison += (g.countShare / hittable) * Math.min(dose, g.hp);
    }
    rate += (POISON_K * poison) / lvl.cooldown;
  }
  return rate;
}

// What would happen to the walk if (c, r) were blocked as well. Works on
// copies of the grid's cells and tower marks; the grid itself is never
// written.
export class Maze {
  constructor(grid) {
    this.cols = grid.cols;
    this.rows = grid.rows;
    this.cells = grid.cells.slice();
    this.tower = grid.tower.slice();
    this.goal = grid.goal;
    this.spawns = grid.spawns;
    let sum = 0;
    for (const s of this.spawns) sum += grid.dist(s.c, s.r);
    this.baseAvg = sum / this.spawns.length;
  }

  _flood(blocked) {
    const { cols, cells, tower } = this;
    const dists = new Array(cols * this.rows).fill(Infinity);
    const start = this.goal.r * cols + this.goal.c;
    dists[start] = 0;
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      const c = i % cols;
      const d = dists[i] + 1;
      const relax = (j) => {
        if (j === blocked || tower[j] || !WALK.has(cells[j])) return;
        if (dists[j] !== Infinity) return;
        dists[j] = d;
        queue.push(j);
      };
      if (c + 1 < cols) relax(i + 1);
      if (i + cols < dists.length) relax(i + cols);
      if (c > 0) relax(i - 1);
      if (i >= cols) relax(i - cols);
    }
    return dists;
  }

  // The fresh path from every spawn when (c, r) is blocked, following the
  // distance field like grid.nextStep does (ties: right, down, left, up).
  _pathWith(dists) {
    const out = [];
    const seen = new Set();
    const limit = this.cols * this.rows + 1;
    for (const s of this.spawns) {
      let cur = s;
      let guard = 0;
      while (guard++ <= limit) {
        const i = cur.r * this.cols + cur.c;
        if (!seen.has(i)) {
          seen.add(i);
          out.push({ c: cur.c, r: cur.r });
        }
        if (dists[i] === 0) break;
        const d = dists[i];
        let next = null;
        for (const [dc, dr] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const nc = cur.c + dc;
          const nr = cur.r + dr;
          if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue;
          const j = nr * this.cols + nc;
          if (dists[j] === d - 1) { next = { c: nc, r: nr }; break; }
        }
        if (!next) break; // sealed off; the delta says so
        cur = next;
      }
    }
    return out;
  }

  // { delta, path } for blocking (c, r): delta is the new average spawn
  // distance minus the current one (Infinity when a spawn is sealed off),
  // path the cells ground enemies would walk after the build.
  eval(c, r) {
    const dists = this._flood(r * this.cols + c);
    let sum = 0;
    for (const s of this.spawns) {
      const d = dists[s.r * this.cols + s.c];
      if (d === Infinity) return { delta: Infinity, path: null };
      sum += d;
    }
    return {
      delta: sum / this.spawns.length - this.baseAvg,
      path: this._pathWith(dists),
    };
  }
}