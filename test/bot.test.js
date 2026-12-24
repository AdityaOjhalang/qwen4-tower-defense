import test from 'node:test';
import assert from 'node:assert/strict';
import { playBot } from '../src/bot.js';
import { exportReplay, runReplay } from '../src/save.js';
import { Grid } from '../src/grid.js';
import { Game } from '../src/game.js';
import { TOWERS } from '../src/data.js';

// --- helpers ---------------------------------------------------------------

// 8x6, spawn (0,0), goal (6,5). Open ground everywhere else.
function testMap() {
  return {
    name: 'Bot',
    tiles: [
      'S.......',
      '........',
      '........',
      '........',
      '........',
      '......G.',
    ],
  };
}

// A valid map with no '.' cell at all: no tower can ever fit.
function roadMap() {
  return {
    name: 'Roads',
    tiles: [
      'S______G',
      '________',
      '________',
      '________',
      '________',
      '________',
    ],
  };
}

const THREE_WAVES = [
  [{ type: 'grunt', count: 4, gap: 30, delay: 0 }],
  [{ type: 'grunt', count: 4, gap: 30, delay: 0 }],
  [{ type: 'grunt', count: 4, gap: 30, delay: 0 }],
];

// A mixed wave set: flyers, armour and a swarm, so the planning bots have
// something to react to.
const MIX_WAVES = [
  [{ type: 'grunt', count: 5, gap: 25, delay: 0 }],
  [{ type: 'tank', count: 2, gap: 60, delay: 0 },
   { type: 'flyer', count: 3, gap: 40, delay: 30 }],
  [{ type: 'mini', count: 8, gap: 20, delay: 0 },
   { type: 'runner', count: 4, gap: 30, delay: 60 }],
];

function summary(r) {
  return [r.phase, r.wave, r.lives, r.ticks, r.towers];
}

// --- playBot basics ----------------------------------------------------------

test('playBot returns the documented summary and refuses unknown skills', () => {
  const r = playBot({ map: testMap(), seed: 1, skill: 'none', waves: THREE_WAVES });
  assert.deepEqual(Object.keys(r).sort(), ['game', 'lives', 'phase', 'ticks', 'towers', 'wave']);
  assert.equal(r.game.state.towers.length, r.towers);
  assert.equal(r.phase, r.game.state.phase);
  assert.equal(r.wave, r.game.state.wave);
  assert.equal(r.lives, r.game.state.lives);
  assert.equal(r.ticks, r.game.state.tick);
  assert.throws(() => playBot({ map: testMap(), skill: 'genius' }), /unknown skill/);
});

// --- determinism -------------------------------------------------------------

test('same input gives the same game for every skill', () => {
  for (const skill of ['none', 'random', 'arrows', 'smart']) {
    const a = playBot({ map: testMap(), seed: 7, skill, waves: MIX_WAVES, money: 300 });
    const b = playBot({ map: testMap(), seed: 7, skill, waves: MIX_WAVES, money: 300 });
    assert.deepEqual(summary(a), summary(b), skill);
    assert.equal(a.game.hash(), b.game.hash(), skill);
    assert.deepEqual(a.game.log, b.game.log, skill);
  }
});

test('the bot never consumes the game rng: a random game and a none game share one rng stream', () => {
  // Commands never touch the rng and towers never change spawn picking, so
  // with the same seed and waves both games must have the very same rng
  // state at the same tick. If the bot drew from the game rng, they would
  // drift apart.
  const opts = { map: testMap(), seed: 11, waves: MIX_WAVES, money: 300, maxTicks: 300 };
  const random = playBot({ ...opts, skill: 'random' });
  const none = playBot({ ...opts, skill: 'none' });
  assert.equal(random.ticks, 300);
  assert.equal(none.ticks, 300);
  // (The enemies themselves walk different ways: random towers re-route the
  // path. Only the rng stream must be untouched.)
  assert.equal(random.game.state.rng, none.game.state.rng);
});

// --- replay -------------------------------------------------------------------

test('the replay of a bot game matches', () => {
  for (const skill of ['random', 'arrows', 'smart']) {
    const r = playBot({ map: testMap(), seed: 5, skill, waves: MIX_WAVES, money: 300 });
    const res = runReplay(exportReplay(r.game));
    assert.equal(res.ok, true, skill);
    assert.equal(res.match, true, `${skill} replay must match`);
    assert.equal(res.game.state.tick, r.game.state.tick);
    assert.equal(res.game.hash(), r.game.hash());
  }
});

// --- each skill does what it says ----------------------------------------------

test('none builds nothing and starts every wave', () => {
  const r = playBot({ map: testMap(), seed: 2, skill: 'none', waves: THREE_WAVES, lives: 3 });
  assert.equal(r.towers, 0);
  assert.deepEqual(r.game.state.towers, []);
  for (const entry of r.game.log) {
    assert.deepEqual(entry.cmd, { type: 'startWave' });
  }
  assert.equal(r.phase, 'lost'); // 12 grunts walk in, only 3 lives
  assert.ok(r.wave >= 1 && r.wave <= 2);
});

test('random builds random towers and never upgrades', () => {
  const r = playBot({ map: testMap(), seed: 4, skill: 'random', waves: THREE_WAVES, money: 400 });
  const builds = r.game.log.filter((e) => e.cmd.type === 'build');
  const ups = r.game.log.filter((e) => e.cmd.type === 'upgrade');
  assert.equal(ups.length, 0);
  assert.ok(builds.length >= 2, `random should build with 400 money, built ${builds.length}`);
  for (const b of builds) {
    assert.ok(Object.hasOwn(TOWERS, b.cmd.tower), b.cmd.tower);
  }
  // Every tower that stands is one random built and never sold.
  assert.ok(r.towers >= 2);
});

