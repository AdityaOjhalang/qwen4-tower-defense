// The rules of which game is on the screen, whether it may be saved and
// whether the player may act (src/ui/stage.js), tested in whole sequences
// without a page: open the page with a save, reload, continue, replay to the
// end, play again. Every way from one mode to another must leave the save,
// the replay, the controls and window.td.game consistent.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { exportReplay, openReplay, saveGame } from '../src/save.js';
import { SaveBook } from '../src/ui/session.js';
import { Stage, normalizeReplayText } from '../src/ui/stage.js';

// --- helpers (the same small ones as in session.test.js) ----------------------

// 8x6, one spawn (0,0), goal (7,0): a straight way along row 0.
function straightMap() {
  return {
    name: 'Straight',
    tiles: ['S......G', '........', '........', '........', '........', '........'],
  };
}

const ONE_WAVE = (type = 'grunt', count = 3, gap = 30, delay = 0) =>
  [[{ type, count, gap, delay }]];

function fakeStore(text = null) {
  const data = new Map();
  if (text !== null) data.set('td-save-1', text);
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
    get text() { return data.has('td-save-1') ? data.get('td-save-1') : null; },
  };
}

function stepUntil(game, pred, max = 5000) {
  for (let i = 0; i < max; i++) {
    if (pred(game.state)) return true;
    game.step();
  }
  return false;
}

function midWaveGame() {
  const game = new Game({ map: straightMap(), seed: 7, waves: ONE_WAVE('grunt', 6, 20) });
  assert.equal(game.command({ type: 'build', tower: 'arrow', c: 3, r: 1 }).ok, true);
  assert.equal(game.command({ type: 'startWave' }).ok, true);
  assert.ok(stepUntil(game, (st) => st.phase === 'wave' && st.enemies.length > 0
    && st.enemies.some((e) => e.x > 1)), 'the wave is under way');
  return game;
}

function finishedGame() {
  const game = new Game({ map: straightMap(), seed: 3, waves: ONE_WAVE('grunt', 3, 20) });
  assert.equal(game.command({ type: 'build', tower: 'arrow', c: 3, r: 1 }).ok, true);
  assert.equal(game.command({ type: 'startWave' }).ok, true);
  assert.ok(stepUntil(game, (st) => st.phase === 'won' || st.phase === 'lost'), 'it ends');
  return game;
}

function newGame(seed = 1) {
  return new Game({ map: straightMap(), seed, waves: ONE_WAVE() });
}

// One autosave round of the page: whatever the stage says, the book does.
function autosaveTick(stage, book) {
  const action = stage.saveAction({ due: true });
  if (action === 'write') book.write(stage.game);
  if (action === 'delete') book.clear();
  return action;
}

// The replay on the stage plays to the end of its game (bounded, so a stuck
// replay fails the test instead of hanging it).
function runReplayToEnd(stage) {
  for (let i = 0; i < 100000 && !stage.replay.done; i++) stage.replay.step();
  assert.equal(stage.replay.done, true, 'the replay reaches its end');
}

// --- point 1: only a game the player started may be saved ---------------------

test('the game behind the menu is never saved, on a first visit or a reload', () => {
  // First visit: no save exists, the backdrop must not create one, so
  // #continue stays hidden.
  const store = fakeStore();
  const book = new SaveBook(store);
  const stage = new Stage();
  stage.setBackdrop(newGame(1));
  assert.equal(stage.canSave(), false);
  for (let i = 0; i < 10; i++) {
    assert.equal(stage.saveAction({ due: true }), 'skip');
    assert.equal(autosaveTick(stage, book), 'skip');
  }
  assert.equal(store.text, null);
  assert.equal(book.has(), false);

  // A reload with a real save: the backdrop must not write over it, and
  // #continue must still find the old game.
  const saved = midWaveGame();
  const store2 = fakeStore(saveGame(saved));
  const book2 = new SaveBook(store2);
  const before = store2.text;
  const stage2 = new Stage();
  stage2.setBackdrop(newGame(2));
  assert.equal(stage2.saveAction({ due: true }), 'skip');
  autosaveTick(stage2, book2);
  assert.equal(store2.text, before, 'the reload left the save alone');
  assert.equal(book2.has(), true, '#continue is still there');
  const res = book2.read();
  assert.equal(res.ok, true);
  assert.equal(res.game.hash(), saved.hash(), 'and it is the old game, not an empty one');

  // A finished game deleted its save; the backdrop of the next page load
  // must not bring a save back.
  const store3 = fakeStore();
  const book3 = new SaveBook(store3);
  const stage3 = new Stage();
  const done = finishedGame();
  stage3.startGame(done);
  const ended = stage3.gameEnded(done.state.phase);
  assert.equal(ended.banner, true);
  book3.clear(); // the page deletes the save with the banner
  assert.equal(book3.has(), false);
  stage3.setBackdrop(newGame(3));
  autosaveTick(stage3, book3);
  assert.equal(store3.text, null, 'a finished game does not come back after a reload');
});

