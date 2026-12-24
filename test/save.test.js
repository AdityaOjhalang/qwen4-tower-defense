import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { Rng } from '../src/rng.js';
import { saveGame, loadGame, exportReplay, runReplay, openReplay } from '../src/save.js';

// --- helpers ---------------------------------------------------------------

// 8x6, one spawn (0,0), goal (7,0): a straight 7-cell way along row 0.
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

const ONE_WAVE = (type = 'grunt', count = 3, gap = 30, delay = 0) =>
  [[{ type, count, gap, delay }]];

// Step until `pred(state)` is true or `max` ticks ran. Returns the tick.
function stepUntil(game, pred, max = 2000) {
  for (let i = 0; i < max; i++) {
    if (pred(game.state)) return game.state.tick;
    game.step();
  }
  return -1;
}

// The grid of two games is the same: same shape, same distances, same next
// steps, same walkable and buildable cells.
function assertSameGrid(a, b) {
  assert.equal(a.cols, b.cols);
  assert.equal(a.rows, b.rows);
  assert.deepEqual(a.spawns, b.spawns);
  assert.deepEqual(a.goal, b.goal);
  for (let r = 0; r < a.rows; r++) {
    for (let c = 0; c < a.cols; c++) {
      assert.equal(a.dist(c, r), b.dist(c, r), `dist at ${c},${r}`);
      assert.deepEqual(a.nextStep(c, r), b.nextStep(c, r), `nextStep at ${c},${r}`);
      assert.equal(a.isWalkable(c, r), b.isWalkable(c, r));
      assert.equal(a.isBuildable(c, r), b.isBuildable(c, r));
    }
  }
}

// What the rng gives next is the same: same state, same following draws.
function assertSameRngNext(a, b) {
  const r1 = new Rng(0);
  const r2 = new Rng(0);
  r1.setState(a.state.rng);
  r2.setState(b.state.rng);
  for (let i = 0; i < 10; i++) assert.equal(r1.next(), r2.next());
}

// A loaded game equals the original in every way: state, log, map, grid,
// rng, and the same save text.
function assertSameGame(g, loaded, message = '') {
  assert.deepEqual(loaded.state, g.state, `${message} state`);
  assert.deepEqual(loaded.log, g.log, `${message} log`);
  assert.deepEqual(loaded.map, g.map, `${message} map`);
  assertSameGrid(g.grid, loaded.grid);
  assertSameRngNext(g, loaded);
  assert.equal(saveGame(loaded), saveGame(g), `${message} save text`);
}

// A game with frost and venom towers by the path and a wave of grunts.
function combatGame(seed = 5) {
  const g = new Game({
    map: straightMap(),
    seed,
    waves: ONE_WAVE('grunt', 8, 25),
    money: 100,
  });
  assert.ok(g.command({ type: 'build', tower: 'frost', c: 1, r: 1 }).ok);
  assert.ok(g.command({ type: 'build', tower: 'venom', c: 2, r: 1 }).ok);
  assert.ok(g.command({ type: 'startWave' }).ok);
  return g;
}

// --- round trip at tick 0 ---------------------------------------------------

test('save and load at tick 0: the loaded game equals the original', () => {
  const g = new Game({ map: straightMap(), seed: 3, waves: ONE_WAVE() });
  const text = saveGame(g);
  assert.equal(typeof text, 'string');
  const res = loadGame(text);
  assert.equal(res.ok, true, res.error);
  assertSameGame(g, res.game);
  // The same text again gives the same text.
  assert.equal(saveGame(res.game), text);
});

// --- mid-wave loads ----------------------------------------------------------

test('load mid-wave with shots in the air, poisons and slows; both stay equal', () => {
  const g = combatGame();
  // Step to a tick where the state is really mid-fight.
  const tick = stepUntil(g, (st) => st.phase === 'wave'
    && st.projectiles.length > 0
    && st.enemies.some((e) => e.slows.length > 0)
    && st.enemies.some((e) => e.poisons.length > 0), 600);
  assert.ok(tick > 0, 'never reached a tick with shots, slows and poisons');
  assert.ok(g.state.spawnQueue.length > 0, 'the wave was not even half done');

  const res = loadGame(saveGame(g));
  assert.equal(res.ok, true, res.error);
  assertSameGame(g, res.game, 'mid-wave');

  // Same later commands and steps: both stay equal tick by tick.
  const other = res.game;
  for (let i = 0; i < 200; i++) {
    if (i === 5) {
      g.command({ type: 'build', tower: 'arrow', c: 4, r: 2 });
      other.command({ type: 'build', tower: 'arrow', c: 4, r: 2 });
    }
    if (i === 20) {
      g.command({ type: 'target', id: 1, mode: 'last' });
      other.command({ type: 'target', id: 1, mode: 'last' });
    }
    g.step();
    other.step();
    assert.equal(other.hash(), g.hash(), `hash differs at step ${i}`);
  }
  assert.equal(saveGame(other), saveGame(g), 'save texts differ after playing on');
});

