import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { addSlow } from '../src/effects.js';
import { ENEMIES, START, TOWERS, WAVES, enemyHp, waveBonus } from '../src/data.js';
import { rerouteWalkers } from '../src/enemies.js';
import { MAPS } from '../src/maps.js';

// --- helpers ---------------------------------------------------------------

// 8x8, two spawns (0,0) and (0,7), goal (7,7). Open ground everywhere else.
function twoSpawnMap() {
  return {
    name: 'Two',
    tiles: [
      'S.......',
      '........',
      '........',
      '........',
      '........',
      '........',
      '........',
      'S......G',
    ],
  };
}

// 8x6, one spawn (0,0), goal (7,0): a straight 7-cell way, no corners.
function straightMap() {
  return {
    name: 'Straight',
    tiles: [
      'S......G',
      '........',
      '........',
      '........',
      '........',
      '........',
    ],
  };
}

// 8x6, spawn (0,0) with a rock beside it, goal (7,5): the way has corners.
function rockMap() {
  return {
    name: 'Rock',
    tiles: [
      'S#......',
      '........',
      '........',
      '........',
      '........',
      '.......G',
    ],
  };
}

// 8x6, column 0 is the only way from spawn (0,0) to the goal (0,5).
function corridorMap() {
  return {
    name: 'Corridor',
    tiles: [
      'S#######',
      '.#######',
      '.#######',
      '.#######',
      '.#######',
      'G######.',
    ],
  };
}

const ONE_WAVE = (type = 'grunt', count = 3, gap = 30, delay = 0) =>
  [[{ type, count, gap, delay }]];

function gameOf(map, opts = {}) {
  return new Game({ map, ...opts });
}

// Run ticks, collecting all events.
function run(game, ticks) {
  const events = [];
  for (let i = 0; i < ticks; i++) events.push(...game.step());
  return events;
}

// Tick of the first leak event, or null.
function runUntilLeak(game, maxTicks = 3000) {
  for (let i = 0; i < maxTicks; i++) {
    const tickBefore = game.state.tick;
    const events = game.step();
    for (const ev of events) {
      if (ev.type === 'leak') return tickBefore + 1;
    }
  }
  return null;
}

// --- constructor -----------------------------------------------------------

test('constructor: state shape, defaults, JSON-safe, caller objects copied', () => {
  const map = twoSpawnMap();
  const waves = [[{ type: 'grunt', count: 2, gap: 10, delay: 0 }]];
  const g = new Game({ map, seed: 7, waves });
  const st = g.state;
  assert.equal(st.seed, 7);
  assert.equal(st.tick, 0);
  assert.equal(typeof st.rng, 'number');
  assert.equal(st.phase, 'build');
  assert.equal(st.wave, 0);
  assert.equal(st.money, START.money);
  assert.equal(st.lives, START.lives);
  assert.equal(st.nextId, 1);
  assert.deepEqual(st.towers, []);
  assert.deepEqual(st.enemies, []);
  assert.deepEqual(st.projectiles, []);
  assert.deepEqual(st.spawnQueue, []);
  assert.deepEqual(st.stats, { kills: 0, leaks: 0, earned: 0, spent: 0 });
  assert.deepEqual(g.log, []);
  assert.deepEqual(JSON.parse(JSON.stringify(st)), st);
  // The caller's map and waves are never kept or changed.
  waves[0][0].count = 99;
  map.tiles[0] = 'XXXXXXXX';
  assert.equal(st.waves[0][0].count, 2);
  assert.equal(g.map.tiles[0], 'S.......');
  assert.equal(g.grid.tile(0, 0), 'S');
});

test('constructor throws on invalid input', () => {
  const map = twoSpawnMap();
  assert.throws(() => new Game({ map: null }));
  assert.throws(() => new Game({ map: { name: 'x', tiles: ['bad'] } }));
  assert.throws(() => new Game({ map, seed: 1.5 }));
  assert.throws(() => new Game({ map, money: -1 }));
  assert.throws(() => new Game({ map, lives: 'many' }));
  assert.throws(() => new Game({ map, waves: 'nope' }));
  assert.throws(() => new Game({ map, waves: [[{ type: '__proto__', count: 1, gap: 0, delay: 0 }]] }));
  assert.throws(() => new Game({ map, waves: [[{ type: 'grunt', count: 0, gap: 0, delay: 0 }]] }));
  assert.throws(() => new Game({ map, waves: [[{ type: 'grunt', count: 1, gap: -1, delay: 0 }]] }));
  // Valid input must not throw.
  const def = gameOf(map);
  assert.deepEqual(def.state.waves, WAVES);
  assert.notEqual(def.state.waves, WAVES); // a copy, not the caller's array
});

