// Starts the page: builds the tower buttons, keeps the shared UI state, wires
// the menu, the session (autosave, continue, replay), the editor, the panel
// and the input, and starts the loop of loop.js (one frame: ticks, events,
// effects, HUD and drawing). UI code: DOM, Math.random and performance.now
// are fine here. Game state changes only through game.command and game.step.

import { Game } from '../game.js';
import { MAPS } from '../maps.js';
import { cloneMap, mapFromHash } from './editmap.js';
import { FixedClock } from '../clock.js';
import { TOWERS } from '../data.js';
import { computeLayout, cellCenter, pixelToCell } from './view.js';
import { nextSpeed } from './hud.js';
import { createFx } from './fx.js';
import { createTowerButtons } from './towerbuttons.js';
import { createPanel } from './panel.js';
import { wireInput } from './input.js';
import { createEditor } from './editor.js';
import { createMenu } from './menu.js';
import { createSession, SaveBook, randomSeed } from './session.js';
import { Stage } from './stage.js';
import { createLoop, createVisuals } from './loop.js';
import { createGameSound } from './soundui.js';

// #map=CODE in the address starts the game at once on that map; a bad code
// opens the menu with the reason and the normal first map.
const fromHash = mapFromHash(window.location.hash);
const hashMap = fromHash !== null && fromHash.ok ? fromHash.map : null;
const TOAST_MS = 2000; // refused actions show for about 2 seconds
const TOWER_TYPES = Object.keys(TOWERS); // keys 1 to 6 pick these, in order

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const startBtn = $('start');
const pauseBtn = $('pause');
const speedBtn = $('speed');
const againBtn = $('again');
const bannerEl = $('banner');
const replayBarEl = $('replay-bar');
const toastEl = $('toast');

// The shared UI state (panel.js, input.js, towerbuttons.js, session.js and
// loop.js read and write it). `game` is replaced by "Play again", by
// "Continue" and by a replay, and window.td.game always sees the one that is
// on the screen. Which game is on the screen, whether it may be saved and
// whether the player may act are decided by the stage (stage.js); `replay`
// and `readOnly` here only mirror it for the other UI parts.
const ui = {
  game: null, paused: false, speed: 1, selectedType: null,
  panelTowerId: null, previewCell: null, replay: null, readOnly: false,
};
const stage = new Stage();

// localStorage can be blocked (private mode); every use is guarded.
let store = null;
try { store = window.localStorage; } catch { /* blocked: no autosave */ }

// Sound: engine, AudioContext at the first gesture, the #sound button and the
// window.td.sound entry, all kept in soundui.js. `toggleSound` is the M key.
const { sound, toggle: toggleSound, td: soundTd } = createGameSound({ ui });

const clock = new FixedClock({ tickRate: 60, maxTicks: 30 });
const fx = createFx();
const visuals = createVisuals();
let layout = { cell: 0, ox: 0, oy: 0 };
let cssW = 0;
let cssH = 0;
let currentMap = hashMap ?? MAPS[0]; // the map "Play again" starts from

// --- buttons and shared state -------------------------------------------------

const towerButtons = createTowerButtons({ ui, towerTypes: TOWER_TYPES });
const { chooseType } = towerButtons;

function togglePause() { ui.paused = !ui.paused; refreshControls(); }

function cycleSpeed() {
  ui.speed = nextSpeed(ui.speed);
  refreshControls();
}

// The pause and speed buttons say what they do, and the building controls are
// off during a replay while pause, speed and sound stay.
function refreshControls() {
  pauseBtn.textContent = ui.paused ? 'Resume' : 'Pause';
  pauseBtn.setAttribute('aria-label', ui.paused ? 'Resume the game' : 'Pause the game');
  pauseBtn.title = ui.paused ? 'Resume the game (Space)' : 'Pause the game (Space)';
  speedBtn.textContent = `${ui.speed}x`;
  speedBtn.setAttribute('aria-label', `Game speed: ${ui.speed}x`);
  speedBtn.title = `Game speed: ${ui.speed}x (F)`;
  startBtn.disabled = ui.readOnly;
}

function startWave() {
  if (ui.readOnly) return;
  const res = ui.game.command({ type: 'startWave' });
  if (!res.ok) { toast(res.error); sound.play('refused'); }
  else sound.play('wave-start');
}

// A click with a real pointer drops the focus, so a later Space acts once.
function onRealClick(btn, fn) {
  btn.addEventListener('click', (ev) => {
    if (ev.detail > 0) btn.blur();
    fn();
  });
}
onRealClick(startBtn, startWave);
onRealClick(pauseBtn, togglePause);
onRealClick(speedBtn, cycleSpeed);
onRealClick(againBtn, () => { menu.hide(); newGame(currentMap); });

// The game pauses by itself while the page is hidden and the autosave is
// written there. Coming back, the clock starts fresh: no time jumped ahead.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ui.paused = true; refreshControls(); session.saveNow(); }
  else { loop.wake(); }
});

// --- toast --------------------------------------------------------------------

let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, TOAST_MS);
}

// --- the game on the screen ----------------------------------------------------

// A clean screen for a new game on the screen: nothing of the old one is left
// (effects, animations, banner, toast, clock). It never touches game.state.
function resetScreen() {
  loop.reset();
  bannerEl.hidden = true;
  toastEl.hidden = true;
}