test('saves and loads at many different ticks of a wave', () => {
  const g = combatGame(9);
  let waveTicks = 0;
  let shotTicks = 0;
  for (let i = 0; i < 120; i++) {
    g.step();
    const st = g.state;
    if (st.phase === 'wave') waveTicks++;
    if (st.projectiles.length > 0) shotTicks++;
    const res = loadGame(saveGame(g));
    assert.equal(res.ok, true, res.error);
    assertSameGame(g, res.game, `tick ${st.tick}`);
  }
  assert.ok(waveTicks > 50, 'the loop barely ran during a wave');
  assert.ok(shotTicks > 10, 'no shots were ever in the air');
});

// --- custom waves, money and lives ------------------------------------------

test('custom waves, money and lives survive save, load and replay', () => {
  const waves = [
    [{ type: 'runner', count: 4, gap: 20, delay: 0 }],
    [{ type: 'tank', count: 2, gap: 60, delay: 30 }, { type: 'flyer', count: 3, gap: 40, delay: 90 }],
  ];
  const g = new Game({ map: straightMap(), seed: 11, waves, money: 150, lives: 5 });
  assert.ok(g.command({ type: 'build', tower: 'sniper', c: 2, r: 1 }).ok);
  assert.ok(g.command({ type: 'startWave' }).ok);
  stepUntil(g, (st) => st.phase === 'build' && st.wave === 1, 1200);
  assert.ok(g.state.stats.kills > 0, 'nothing was killed');

  const res = loadGame(saveGame(g));
  assert.equal(res.ok, true, res.error);
  assertSameGame(g, res.game);

  const run = runReplay(exportReplay(g));
  assert.equal(run.ok, true, run.error);
  assert.equal(run.match, true);
  assert.deepEqual(run.game.state, g.state);
  assert.equal(run.game.startMoney, 150);
  assert.equal(run.game.startLives, 5);
});

// --- replay of a game loaded mid-wave ---------------------------------------

test('a game loaded mid-wave exports a full replay from tick 0', () => {
  const g = combatGame(13);
  const tick = stepUntil(g, (st) => st.phase === 'wave' && st.projectiles.length > 0, 600);
  assert.ok(tick > 0);
  const loaded = loadGame(saveGame(g)).game;

  // The replay text of the loaded game is the one of the original.
  const fromLoaded = exportReplay(loaded);
  assert.equal(fromLoaded, exportReplay(g));

  const run = runReplay(fromLoaded);
  assert.equal(run.ok, true, run.error);
  assert.equal(run.match, true);
  assert.equal(run.game.state.tick, g.state.tick);
  assert.deepEqual(run.game.state, g.state);
});

// --- saving and exporting never change the game ------------------------------

test('saveGame and exportReplay do not change the game', () => {
  const g = combatGame(17);
  stepUntil(g, (st) => st.projectiles.length > 0, 600);
  const state = JSON.parse(JSON.stringify(g.state));
  const log = JSON.parse(JSON.stringify(g.log));
  const hash = g.hash();
  const rng = g.rng.getState();

  const s1 = saveGame(g);
  const s2 = saveGame(g);
  const r1 = exportReplay(g);
  const r2 = exportReplay(g);
  assert.equal(s1, s2, 'two saves of the same game differ');
  assert.equal(r1, r2, 'two exports of the same game differ');
  assert.deepEqual(g.state, state);
  assert.deepEqual(g.log, log);
  assert.equal(g.rng.getState(), rng);
  assert.equal(g.hash(), hash);
});

// --- two loads are independent ------------------------------------------------

