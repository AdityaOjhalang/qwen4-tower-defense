// Saving, continuing and replays in the page. The parts that need no page (the
// seed rules, the autosave policy, the save book, the banner and replay texts)
// are plain functions and a class, so test/session.test.js can check them in
// Node. The rest is DOM. Texts from strangers (a stored save, a pasted replay)
// only ever go into textContent or .value, never into HTML.

import { saveGame, loadGame, exportReplay, openReplay } from '../save.js';

export const SAVE_KEY = 'td-save-1';
export const AUTOSAVE_MS = 5000; // the autosave comes round every 5 seconds
export const MAX_SEED = 4294967295;

const SEED_ERROR = `The seed must be a whole number from 0 to ${MAX_SEED}, or empty for a random one.`;

// --- rules that need no page -------------------------------------------------

// A seed for a new game: a whole number in the range the seed field allows.
export function randomSeed() {
  return Math.floor(Math.random() * (MAX_SEED + 1));
}

// The seed field: empty means a random seed, a whole number from 0 to
// MAX_SEED is that seed, anything else (text, a fraction, a sign, a number
// outside the range) is refused with a message. Never throws.
export function parseSeed(value) {
  if (value === null || value === undefined) return { ok: true, random: true };
  const text = String(value).trim();
  if (text === '') return { ok: true, random: true };
  if (!/^[0-9]+$/.test(text)) return { ok: false, error: SEED_ERROR };
  const n = Number(text);
  if (!Number.isInteger(n) || n < 0 || n > MAX_SEED) return { ok: false, error: SEED_ERROR };
  return { ok: true, seed: n };
}

// The autosave in localStorage. `store` is anything with getItem, setItem and
// removeItem (localStorage, or a plain object in a test). Every use is guarded:
// missing, broken or full storage is no problem and never throws.
export class SaveBook {
  constructor(store, key = SAVE_KEY) {
    this.store = store;
    this.key = key;
  }

  // { ok: true, game } from src/save.js, or { ok: false, error }, with
  // `missing: true` when there is no save at all.
  read() {
    let text = null;
    try {
      text = this.store == null ? null : this.store.getItem(this.key);
    } catch {
      return { ok: false, error: 'the saved game could not be read from storage' };
    }
    if (typeof text !== 'string' || text === '') return { ok: false, missing: true };
    return loadGame(text); // never throws
  }

  // True when a usable save is there, so #continue can be shown.
  has() {
    return this.read().ok;
  }

  // Writes the game; false when the storage is full or blocked.
  write(game) {
    try {
      if (this.store == null) return false;
      this.store.setItem(this.key, saveGame(game));
      return true;
    } catch {
      return false;
    }
  }

  clear() {
    try {
      if (this.store != null) this.store.removeItem(this.key);
    } catch { /* no storage: nothing to delete */ }
  }
}