test('build and startWave work on the default game', () => {
  const g = gameOf(twoSpawnMap());
  assert.ok(g.command({ type: 'build', tower: 'arrow', c: 3, r: 3 }).ok);
  assert.equal(g.state.money, START.money - 20);
  assert.ok(g.command({ type: 'startWave' }).ok);
  assert.equal(g.state.phase, 'wave');
});

test('step in build phase only advances the tick', () => {
  const g = gameOf(twoSpawnMap());
  assert.deepEqual(g.step(), []);
  assert.equal(g.state.tick, 1);
  assert.equal(g.state.phase, 'build');
  assert.deepEqual(g.state.enemies, []);
});

// --- commands --------------------------------------------------------------

test('build: money, canPlace, mode first, id, log copy, rng untouched', () => {
  const g = gameOf(twoSpawnMap());
  const rng0 = g.state.rng;
  const res = g.command({ type: 'build', tower: 'arrow', c: 3, r: 3 });
  assert.equal(res.ok, true);
  assert.equal(typeof res.id, 'number');
  const t = g.state.towers[0];
  assert.deepEqual(
    {
      id: t.id, type: t.type, c: t.c, r: t.r, level: t.level,
      mode: t.mode, cooldown: t.cooldown, spent: t.spent,
    },
    { id: res.id, type: 'arrow', c: 3, r: 3, level: 1, mode: 'first', cooldown: 0, spent: 20 },
  );
  assert.equal(g.state.money, START.money - 20);
  assert.equal(g.state.stats.spent, 20);
  assert.equal(g.state.nextId, 2);
  assert.equal(g.state.rng, rng0); // commands never consume rng
  assert.equal(g.log.length, 1);
  assert.deepEqual(g.log[0], {
    tick: 0, cmd: { type: 'build', tower: 'arrow', c: 3, r: 3 },
  });
  assert.notEqual(g.hash(), gameOf(twoSpawnMap()).hash());
});

test('build refusals: unknown type, bad cells, roads, not enough money', () => {
  const g = gameOf(twoSpawnMap());
  const bad = [
    { type: 'build', tower: 'arrow', c: '3', r: 3 },
    { type: 'build', tower: 'arrow', c: 1.5, r: 3 },
    { type: 'build', tower: 'arrow', c: 3.5, r: 3 },
    { type: 'build', tower: '__proto__', c: 3, r: 3 },
    { type: 'build', tower: 'constructor', c: 3, r: 3 },
    { type: 'build', tower: 'toString', c: 3, r: 3 },
    { type: 'build', tower: 'arrow' },
    { type: 'build', tower: 'arrow', c: 3, r: 3, junk: 1 },
    { type: 'build', tower: 'arrow', c: 0, r: 0 }, // spawn
    { type: 'build', tower: 'arrow', c: 0, r: 7 }, // spawn
    { type: 'build', tower: 'arrow', c: 7, r: 7 }, // goal
    { type: 'build', tower: 'arrow', c: -1, r: 3 },
    { type: 'build', tower: 'arrow', c: 8, r: 3 },
  ];
  for (const cmd of bad) {
    const res = g.command(cmd);
    assert.equal(res.ok, false, JSON.stringify(cmd));
    assert.equal(typeof res.error, 'string');
  }
  // Roads cannot be built on.
  const road = {
    name: 'Road',
    tiles: ['S___....', '........', '........', '........', '........', '......G.'],
  };
  const g2 = gameOf(road);
  assert.equal(g2.command({ type: 'build', tower: 'arrow', c: 1, r: 0 }).ok, false); // road
  assert.equal(g2.command({ type: 'build', tower: 'arrow', c: 6, r: 5 }).ok, false); // goal
  // Not enough money.
  const g3 = gameOf(twoSpawnMap(), { money: 20 });
  assert.ok(g3.command({ type: 'build', tower: 'arrow', c: 3, r: 3 }).ok);
  const poor = g3.command({ type: 'build', tower: 'arrow', c: 4, r: 4 });
  assert.equal(poor.ok, false);
  assert.match(poor.error, /money/);
  // The refusals changed nothing on g.
  assert.equal(g.state.towers.length, 0);
  assert.equal(g.state.money, START.money);
  assert.equal(g.log.length, 0);
  assert.equal(g.state.nextId, 1);
});