test('arrows only ever builds and upgrades arrow towers', () => {
  const r = playBot({ map: testMap(), seed: 6, skill: 'arrows', waves: MIX_WAVES, money: 400 });
  for (const t of r.game.state.towers) {
    assert.equal(t.type, 'arrow');
  }
  const builds = r.game.log.filter((e) => e.cmd.type === 'build');
  const ups = r.game.log.filter((e) => e.cmd.type === 'upgrade');
  for (const b of builds) assert.equal(b.cmd.tower, 'arrow');
  assert.ok(builds.length >= 2, 'arrows must build sensible towers');
  assert.ok(ups.length >= 1, 'arrows must upgrade with money to spare');
  assert.ok(r.phase === 'won' || r.phase === 'lost');
});

test('smart builds a mixed defence, upgrades and builds during waves', () => {
  // Five waves with money to spare: long enough for the good cells near the
  // path to fill up, so upgrading becomes the better buy.
  const waves = MIX_WAVES.concat([
    [{ type: 'tank', count: 3, gap: 55, delay: 0 },
     { type: 'flyer', count: 4, gap: 45, delay: 40 }],
    [{ type: 'mini', count: 10, gap: 18, delay: 0 },
     { type: 'grunt', count: 6, gap: 25, delay: 60 }],
  ]);
  const r = playBot({ map: testMap(), seed: 8, skill: 'smart', waves, money: 600 });
  const st = r.game.state;
  const builds = r.game.log.filter((e) => e.cmd.type === 'build');
  const ups = r.game.log.filter((e) => e.cmd.type === 'upgrade');
  assert.ok(builds.length >= 3, `smart should build, built ${builds.length}`);
  assert.ok(ups.length >= 1, 'smart should upgrade');
  // It builds while the waves run, not only at tick 0.
  assert.ok(builds.some((e) => e.tick > 0), 'smart builds during waves');
  // Every command it sent is one the game accepts as a player.
  for (const entry of r.game.log) {
    assert.ok(['build', 'upgrade', 'sell', 'target', 'startWave'].includes(entry.cmd.type));
  }
  assert.ok(st.towers.every((t) => t.level >= 1 && t.level <= 3));
  assert.ok(r.phase === 'won' || r.phase === 'lost');
});

// --- limits and edge maps --------------------------------------------------------

test('maxTicks is a hard limit', () => {
  const r = playBot({ map: testMap(), seed: 1, skill: 'smart', maxTicks: 40 });
  assert.ok(r.ticks <= 40);
  assert.equal(r.game.state.tick, r.ticks);
  assert.ok(r.phase === 'build' || r.phase === 'wave'); // the game did not end
  const zero = playBot({ map: testMap(), seed: 1, skill: 'smart', maxTicks: 0 });
  assert.equal(zero.ticks, 0);
  assert.equal(zero.phase, 'build');
  assert.deepEqual(zero.game.log, []);
});

test('a map without room for towers: the bots still play it cleanly', () => {
  const map = roadMap();
  for (const skill of ['none', 'random', 'arrows', 'smart']) {
    const r = playBot({ map, seed: 3, skill, waves: THREE_WAVES, lives: 3 });
    assert.equal(r.towers, 0, skill);
    assert.equal(r.phase, 'lost', skill);
    for (const entry of r.game.log) {
      assert.equal(entry.cmd.type, 'startWave');
    }
  }
});

test('custom waves, money and lives are honoured', () => {
  const waves = [[{ type: 'grunt', count: 2, gap: 10, delay: 0 }]];
  const r = playBot({ map: testMap(), seed: 1, skill: 'smart', waves, money: 90, lives: 20 });
  assert.deepEqual(r.game.state.waves, waves);
  assert.equal(r.game.startMoney, 90);
  assert.equal(r.game.startLives, 20);
  assert.equal(r.phase, 'won'); // two grunts cannot touch 20 lives here
  assert.equal(r.wave, 1);
});

// --- the bot never writes the state ------------------------------------------------

test('the finished game is plain JSON-safe data and its grid matches its towers', () => {
  const map = testMap();
  const r = playBot({ map, seed: 9, skill: 'smart', waves: MIX_WAVES, money: 400 });
  const st = r.game.state;
  // JSON-safe: a deep round trip changes nothing.
  assert.deepEqual(JSON.parse(JSON.stringify(st)), st);
  // The grid is exactly what the towers say it is, rebuilt from the map.
  const fresh = new Grid(map);
  for (const t of st.towers) fresh.setTower(t.c, t.r, true);
  assert.equal([...r.game.grid.tower].join(''), [...fresh.tower].join(''));
  assert.deepEqual([...r.game.grid.dists], [...fresh.dists]);
  // Only commands and steps: the log holds what the game accepted, nothing else.
  let spent = 0;
  for (const entry of r.game.log) {
    const cmd = entry.cmd;
    assert.ok(entry.tick >= 0 && entry.tick <= st.tick);
    if (cmd.type === 'build') spent += TOWERS[cmd.tower].levels[0].cost;
    // The bot never sells, so every upgraded tower still stands at the end.
    if (cmd.type === 'upgrade') {
      assert.ok(st.towers.some((t) => t.id === cmd.id));
    }
  }
  assert.ok(spent > 0);
});