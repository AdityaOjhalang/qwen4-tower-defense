// Combat: how a tower picks its target, when it fires, and what the shot
// does. A projectile is plain data in `state.projectiles` and carries every
// number it needs, so selling or upgrading the tower later changes nothing.
// Engine code: no DOM, no Date, no timers, no Math.random.

import { ENEMIES, TICK_RATE, TOWERS } from './data.js';
import { addPoison, addSlow, damage } from './effects.js';

// May this tower shoot that enemy? Ground and air are separate kinds.
function rightKind(def, enemy) {
  return ENEMIES[enemy.type].flying ? def.air === true : def.ground === true;
}

// How far the enemy still has to walk (or fly) to the goal, in cells.
// Ground: grid.dist of the next cell plus what is left of this step.
// Flyers: the straight line to the goal centre.
function wayLeft(e, grid) {
  if (ENEMIES[e.type].flying) {
    return Math.hypot(grid.goal.c + 0.5 - e.x, grid.goal.r + 0.5 - e.y);
  }
  const next = e.nc === null || e.nr === null ? { c: e.c, r: e.r } : { c: e.nc, r: e.nr };
  const d = grid.dist(next.c, next.r);
  return d + (1 - e.p);
}

// The enemy a tower would shoot right now: living, in range, right kind.
// Ties go to the lowest id.
export function pickTarget(game, tower) {
  const def = TOWERS[tower.type];
  const lvl = def.levels[tower.level - 1];
  const tx = tower.c + 0.5;
  const ty = tower.r + 0.5;
  let best = null;
  let bestScore = 0;
  for (const e of game.state.enemies) {
    if (e.hp <= 0) continue; // killed earlier this tick is not a target
    if (!rightKind(def, e)) continue;
    const dist = Math.hypot(e.x - tx, e.y - ty);
    if (dist > lvl.range) continue;
    const s = scoreFor(tower.mode, e, dist, wayLeft(e, game.grid));
    const better = best === null || s > bestScore ||
      (s === bestScore && e.id < best.id);
    if (better) {
      best = e;
      bestScore = s;
    }
  }
  return best;
}

// How good a candidate is for a mode. Bigger is better; the lower id wins
// ties.
function scoreFor(mode, e, dist, way) {
  switch (mode) {
    case 'first': return -way; // least way left wins
    case 'last': return way; // most way left wins
    case 'strongest': return e.hp; // most hp now
    default: return -dist; // 'closest'
  }
}

// Every number a shot needs, copied out of the tower's level. Fixed now: the
// tower can be sold or upgraded while the shot is still in the air.
function shotNumbers(tower, def, lvl) {
  return {
    type: tower.type,
    damage: lvl.damage,
    pierce: def.pierce === true,
    splash: lvl.splash ?? 0, // 0 means no splash
    slow: lvl.slow ? { factor: lvl.slow.factor, ticks: lvl.slow.ticks } : null,
    poison: lvl.poison ? { dps: lvl.poison.dps, ticks: lvl.poison.ticks } : null,
    chain: lvl.chain ? {
      jumps: lvl.chain.jumps, radius: lvl.chain.radius, falloff: lvl.chain.falloff,
    } : null,
  };
}

// One impact: damage first, then slow and poison, then the hit event.
function hurt(e, amount, nums, events, x, y) {
  damage(e, amount, { pierce: nums.pierce });
  if (nums.slow) addSlow(e, nums.slow.factor, nums.slow.ticks);
  if (nums.poison) addPoison(e, nums.poison.dps, nums.poison.ticks);
  events.push({ type: 'hit', kind: nums.type, x, y, radius: 0 });
}

// Step 6: every tower with its cooldown down aims and fires. The cooldown
// itself is counted down in game.js before this runs.
export function aimAndFire(game, events) {
  const st = game.state;
  for (const tower of st.towers) {
    if (tower.cooldown > 0) continue;
    const def = TOWERS[tower.type];
    const lvl = def.levels[tower.level - 1];
    const target = pickTarget(game, tower);
    if (!target) continue;
    tower.cooldown = lvl.cooldown;
    const x = tower.c + 0.5;
    const y = tower.r + 0.5;
    events.push({
      type: 'shot', tower: tower.id, kind: tower.type, x, y, tx: target.x, ty: target.y,
    });
    const nums = shotNumbers(tower, def, lvl);
    if (def.projectileSpeed === 0) {
      // Instant: sniper damage, or a tesla bolt.
      if (nums.chain) chainLightning(game, nums, x, y, target, events);
      else hurt(target, nums.damage, nums, events, target.x, target.y);
    } else {
      st.projectiles.push(makeProjectile(st, nums, tower, x, y, target, def));
    }
  }
}