test('upgrade, sell, target: costs, refund floor(spent * 0.7), modes', () => {
  const g = gameOf(twoSpawnMap(), { money: 200 });
  const id = g.command({ type: 'build', tower: 'arrow', c: 3, r: 3 }).id;
  assert.ok(g.command({ type: 'upgrade', id }).ok);
  assert.equal(g.state.towers[0].level, 2);
  assert.equal(g.state.money, 200 - 20 - TOWERS.arrow.levels[1].cost);
  assert.equal(g.state.towers[0].spent, 20 + TOWERS.arrow.levels[1].cost);
  assert.ok(g.command({ type: 'upgrade', id }).ok);
  assert.equal(g.state.towers[0].level, 3);
  assert.equal(g.state.money, 200 - 20 - TOWERS.arrow.levels[1].cost - TOWERS.arrow.levels[2].cost);
  assert.equal(g.command({ type: 'upgrade', id }).ok, false); // max level
  assert.ok(g.command({ type: 'target', id, mode: 'strongest' }).ok);
  assert.equal(g.state.towers[0].mode, 'strongest');
  assert.equal(g.command({ type: 'target', id, mode: '__proto__' }).ok, false);
  const before = g.state.money;
  assert.ok(g.command({ type: 'sell', id }).ok);
  const spent = 20 + TOWERS.arrow.levels[1].cost + TOWERS.arrow.levels[2].cost;
  assert.equal(g.state.money, before + Math.floor(spent * 0.7));
  assert.equal(g.state.stats.earned, Math.floor(spent * 0.7));
  assert.deepEqual(g.state.towers, []);
  assert.ok(g.grid.isBuildable(3, 3)); // the cell is free again
  assert.equal(g.command({ type: 'sell', id }).ok, false); // gone already
});

test('startWave: only in build phase, schedule exact ticks', () => {
  const waves = [
    [{ type: 'grunt', count: 3, gap: 30, delay: 10 }],
    [{ type: 'grunt', count: 1, gap: 0, delay: 0 }],
  ];
  const g = gameOf(twoSpawnMap(), { waves });
  assert.ok(g.command({ type: 'startWave' }).ok);
  assert.equal(g.state.phase, 'wave');
  assert.equal(g.state.wave, 1);
  assert.deepEqual(g.state.spawnQueue, [
    { tick: 10, type: 'grunt' },
    { tick: 40, type: 'grunt' },
    { tick: 70, type: 'grunt' },
  ]);
  assert.equal(g.command({ type: 'startWave' }).ok, false);
  run(g, 1);
  assert.equal(g.command({ type: 'startWave' }).ok, false); // still in wave
  // Let the wave run out: all three leak, then the wave clears.
  assert.ok(runUntilLeak(g) !== null);
  for (let i = 0; i < 3000 && g.state.phase === 'wave'; i++) g.step();
  assert.equal(g.state.phase, 'build');
  // The next wave can start.
  assert.ok(g.command({ type: 'startWave' }).ok);
  assert.equal(g.state.wave, 2);
});

test('command never throws, refuses junk, changes nothing on refusal', () => {
  const g = gameOf(twoSpawnMap());
  const snapshot = () =>
    JSON.stringify(g.state) + '|' + JSON.stringify(g.log) + '|' +
    [...g.grid.tower].join('') + '|' + g.grid.dists.join(',');
  const before = snapshot(g);
  const hostile = { get type() { throw new Error('boom'); } };
  const inputs = [
    null, undefined, 0, -1, NaN, '', 'build', [], {}, true, Symbol('x'), 10n,
    { type: 42 }, { type: null }, { type: [] }, { type: '__proto__' },
    { type: 'constructor' }, { type: 'toString' }, { type: 'hasOwnProperty' },
    { type: 'build' }, { type: 'build', tower: null, c: 0, r: 0 },
    { type: 'build', tower: 'arrow', c: '2', r: 2 },
    { type: 'upgrade' }, { type: 'upgrade', id: '1' }, { type: 'sell', id: 1.5 },
    { type: 'target', id: 1, mode: 'nope' }, { type: 'target', id: 'x', mode: 'first' },
    { type: 'startWavee' }, { type: 'startWave', extra: 1 },
    hostile,
    { type: 'build', tower: 'arrow', c: 3, r: 3, get junk() { throw new Error('boom'); } },
  ];
  for (const input of inputs) {
    let res;
    assert.doesNotThrow(() => { res = g.command(input); });
    assert.equal(res.ok, false, `should refuse: ${String(input)}`);
    assert.equal(typeof res.error, 'string');
    assert.equal(snapshot(g), before, `refusal changed state: ${String(input)}`);
  }
  // A valid command still works after all that junk.
  assert.ok(g.command({ type: 'build', tower: 'arrow', c: 3, r: 3 }).ok);
  assert.ok(g.command({ type: 'startWave' }).ok);
  assert.equal(g.state.phase, 'wave');
});