test('two loads of the same text give two independent games', () => {
  const g = combatGame(19);
  stepUntil(g, (st) => st.enemies.length > 1, 600);
  const text = saveGame(g);
  const a = loadGame(text);
  const b = loadGame(text);
  assert.equal(a.ok, true, a.error);
  assert.equal(b.ok, true, b.error);
  assert.notEqual(a.game, b.game);
  assert.notEqual(a.game.state, b.game.state);
  assert.notEqual(a.game.state.enemies, b.game.state.enemies);
  assert.deepEqual(a.game.state, b.game.state);

  const hashB = b.game.hash();
  a.game.step();
  a.game.step();
  assert.equal(b.game.hash(), hashB, 'the second game changed');
});

// --- damaged text -------------------------------------------------------------

test('text that is not a string is refused', () => {
  const g = new Game({ map: straightMap(), seed: 1 });
  const save = saveGame(g);
  const replay = exportReplay(g);
  for (const bad of [null, undefined, 42, 0, true, {}, [], () => {}]) {
    for (const load of [loadGame, runReplay, openReplay]) {
      const res = load(bad);
      assert.equal(res.ok, false);
      assert.equal(typeof res.error, 'string');
    }
  }
  // And the right texts still work.
  assert.equal(loadGame(save).ok, true);
  assert.equal(runReplay(replay).ok, true);
  assert.equal(openReplay(replay).ok, true);
});

test('cut-off, extended and changed text is refused (checksum)', () => {
  const g = combatGame(23);
  stepUntil(g, (st) => st.projectiles.length > 0, 600);
  const save = saveGame(g);
  const replay = exportReplay(g);

  const cases = [[save, [loadGame]], [replay, [runReplay, openReplay]]];
  for (const [text, loaders] of cases) {
    for (const load of loaders) {
      // Cut off at many lengths.
      for (const cut of [1, 5, 10, Math.floor(text.length / 2), text.length - 1, text.length - 30]) {
        const res = load(text.slice(0, cut));
        assert.equal(res.ok, false, `cut at ${cut} accepted`);
      }
      // Something added.
      for (const extra of ['x', '\n', '\n0', 'junk', '\nextra\nlines']) {
        const res = load(text + extra);
        assert.equal(res.ok, false, `extra ${JSON.stringify(extra)} accepted`);
      }
      // Something added in front.
      assert.equal(load(`x${text}`).ok, false);
      // Every single changed character is caught.
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        const alt = ch === 'x' ? 'y' : 'x';
        const changed = text.slice(0, i) + alt + text.slice(i + 1);
        assert.notEqual(changed, text);
        const res = load(changed);
        assert.equal(res.ok, false, `changed character ${i} accepted`);
      }
    }
  }
});

test('a save is not a replay and the other way round', () => {
  const g = new Game({ map: straightMap(), seed: 1, waves: ONE_WAVE() });
  g.command({ type: 'build', tower: 'arrow', c: 1, r: 1 });
  stepUntil(g, (st) => st.phase === 'wave', 10);
  const save = saveGame(g);
  const replay = exportReplay(g);
  assert.equal(loadGame(save).ok, true);
  assert.equal(runReplay(replay).ok, true);
  const wrongSave = loadGame(replay);
  assert.equal(wrongSave.ok, false);
  assert.equal(typeof wrongSave.error, 'string');
  const wrongReplay1 = runReplay(save);
  assert.equal(wrongReplay1.ok, false);
  const wrongReplay2 = openReplay(save);
  assert.equal(wrongReplay2.ok, false);
});

// --- cheating ------------------------------------------------------------------

test('a cheated game exports a replay that runs but does not match', () => {
  // Cheated right at the start, before any tick.
  const fresh = new Game({ map: straightMap(), seed: 2, waves: ONE_WAVE() });
  fresh.state.money += 100;
  const runFresh = runReplay(exportReplay(fresh));
  assert.equal(runFresh.ok, true, runFresh.error);
  assert.equal(runFresh.match, false);

  // Cheated mid-game, after real play.
  const g = combatGame(29);
  stepUntil(g, (st) => st.stats.kills > 0, 600);
  assert.ok(g.state.stats.kills > 0);
  g.state.money += 50;
  const run = runReplay(exportReplay(g));
  assert.equal(run.ok, true, run.error);
  assert.equal(run.match, false);
  assert.equal(run.game.state.tick, g.state.tick, 'the replay did not run to the end');

  // Cheated lives too.
  const g2 = combatGame(31);
  stepUntil(g2, (st) => st.projectiles.length > 0, 600);
  g2.state.lives += 3;
  const run2 = runReplay(exportReplay(g2));
  assert.equal(run2.ok, true);
  assert.equal(run2.match, false);
});