function makeProjectile(st, nums, tower, x, y, target, def) {
  return {
    id: st.nextId++,
    tower: tower.id,
    type: nums.type,
    x,
    y,
    targetId: target.id,
    tx: target.x, // where it is heading; the target's last place if it is gone
    ty: target.y,
    speed: def.projectileSpeed,
    damage: nums.damage,
    pierce: nums.pierce,
    splash: nums.splash,
    slow: nums.slow,
    poison: nums.poison,
    chain: nums.chain,
  };
}

// Step 7: projectiles fly at their own speed and follow their target. A shot
// that moves further than the distance left hits in that tick.
export function moveProjectiles(game, events) {
  const st = game.state;
  const keep = [];
  for (const p of st.projectiles) {
    const target = st.enemies.find((e) => e.id === p.targetId && e.hp > 0) ?? null;
    if (target) {
      p.tx = target.x;
      p.ty = target.y;
    }
    const step = p.speed / TICK_RATE;
    const dx = p.tx - p.x;
    const dy = p.ty - p.y;
    const left = Math.hypot(dx, dy);
    if (left <= step) {
      p.x = p.tx;
      p.y = p.ty;
      impact(game, p, target, events);
      // An arrived projectile is done with: it is dropped.
    } else {
      p.x += (dx / left) * step;
      p.y += (dy / left) * step;
      keep.push(p);
    }
  }
  st.projectiles = keep;
}

// What happens where the shot lands.
function impact(game, p, target, events) {
  const def = TOWERS[p.type];
  if (p.splash > 0) {
    // One explosion, every enemy of the right kind inside the radius takes
    // damage * (1 - 0.5 * distance / radius), and all of them get the slow
    // and the poison.
    const r = p.splash;
    for (const e of game.state.enemies) {
      if (e.hp <= 0) continue;
      if (!rightKind(def, e)) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d > r) continue;
      const amount = p.damage * (1 - 0.5 * d / r);
      damage(e, amount, { pierce: p.pierce });
      if (p.slow) addSlow(e, p.slow.factor, p.slow.ticks);
      if (p.poison) addPoison(e, p.poison.dps, p.poison.ticks);
    }
    events.push({ type: 'hit', kind: p.type, x: p.x, y: p.y, radius: p.splash });
    return;
  }
  if (target) {
    // `p` carries the numbers hurt needs: damage, pierce, slow, poison, type.
    hurt(target, p.damage, p, events, target.x, target.y);
    return;
  }
  // The target is gone: a single shot vanishes and does nothing. (A splash
  // shot still explodes where it landed.)
}

// Tesla: the first hit, then jumps to the nearest enemy not hit yet within
// chain.radius of the last one hit. Damage times falloff each jump.
function chainLightning(game, nums, x, y, first, events) {
  const { jumps, radius, falloff } = nums.chain;
  const points = [{ x, y }];
  const hit = new Set();
  let cur = first;
  let amount = nums.damage;
  for (let jump = 0; jump <= jumps; jump++) {
    if (jump > 0) {
      const next = nearestUnhit(game, nums, cur, hit);
      if (next === null) break;
      cur = next;
      amount *= falloff;
    }
    hit.add(cur.id);
    hurt(cur, amount, nums, events, cur.x, cur.y);
    points.push({ x: cur.x, y: cur.y });
  }
  events.push({ type: 'chain', points });
}

function nearestUnhit(game, nums, from, hit) {
  const def = TOWERS[nums.type];
  const { radius } = nums.chain;
  let best = null;
  let bestDist = Infinity;
  for (const e of game.state.enemies) {
    if (e.hp <= 0 || hit.has(e.id)) continue;
    if (!rightKind(def, e)) continue;
    const d = Math.hypot(e.x - from.x, e.y - from.y);
    if (d > radius) continue;
    if (best === null || d < bestDist || (d === bestDist && e.id < best.id)) {
      best = e;
      bestDist = d;
    }
  }
  return best;
}