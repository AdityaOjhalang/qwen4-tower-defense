import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { ENEMIES, START, enemyHp, waveBonus } from '../src/data.js';
import { MAPS } from '../src/maps.js';

// --- helpers ---------------------------------------------------------------

// 8x6, one spawn (0,0), goal (7,0): a straight 7-cell way.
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

const ONE_WAVE = (type, count = 1, gap = 0, delay = 0) =>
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

// Freeze an enemy at the centre of (c, r): no movement, position exact.
function park(e, c, r) {
  e.speed = 0;
  e.x = c + 0.5;
  e.y = r + 0.5;
  e.c = c;
  e.r = r;
  e.p = 0;
  e.nc = null;
  e.nr = null;
}

// --- healers: pulse timing --------------------------------------------------

test('healer: first pulse heal.every ticks after the spawn, then exactly every ticks, one event per pulse', () => {
  const waves = [[
    { type: 'healer', count: 1, gap: 0, delay: 0 },
    { type: 'grunt', count: 2, gap: 0, delay: 0 },
  ]];
  const g = gameOf(straightMap(), { waves });
  g.command({ type: 'startWave' });
  g.step(); // all three spawn on tick 1
  const [healer, g1, g2] = g.state.enemies;
  assert.equal(healer.type, 'healer');
  park(healer, 3, 3);
  park(g1, 4, 3); // 1 cell away, inside the radius
  park(g2, 3, 4); // 1 cell away, at full health: the pulse must not break
  g1.hp = 10;
  const every = ENEMIES.healer.heal.every; // 70
  // Ticks 2..70 (69 ticks): no pulse yet.
  for (const ev of run(g, every - 1)) {
    assert.notEqual(ev.type, 'heal', `early pulse at tick ${g.state.tick}`);
  }
  assert.equal(g1.hp, 10);
  // Tick 71: exactly one heal event, the spawn tick plus every.
  const events = g.step();
  const heals = events.filter((ev) => ev.type === 'heal');
  assert.equal(heals.length, 1, 'one heal event per pulse');
  assert.deepEqual(heals[0], {
    type: 'heal', id: healer.id, x: 3.5, y: 3.5, radius: ENEMIES.healer.heal.radius,
  });
  assert.equal(g1.hp, 26); // 10 + 16
  assert.equal(g2.hp, g2.maxHp); // full health: nothing broke
  // Ticks 72..140: nothing. Tick 141: the next pulse, exactly every later.
  for (const ev of run(g, every - 1)) {
    assert.notEqual(ev.type, 'heal');
  }
  const events2 = g.step();
  assert.equal(events2.filter((ev) => ev.type === 'heal').length, 1);
  assert.equal(g1.hp, 30); // 26 + 16 capped at maxHp
});

// --- healers: who gets healed ------------------------------------------------

test('healer: heals every other living enemy in radius, flyers and healers too, not itself', () => {
  const waves = [[
    { type: 'healer', count: 2, gap: 0, delay: 0 },
    { type: 'flyer', count: 1, gap: 0, delay: 0 },
  ]];
  const g = gameOf(straightMap(), { waves });
  g.command({ type: 'startWave' });
  g.step(); // tick 1: h1, h2, f
  const [h1, h2, f] = g.state.enemies;
  park(h1, 3, 3);
  park(h2, 4, 3); // 1 cell from h1
  park(f, 3, 4); // 1 cell from h1, 1.41 from h2: all inside radius 2
  h1.hp = 10;
  h2.hp = 20;
  f.hp = 25;
  run(g, ENEMIES.healer.heal.every); // up to the pulse on tick 81
  // h1 pulses first: h2 20+16=36, f 25+16=41 capped at maxHp 32.
  // h2 pulses: h1 10+16=26, f already at maxHp. h1 never healed by itself.
  assert.equal(h2.hp, 36);
  assert.equal(f.hp, ENEMIES.flyer.hp); // healed, capped at maxHp
  assert.equal(h1.hp, 26);
});

test('healer: a poisoned enemy is healed for only half', () => {
  const waves = [[
    { type: 'healer', count: 1, gap: 0, delay: 0 },
    { type: 'grunt', count: 1, gap: 0, delay: 0 },
  ]];
  const g = gameOf(straightMap(), { waves });
  g.command({ type: 'startWave' });
  g.step();
  const [healer, grunt] = g.state.enemies;
  park(healer, 3, 3);
  park(grunt, 4, 3);
  grunt.hp = 20;
  // 3.75 dps is exactly 0.0625 per tick: 70 poison ticks (2..71) take
  // 4.375, then the pulse heals half of 16 = 8. All numbers exact in binary.
  grunt.poisons.push({ dps: 3.75, ticks: 100000 });
  run(g, ENEMIES.healer.heal.every - 1); // ticks 2..70
  assert.equal(grunt.hp, 20 - 69 * 0.0625);
  g.step(); // tick 71: poison, then the heal
  assert.equal(grunt.hp, 20 - 70 * 0.0625 + 8);
});

// --- healers: dead enemies and dead healers ----------------------------------

