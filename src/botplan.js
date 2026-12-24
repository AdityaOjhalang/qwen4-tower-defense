// Planning helpers for the bot (src/bot.js): the path enemies walk now, how
// much of it a cell covers, the air corridors flyers take, what the coming
// waves bring, how much a cell would lengthen the walk, and how strong a
// tower type is against the mix. Everything here is pure analysis: it reads
// a grid and wave data (never writes) and works on its own copies. Engine
// code: no DOM, no Date, no timers, no Math.random.

import { ENEMIES, TOWERS, enemyHp } from './data.js';

const WALK = new Set(['.', '_', 'S', 'G']);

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
// being played, or the next one) over `span` waves. HP shares decide how
// strong each kind of tower is right now.
export function waveLook(waves, fromWave, span = 4) {
  const look = {
    totalHp: 0, flyHp: 0, armorHp: 0, healerHp: 0, swarmCount: 0,
    bossHp: 0, fastHp: 0, total: 0,
  };
  const start = Math.max(0, fromWave);
  for (let i = start; i < Math.min(waves.length, start + span); i++) {
    for (const g of waves[i]) {
      const def = ENEMIES[g.type];
      const hp = enemyHp(g.type, i);
      const mass = g.count * hp;
      look.total += g.count;
      look.totalHp += mass;
      if (def.flying) look.flyHp += mass;
      if (def.armor > 0) look.armorHp += mass;
      if (def.heal) look.healerHp += mass;
      if (g.type === 'mini' || g.type === 'runner') look.fastHp += mass;
      if (g.type === 'splitter') look.swarmCount += g.count * 4; // children too
      if (g.type === 'boss') look.bossHp += mass;
    }
  }
  return look;
}

// Share of the coming hp that has each trait, 0 when there is none.
export function lookShares(look) {
  const total = look.totalHp || 1;
  return {
    fly: look.flyHp / total,
    armor: look.armorHp / total,
    healer: look.healerHp / total,
    swarm: Math.min(1, look.swarmCount / Math.max(1, look.total)),
    boss: look.bossHp / total,
    fast: look.fastHp / total,
  };
}

// How strong one shot of `type` at `levelIdx` is against the coming mix:
// armor subtracts from every hit except pierce and poison, chain and splash
// hit more than one enemy, slow buys time. Damage per tick, roughly.
export function shotPower(type, shares, levelIdx = 0) {
  const def = TOWERS[type];
  const lvl = def.levels[levelIdx];
  // Direct damage per tick, weighted by what the enemies actually are.
  const eff = def.pierce
    ? lvl.damage
    : lvl.damage * (1 - shares.armor) + Math.max(1, lvl.damage - 6) * shares.armor;
  let power = eff / lvl.cooldown;
  // Poison ignores armor, so the more armor is coming the better it is.
  if (lvl.poison) power += (lvl.poison.dps / 60) * (1 + shares.armor);
  if (lvl.chain) power *= 1 + lvl.chain.jumps * lvl.chain.falloff * 0.5;
  if (lvl.splash) power *= 1.3;
  if (lvl.slow) power *= 1 + 0.5 * shares.fast; // slow hurts fast enemies most
  if (!def.air) power *= 1 - 0.8 * shares.fly; // ground-only is weak vs flyers
  if (def.pierce) power *= 1 + shares.armor; // pierce shines against armor
  if (shares.healer > 0.05 && type === 'sniper') power *= 1.2; // burst the healer
  return power;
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