// Is the autosave due? Bad or unknown times give true once, so a save still
// happens rather than never.
export function autosaveDue(nowMs, lastMs, intervalMs = AUTOSAVE_MS) {
  if (!Number.isFinite(nowMs) || !Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= intervalMs;
}

// What the page does with the autosave right now: 'skip' (nothing), 'write'
// (save the running game) or 'delete' (a finished game has no save). A replay
// always gives 'skip': it never changes, deletes or creates the autosave.
export function autosaveAction({ replay = false, phase = 'build', due = false } = {}) {
  if (replay === true) return 'skip';
  if (phase === 'won' || phase === 'lost') return due ? 'delete' : 'skip';
  return due ? 'write' : 'skip';
}

function whole(n) {
  return Number.isInteger(n) ? n : 0;
}

// The three lines under the banner title: kills, waves and money earned.
export function bannerLines(state) {
  const st = state != null && typeof state === 'object' ? state : {};
  const stats = st.stats != null && typeof st.stats === 'object' ? st.stats : {};
  const waves = Array.isArray(st.waves) ? st.waves.length : 0;
  return [
    `Kills ${whole(stats.kills)}`,
    `Waves ${whole(st.wave)} of ${waves}`,
    `Money earned ${whole(stats.earned)}`,
  ];
}

// The banner title of a finished game.
export function bannerTitle(phase, state) {
  const waves = Array.isArray(state?.waves) ? state.waves.length : 0;
  return phase === 'won'
    ? `You won! All ${waves} waves cleared.`
    : 'Defeated. The enemies broke through.';
}

// The text of #replay-bar: where the replay is, and at the end whether the
// result matches the recording. `match` is null while it runs.
export function replayStatusText(state, match) {
  const st = state != null && typeof state === 'object' ? state : {};
  const waves = Array.isArray(st.waves) ? st.waves.length : 0;
  const head = `Replay · wave ${whole(st.wave)} of ${waves}`;
  if (match == null) return head;
  return `${head} · ${match === true ? 'the result matches' : 'the result does not match'}`;
}

// --- the page side -----------------------------------------------------------

export function createSession({
  ui, toast, book, menu, useGame, makeGame, reset, refreshControls,
}) {
  const $ = (id) => document.getElementById(id);
  const continueBtn = $('continue');
  const bannerEl = $('banner');
  const bannerMsg = $('banner-msg');
  const bannerStats = $('banner-stats');
  const watchBtn = $('watch');
  const copyBtn = $('copy-replay');
  const replayBar = $('replay-bar');
  const replayText = $('replay-text');
  const replayGo = $('replay-go');
  const replayInput = $('replay-input');

  let beforeReplay = null; // the game the replay was started from
  let finished = null; // the game #watch and #copy-replay use
  let lastSave = -Infinity; // performance.now() of the last autosave
  let matchShown = null; // the match text already written to #replay-bar

  // A click with a real pointer drops the focus, so a later Space acts once.
  const onBtn = (el, fn) => el.addEventListener('click', (ev) => {
    if (ev.detail > 0) el.blur();
    fn();
  });

  const refreshContinue = () => { continueBtn.hidden = !book.has(); };

  function applySave(action) {
    if (action === 'skip' || ui.game === null) return;
    if (action === 'delete') book.clear();
    else if (book.write(ui.game)) lastSave = performance.now();
    refreshContinue();
  }

  // Save right now, whatever the clock says (a wave ended, the page is hidden).
  const saveNow = () => {
    if (ui.replay === null && ui.game !== null) {
      applySave(autosaveAction({ phase: ui.game.state.phase, due: true }));
    }
  };

  // Called every frame: the autosave clock, or the replay bar during a replay.
  function tick() {
    if (ui.replay !== null) { updateReplayBar(); return; }
    if (ui.game !== null) {
      applySave(autosaveAction({
        phase: ui.game.state.phase, due: autosaveDue(performance.now(), lastSave),
      }));
    }
  }

  function updateReplayBar() {
    const player = ui.replay;
    if (player.done === true && matchShown === null) {
      const expected = typeof player.expected === 'string' ? player.expected : null;
      matchShown = expected === null ? null : ui.game.hash() === expected;
    }
    const text = replayStatusText(ui.game.state, matchShown);
    if (replayText.textContent !== text) replayText.textContent = text;
  }

  function continueGame() {
    const res = book.read();
    if (!res.ok) {
      // A broken save is ignored with a message and does not come back.
      book.clear();
      refreshContinue();
      toast(res.missing === true ? 'There is no saved game.' : `Saved game: ${res.error}`);
      return;
    }
    menu.hide();
    useGame(res.game, { paused: true }); // exactly where it was saved, paused
  }

  function startReplay(text) {
    const res = openReplay(text); // never throws, a damaged text is refused
    if (!res.ok) {
      toast(`Replay: ${res.error}`);
      return false;
    }
    beforeReplay = ui.game;
    finished = null;
    matchShown = null;
    menu.hide(); // the menu may have paused the game; the replay plays at once
    Object.assign(ui, {
      game: res.player.game, // window.td.game is the game on the screen
      replay: res.player, readOnly: true, // nothing the player does may act here
      selectedType: null, panelTowerId: null, previewCell: null, paused: false,
    });
    bannerEl.hidden = true;
    replayBar.hidden = false;
    reset();
    refreshControls();
    return true;
  }

  function exitReplay() {
    if (ui.replay === null) return;
    ui.replay = null;
    ui.readOnly = false;
    matchShown = null;
    replayBar.hidden = true;
    if (beforeReplay === null) makeGame(); // nothing to go back to: a new game
    else {
      ui.game = beforeReplay;
      beforeReplay = null;
      ui.paused = true;
      reset();
    }
    refreshControls();
    menu.show(true);
  }

  function replayOf(game) {
    try { return exportReplay(game); } catch { return null; }
  }

  function watch() {
    if (finished === null) return;
    const text = replayOf(finished);
    if (text === null) toast('The replay could not be made.');
    else startReplay(text);
  }

  function copyReplay() {
    if (finished === null) return;
    const text = replayOf(finished);
    if (text === null) { toast('The replay could not be made.'); return; }
    const done = () => toast('Replay copied.');
    // No clipboard permission: the text goes into the menu field to copy by hand.
    const fallback = () => {
      menu.show(true);
      menu.fillReplayInput(text);
      toast('Copying is blocked here: the replay text is in the field.');
    };
    try {
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback);
      else fallback();
    } catch {
      fallback();
    }
  }

  function showBanner(phase) {
    finished = ui.game;
    bannerMsg.textContent = bannerTitle(phase, ui.game.state);
    bannerStats.textContent = '';
    for (const line of bannerLines(ui.game.state)) {
      const div = document.createElement('div');
      div.textContent = line; // numbers only, but never innerHTML
      bannerStats.append(div);
    }
    bannerEl.hidden = false;
    book.clear(); // a finished game deletes the save
    refreshContinue();
  }

  onBtn(continueBtn, continueGame);
  onBtn(watchBtn, watch);
  onBtn(copyBtn, copyReplay);
  onBtn($('replay-exit'), exitReplay);
  onBtn(replayGo, () => {
    if (startReplay(replayInput.value)) replayInput.value = '';
  });
  replayInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); replayGo.click(); }
  });

  refreshContinue();

  return { tick, saveNow, continueGame, startReplay, exitReplay, showBanner, refreshContinue };
}