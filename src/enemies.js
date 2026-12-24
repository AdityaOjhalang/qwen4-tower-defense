// Enemies: making them (spawn picking and speed), moving them from the spawn
// to the goal, leaks, and removing the dead. Engine code: no DOM, no Date, no
// timers, no Math.random. Everything is deterministic.

import { ENEMIES, TICK_RATE, enemyHp } from './data.js';
import { heal, slowFactor } from './effects.js';

// Make one enemy of `type` at waveIndex (0-based). The rng is used twice in a
// fixed order: the spawn is picked when there are several spawns, then the
// speed jitter (0.95 to 1.05 of the base speed).
export function makeEnemy(game, type, waveIndex) {
  const st = game.state;
  const def = ENEMIES[type];
  const hp = enemyHp(type, waveIndex);
  const spawn = game.rng.pick(game.grid.spawns);
  const speed = def.speed * (0.95 + 0.1 * game.rng.next());
  const flying = def.flying === true;
  const e = {
    id: st.nextId++,
    type,
    hp,
    maxHp: hp,
    speed,
    x: spawn.c + 0.5,
    y: spawn.r + 0.5,
    c: spawn.c,
    r: spawn.r,
    nc: null, // next cell of the current step; null for flyers
    nr: null,
    p: 0, // 0..1 between (c, r) and (nc, nr)
    slows: [],
    poisons: [],
    // Step 5 already runs on the spawn tick, so count one extra: the first
    // heal lands exactly heal.every ticks after the enemy appeared.
    healIn: def.heal ? def.heal.every + 1 : 0,
  };
  if (!flying) {
    const ns = game.grid.nextStep(spawn.c, spawn.r);
    if (ns) {
      e.nc = ns.c;
      e.nr = ns.r;
    }
  }
  return e;
}

// Move every enemy one tick and handle leaks (lives, stats, events).
export function moveAll(game, events) {
  const st = game.state;
  const survivors = [];
  for (const e of st.enemies) {
    const leaked = ENEMIES[e.type].flying
      ? moveFlyer(e, game.grid)
      : moveGround(e, game.grid);
    if (leaked) {
      const def = ENEMIES[e.type];
      st.lives = Math.max(0, st.lives - def.lifeCost);
      st.stats.leaks += 1;
      events.push({
        type: 'leak', id: e.id, enemy: e.type, x: e.x, y: e.y, lives: st.lives,
      });
    } else {
      survivors.push(e);
    }
  }
  st.enemies = survivors;
}

// One ground enemy, walking cell centre to cell centre along the fresh path.
// Leftover movement carries into the next step, so speed is exact. Returns
// true when it leaked (reached the goal centre).
function moveGround(e, grid) {
  let move = (e.speed * slowFactor(e)) / TICK_RATE;
  while (move > 0) {
    if (e.p === 0) {
      // At a cell centre: follow the fresh path from here. The grid only
      // changes through commands, and a build can never trap a walker, so
      // there is always a way on (except at the goal, handled below).
      const ns = grid.nextStep(e.c, e.r);
      if (ns === null) {
        if (grid.dist(e.c, e.r) === 0) return true; // at the goal: leak
        return false; // cannot really happen; stay put
      }
      e.nc = ns.c;
      e.nr = ns.r;
    }
    const remain = 1 - e.p;
    if (move < remain) {
      e.p += move;
      move = 0;
      break;
    }
    move -= remain;
    e.c = e.nc;
    e.r = e.nr;
    e.p = 0;
    if (grid.dist(e.c, e.r) === 0) {
      // Reached the goal centre: leak now, leftover movement is lost.
      e.x = e.c + 0.5;
      e.y = e.r + 0.5;
      e.nc = null;
      e.nr = null;
      return true;
    }
  }
  if (e.nc !== null) {
    e.x = e.c + 0.5 + (e.nc - e.c) * e.p;
    e.y = e.r + 0.5 + (e.nr - e.r) * e.p;
  } else {
    e.x = e.c + 0.5;
    e.y = e.r + 0.5;
  }
  return false;
}