test('Continue and Play start a game the player may save', () => {
  const store = fakeStore(saveGame(midWaveGame()));
  const book = new SaveBook(store);
  const stage = new Stage();
  stage.setBackdrop(newGame(1));
  assert.equal(stage.canSave(), false);

  // Continue: the saved game is the player's now.
  const res = book.read();
  assert.equal(res.ok, true);
  stage.startGame(res.game);
  assert.equal(stage.canSave(), true);
  assert.equal(stage.canAct(), true);
  assert.equal(autosaveTick(stage, book), 'write');
  assert.equal(book.has(), true);

  // Play ("Play again", the editor's Play): the same.
  const fresh = newGame(4);
  stage.startGame(fresh);
  assert.equal(stage.canSave(), true);
  assert.equal(stage.saveAction({ due: true }), 'write');
});

// --- point 2: the pasted replay text ------------------------------------------

test('a replay text with line breaks and spaces at the ends loads', () => {
  const text = exportReplay(finishedGame());
  assert.ok(text.includes('\n'), 'the exported replay text carries line breaks');

  // The strict reader of src/save.js refuses a text whose ends are not clean,
  // which is exactly what a field or a clipboard adds.
  assert.equal(openReplay(`${text}\n`).ok, false);
  assert.equal(openReplay(` ${text}`).ok, false);

  // Normalized, every one of these opens, and opens the same game.
  const plain = openReplay(text);
  assert.equal(plain.ok, true, plain.error);
  for (const padded of [
    `\n${text}`, `${text}\n`, `  ${text}  `, `\r\n${text}\r\n`,
    ` ${text.replace(/\n/g, '\r\n')} `, `\t\n ${text}\n\n`,
  ]) {
    const opened = openReplay(normalizeReplayText(padded));
    assert.equal(opened.ok, true, `"${padded.slice(0, 12)}..." must load`);
    assert.equal(opened.player.game.hash, plain.player.game.hash);
    assert.equal(opened.player.endTick, plain.player.endTick);
  }
  // Not a string and empty never throw.
  assert.equal(normalizeReplayText(null), '');
  assert.equal(normalizeReplayText(42), '');
  assert.equal(openReplay(normalizeReplayText('   ')).ok, false);
});

// --- point 3: a replay never touches the save ---------------------------------

test('a replay to its end leaves the player\'s save alone', () => {
  const store = fakeStore();
  const book = new SaveBook(store);
  const stage = new Stage();

  // The player has a running game and its save.
  const running = midWaveGame();
  stage.setBackdrop(newGame(1));
  stage.startGame(running);
  assert.equal(autosaveTick(stage, book), 'write');
  const midSave = store.text;
  assert.ok(midSave !== null);

  // A replay is loaded and plays to the very end of its game (won or lost).
  const rec = finishedGame();
  const opened = openReplay(exportReplay(rec));
  assert.equal(opened.ok, true);
  stage.startReplay(opened.player);
  assert.equal(stage.canAct(), false);
  runReplayToEnd(stage);
  const ended = stage.gameEnded(stage.replay.game.state.phase);
  assert.equal(ended.banner, false, 'no banner during a replay');
  assert.equal(ended.phase, undefined);
  assert.equal(stage.saveAction({ due: true }), 'skip');
  autosaveTick(stage, book);
  assert.equal(store.text, midSave, 'the replay reached its end without touching the save');
  assert.equal(book.has(), true);

  // A replay on a first visit creates no save either.
  const store2 = fakeStore();
  const stage2 = new Stage();
  stage2.setBackdrop(newGame(2));
  const opened2 = openReplay(exportReplay(finishedGame()));
  stage2.startReplay(opened2.player);
  runReplayToEnd(stage2);
  stage2.gameEnded(stage2.replay.game.state.phase);
  assert.equal(stage2.saveAction({ due: true }), 'skip');
  assert.equal(new SaveBook(store2).has(), false);
});