test('healer: an enemy killed earlier in the same tick is not healed', () => {
  const waves = [[
    { type: 'healer', count: 1, gap: 0, delay: 0 },
    { type: 'grunt', count: 1, gap: 0, delay: 0 },
  ]];
  const g = gameOf(straightMap(), { waves });
  g.command({ type: 'startWave' });
  g.step();
  const [healer, grunt] = g.state.enemies;
  park(healer, 3, 3);
  park(grunt, 4, 3);
  healer.healIn = 1; // pulses on tick 2
  grunt.hp = 1;
  grunt.poisons.push({ dps: 60, ticks: 100 }); // 1 hp per tick: dead on tick 2
  const events = g.step(); // tick 2: poison kills first, then the pulse
  assert.ok(events.some((ev) => ev.type === 'heal'), 'the pulse still happened');
  assert.ok(events.some((ev) => ev.type === 'kill' && ev.id === grunt.id));
  assert.equal(g.state.enemies.length, 1, 'the dead grunt was not healed back');
  assert.equal(g.state.enemies[0].id, healer.id);
});

test('healer: a dead healer does not heal', () => {
  const waves = [[
    { type: 'healer', count: 1, gap: 0, delay: 0 },
    { type: 'grunt', count: 1, gap: 0, delay: 0 },
  ]];
  const g = gameOf(straightMap(), { waves });
  g.command({ type: 'startWave' });
  g.step();
  const [healer, grunt] = g.state.enemies;
  park(healer, 3, 3);
  park(grunt, 4, 3);
  healer.healIn = 1; // its pulse would land on tick 2
  healer.hp = 1;
  healer.poisons.push({ dps: 60, ticks: 100 }); // poison kills it on tick 2
  grunt.hp = 20;
  const events = g.step(); // tick 2
  assert.ok(!events.some((ev) => ev.type === 'heal'), 'a dead healer does not pulse');
  assert.equal(grunt.hp, 20);
  assert.ok(events.some((ev) => ev.type === 'kill' && ev.id === healer.id));
  assert.deepEqual(g.state.enemies.map((e) => e.id), [grunt.id]);
});

// --- splitters ---------------------------------------------------------------

test('splitter: killed splitter splits into children at the same place on the same step', () => {
  const waves = [
    [{ type: 'grunt', count: 1, gap: 0, delay: 0 }],
    [{ type: 'splitter', count: 1, gap: 0, delay: 0 }],
  ];
  const g = gameOf(straightMap(), { waves });
  g.command({ type: 'startWave' });
  // Wave 1: the grunt leaks, the wave clears.
  assert.ok(runUntilLeak(g) !== null);
  for (let i = 0; i < 3000 && g.state.phase === 'wave'; i++) g.step();
  assert.equal(g.state.phase, 'build');
  // Wave 2: the splitter spawns and walks a while, so it dies mid-step.
  g.command({ type: 'startWave' });
  g.step();
  run(g, 40);
  const parent = g.state.enemies[0];
  assert.equal(parent.type, 'splitter');
  assert.ok(parent.p > 0, 'the splitter is between cells');
  parent.speed = 0; // freeze it so the place is exact
  const spot = {
    x: parent.x, y: parent.y, c: parent.c, r: parent.r,
    nc: parent.nc, nr: parent.nr, p: parent.p,
  };
  const money0 = g.state.money;
  parent.hp = 1;
  parent.poisons.push({ dps: 60, ticks: 10 }); // dies on the next tick
  const events = g.step();
  const kill = events.find((ev) => ev.type === 'kill');
  assert.ok(kill, 'the splitter was killed');
  assert.equal(kill.enemy, 'splitter');
  assert.equal(kill.bounty, ENEMIES.splitter.bounty);
  assert.equal(g.state.money, money0 + ENEMIES.splitter.bounty);
  const kids = g.state.enemies;
  assert.equal(kids.length, ENEMIES.splitter.split.count);
  const hp = enemyHp('mini', 1); // the hp of the current wave (wave 2)
  assert.notEqual(hp, ENEMIES.mini.hp); // a real check, not the base hp
  const ids = new Set();
  for (const kid of kids) {
    assert.equal(kid.type, 'mini');
    assert.equal(kid.hp, hp);
    assert.equal(kid.maxHp, hp);
    assert.ok(kid.speed >= ENEMIES.mini.speed * 0.95 - 1e-12);
    assert.ok(kid.speed <= ENEMIES.mini.speed * 1.05 + 1e-12);
    assert.deepEqual(
      { x: kid.x, y: kid.y, c: kid.c, r: kid.r, nc: kid.nc, nr: kid.nr, p: kid.p },
      spot,
      'children appear at the same place on the same path step',
    );
    assert.deepEqual(kid.slows, []);
    assert.deepEqual(kid.poisons, []);
    assert.equal(kid.healIn, 0);
    assert.ok(!ids.has(kid.id), 'children have their own ids');
    ids.add(kid.id);
    assert.notEqual(kid.id, parent.id);
  }
  assert.equal(g.state.stats.kills, 1); // only the splitter; the grunt leaked
  // The state stayed plain JSON-safe with the children in it.
  assert.deepEqual(JSON.parse(JSON.stringify(g.state)), g.state);
});

