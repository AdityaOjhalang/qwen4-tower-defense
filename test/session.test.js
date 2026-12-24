import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { exportReplay, openReplay, saveGame } from '../src/save.js';
import {
  SAVE_KEY, AUTOSAVE_MS, MAX_SEED, SaveBook, parseSeed, randomSeed, autosaveDue,
  autosaveAction, bannerLines, bannerTitle, replayStatusText,
} from '../src/ui/session.js';

// --- helpers -----------------------------------------------------------------

// 8x6, one spawn (0,0), goal (7,0): a straight way along row 0.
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

// A plain object that stands in for localStorage.
function fakeStore(text = null) {
  const data = new Map();
  if (text !== null) data.set(SAVE_KEY, text);
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
    get text() { return data.has(SAVE_KEY) ? data.get(SAVE_KEY) : null; },
  };
}

// Storage that is blocked (private mode) or full: every call throws.
function blockedStore() {
  const boom = () => { throw new Error('QuotaExceededError'); };
  return { getItem: boom, setItem: boom, removeItem: boom };
}

function stepUntil(game, pred, max = 5000) {
  for (let i = 0; i < max; i++) {
    if (pred(game.state)) return true;
    game.step();
  }
  return false;
}

// A game in the middle of a wave: enemies on the way, some money spent.
function midWaveGame() {
  const game = new Game({ map: straightMap(), seed: 7, waves: ONE_WAVE('grunt', 6, 20) });
  assert.equal(game.command({ type: 'build', tower: 'arrow', c: 3, r: 1 }).ok, true);
  assert.equal(game.command({ type: 'startWave' }).ok, true);
  assert.ok(stepUntil(game, (st) => st.phase === 'wave' && st.enemies.length > 0
    && st.enemies.some((e) => e.x > 1)), 'the wave is under way');
  assert.equal(game.state.phase, 'wave');
  return game;
}

// A whole short game: one tower, one wave, played to the end.
function finishedGame() {
  const game = new Game({ map: straightMap(), seed: 3, waves: ONE_WAVE('grunt', 3, 20) });
  assert.equal(game.command({ type: 'build', tower: 'arrow', c: 3, r: 1 }).ok, true);
  assert.equal(game.command({ type: 'startWave' }).ok, true);
  assert.ok(stepUntil(game, (st) => st.phase === 'won' || st.phase === 'lost'), 'it ends');
  assert.notEqual(game.state.phase, 'wave');
  return game;
}

// --- the seed field ----------------------------------------------------------

test('an empty seed field means a random seed', () => {
  for (const value of ['', '   ', null, undefined]) {
    const res = parseSeed(value);
    assert.equal(res.ok, true);
    assert.equal(res.random, true);
    assert.equal(res.seed, undefined);
  }
});

test('a whole number from 0 to 4294967295 is that seed', () => {
  assert.deepEqual(parseSeed('0'), { ok: true, seed: 0 });
  assert.deepEqual(parseSeed('1'), { ok: true, seed: 1 });
  assert.deepEqual(parseSeed(' 42 '), { ok: true, seed: 42 });
  assert.deepEqual(parseSeed('007'), { ok: true, seed: 7 });
  assert.deepEqual(parseSeed(String(MAX_SEED)), { ok: true, seed: MAX_SEED });
  assert.equal(MAX_SEED, 4294967295);
});

test('anything else in the seed field is refused with a message', () => {
  const bad = [
    '-1', '+1', '1.5', '1e3', '0x10', 'abc', '12abc', '4294967296', '99999999999999999999',
    'NaN', 'Infinity', '<img src=x onerror=alert(1)>', '[]', '{}', '1,5', true, false,
  ];
  for (const value of bad) {
    const res = parseSeed(value);
    assert.equal(res.ok, false, `${String(value)} must be refused`);
    assert.equal(typeof res.error, 'string');
    assert.ok(res.error.length > 0);
    assert.equal(res.seed, undefined); // a refused seed never reaches a game
  }
  // The message is plain text: a pasted name or code is never taken as markup.
  assert.ok(!parseSeed('<b>hi</b>').error.includes('<b>'));
});

test('randomSeed gives a whole number inside the range', () => {
  for (let i = 0; i < 200; i++) {
    const s = randomSeed();
    assert.ok(Number.isInteger(s) && s >= 0 && s <= MAX_SEED, `${s} is in range`);
  }
});

// --- the save book -----------------------------------------------------------

test('a save written mid-wave is read back exactly and goes on exactly', () => {
  const game = midWaveGame();
  const book = new SaveBook(fakeStore());
  assert.equal(book.has(), false); // no save yet: #continue stays hidden
  assert.equal(book.write(game), true);
  assert.equal(book.has(), true);

  const res = book.read();
  assert.equal(res.ok, true, res.error);
  assert.equal(res.game.hash(), game.hash()); // the very same state
  assert.equal(res.game.state.tick, game.state.tick);
  assert.equal(res.game.state.phase, 'wave'); // still in the middle of the wave
  assert.equal(res.game.state.enemies.length, game.state.enemies.length);

  // Both go on tick by tick and stay the same, also after the game ends.
  for (let i = 0; i < 400; i++) {
    game.step();
    res.game.step();
  }
  assert.equal(res.game.hash(), game.hash());
  assert.equal(res.game.state.phase, game.state.phase);
});