test('a finished game deletes its save once, and the autosave never rewrites it', () => {
  const store = fakeStore();
  const book = new SaveBook(store);
  const stage = new Stage();
  const game = midWaveGame(); // saved while it runs, then it ends
  stage.setBackdrop(newGame(1));
  stage.startGame(game);
  assert.equal(autosaveTick(stage, book), 'write');
  stepUntil(game, (st) => st.phase === 'won' || st.phase === 'lost');
  const ended = stage.gameEnded(game.state.phase);
  assert.equal(ended.banner, true);
  book.clear(); // the banner deletes the save
  assert.equal(book.has(), false);
  // Every later autosave round, hidden page included: still nothing.
  for (let i = 0; i < 5; i++) {
    assert.equal(stage.saveAction({ due: true }), 'skip');
    autosaveTick(stage, book);
  }
  assert.equal(store.text, null);
});

// --- point 5: leaving a replay ends it completely ------------------------------

test('any way out of a replay leaves a live game behind', () => {
  const running = midWaveGame();
  const rec = openReplay(exportReplay(finishedGame()));
  assert.equal(rec.ok, true);

  // Play, Continue, the editor's Play and "Play again" all go through
  // startGame: whatever the replay, the new game is live and savable.
  for (const start of ['play', 'continue', 'editor', 'again']) {
    const stage = new Stage();
    stage.setBackdrop(newGame(1));
    stage.startGame(running);
    stage.startReplay(rec.player);
    assert.equal(stage.canAct(), false, start);
    stage.startGame(start === 'continue' ? newGame(2) : newGame(3));
    assert.equal(stage.replay, null, `${start}: the replay is over`);
    assert.equal(stage.canAct(), true, `${start}: the player may act`);
    assert.equal(stage.canSave(), true, `${start}: the new game may be saved`);
    assert.equal(stage.saveAction({ due: true }), 'write', start);
    // And leaving afterwards is a no-op, the replay is not there any more.
    assert.equal(stage.endReplay(), null, start);
  }

  // #replay-exit: the game from before the replay is back, paused, and the
  // page can go on from it.
  const stage = new Stage();
  stage.setBackdrop(newGame(1));
  stage.startGame(running);
  stage.startReplay(rec.player);
  const out = stage.endReplay();
  assert.equal(out.game, running);
  assert.equal(out.paused, true);
  assert.equal(stage.game, running);
  assert.equal(stage.canAct(), true);
  assert.equal(stage.canSave(), true, 'the game from before may be saved again');
  // "Play again" at the end of a replay: the replay is over, a new game is
  // live; a second exit changes nothing.
  stage.startReplay(rec.player);
  runReplayToEnd(stage);
  stage.gameEnded(stage.replay.game.state.phase);
  stage.startGame(newGame(4));
  assert.equal(stage.replay, null);
  assert.equal(stage.canAct(), true);
  assert.equal(stage.endReplay(), null);
});

test('a replay started during a replay keeps the game to go back to', () => {
  const stage = new Stage();
  const running = midWaveGame();
  stage.setBackdrop(newGame(1));
  stage.startGame(running); // the player's game, then a replay over it
  const first = openReplay(exportReplay(finishedGame()));
  const second = openReplay(exportReplay(finishedGame()));
  stage.startReplay(first.player);
  stage.startReplay(second.player); // the menu's Load replay during a replay
  assert.equal(stage.game, second.player.game);
  const out = stage.endReplay();
  assert.equal(out.game, running, 'one exit goes all the way back to the game');
  assert.equal(stage.replay, null);
  assert.equal(stage.canAct(), true);
});