test('splitter: one that leaks does not split', () => {
  const g = gameOf(straightMap(), { waves: ONE_WAVE('splitter') });
  g.command({ type: 'startWave' });
  assert.ok(runUntilLeak(g) !== null);
  assert.equal(g.state.stats.kills, 0);
  assert.equal(g.state.stats.leaks, 1);
  assert.deepEqual(g.state.enemies, []); // no children anywhere
  assert.equal(g.state.phase, 'won'); // the leak cleared the only wave
  assert.equal(g.state.money, START.money + waveBonus(0)); // bonus, no bounty
});

test('splitter: the wave is not over while children are alive', () => {
  const g = gameOf(straightMap(), { waves: ONE_WAVE('splitter') });
  g.command({ type: 'startWave' });
  g.step();
  const parent = g.state.enemies[0];
  parent.speed = 0;
  parent.hp = 1;
  parent.poisons.push({ dps: 60, ticks: 10 });
  const events = g.step(); // the kill tick
  assert.ok(events.some((ev) => ev.type === 'kill'));
  assert.equal(g.state.enemies.length, ENEMIES.splitter.split.count);
  assert.equal(g.state.phase, 'wave', 'children keep the wave alive');
  assert.ok(!events.some((ev) => ev.type === 'waveClear'));
  // The minis walk on and leak; only then does the wave end (and win).
  let clearTick = null;
  for (let i = 0; i < 3000 && clearTick === null; i++) {
    for (const ev of g.step()) {
      if (ev.type === 'waveClear') clearTick = g.state.tick;
    }
  }
  assert.ok(clearTick !== null, 'the wave ends once the children are gone');
  assert.equal(g.state.phase, 'won'); // one wave only
  assert.equal(g.state.stats.leaks, 3);
});

// --- determinism with healers and splitters -----------------------------------

test('same seed + commands = same hash, also with healers and splitters', () => {
  const waves = [
    [{ type: 'splitter', count: 3, gap: 20, delay: 0 },
     { type: 'healer', count: 2, gap: 30, delay: 40 }],
    [{ type: 'grunt', count: 6, gap: 15, delay: 0 },
     { type: 'healer', count: 2, gap: 40, delay: 30 }],
  ];
  const play = (seed) => {
    const g = gameOf(straightMap(), { seed, waves, money: 500 });
    const id = g.command({ type: 'build', tower: 'tesla', c: 3, r: 1 }).id;
    assert.ok(g.command({ type: 'build', tower: 'sniper', c: 5, r: 1 }).ok);
    assert.ok(g.command({ type: 'build', tower: 'arrow', c: 2, r: 1 }).ok);
    g.command({ type: 'startWave' });
    for (let i = 0; i < 2000 && g.state.phase === 'wave'; i++) g.step();
    g.command({ type: 'upgrade', id });
    g.command({ type: 'target', id, mode: 'strongest' });
    g.command({ type: 'startWave' });
    for (let i = 0; i < 2000 && g.state.phase === 'wave'; i++) g.step();
    g.command({ type: 'sell', id: 3 });
    for (let i = 0; i < 1500; i++) g.step();
    return g;
  };
  const a = play(3);
  const b = play(3);
  assert.equal(a.hash(), b.hash());
  assert.equal(a.state.rng, b.state.rng);
  assert.notEqual(play(4).hash(), a.hash());
  assert.ok(a.state.stats.kills > 0, 'the tesla really killed and split things');
  assert.deepEqual(JSON.parse(JSON.stringify(a.state)), a.state);
});

test('a full 20-wave game with towers is deterministic', () => {
  const spots = [
    [3, 2], [3, 3], [5, 3], [5, 4], [6, 5],
    [7, 5], [2, 5], [8, 4], [4, 5], [9, 5],
  ];
  const kinds = [
    'sniper', 'arrow', 'venom', 'frost', 'tesla',
    'cannon', 'sniper', 'arrow', 'venom', 'tesla',
  ];
  const play = () => {
    const g = new Game({ map: MAPS[0], seed: 9, lives: 100000 });
    let guard = 0;
    while (g.state.phase !== 'won' && g.state.phase !== 'lost' && guard++ < 400000) {
      if (g.state.phase === 'build') {
        for (let i = 0; i < spots.length; i++) {
          g.command({ type: 'build', tower: kinds[i], c: spots[i][0], r: spots[i][1] });
        }
        g.command({ type: 'startWave' });
      }
      g.step();
    }
    return g;
  };
  const a = play();
  const b = play();
  assert.equal(a.state.phase, 'won');
  assert.equal(a.state.wave, 20);
  assert.ok(a.state.stats.kills > 0, 'the towers really shot');
  assert.ok(a.state.stats.spent > 0);
  assert.equal(a.hash(), b.hash());
  assert.equal(a.state.rng, b.state.rng);
});