test('the save text of a game is the same every time', () => {
  const game = midWaveGame();
  const book = new SaveBook(fakeStore());
  book.write(game);
  const first = book.read();
  assert.equal(first.ok, true);
  assert.equal(saveGame(game), saveGame(game)); // deterministic text
});

test('a broken save is refused with a message and never throws', () => {
  const good = saveGame(midWaveGame());
  const broken = [
    '',
    'not a save at all',
    'TD1SAVE\n{"v":1}\nwrong-checksum',
    'TD1SAVE\ncut off',
    `${good}\nextra line`,
    good.slice(0, good.length - 3), // a character cut off
    `${good[0]}${good.slice(1).replace('state', 'stats')}`, // a changed character
    'TD1REPLAY\n{}\nabc', // a replay text is not a save
  ];
  for (const text of broken) {
    const book = new SaveBook(fakeStore(text));
    const res = book.read();
    assert.equal(res.ok, false, `"${text.slice(0, 20)}" must be refused`);
    // Either a reason or "there is nothing here"; never an exception.
    if (res.error !== undefined) {
      assert.equal(typeof res.error, 'string');
      assert.ok(res.error.length > 0);
    }
    assert.equal(book.has(), false); // #continue stays hidden
  }
});

test('broken, full or missing storage is no problem', () => {
  const missing = new SaveBook(null);
  assert.deepEqual(missing.read(), { ok: false, missing: true });
  assert.equal(missing.has(), false);
  assert.equal(missing.write({}), false);
  missing.clear(); // does not throw

  const blocked = new SaveBook(blockedStore());
  assert.equal(blocked.read().ok, false);
  assert.equal(typeof blocked.read().error, 'string');
  assert.equal(blocked.has(), false);
  assert.equal(blocked.write({}), false);
  blocked.clear(); // does not throw

  // A store that throws on read only: still refused, never an exception.
  const odd = new SaveBook({ getItem: () => 42, setItem: () => {}, removeItem: () => {} });
  assert.equal(odd.read().ok, false);
});

test('a finished game deletes the save', () => {
  const game = finishedGame();
  const book = new SaveBook(fakeStore());
  book.write(game);
  assert.equal(book.has(), true);
  // The page deletes the save when the game is over.
  assert.equal(autosaveAction({ phase: game.state.phase, due: true }), 'delete');
  assert.equal(autosaveAction({ phase: game.state.phase, due: false }), 'skip');
  book.clear();
  assert.equal(book.has(), false);
  // A running game writes, and only when it is due.
  assert.equal(autosaveAction({ phase: 'build', due: true }), 'write');
  assert.equal(autosaveAction({ phase: 'wave', due: true }), 'write');
  assert.equal(autosaveAction({ phase: 'wave', due: false }), 'skip');
  assert.equal(autosaveAction(), 'skip');
});

test('autosaveDue comes round every 5 seconds', () => {
  assert.equal(AUTOSAVE_MS, 5000);
  assert.equal(autosaveDue(0, -Infinity), true); // the first save is due at once
  assert.equal(autosaveDue(1000, 0), false);
  assert.equal(autosaveDue(4999, 0), false);
  assert.equal(autosaveDue(5000, 0), true);
  assert.equal(autosaveDue(9000, 4000), true);
  assert.equal(autosaveDue(NaN, 0), true); // never stuck: a save still happens
  assert.equal(autosaveDue(10, NaN), true);
  assert.equal(autosaveDue(6000, 0, 5000), true);
});

// --- replays ----------------------------------------------------------------

// One frame of a replay at a given speed: `ticksPerFrame` ticks, 0 when
// paused. The recorded commands must land on their exact ticks anyway.
function playFrames(player, ticksPerFrame, frames) {
  for (let f = 0; f < frames && !player.done; f++) {
    for (let t = 0; t < ticksPerFrame && !player.done; t++) player.step();
  }
  return player;
}

function matchOf(player) {
  return player.done && player.game.hash() === player.expected;
}

test('a replay ends with a match at every speed', () => {
  const game = finishedGame();
  const text = exportReplay(game);
  const expectedHash = game.hash();

  // 1x, 2x, 3x, 4x and a very fast one all give the same end: enough frames
  // for the whole game at every one of those frame rates.
  for (const perFrame of [1, 2, 3, 4, 7]) {
    const opened = openReplay(text);
    assert.equal(opened.ok, true, opened.error);
    playFrames(opened.player, perFrame, opened.player.endTick + 50);
    assert.equal(opened.player.done, true, `${perFrame} ticks per frame reaches the end`);
    assert.equal(matchOf(opened.player), true, `${perFrame} ticks per frame matches`);
    assert.equal(opened.player.game.hash(), expectedHash);
    assert.equal(opened.player.game.state.phase, game.state.phase);
  }

  // A pause in the middle (a frame that runs no tick) changes nothing: the
  // recorded commands still land on their exact ticks.
  const opened = openReplay(text);
  const player = opened.player;
  for (let i = 0; i < 600 && !player.done; i++) {
    if (i % 7 !== 0) player.step(); // every seventh frame is paused
  }
  assert.equal(player.done, true);
  assert.equal(matchOf(player), true);
  assert.equal(player.game.hash(), expectedHash);
});