// Puts whatever game the stage says is on the screen into the shared UI and
// gives it a clean screen: every replay ends here, the banner and the replay
// bar go, and the layout fits the map now on the screen.
function applyGame(game, { paused = false } = {}) {
  ui.game = game;
  ui.replay = stage.replay;
  ui.readOnly = !stage.canAct();
  ui.selectedType = null;
  ui.panelTowerId = null;
  ui.previewCell = null;
  ui.paused = paused;
  bannerEl.hidden = true;
  replayBarEl.hidden = true;
  resetScreen();
  refreshControls();
  resize();
  loop.updateHud();
  towerButtons.update();
}

// Puts a game the player started on the screen: a new one, the saved one
// ("Continue"), the editor's or "Play again"'s. Any replay ends completely.
function useGame(game, { paused = false } = {}) {
  stage.startGame(game);
  currentMap = game.map;
  applyGame(game, { paused });
}

function newGame(map, seed = randomSeed()) {
  useGame(new Game({ map: cloneMap(map), seed }), { paused: false });
}

function tryBuild(c, r) {
  if (ui.readOnly) return;
  const res = ui.game.command({ type: 'build', tower: ui.selectedType, c, r });
  if (!res.ok) { toast(res.error); sound.play('refused'); return; }
  sound.play('build');
  ui.previewCell = null; // the built tower takes the preview's place
}

// --- size and layout -------------------------------------------------------------

// The canvas, not #map: during a replay the replay bar takes a row of its
// own, so the canvas is smaller than #map and the layout must fit the canvas.
function resize() {
  const rect = canvas.getBoundingClientRect();
  cssW = Math.max(0, Math.floor(rect.width));
  cssH = Math.max(0, Math.floor(rect.height));
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout = computeLayout(cssW, cssH, ui.game.grid.cols, ui.game.grid.rows);
}

new ResizeObserver(resize).observe(canvas);
window.addEventListener('resize', resize);

function cellToClient(c, r) {
  const rect = canvas.getBoundingClientRect();
  const p = cellCenter(layout, c, r);
  return { x: rect.left + p.x, y: rect.top + p.y };
}

function clientToCell(x, y) {
  const rect = canvas.getBoundingClientRect();
  return pixelToCell(layout, ui.game.grid.cols, ui.game.grid.rows, x - rect.left, y - rect.top);
}

window.td = {
  get game() { return ui.game; },
  cellToClient,
  clientToCell,
  particles: visuals.particles,
  sound: soundTd,
};

// --- menu, session, editor, panel and input ----------------------------------------

const menu = createMenu({
  ui,
  toast,
  actions: {
    setPaused: (v) => { ui.paused = v; refreshControls(); },
    refreshContinue: () => session.refreshContinue(),
    play: (map, seed) => { menu.hide(); newGame(map, seed); },
    edit: () => { editor.open(); menu.hideForOverlay(); },
  },
});

const session = createSession({
  ui, stage, toast,
  book: new SaveBook(store),
  menu,
  useGame,
  makeGame: () => newGame(currentMap),
  reset: resetScreen,
  resize,
  refreshControls,
});

const editor = createEditor({
  ui,
  setPaused: (v) => { ui.paused = v; refreshControls(); },
  getBaseMap: () => ui.game.map,
  onPlay: (map) => { editor.close(); menu.hide(); newGame(map); },
  onClosed: () => menu.showAfterOverlay(),
});

const panel = createPanel({
  ui, toast, cellToClient, getLayout: () => layout, playSound: sound.play,
});

wireInput({
  ui, canvas, towerTypes: TOWER_TYPES, clientToCell,
  // While the menu or the editor is in use, no game key does anything.
  blocked: () => menu.isOpen() || editor.isOpen(),
  actions: {
    chooseType, tryBuild, startWave, togglePause, cycleSpeed, toggleSound,
    upgrade: panel.doUpgrade, sell: panel.doSell,
  },
});

const loop = createLoop({
  ui, clock, canvas, ctx, fx, visuals, sound, toast, session, towerButtons, panel,
  chooseType,
  hud: {
    money: $('money'), lives: $('lives'), wave: $('wave'), next: $('next'),
  },
  getLayout: () => layout,
  getSize: () => ({ w: cssW, h: cssH }),
});

// --- start -----------------------------------------------------------------------------

if (hashMap !== null) {
  // The address starts the game at once: it is the player's game, saveable.
  newGame(currentMap);
  // The same map as in the address, so the menu shows it as chosen.
  menu.select(MAPS.findIndex(
    (m) => m.name === hashMap.name && m.tiles.join('|') === hashMap.tiles.join('|'),
  ));
} else {
  // The page opens with a game nobody started behind the menu: it is drawn,
  // but the stage knows it is not the player's, so it is never saved (a real
  // save survives the reload) and #continue only shows a save that is there.
  stage.setBackdrop(new Game({ map: cloneMap(currentMap), seed: randomSeed() }));
  applyGame(stage.game, { paused: false });
  menu.show(false);
  if (fromHash !== null) toast(`Map link: ${fromHash.error}`);
}
refreshControls();
requestAnimationFrame(loop.frame);