// One flyer, in a straight line to the goal centre, ignoring towers and
// rocks. Returns true when it leaked.
function moveFlyer(e, grid) {
  const gx = grid.goal.c + 0.5;
  const gy = grid.goal.r + 0.5;
  const move = (e.speed * slowFactor(e)) / TICK_RATE;
  const dx = gx - e.x;
  const dy = gy - e.y;
  const d = Math.hypot(dx, dy);
  if (move >= d) {
    e.x = gx;
    e.y = gy;
    e.c = Math.floor(gx);
    e.r = Math.floor(gy);
    return true;
  }
  e.x += (dx / d) * move;
  e.y += (dy / d) * move;
  e.c = Math.floor(e.x);
  e.r = Math.floor(e.y);
  return false;
}

// Remove the dead: bounty, kills, earned, and the splitter's children. No
// bounty and no split for leaks (they are gone before this).
export function removeDead(game, events) {
  const st = game.state;
  const survivors = [];
  for (const e of st.enemies) {
    if (e.hp <= 0) {
      const bounty = ENEMIES[e.type].bounty;
      st.money += bounty;
      st.stats.kills += 1;
      st.stats.earned += bounty;
      events.push({
        type: 'kill', id: e.id, enemy: e.type, x: e.x, y: e.y, bounty,
      });
      const split = ENEMIES[e.type].split;
      if (split) {
        for (let i = 0; i < split.count; i++) {
          survivors.push(makeChild(game, split.type, e));
        }
      }
    } else {
      survivors.push(e);
    }
  }
  st.enemies = survivors;
}

// One split child of `parent`: its own id, its own speed from the rng, empty
// slow and poison lists, the hp of the current wave, and the same place on
// the same path step.
function makeChild(game, type, parent) {
  const st = game.state;
  const def = ENEMIES[type];
  const hp = enemyHp(type, st.wave - 1);
  const child = {
    id: st.nextId++,
    type,
    hp,
    maxHp: hp,
    speed: def.speed * (0.95 + 0.1 * game.rng.next()),
    x: parent.x,
    y: parent.y,
    c: parent.c,
    r: parent.r,
    nc: parent.nc,
    nr: parent.nr,
    p: parent.p,
    slows: [],
    poisons: [],
    healIn: def.heal ? def.heal.every + 1 : 0,
  };
  if (!def.flying && child.nc === null) {
    const ns = game.grid.nextStep(child.c, child.r);
    if (ns) {
      child.nc = ns.c;
      child.nr = ns.r;
    }
  }
  return child;
}

// Step 5: every living healer counts healIn down. When it reaches 0 the
// healer pulses: one heal event, and every OTHER living enemy within
// heal.radius is healed (flyers and other healers too). A dead healer does
// not heal, and one killed earlier in the same tick is not healed.
export function tickHealers(game, events) {
  const st = game.state;
  for (const e of st.enemies) {
    if (e.hp <= 0) continue;
    const healDef = ENEMIES[e.type].heal;
    if (!healDef) continue;
    e.healIn -= 1;
    if (e.healIn > 0) continue;
    e.healIn = healDef.every;
    events.push({
      type: 'heal', id: e.id, x: e.x, y: e.y, radius: healDef.radius,
    });
    for (const other of st.enemies) {
      if (other === e || other.hp <= 0) continue;
      const d = Math.hypot(other.x - e.x, other.y - e.y);
      if (d > healDef.radius) continue;
      heal(other, healDef.amount);
    }
  }
}

// After the grid changes (a tower built or sold mid-wave): enemies standing
// on a cell centre follow the fresh path; ones between two cells finish the
// step they committed to (a build can never target that cell, so it is safe).
export function rerouteWalkers(game) {
  for (const e of game.state.enemies) {
    if (ENEMIES[e.type].flying) continue;
    if (e.p !== 0) continue;
    const ns = game.grid.nextStep(e.c, e.r);
    e.nc = ns ? ns.c : null;
    e.nr = ns ? ns.r : null;
  }
}