test('a replay leaves the save alone', () => {
  const game = finishedGame();
  const store = fakeStore();
  const book = new SaveBook(store);
  book.write(game);
  const before = store.text;

  // Playing the whole replay never writes, deletes or creates the autosave.
  const opened = openReplay(exportReplay(game));
  assert.equal(opened.ok, true);
  playFrames(opened.player, 4, 2000);
  assert.equal(opened.player.done, true);
  assert.equal(store.text, before);
  assert.equal(book.has(), true);

  // And the page rule: during a replay the autosave never runs, whatever the
  // phase and however long it is due.
  assert.equal(autosaveAction({ replay: true, phase: 'build', due: true }), 'skip');
  assert.equal(autosaveAction({ replay: true, phase: 'wave', due: true }), 'skip');
  assert.equal(autosaveAction({ replay: true, phase: 'won', due: true }), 'skip');
  assert.equal(autosaveAction({ replay: true, phase: 'lost', due: true }), 'skip');

  // The save still reads back the game it was written from.
  const res = book.read();
  assert.equal(res.ok, true);
  assert.equal(res.game.hash(), game.hash());
});

test('a damaged replay text shows the reason and changes nothing', () => {
  const good = exportReplay(finishedGame());
  // A save of the same game is in the storage; a replay text must not touch it.
  const store = fakeStore(saveGame(finishedGame()));
  const before = store.text;
  const book = new SaveBook(store);
  const damaged = [
    '', 'nonsense', `${good.slice(0, -2)}x`, good.replace('TD1REPLAY', 'TD1SAVE'),
    `${good}\nmore`, 'TD1REPLAY\n{"v":2}\nabc',
  ];
  for (const text of damaged) {
    const res = openReplay(text);
    assert.equal(res.ok, false, `"${text.slice(0, 16)}" must be refused`);
    assert.equal(typeof res.error, 'string');
    assert.equal(res.player, undefined);
  }
  assert.equal(store.text, before); // nothing was written or deleted
  assert.equal(book.has(), true);
});

test('a replay of a game played by hand matches', () => {
  // The commands are the whole story: the same map, seed and ticks give the
  // same result, so the replay of an honest game always matches.
  const game = new Game({ map: straightMap(), seed: 11, waves: ONE_WAVE('runner', 4, 15) });
  assert.equal(game.command({ type: 'build', tower: 'sniper', c: 5, r: 2 }).ok, true);
  assert.equal(game.command({ type: 'startWave' }).ok, true);
  stepUntil(game, (st) => st.phase === 'won' || st.phase === 'lost', 6000);
  const opened = openReplay(exportReplay(game));
  assert.equal(opened.ok, true);
  playFrames(opened.player, 2, 4000);
  assert.equal(matchOf(opened.player), true);
});

// --- the texts of the banner and the replay bar -------------------------------

test('the banner says kills, waves and money earned', () => {
  const game = finishedGame();
  const lines = bannerLines(game.state);
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith('Kills '));
  assert.ok(lines[1].startsWith('Waves '));
  assert.ok(lines[2].startsWith('Money earned '));
  assert.ok(lines[0].includes(String(game.state.stats.kills)));
  assert.ok(lines[2].includes(String(game.state.stats.earned)));
  assert.match(bannerTitle('won', game.state), /won/i);
  assert.match(bannerTitle('lost', game.state), /defeated/i);
});

test('broken state never crashes the texts', () => {
  for (const state of [null, undefined, {}, { stats: 'x' }, { waves: 3, wave: 'a' },
    { stats: null, waves: null }, { stats: { kills: NaN, earned: -1 } }]) {
    const lines = bannerLines(state);
    assert.equal(lines.length, 3);
    for (const line of lines) assert.equal(typeof line, 'string');
    assert.equal(typeof bannerTitle('won', state), 'string');
    assert.equal(typeof bannerTitle('lost', state), 'string');
    assert.equal(typeof replayStatusText(state, null), 'string');
    assert.equal(typeof replayStatusText(state, true), 'string');
    assert.equal(typeof replayStatusText(state, false), 'string');
  }
  assert.match(replayStatusText({ wave: 2, waves: [1] }, null), /wave 2 of 1/);
  assert.match(replayStatusText({ wave: 2, waves: [1] }, true), /matches/);
  assert.match(replayStatusText({ wave: 2, waves: [1] }, false), /does not match/);
  // A number from a stranger is text, never markup.
  assert.ok(!bannerLines({ stats: { kills: '<b>' } })[0].includes('<b>'));
});