test('leaving a replay started over the backdrop starts a real game', () => {
  // The phantom behind the menu is not a way back: resuming it would be a
  // game that can never be saved. The page makes a new game instead.
  const stage = new Stage();
  stage.setBackdrop(newGame(1));
  const rec = openReplay(exportReplay(finishedGame()));
  assert.equal(rec.ok, true);
  stage.startReplay(rec.player);
  const out = stage.endReplay();
  assert.equal(out.game, null, 'the page makes a new game');
  assert.equal(out.paused, false);
  assert.equal(stage.replay, null);
  assert.equal(stage.canAct(), true);
});

// --- the whole page walk --------------------------------------------------------

test('open the page with a save, reload, continue, replay to the end, play again', () => {
  // --- the first visit: the player plays and the autosave writes
  const store = fakeStore();
  const book = new SaveBook(store);
  let stage = new Stage();
  stage.setBackdrop(newGame(1));
  assert.equal(autosaveTick(stage, book), 'skip'); // nothing was started yet
  const played = new Game({ map: straightMap(), seed: 2, waves: ONE_WAVE('grunt', 6, 20) });
  stage.startGame(played);
  played.command({ type: 'build', tower: 'arrow', c: 3, r: 1 });
  played.command({ type: 'startWave' });
  stepUntil(played, (st) => st.phase === 'wave' && st.enemies.length > 0);
  assert.equal(autosaveTick(stage, book), 'write');
  assert.equal(book.has(), true);

  // --- a reload: the backdrop must not touch that save
  const before = store.text;
  stage = new Stage();
  stage.setBackdrop(newGame(3));
  assert.equal(stage.canSave(), false);
  autosaveTick(stage, book);
  assert.equal(store.text, before, 'the reload left the save alone');

  // --- Continue: exactly the old game, paused, and the player may act
  const res = book.read();
  assert.equal(res.ok, true);
  stage.startGame(res.game);
  assert.equal(stage.canAct(), true);
  assert.equal(stage.canSave(), true);
  assert.equal(stage.game.state.phase, 'wave');
  assert.equal(stage.game.hash(), res.game.hash());

  // --- a replay loaded over it plays to its end without touching the save
  const midSave = store.text;
  const rec = openReplay(exportReplay(finishedGame()));
  assert.equal(rec.ok, true);
  stage.startReplay(rec.player);
  assert.equal(stage.canAct(), false);
  runReplayToEnd(stage);
  stage.gameEnded(stage.replay.game.state.phase);
  assert.equal(stage.saveAction({ due: true }), 'skip');
  assert.equal(store.text, midSave, 'the replay never changed, deleted or created the save');

  // --- leaving the replay: the continued game is back and live
  const out = stage.endReplay();
  assert.equal(out.game, res.game);
  assert.equal(out.paused, true);
  assert.equal(stage.canAct(), true);

  // --- "Play again": a new game, live, savable, and the replay is over
  stage.startGame(newGame(5));
  assert.equal(stage.replay, null);
  assert.equal(stage.canAct(), true);
  assert.equal(stage.canSave(), true);
  assert.equal(stage.saveAction({ due: true }), 'write');
  assert.equal(autosaveTick(stage, book), 'write');
});

// --- the rules that need no page stay pure ------------------------------------

test('the stage never throws on missing input', () => {
  const stage = new Stage();
  assert.equal(stage.canAct(), true);
  assert.equal(stage.canSave(), false);
  assert.equal(stage.saveAction(), 'skip');
  assert.equal(stage.gameEnded('won').banner, false);
  assert.equal(stage.endReplay(), null);
  assert.equal(stage.startReplay(null), false);
  assert.equal(stage.startReplay('nonsense'), false);
  // a game without a state still gives an action, never a crash
  stage.startGame({});
  assert.equal(stage.saveAction({ due: true }), 'write');
});