// Which game is on the screen, whether it may be saved and whether the player
// may act. This is the one place those rules live, and it needs no page: every
// transition is a plain method and every effect the page must perform is
// returned as data, so a test can walk whole sequences (open the page with a
// save, reload, continue, replay to the end, play again) in Node. The DOM
// side (session.js, main.js) only carries out what comes back. The texts of
// the banner and the replay bar live here too: they belong to the same rules.

// The pasted replay text: line breaks of any kind become \n and spaces or line
// breaks at the ends are dropped, so a text copied from anywhere reaches the
// strict reader of src/save.js unchanged. Never throws.
export function normalizeReplayText(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').trim();
}

export class Stage {
  constructor() {
    this.game = null; // the game on the screen, or null before the first one
    this.backdrop = null; // the game behind the menu that nobody started
    this.replay = null; // the running replay player, null outside a replay
    this.beforeReplay = null; // the game the replay was started from
    this.finished = null; // the finished game #watch and #copy-replay use
    this.started = new WeakSet(); // games the player really started: savable
  }

  // May the player act on the screen? Only outside a replay.
  canAct() {
    return this.replay === null;
  }

  // May the game on the screen be saved? Only a game the player really
  // started (not the backdrop behind the menu, not a finished game, not a
  // replay), and never while a replay is on.
  canSave() {
    return this.replay === null && this.game !== null && this.started.has(this.game);
  }

  // The game behind the menu that nobody started: on the screen for the loop
  // to draw, but never saved and never acted on as "the player's game".
  setBackdrop(game) {
    this.backdrop = game;
    this.game = game;
    this.replay = null;
    this.beforeReplay = null;
  }

  // A game the player started: Play, Continue, the editor's Play, "Play
  // again". Any replay ends here, completely.
  startGame(game) {
    this.replay = null;
    this.beforeReplay = null;
    this.finished = null;
    this.game = game;
    this.started.add(game);
    return game;
  }

  // The autosave for the game on the screen right now: 'skip', 'write' or
  // 'delete'. A replay and a game nobody started always give 'skip'.
  saveAction({ due = false } = {}) {
    if (!this.canSave()) return 'skip';
    const phase = this.game.state != null ? this.game.state.phase : 'build';
    if (phase === 'won' || phase === 'lost') return due ? 'delete' : 'skip';
    return due ? 'write' : 'skip';
  }

  // The game on the screen reached its end. Outside a replay: the banner
  // shows and the save is deleted (the game is no longer savable). During a
  // replay nothing changes and nothing is returned for the banner: the
  // replay bar says the result, and the player's save stays.
  gameEnded(phase) {
    if (this.replay !== null || this.game === null) return { banner: false };
    if (phase !== 'won' && phase !== 'lost') return { banner: false };
    this.started.delete(this.game);
    this.finished = this.game;
    return { banner: true, phase };
  }

  // A replay begins on the screen. The game it was started from waits behind
  // it; a replay started during another replay keeps the first game to go
  // back to, so replays never stack.
  startReplay(player) {
    if (player == null || typeof player !== 'object') return false;
    this.beforeReplay = this.replay === null ? this.game : this.beforeReplay;
    this.replay = player;
    this.game = player.game;
    return true;
  }

  // Leaves the replay, whatever the reason: it is over completely. `{ game }`
  // is the game to put on the screen (null: the page makes a new one) and
  // `paused` says whether it waits for the player. Null outside a replay.
  // The backdrop is not a way back: a replay started over it leaves to a new
  // game the player really started, never to the phantom behind the menu.
  endReplay() {
    if (this.replay === null) return null;
    const back = this.beforeReplay;
    this.replay = null;
    this.beforeReplay = null;
    if (back == null || back === this.backdrop) {
      this.game = null;
      return { game: null, paused: false };
    }
    this.game = back;
    return { game: back, paused: true };
  }
}

// --- the texts of the banner and the replay bar -------------------------------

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