test('log holds a copy: later caller mutations do not leak in', () => {
  const g = gameOf(twoSpawnMap());
  const cmd = { type: 'build', tower: 'arrow', c: 3, r: 3 };
  assert.ok(g.command(cmd).ok);
  cmd.c = 9;
  cmd.type = 'sell';
  assert.deepEqual(g.log[0].cmd, { type: 'build', tower: 'arrow', c: 3, r: 3 });
});

test('commands are refused in won and lost phases, step changes nothing', () => {
  const g = gameOf(twoSpawnMap(), { waves: ONE_WAVE('grunt', 1, 0, 0), lives: 1 });
  g.command({ type: 'startWave' });
  assert.ok(runUntilLeak(g) !== null);
  assert.equal(g.state.phase, 'lost');
  const before = g.hash();
  for (const cmd of [
    { type: 'build', tower: 'arrow', c: 3, r: 3 },
    { type: 'upgrade', id: 1 },
    { type: 'sell', id: 1 },
    { type: 'target', id: 1, mode: 'last' },
    { type: 'startWave' },
  ]) {
    assert.equal(g.command(cmd).ok, false);
  }
  assert.deepEqual(g.step(), []);
  assert.equal(g.hash(), before);
});

// --- spawning --------------------------------------------------------------

test('spawn timing: exact ticks, groups interleave by time', () => {
  const waves = [[
    { type: 'grunt', count: 2, gap: 30, delay: 5 },
    { type: 'runner', count: 2, gap: 40, delay: 20 },
  ]];
  const g = gameOf(twoSpawnMap(), { waves });
  g.command({ type: 'startWave' });
  const seen = [];
  for (let i = 0; i < 120; i++) {
    const tick = g.state.tick;
    const events = g.step();
    for (const ev of events) {
      if (ev.type === 'spawn') seen.push([tick + 1, ev.enemy]);
    }
  }
  assert.deepEqual(seen, [
    [5, 'grunt'], [20, 'runner'], [35, 'grunt'], [60, 'runner'],
  ]);
});

test('spawn: hp from enemyHp, speed jitter in range, spawn picked by rng', () => {
  const g = gameOf(twoSpawnMap(), { waves: ONE_WAVE('grunt', 2, 0, 0) });
  g.command({ type: 'startWave' });
  g.step(); // two grunts spawn at tick 1
  assert.equal(g.state.enemies.length, 2);
  for (const e of g.state.enemies) {
    assert.equal(e.hp, enemyHp('grunt', 0));
    assert.equal(e.maxHp, e.hp);
    assert.ok(e.speed >= ENEMIES.grunt.speed * 0.95 - 1e-12);
    assert.ok(e.speed <= ENEMIES.grunt.speed * 1.05 + 1e-12);
  }
  // Across seeds both spawns get used, and the same seed repeats exactly.
  const used = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const h = gameOf(twoSpawnMap(), { seed, waves: ONE_WAVE('grunt', 1, 0, 0) });
    h.command({ type: 'startWave' });
    h.step();
    const e = h.state.enemies[0];
    used.add(`${e.c},${e.r}`);
    assert.ok(e.speed >= ENEMIES.grunt.speed * 0.95 - 1e-12);
    assert.ok(e.speed <= ENEMIES.grunt.speed * 1.05 + 1e-12);
    // Exact repeatability for the same seed.
    const h2 = gameOf(twoSpawnMap(), { seed, waves: ONE_WAVE('grunt', 1, 0, 0) });
    h2.command({ type: 'startWave' });
    h2.step();
    assert.deepEqual(h2.state.enemies[0], e);
  }
  assert.ok(used.size >= 2, 'both spawns used across seeds');
});

