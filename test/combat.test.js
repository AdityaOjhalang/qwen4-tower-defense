import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { ENEMIES, START, TOWERS } from '../src/data.js';

// Map: 8x6, one spawn (0,0), goal (7,5), open ground everywhere else.
// dist(c, r) is the Manhattan distance |7 - c| + |5 - r| on this map.
function testMap() {
  return {
    name: 'Arena',
    tiles: [
      'S.......',
      '........',
      '........',
      '........',
      '........',
      '.......G',
    ],
  };
}

const near = (a, b, msg) =>
  assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} != ${b}`);

function gameOf(opts = {}) {
  return new Game({ map: testMap(), ...opts });
}

// A still ground enemy on a cell centre. moveGround rewrites x and y from c,
// nc, nr and p every tick, so a ground enemy that must not drift has to sit
// on a value those fields produce; a cell centre with p = 0 does. `nc` is
// only needed when the way left matters.
function ground(game, type, c, r, opts = {}) {
  const st = game.state;
  const hp = opts.hp ?? 200;
  const e = {
    id: st.nextId++,
    type,
    hp,
    maxHp: hp,
    speed: 0,
    x: c + 0.5,
    y: r + 0.5,
    c,
    r,
    nc: opts.nc ?? null,
    nr: opts.nr ?? null,
    p: opts.p ?? 0,
    slows: [],
    poisons: [],
    healIn: 0,
  };
  st.enemies.push(e);
  return e;
}

// A still flyer. moveFlyer only moves it by its speed, so x and y stay.
function fly(game, type, x, y, opts = {}) {
  const st = game.state;
  const hp = opts.hp ?? 200;
  const e = {
    id: st.nextId++,
    type,
    hp,
    maxHp: hp,
    speed: 0,
    x,
    y,
    c: Math.floor(x),
    r: Math.floor(y),
    nc: null,
    nr: null,
    p: 0,
    slows: [],
    poisons: [],
    healIn: 0,
  };
  st.enemies.push(e);
  return e;
}

function build(game, tower, c, r) {
  const res = game.command({ type: 'build', tower, c, r });
  assert.equal(res.ok, true, `build ${tower} at (${c},${r}): ${res.error}`);
  return res.id;
}

// Run ticks until a shot happens. Returns { tick, event } or null.
function firstShot(game, maxTicks = 200) {
  for (let i = 0; i < maxTicks; i++) {
    const events = game.step();
    for (const ev of events) {
      if (ev.type === 'shot') return { tick: game.state.tick, event: ev };
    }
  }
  return null;
}

function allEvents(game, ticks) {
  const out = [];
  for (let i = 0; i < ticks; i++) out.push(...game.step());
  return out;
}

function removeEnemy(game, id) {
  game.state.enemies = game.state.enemies.filter((e) => e.id !== id);
}

// --- the four targeting modes ------------------------------------------------

// Four ground enemies, all in range of an arrow tower at (3, 2) (centre
// 3.5, 2.5, range 2.5):
//   A cell (4,2) -> (4.5,2.5)  dist 1.0    way d(5,2)+1 = 6    hp 100
//   B cell (3,0) -> (3.5,0.5)  dist 2.0    way d(4,0)+1 = 9    hp 60
//   C cell (5,3) -> (5.5,3.5)  dist 2.236  way d(6,3)+1 = 4    hp 80
//   D cell (2,3) -> (2.5,3.5)  dist 1.414  way d(3,3)+1 = 7    hp 40
function fourEnemies(game) {
  return [
    ground(game, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 100 }),
    ground(game, 'grunt', 3, 0, { nc: 4, nr: 0, hp: 60 }),
    ground(game, 'grunt', 5, 3, { nc: 6, nr: 3, hp: 80 }),
    ground(game, 'grunt', 2, 3, { nc: 3, nr: 3, hp: 40 }),
  ];
}

function shotAt(game, mode) {
  const id = build(game, 'arrow', 3, 2);
  game.command({ type: 'target', id, mode });
  const [a, b, c, d] = fourEnemies(game);
  const shot = firstShot(game);
  assert.ok(shot !== null, `no shot in mode ${mode}`);
  return { shot: shot.event, ids: [a.id, b.id, c.id, d.id] };
}

test('targeting: first, last, strongest and closest each pick their own', () => {
  // first = least way left: C (4)
  const f = shotAt(gameOf(), 'first');
  assert.deepEqual([f.shot.tx, f.shot.ty], [5.5, 3.5]);
  // last = most way left: B (9)
  const l = shotAt(gameOf(), 'last');
  assert.deepEqual([l.shot.tx, l.shot.ty], [3.5, 0.5]);
  // strongest = most hp now: A (100)
  const s = shotAt(gameOf(), 'strongest');
  assert.deepEqual([s.shot.tx, s.shot.ty], [4.5, 2.5]);
  // closest = nearest to the tower: A (1.0)
  const cl = shotAt(gameOf(), 'closest');
  assert.deepEqual([cl.shot.tx, cl.shot.ty], [4.5, 2.5]);
});

test('targeting: ties go to the lowest id', () => {
  // 'first' and 'last': A and D have the same way left (6) but very
  // different distances, so the tie is on the way alone. A has the lower id.
  const tieGame = () => {
    const g = gameOf();
    const ids = build(g, 'arrow', 3, 2);
    const a = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2 }); // way 6, dist 1.0
    const d = ground(g, 'grunt', 2, 4, { nc: 3, nr: 4 }); // way 6, dist 2.236
    return { g, ids, a, d };
  };
  for (const mode of ['first', 'last']) {
    const { g, ids, a } = tieGame();
    g.command({ type: 'target', id: ids, mode });
    const shot = firstShot(g);
    assert.deepEqual([shot.event.tx, shot.event.ty], [a.x, a.y], `mode ${mode}`);
  }
  // 'closest': both exactly 1.0 from the tower centre. The one with the
  // lower id wins the tie, even though the other one is closer to the goal.
  {
    const g = gameOf();
    const ids = build(g, 'arrow', 3, 2);
    const near = ground(g, 'grunt', 2, 2, { nc: 1, nr: 2 }); // dist 1.0, way 10
    const far = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2 }); // dist 1.0, way 6
    g.command({ type: 'target', id: ids, mode: 'closest' });
    const shot = firstShot(g);
    assert.deepEqual([shot.event.tx, shot.event.ty], [near.x, near.y]);
    // Same pair, mode 'first': the other one wins on the way, which shows
    // the tie above really was broken by the id.
    const h = gameOf();
    const ids2 = build(h, 'arrow', 3, 2);
    ground(h, 'grunt', 2, 2, { nc: 1, nr: 2 });
    const f2 = ground(h, 'grunt', 4, 2, { nc: 5, nr: 2 });
    h.command({ type: 'target', id: ids2, mode: 'first' });
    const shot2 = firstShot(h);
    assert.deepEqual([shot2.event.tx, shot2.event.ty], [f2.x, f2.y]);
    assert.ok(far.id > near.id);
  }
  // 'strongest': equal hp, the lower id wins.
  {
    const g = gameOf();
    const ids = build(g, 'arrow', 3, 2);
    const a = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 100 });
    const s = ground(g, 'grunt', 2, 2, { nc: 1, nr: 2, hp: 100 });
    g.command({ type: 'target', id: ids, mode: 'strongest' });
    const shot = firstShot(g);
    assert.deepEqual([shot.event.tx, shot.event.ty], [a.x, a.y]);
    assert.ok(s.id > a.id);
  }
});

test('targeting: ground and air towers only shoot their own kind', () => {
  // A cannon is ground only: a flyer next to it is never shot.
  const g = gameOf();
  build(g, 'cannon', 3, 2);
  const flyer = fly(g, 'flyer', 4.5, 2.5);
  assert.equal(allEvents(g, 100).some((ev) => ev.type === 'shot'), false);
  assert.equal(flyer.hp, 200);
  // A venom tower shoots both.
  const h = gameOf();
  build(h, 'venom', 3, 2);
  const f2 = fly(h, 'flyer', 4.5, 2.5);
  const gr = ground(h, 'grunt', 4, 2, { nc: 5, nr: 2 });
  const shot = firstShot(h);
  assert.equal(shot.event.kind, 'venom');
  assert.ok([f2.x, gr.x].includes(shot.event.tx));
  // A cannon does shoot a ground enemy.
  const k = gameOf();
  build(k, 'cannon', 3, 2);
  ground(k, 'grunt', 4, 2, { nc: 5, nr: 2 });
  const shot2 = firstShot(k);
  assert.equal(shot2.event.kind, 'cannon');
});

test('targeting: the range edge is inclusive, just outside is not', () => {
  // Arrow range is 2.5. A flyer keeps whatever x, y it is given.
  const inside = gameOf();
  build(inside, 'arrow', 3, 2);
  const at = fly(inside, 'flyer', 6.0, 2.5); // exactly 2.5 away
  const shot = firstShot(inside);
  assert.ok(shot !== null, 'an enemy exactly at the range must be shot');
  assert.deepEqual([shot.event.tx, shot.event.ty], [at.x, at.y]);

  const outside = gameOf();
  build(outside, 'arrow', 3, 2);
  const far = fly(outside, 'flyer', 6.0 + 1e-6, 2.5);
  assert.equal(firstShot(outside, 120), null, 'just outside the range is not shot');
  assert.equal(far.hp, 200);
});

// --- firing --------------------------------------------------------------------

test('fire rate: exactly cooldown ticks between two shots', () => {
  const g = gameOf();
  build(g, 'arrow', 3, 2);
  ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 1000 });
  const ticks = [];
  for (let i = 0; i < 100; i++) {
    for (const ev of g.step()) {
      if (ev.type === 'shot') ticks.push(g.state.tick);
    }
  }
  const cd = TOWERS.arrow.levels[0].cooldown;
  assert.deepEqual(ticks, [1, 1 + cd, 1 + 2 * cd, 1 + 3 * cd]);
});

test('fire rate: a new tower fires at once, the cooldown runs down with no target', () => {
  const g = gameOf();
  build(g, 'arrow', 3, 2);
  allEvents(g, 10); // ticks 1 to 10 with nothing to shoot
  const first = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 1000 });
  // A tower that never had a target still fires on the very next tick.
  assert.equal(firstShot(g).tick, 11);
  // Take the target away and put a new one back later: the gap stays exactly
  // one cooldown, it does not wait for a target to show up.
  removeEnemy(g, first.id);
  const ticks = [11];
  for (let i = 0; i < 40; i++) {
    if (i === 9) ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 1000 }); // tick 21
    for (const ev of g.step()) {
      if (ev.type === 'shot') ticks.push(g.state.tick);
    }
  }
  const cd = TOWERS.arrow.levels[0].cooldown;
  assert.deepEqual(ticks, [11, 11 + cd]);
});

test('homing: a projectile follows its target wherever it goes and still hits', () => {
  const g2 = gameOf();
  build(g2, 'arrow', 3, 2);
  const t = ground(g2, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 300 });
  g2.step(); // tick 1: the arrow is fired and starts moving
  assert.equal(g2.state.projectiles.length, 1);
  const p = g2.state.projectiles[0];
  assert.equal(p.targetId, t.id);
  const startX = p.x;
  g2.step();
  assert.ok(p.x > startX, 'the shot moves toward the target');
  // Move the target far down: the shot must turn and follow it.
  t.c = 4; t.r = 4; t.nc = 4; t.nr = 5; t.p = 0;
  const yBefore = p.y;
  g2.step();
  assert.ok(p.y > yBefore, 'the shot turns toward the moved target');
  // And it catches up.
  let hit = false;
  for (let i = 0; i < 60; i++) {
    g2.step();
    if (t.hp < 300) {
      hit = true;
      break;
    }
  }
  assert.ok(hit, 'the shot must still hit the moved target');
  assert.notEqual(g2.state.projectiles.includes(p), true, 'the shot is done with');
});

test('a shot that moves further than the distance left hits in that tick', () => {
  const g = gameOf();
  build(g, 'arrow', 3, 2);
  const e = fly(g, 'flyer', 3.6, 2.5, { hp: 100 }); // 0.1 away, step is 8/60
  const events = g.step();
  assert.deepEqual(g.state.projectiles, [], 'it lands in the same tick');
  const hits = events.filter((ev) => ev.type === 'hit');
  assert.equal(hits.length, 1);
  assert.deepEqual([hits[0].x, hits[0].y], [3.6, 2.5]);
  assert.equal(e.hp, 100 - TOWERS.arrow.levels[0].damage);
});

// --- hits ------------------------------------------------------------------------

test('splash numbers, with armor', () => {
  // Cannon at (3,2): damage 18, splash 1.0, range 2.2, ground only.
  // Target T at cell (5,2) -> (5.5,2.5), the only enemy in range.
  //   A tank  at (5,3) -> (5.5,3.5)  d 1.0 from the blast: 18 * 0.5 = 9, armor 11 -> floor of 1
  //   B grunt at (6,2) -> (6.5,2.5)  d 1.0: 9, no armor
  //   C grunt at (5,4) -> (5.5,4.5)  d 2.0: outside the radius
  const g = gameOf({ money: 200 });
  build(g, 'cannon', 3, 2);
  const t = ground(g, 'grunt', 5, 2, { nc: 6, nr: 2, hp: 200 });
  const a = ground(g, 'tank', 5, 3, { nc: 6, nr: 3, hp: 200 });
  const b = ground(g, 'grunt', 6, 2, { nc: 7, nr: 2, hp: 200 });
  const c = ground(g, 'grunt', 5, 4, { nc: 6, nr: 4, hp: 200 });
  // Run until the shot lands.
  let hits = [];
  for (let i = 0; i < 60 && hits.length === 0; i++) {
    hits = g.step().filter((ev) => ev.type === 'hit');
  }
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0], { type: 'hit', kind: 'cannon', x: 5.5, y: 2.5, radius: 1.0 });
  near(t.hp, 200 - 18, 'the target takes the full damage');
  near(a.hp, 200 - 1, 'splash at half distance minus armor, floored at 1');
  near(b.hp, 200 - 9, 'splash at half distance, no armor');
  assert.equal(c.hp, 200, 'outside the radius is untouched');
  assert.deepEqual(g.state.projectiles, []);
});

test('splash slow and poison go on every enemy in the radius', () => {
  // No tower in the data has both splash and a status, so the shot is put
  // straight into state.projectiles: the projectile is plain data, and this
  // is the only way to reach that sentence of the spec.
  const g = gameOf();
  const id = build(g, 'cannon', 3, 2);
  const t = ground(g, 'grunt', 5, 2, { nc: 6, nr: 2, hp: 200 });
  const a = ground(g, 'tank', 5, 3, { nc: 6, nr: 3, hp: 200 });
  const far = ground(g, 'grunt', 5, 4, { nc: 6, nr: 4, hp: 200 });
  g.state.projectiles.push({
    id: g.state.nextId++, tower: id, type: 'cannon',
    x: 5.5, y: 2.5, targetId: t.id, tx: 5.5, ty: 2.5,
    speed: 5, damage: 18, pierce: false, splash: 1.0,
    slow: { factor: 0.5, ticks: 100 }, poison: { dps: 6, ticks: 100 }, chain: null,
  });
  g.step(); // the shot is already on the blast point: it lands now
  // The hit lands in step 7, after this tick's tickEffects, so the full
  // duration is still there.
  for (const e of [t, a]) {
    assert.deepEqual(e.slows, [{ factor: 0.5, ticks: 100 }], 'slowed');
    assert.deepEqual(e.poisons, [{ dps: 6, ticks: 100 }], 'poisoned');
  }
  assert.deepEqual(far.slows, []);
  assert.deepEqual(far.poisons, []);
});

test('one hit: damage first, then slow and poison', () => {
  const g = gameOf();
  build(g, 'frost', 3, 2);
  const e = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 200 });
  // Frost hits after the shot flies; find the tick it lands.
  let landed = false;
  for (let i = 0; i < 60 && !landed; i++) {
    const events = g.step();
    if (events.some((ev) => ev.type === 'hit')) landed = true;
  }
  assert.ok(landed);
  near(e.hp, 200 - TOWERS.frost.levels[0].damage);
  assert.deepEqual(e.slows, [{ factor: 0.6, ticks: 120 }]);
  // Poison on a venom tower, same order.
  const h = gameOf();
  build(h, 'venom', 3, 2);
  const e2 = ground(h, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 200 });
  for (let i = 0; i < 60; i++) {
    if (h.step().some((ev) => ev.type === 'hit')) break;
  }
  near(e2.hp, 200 - TOWERS.venom.levels[0].damage);
  assert.deepEqual(e2.poisons, [{ dps: 10, ticks: 150 }]);
});

// --- a target that is gone -------------------------------------------------------

test('a vanished target: a single shot flies on and vanishes, a splash one explodes', () => {
  // Single: the arrow shot has nowhere to go, so nothing happens at all.
  const g = gameOf();
  build(g, 'arrow', 3, 2);
  const t = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 200 });
  firstShot(g);
  const p = g.state.projectiles[0];
  assert.ok(p !== undefined);
  removeEnemy(g, t.id); // gone from the list, mid-flight
  const events = allEvents(g, 40);
  assert.deepEqual(g.state.projectiles, [], 'it does not stay in the air forever');
  assert.equal(events.some((ev) => ev.type === 'hit'), false, 'no impact, no hit event');
  assert.equal(events.some((ev) => ev.type === 'kill'), false);
  assert.equal(g.state.stats.kills, 0);
  // Splash: it still explodes where the target was.
  const h = gameOf({ money: 200 });
  build(h, 'cannon', 3, 2);
  const target = ground(h, 'grunt', 5, 2, { nc: 6, nr: 2, hp: 200 });
  const bystander = ground(h, 'grunt', 6, 2, { nc: 7, nr: 2, hp: 200 });
  firstShot(h);
  removeEnemy(h, target.id);
  let hits = [];
  for (let i = 0; i < 60 && hits.length === 0; i++) {
    hits = h.step().filter((ev) => ev.type === 'hit');
  }
  assert.equal(hits.length, 1, 'the splash shot still explodes');
  assert.deepEqual([hits[0].x, hits[0].y], [5.5, 2.5]);
  near(bystander.hp, 200 - 9, 'the bystander takes the splash at full distance');
});

test('a target that dies mid-flight is gone too, and is paid once', () => {
  const g = gameOf();
  build(g, 'arrow', 3, 2);
  build(g, 'arrow', 2, 3);
  const e = ground(g, 'grunt', 4, 3, { nc: 4, nr: 4, hp: 8 });
  // Both towers see it alive and fire on tick 1. The nearer one lands first
  // and kills it (8 damage on 8 hp); the other finds nothing and vanishes.
  let kills = 0;
  let hits = 0;
  for (let i = 0; i < 40; i++) {
    for (const ev of g.step()) {
      if (ev.type === 'kill') kills++;
      if (ev.type === 'hit') hits++;
    }
  }
  assert.equal(kills, 1, 'the enemy is removed and paid exactly once');
  assert.equal(hits, 1, 'the second shot must not touch the dead enemy');
  assert.equal(g.state.stats.kills, 1);
  assert.equal(g.state.money, START.money - 40 + ENEMIES.grunt.bounty);
});

// --- chain -------------------------------------------------------------------------

test('chain: order, damage falloff, radius and no repeats', () => {
  // Tesla at (3,2): damage 14, range 2.4, chain { jumps: 2, radius: 1.8,
  // falloff: 0.75 }. Mode 'last' picks A (way 6) as the first target.
  //   A cell (4,2) -> (4.5,2.5)   hit 1: 14
  //   B cell (4,3) -> (4.5,3.5)   d 1.0 from A, hit 2: 10.5
  //   C cell (5,3) -> (5.5,3.5)   d 1.0 from B, hit 3: 7.875
  //   D cell (5,4) -> (5.5,4.5)   never reached, jumps run out
  const g = gameOf();
  const id = build(g, 'tesla', 3, 2);
  g.command({ type: 'target', id, mode: 'last' });
  const a = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 200 });
  const b = ground(g, 'grunt', 4, 3, { nc: 5, nr: 3, hp: 200 });
  const c = ground(g, 'grunt', 5, 3, { nc: 6, nr: 3, hp: 200 });
  const d = ground(g, 'grunt', 5, 4, { nc: 6, nr: 4, hp: 200 });
  let chain = null;
  for (let i = 0; i < 20 && chain === null; i++) {
    for (const ev of g.step()) {
      if (ev.type === 'chain') chain = ev;
    }
  }
  assert.ok(chain !== null, 'the tesla must fire');
  assert.deepEqual(chain.points, [
    { x: 3.5, y: 2.5 }, { x: 4.5, y: 2.5 }, { x: 4.5, y: 3.5 }, { x: 5.5, y: 3.5 },
  ]);
  near(a.hp, 186, 'first hit');
  near(b.hp, 189.5, 'second hit, damage x falloff');
  near(c.hp, 192.125, 'third hit, damage x falloff squared');
  assert.equal(d.hp, 200, 'the jumps ran out before D');
  assert.equal(g.state.projectiles.length, 0, 'a tesla hits at once');
});

test('chain: the bolt stops when nothing is near, and skips the dead', () => {
  // Nothing within the chain radius of the first target: the bolt stops
  // after the first hit and lists only the tower and that enemy.
  const g2 = gameOf();
  build(g2, 'tesla', 3, 2);
  const alone = ground(g2, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 200 });
  const far = ground(g2, 'grunt', 7, 5, { nc: null, hp: 200 });
  let chain2 = null;
  for (let i = 0; i < 20 && chain2 === null; i++) {
    for (const ev of g2.step()) {
      if (ev.type === 'chain') chain2 = ev;
    }
  }
  assert.deepEqual(chain2.points, [{ x: 3.5, y: 2.5 }, { x: 4.5, y: 2.5 }]);
  near(alone.hp, 186);
  assert.equal(far.hp, 200);
  // A dead enemy is not jumped to.
  const h = gameOf();
  build(h, 'tesla', 3, 2);
  // 'last' picks the enemy on (4,2) (way 6 beats way 5), which dies to the
  // 14 damage; the bolt must then jump to the one still alive.
  h.command({ type: 'target', id: h.state.towers[0].id, mode: 'last' });
  const t = ground(h, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 5 });
  const other = ground(h, 'grunt', 4, 3, { nc: 5, nr: 3, hp: 200 });
  let chain3 = null;
  for (let i = 0; i < 20 && chain3 === null; i++) {
    for (const ev of h.step()) {
      if (ev.type === 'chain') chain3 = ev;
    }
  }
  assert.equal(chain3.points.length, 3, 'the bolt still jumps to the living one');
  assert.deepEqual([chain3.points[2].x, chain3.points[2].y], [4.5, 3.5]);
  assert.equal(t.hp, 0);
  near(other.hp, 189.5);
});

// --- the tower can change while a shot is in the air ------------------------------

test('upgrading or selling the tower does not change a shot in the air', () => {
  // Upgrade: the shot keeps the level 1 numbers.
  const g = gameOf({ money: 200 });
  const id = build(g, 'arrow', 3, 2);
  const e = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 200 });
  firstShot(g);
  assert.equal(g.state.projectiles.length, 1);
  assert.ok(g.command({ type: 'upgrade', id }).ok);
  assert.equal(g.state.towers[0].level, 2);
  // The upgrade must not reset the cooldown either. At tick 17 the first
  // shot has landed; the next shot must still come one cooldown later.
  const ticks = [];
  for (let i = 0; i < 40; i++) {
    if (i === 15) {
      near(e.hp, 200 - TOWERS.arrow.levels[0].damage,
        'the shot in the air still does level 1 damage');
    }
    for (const ev of g.step()) {
      if (ev.type === 'shot') ticks.push(g.state.tick);
    }
  }
  assert.deepEqual(ticks, [31], 'the next shot still comes one cooldown later');
  // Sell: the shot in the air still lands.
  const h = gameOf({ money: 200 });
  const id2 = build(h, 'arrow', 3, 2);
  const e2 = ground(h, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 200 });
  firstShot(h);
  assert.ok(h.command({ type: 'sell', id: id2 }).ok);
  assert.deepEqual(h.state.towers, []);
  for (let i = 0; i < 40 && h.state.projectiles.length > 0; i++) h.step();
  near(e2.hp, 200 - TOWERS.arrow.levels[0].damage, 'the sold tower\'s shot still hits');
});

// --- two towers, one dying enemy ---------------------------------------------------

test('two towers: the second one never aims at an enemy the first already killed', () => {
  const g = gameOf({ money: 200 });
  build(g, 'sniper', 3, 2); // instant, pierce, damage 40
  build(g, 'arrow', 3, 3);
  const e = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 30 });
  const events = g.step(); // tick 1: both towers are ready
  const shots = events.filter((ev) => ev.type === 'shot');
  assert.equal(shots.length, 1, 'only the sniper fires');
  assert.equal(shots[0].kind, 'sniper');
  assert.equal(e.hp, 0);
  assert.deepEqual(g.state.projectiles, []);
  // It is removed and paid once, in step 8 of the same tick.
  const kills = events.filter((ev) => ev.type === 'kill');
  assert.equal(kills.length, 1);
  assert.equal(kills[0].bounty, ENEMIES.grunt.bounty);
  assert.equal(g.state.stats.kills, 1);
  assert.deepEqual(g.state.enemies, []);
});

test('two towers: both fire when the enemy survives the first hit', () => {
  const g = gameOf({ money: 200 });
  build(g, 'sniper', 3, 2);
  build(g, 'arrow', 3, 3);
  const e = ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 300 });
  g.step();
  const shots = g.state.projectiles;
  assert.equal(shots.length, 1, 'only the arrow shot is in the air');
  let landed = false;
  for (let i = 0; i < 40 && !landed; i++) {
    landed = g.step().some((ev) => ev.type === 'hit' && ev.kind === 'arrow');
  }
  assert.ok(landed);
  near(e.hp, 300 - TOWERS.sniper.levels[0].damage - TOWERS.arrow.levels[0].damage);
});

// --- state stays plain data, and the game stays deterministic ----------------------

test('projectiles are plain JSON-safe data', () => {
  const g = gameOf({ money: 200 });
  build(g, 'cannon', 3, 2);
  build(g, 'frost', 2, 3);
  build(g, 'venom', 4, 3);
  ground(g, 'grunt', 5, 2, { nc: 6, nr: 2, hp: 400 });
  ground(g, 'grunt', 4, 4, { nc: 5, nr: 4, hp: 400 });
  ground(g, 'grunt', 4, 2, { nc: 5, nr: 2, hp: 400 });
  g.step();
  assert.ok(g.state.projectiles.length > 0);
  assert.deepEqual(JSON.parse(JSON.stringify(g.state)), g.state);
});

test('same seed and same commands give the same hash, with combat running', () => {
  const play = (seed) => {
    const g = new Game({ map: testMap(), seed, money: 300 });
    const a = build(g, 'arrow', 3, 2);
    const b = build(g, 'tesla', 2, 3);
    const c = build(g, 'cannon', 4, 2);
    g.command({ type: 'startWave' });
    for (let i = 0; i < 300; i++) g.step();
    g.command({ type: 'target', id: a, mode: 'strongest' });
    g.command({ type: 'upgrade', id: b });
    for (let i = 0; i < 300; i++) g.step();
    g.command({ type: 'target', id: c, mode: 'last' });
    g.command({ type: 'sell', id: a });
    for (let i = 0; i < 300; i++) g.step();
    return g;
  };
  const x = play(11);
  const y = play(11);
  assert.equal(x.hash(), y.hash());
  assert.equal(x.state.rng, y.state.rng);
  assert.notEqual(play(12).hash(), x.hash());
  // The state really went through combat, not around it.
  assert.ok(x.state.stats.kills > 0, 'something must have been shot');
  // One small change shows up in the hash.
  const z = play(11);
  z.state.money += 1;
  assert.notEqual(z.hash(), x.hash());
});