// --- command timing and finished games ------------------------------------------

test('commands on one tick, before the first tick and after the last step', () => {
  const g = new Game({
    map: straightMap(), seed: 4, waves: ONE_WAVE('grunt', 4, 20), money: 200, lives: 10,
  });
  // Three commands on tick 0, before the first step.
  assert.ok(g.command({ type: 'build', tower: 'arrow', c: 1, r: 1 }).ok);
  assert.ok(g.command({ type: 'build', tower: 'arrow', c: 2, r: 1 }).ok);
  assert.ok(g.command({ type: 'startWave' }).ok);
  assert.equal(g.log.length, 3);
  assert.ok(g.log.every((entry) => entry.tick === 0));

  const events = [];
  for (let i = 0; i < 1500 && g.state.phase !== 'won' && g.state.phase !== 'lost'; i++) {
    events.push(...g.step());
  }
  assert.equal(g.state.phase, 'won', 'the towers should hold');

  // The replayed player gives exactly the same events.
  const text = exportReplay(g);
  const { player } = openReplay(text);
  const events2 = [];
  while (!player.done) events2.push(...player.step());
  assert.deepEqual(events2, events);
  assert.deepEqual(player.game.state, g.state);

  // A command after the last step is replayed too.
  const g2 = new Game({ map: straightMap(), seed: 8, waves: ONE_WAVE(), money: 100 });
  assert.ok(g2.command({ type: 'build', tower: 'arrow', c: 1, r: 1 }).ok);
  for (let i = 0; i < 50; i++) g2.step();
  assert.ok(g2.command({ type: 'upgrade', id: g2.state.towers[0].id }).ok);
  assert.equal(g2.state.tick, 50);
  const run2 = runReplay(exportReplay(g2));
  assert.equal(run2.ok, true, run2.error);
  assert.equal(run2.match, true);
  assert.deepEqual(run2.game.state, g2.state);
});

test('finished games (won and lost) replay to the end', () => {
  // Won: one sniper stops one grunt of the only wave.
  const won = new Game({
    map: straightMap(), seed: 2, waves: ONE_WAVE('grunt', 1, 0),
  });
  assert.ok(won.command({ type: 'build', tower: 'sniper', c: 1, r: 1 }).ok);
  assert.ok(won.command({ type: 'startWave' }).ok);
  stepUntil(won, (st) => st.phase === 'won', 2000);
  assert.equal(won.state.phase, 'won');
  const runWon = runReplay(exportReplay(won));
  assert.equal(runWon.ok, true, runWon.error);
  assert.equal(runWon.match, true);
  assert.deepEqual(runWon.game.state, won.state);

  // Lost: one life, one grunt, no towers.
  const lost = new Game({
    map: straightMap(), seed: 2, waves: ONE_WAVE('grunt', 1, 0), lives: 1,
  });
  assert.ok(lost.command({ type: 'startWave' }).ok);
  stepUntil(lost, (st) => st.phase === 'lost', 2000);
  assert.equal(lost.state.phase, 'lost');
  const runLost = runReplay(exportReplay(lost));
  assert.equal(runLost.ok, true, runLost.error);
  assert.equal(runLost.match, true);
  assert.deepEqual(runLost.game.state, lost.state);

  // The player is done at the end: step() returns [] and changes nothing.
  const { player } = openReplay(exportReplay(won));
  while (!player.done) player.step();
  assert.equal(player.done, true);
  const hash = player.game.hash();
  assert.deepEqual(player.step(), []);
  assert.deepEqual(player.step(), []);
  assert.equal(player.game.hash(), hash);
  assert.equal(player.game.state.phase, 'won');
});

test('a replay of a fresh game is done at once and matches', () => {
  const g = new Game({ map: straightMap(), seed: 6 });
  const { player } = openReplay(exportReplay(g));
  assert.equal(player.done, true, 'a game at tick 0 is already at its end tick');
  assert.deepEqual(player.step(), []);
  const run = runReplay(exportReplay(g));
  assert.equal(run.ok, true);
  assert.equal(run.match, true);
});