test('spawn on a later wave uses that wave hp', () => {
  const waves = [
    [{ type: 'grunt', count: 1, gap: 0, delay: 0 }],
    [{ type: 'grunt', count: 1, gap: 0, delay: 0 }],
  ];
  const g = gameOf(twoSpawnMap(), { waves });
  g.command({ type: 'startWave' });
  g.step();
  assert.equal(g.state.enemies[0].hp, enemyHp('grunt', 0));
  // Clear the wave (the grunt leaks), then start wave 2.
  assert.ok(runUntilLeak(g) !== null);
  for (let i = 0; i < 3000 && g.state.phase === 'wave'; i++) g.step();
  assert.equal(g.state.phase, 'build');
  g.command({ type: 'startWave' });
  g.step();
  assert.equal(g.state.enemies[0].hp, enemyHp('grunt', 1));
});

test('state.rng stays up to date after commands and steps', () => {
  const g = gameOf(twoSpawnMap(), { waves: ONE_WAVE('grunt', 2, 0, 0) });
  const rng0 = g.state.rng;
  g.command({ type: 'startWave' });
  assert.equal(g.state.rng, rng0); // startWave does not use rng
  g.step(); // spawns two enemies: rng used for pick and speed each
  assert.notEqual(g.state.rng, rng0);
  assert.equal(g.state.rng, g.rng.getState());
});

// --- movement: exact speed -------------------------------------------------

test('exact travel time: straight way, no slow', () => {
  const g = gameOf(straightMap(), { waves: ONE_WAVE('grunt', 1, 0, 0) });
  g.command({ type: 'startWave' });
  g.step(); // spawn at tick 1, moves that same tick
  const v = g.state.enemies[0].speed;
  const leakTick = runUntilLeak(g);
  // 7 cells at v cells/s: 420 / v ticks from the spawn tick (1), +-1.
  assert.ok(leakTick !== null, 'enemy must leak');
  assert.ok(Math.abs(leakTick - (1 + 420 / v)) <= 1, `leak at ${leakTick}, want ~${1 + 420 / v}`);
});

test('exact travel time: around corners', () => {
  const g = gameOf(rockMap(), { waves: ONE_WAVE('grunt', 1, 0, 0) });
  g.command({ type: 'startWave' });
  g.step();
  const v = g.state.enemies[0].speed;
  const leakTick = runUntilLeak(g);
  // Rock map way: (0,0)->(0,5) is 5 steps, (1,5)->(7,5) is 7: 12 cells.
  assert.ok(leakTick !== null);
  assert.ok(Math.abs(leakTick - (1 + 720 / v)) <= 1, `leak at ${leakTick}, want ~${1 + 720 / v}`);
});

test('exact travel time: slowed, straight and around corners', () => {
  // Straight: the spawn tick moves at full speed, then a long slow halves it.
  const g = gameOf(straightMap(), { waves: ONE_WAVE('grunt', 1, 0, 0) });
  g.command({ type: 'startWave' });
  g.step();
  const e = g.state.enemies[0];
  const v = e.speed;
  addSlow(e, 0.5, 100000); // grunt slowResist 0: half speed from the next tick
  const leakTick = runUntilLeak(g);
  const expected = 1 + ((7 - v / 60) * 120) / v;
  assert.ok(Math.abs(leakTick - expected) <= 1, `leak at ${leakTick}, want ~${expected}`);
  // Around corners with a slow from the start of the walk.
  const h = gameOf(rockMap(), { waves: ONE_WAVE('grunt', 1, 0, 0) });
  h.command({ type: 'startWave' });
  h.step();
  const e2 = h.state.enemies[0];
  const v2 = e2.speed;
  addSlow(e2, 0.5, 100000);
  const leakTick2 = runUntilLeak(h);
  const expected2 = 1 + ((12 - v2 / 60) * 120) / v2;
  assert.ok(Math.abs(leakTick2 - expected2) <= 1, `leak at ${leakTick2}, want ~${expected2}`);
});

// --- re-routing -------------------------------------------------------------

test('rerouteWalkers: enemies at cell centres take the fresh path', () => {
  const g = gameOf(straightMap(), { waves: ONE_WAVE('grunt', 1, 0, 0) });
  g.command({ type: 'startWave' });
  g.step();
  const e = g.state.enemies[0];
  // Put the enemy back at a cell centre, as if it had just landed.
  e.c = 0; e.r = 0; e.p = 0; e.nc = null; e.nr = null;
  rerouteWalkers(g);
  assert.deepEqual([e.nc, e.nr], [1, 0]); // right along row 0
  // Build ahead of it: the fresh way from (0,0) still goes right.
  const id = g.command({ type: 'build', tower: 'arrow', c: 3, r: 0 }).id;
  assert.deepEqual([e.nc, e.nr], [1, 0]);
  // Move the enemy to the centre of (2,0): with the tower at (3,0) the way
  // goes down around it.
  e.c = 2; e.r = 0; e.p = 0;
  rerouteWalkers(g);
  assert.deepEqual([e.nc, e.nr], [2, 1]); // down around the tower
  // Sell: the fresh way from (2,0) goes right again.
  assert.ok(g.command({ type: 'sell', id }).ok);
  assert.deepEqual([e.nc, e.nr], [3, 0]);
});

test('re-routing: a tower built mid-wave changes the way, a sell shortens it', () => {
  const start = () => {
    const g = gameOf(straightMap(), { waves: ONE_WAVE('grunt', 1, 0, 0) });
    g.command({ type: 'startWave' });
    return g;
  };
  // A: no build, the straight 7-cell way.
  const a = start();
  const leakA = runUntilLeak(a);
  assert.ok(leakA !== null);
  // B: build at (3,0) once the enemy is on its way: the way must detour.
  // The arrow tower shoots on the way, so the grunt gets hp enough to
  // survive to the goal: this test is about the way, not about combat.
  const b = start();
  run(b, 50);
  const e = b.state.enemies[0];
  e.hp = 100000;
  e.maxHp = 100000;
  assert.equal(e.c, 0);
  assert.equal(e.r, 0);
  assert.ok(b.command({ type: 'build', tower: 'arrow', c: 3, r: 0 }).ok);
  let sawRow1 = false;
  let leakB = null;
  for (let i = 0; i < 3000 && leakB === null; i++) {
    const events = b.step();
    for (const ev of events) {
      if (ev.type === 'leak') leakB = b.state.tick;
    }
    const en = b.state.enemies[0];
    if (en && en.r === 1) sawRow1 = true;
  }
  assert.ok(sawRow1, 'the detour goes through row 1');
  assert.ok(leakB !== null);
  assert.ok(leakB > leakA + 30, `detour should take clearly longer: ${leakB} vs ${leakA}`);
  assert.equal(b.state.lives, START.lives - 1);
  assert.equal(a.state.lives, START.lives - 1);
  // C: build at tick 50, sell at tick 100 while the enemy is between cells:
  // it finishes that step, then the original way is open again.
  const c = start();
  run(c, 50);
  c.state.enemies[0].hp = 100000; // survives the tower, as in B
  c.state.enemies[0].maxHp = 100000;
  const idC = c.command({ type: 'build', tower: 'arrow', c: 3, r: 0 }).id;
  run(c, 50);
  const e2 = c.state.enemies[0];
  assert.ok(e2.p > 0, 'enemy is between cells when the tower is sold');
  assert.ok(c.command({ type: 'sell', id: idC }).ok);
  let leakC = null;
  for (let i = 0; i < 3000 && leakC === null; i++) {
    const events = c.step();
    for (const ev of events) {
      if (ev.type === 'leak') leakC = c.state.tick;
    }
  }
  assert.ok(leakC !== null);
  assert.ok(leakC < leakB - 30, `selling mid-wave should shorten the way: ${leakC} vs ${leakB}`);
});

test('build cannot trap walkers or land on them mid-wave', () => {
  const g = gameOf(corridorMap(), { waves: ONE_WAVE('grunt', 1, 0, 0) });
  g.command({ type: 'startWave' });
  g.step(); // spawn at (0,0), moving down
  run(g, 60); // now around (0,1)
  const e = g.state.enemies[0];
  assert.equal(e.c, 0);
  const refusals = [
    [e.c, e.r], // on the enemy
    [e.nc, e.nr], // on its next cell
    [0, 3], // ahead in the only column: would seal the walker in
    [0, 4], // same
  ];
  for (const [c, r] of refusals) {
    const res = g.command({ type: 'build', tower: 'arrow', c, r });
    assert.equal(res.ok, false, `(${c},${r}) must be refused`);
    assert.equal(typeof res.error, 'string');
  }
  assert.equal(g.state.towers.length, 0);
  // The enemy walks on and leaks normally.
  assert.ok(runUntilLeak(g) !== null);
  assert.equal(g.state.lives, START.lives - 1);
});

// --- flyers ------------------------------------------------------------------

test('flyers fly straight to the goal, ignore towers and rocks', () => {
  const g = gameOf(rockMap(), { waves: ONE_WAVE('flyer', 1, 0, 0) });
  g.command({ type: 'startWave' });
  g.step();
  const e = g.state.enemies[0];
  assert.equal(e.type, 'flyer');
  assert.equal(e.nc, null);
  assert.equal(e.nr, null);
  const v = e.speed;
  // The straight way from (0.5,0.5) to (7.5,5.5) crosses the tower cell (3,2).
  assert.ok(g.command({ type: 'build', tower: 'cannon', c: 3, r: 2 }).ok);
  let overTower = false;
  let leakTick = null;
  let leakPos = null;
  for (let i = 0; i < 3000 && leakTick === null; i++) {
    const events = g.step();
    for (const ev of events) {
      if (ev.type === 'leak') {
        leakTick = g.state.tick;
        leakPos = [ev.x, ev.y];
      }
    }
    const en = g.state.enemies[0];
    if (en && en.c === 3 && en.r === 2) overTower = true;
  }
  const straight = Math.hypot(7, 5); // cells from spawn centre to goal centre
  assert.ok(overTower, 'the flyer must pass over the tower cell');
  assert.ok(leakTick !== null);
  assert.ok(Math.abs(leakTick - (1 + (60 * straight) / v)) <= 1,
    `leak at ${leakTick}, want ~${1 + (60 * straight) / v}`);
  assert.deepEqual(leakPos, [7.5, 5.5]);
  assert.equal(g.state.lives, START.lives - 1);
});

// --- kills, leaks, win, lose --------------------------------------------------

test('poison kills pay the bounty, count as kills, and clear the wave', () => {
  const waves = [
    [{ type: 'grunt', count: 1, gap: 0, delay: 0 }],
    [{ type: 'grunt', count: 1, gap: 0, delay: 0 }],
  ];
  const g = gameOf(twoSpawnMap(), { waves });
  g.command({ type: 'startWave' });
  g.step(); // spawn
  const e = g.state.enemies[0];
  // 60 dps for 100 ticks: 1 hp per tick, the 30 hp grunt dies in 30 ticks.
  e.poisons.push({ dps: 60, ticks: 100 });
  let killEv = null;
  for (let i = 0; i < 100 && killEv === null; i++) {
    for (const ev of g.step()) {
      if (ev.type === 'kill') killEv = ev;
    }
  }
  assert.ok(killEv !== null, 'the grunt must die from poison');
  assert.equal(killEv.enemy, 'grunt');
  assert.equal(killEv.bounty, ENEMIES.grunt.bounty);
  assert.equal(g.state.stats.kills, 1);
  assert.deepEqual(g.state.enemies, []);
  // The wave cleared on the same tick: bonus paid, back to build phase.
  assert.equal(g.state.phase, 'build');
  assert.equal(g.state.money, START.money + ENEMIES.grunt.bounty + waveBonus(0));
  assert.equal(g.state.stats.earned, ENEMIES.grunt.bounty + waveBonus(0));
});

test('leak: lives drop by lifeCost, no bounty, boss costs 3', () => {
  const g = gameOf(straightMap(), { waves: ONE_WAVE('grunt', 2, 50, 0) });
  g.command({ type: 'startWave' });
  let leaks = 0;
  for (let i = 0; i < 3000 && leaks < 2; i++) {
    for (const ev of g.step()) {
      if (ev.type === 'leak') leaks++;
    }
  }
  assert.equal(leaks, 2);
  assert.equal(g.state.lives, START.lives - 2);
  assert.equal(g.state.stats.leaks, 2);
  assert.equal(g.state.stats.kills, 0);
  // No bounty for leaks; the wave cleared on the tick of the last leak.
  assert.equal(g.state.money, START.money + waveBonus(0));
  // A boss leak costs 3 lives.
  const h = gameOf(straightMap(), { waves: ONE_WAVE('boss', 1, 0, 0), lives: 5 });
  h.command({ type: 'startWave' });
  assert.ok(runUntilLeak(h, 4000) !== null);
  assert.equal(h.state.lives, 2);
  assert.equal(h.state.stats.leaks, 1);
});

test('win: clearing the last wave wins, then nothing changes', () => {
  const g = gameOf(straightMap(), { waves: ONE_WAVE('grunt', 1, 0, 0) });
  g.command({ type: 'startWave' });
  const events = [];
  for (let i = 0; i < 3000 && g.state.phase !== 'won'; i++) {
    events.push(...g.step());
  }
  assert.equal(g.state.phase, 'won');
  const iLeak = events.findIndex((ev) => ev.type === 'leak');
  const iClear = events.findIndex((ev) => ev.type === 'waveClear');
  const iWon = events.findIndex((ev) => ev.type === 'won');
  assert.ok(iLeak >= 0 && iClear >= 0 && iWon >= 0);
  assert.ok(iLeak < iClear && iClear < iWon, 'leak, then waveClear, then won');
  assert.equal(events[iClear].wave, 1);
  assert.equal(events[iClear].bonus, waveBonus(0));
  assert.equal(g.state.money, START.money + waveBonus(0));
  assert.equal(g.state.stats.leaks, 1);
  // After won: step changes nothing, commands are refused.
  const h = g.hash();
  assert.deepEqual(g.step(), []);
  assert.equal(g.hash(), h);
  assert.equal(g.command({ type: 'startWave' }).ok, false);
  assert.equal(g.command({ type: 'build', tower: 'arrow', c: 3, r: 3 }).ok, false);
});

test('lose: lives 0 on the last enemy of the last wave is lost, not won', () => {
  const g = gameOf(straightMap(), { waves: ONE_WAVE('grunt', 1, 0, 0), lives: 1 });
  g.command({ type: 'startWave' });
  const events = [];
  for (let i = 0; i < 3000 && g.state.phase !== 'lost'; i++) {
    events.push(...g.step());
  }
  assert.equal(g.state.phase, 'lost');
  assert.equal(g.state.lives, 0);
  assert.ok(events.some((ev) => ev.type === 'lost'));
  assert.ok(!events.some((ev) => ev.type === 'won'));
  assert.ok(!events.some((ev) => ev.type === 'waveClear'));
  const h = g.hash();
  assert.deepEqual(g.step(), []);
  assert.equal(g.hash(), h);
});

// --- hash and determinism ----------------------------------------------------

test('hash: same seed + same commands = same hash, any change differs', () => {
  // Tanks on the one-spawn rock map: 12 cells at ~0.6 speed means nobody
  // leaks or dies inside 1000 ticks, so the state at the end is rich.
  const play = (seed) => {
    const g = gameOf(rockMap(), { seed, waves: ONE_WAVE('tank', 4, 35, 0) });
    const id = g.command({ type: 'build', tower: 'frost', c: 2, r: 2 }).id;
    g.command({ type: 'startWave' });
    for (let i = 0; i < 400; i++) g.step();
    g.command({ type: 'target', id, mode: 'last' });
    for (let i = 0; i < 300; i++) g.step();
    g.command({ type: 'sell', id });
    for (let i = 0; i < 300; i++) g.step();
    return g;
  };
  const a = play(42);
  const b = play(42);
  assert.equal(a.hash(), b.hash());
  assert.equal(a.state.rng, b.state.rng);
  assert.notEqual(play(43).hash(), a.hash());
  // Single changes show up in the hash.
  const d = play(42);
  d.state.money += 1;
  assert.notEqual(d.hash(), a.hash());
  const e = play(42);
  e.state.enemies[0].x += 0.001;
  assert.notEqual(e.hash(), a.hash());
  const f = play(42);
  f.state.tick += 1;
  assert.notEqual(f.hash(), a.hash());
  assert.equal(typeof a.hash(), 'string');
  assert.ok(a.hash().length <= 32);
});

test('a full 20-wave game without towers is deterministic and wins', () => {
  const play = () => {
    const g = new Game({ map: MAPS[0], seed: 5, lives: 100000 });
    let guard = 0;
    while (g.state.phase !== 'won' && g.state.phase !== 'lost' && guard++ < 300000) {
      if (g.state.phase === 'build') g.command({ type: 'startWave' });
      g.step();
    }
    return g;
  };
  const a = play();
  const b = play();
  assert.equal(a.hash(), b.hash());
  assert.equal(a.state.phase, 'won');
  assert.equal(a.state.wave, 20);
  assert.equal(a.state.stats.kills, 0); // nothing was shot
});