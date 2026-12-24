// Starts the page: builds the tower buttons, keeps the shared UI state, runs
// the game loop (requestAnimationFrame + FixedClock) and calls the renderer,
// the panel (panel.js), the input (input.js) and the effects (fx.js). UI
// code: DOM, Math.random and performance.now are fine here. The game state
// is only ever changed through game.command and game.step.

import { Game } from '../game.js';
import { MAPS } from '../maps.js';
import { FixedClock } from '../clock.js';
import { TOWERS } from '../data.js';
import { computeLayout, cellCenter, pixelToCell } from './view.js';
import { renderFrame } from './render.js';
import { nextSpeed, nextWaveText, waveClearText } from './hud.js';
import { createFx, addEventFx, tickFx, clearFx } from './fx.js';
import { createTowerButtons } from './towerbuttons.js';
import { createPanel } from './panel.js';
import { wireInput } from './input.js';

const MAP = MAPS[0]; // the first map for now
const SEED = 1;
const TOAST_MS = 2000; // refused actions show for about 2 seconds
const TOWER_TYPES = Object.keys(TOWERS); // keys 1 to 6 pick these, in order

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const mapEl = document.getElementById('map');
const moneyEl = document.getElementById('money');
const livesEl = document.getElementById('lives');
const waveEl = document.getElementById('wave');
const nextEl = document.getElementById('next');
const startBtn = document.getElementById('start');
const pauseBtn = document.getElementById('pause');
const speedBtn = document.getElementById('speed');
const bannerEl = document.getElementById('banner');
const bannerMsg = document.getElementById('banner-msg');
const againBtn = document.getElementById('again');
const toastEl = document.getElementById('toast');

// The shared UI state: the modules (panel.js, input.js) read and write it.
// `game` is replaced by "Play again"; window.td.game always sees the new one.
const ui = {
  game: null,
  paused: false,
  speed: 1,
  selectedType: null, // chosen tower type, stays chosen after a build
  panelTowerId: null, // tower shown in #panel, null when closed
  previewCell: null, // cell the build preview sits on (mouse hover or touch)
};
ui.game = newGame();

const clock = new FixedClock({ tickRate: 60, maxTicks: 30 });
let layout = { cell: 0, ox: 0, oy: 0 };
let cssW = 0;
let cssH = 0;
let prevPos = new Map(); // enemy id -> { x, y } at the previous tick
let lastTime = performance.now();
const fx = createFx();

function newGame() {
  return new Game({ map: MAP, seed: SEED });
}

// --- buttons ---------------------------------------------------------------

const towerButtons = createTowerButtons({ ui, towerTypes: TOWER_TYPES });
const { chooseType } = towerButtons;

function startWave() {
  const res = ui.game.command({ type: 'startWave' });
  if (!res.ok) toast(res.error);
}
startBtn.addEventListener('click', (ev) => {
  if (ev.detail > 0) startBtn.blur();
  startWave();
});

function togglePause() {
  ui.paused = !ui.paused;
  updatePauseBtn();
}
function updatePauseBtn() {
  pauseBtn.textContent = ui.paused ? 'Resume' : 'Pause';
}
function cycleSpeed() {
  ui.speed = nextSpeed(ui.speed);
  speedBtn.textContent = `${ui.speed}x`;
}
pauseBtn.addEventListener('click', (ev) => {
  if (ev.detail > 0) pauseBtn.blur();
  togglePause();
});
speedBtn.addEventListener('click', (ev) => {
  if (ev.detail > 0) speedBtn.blur();
  cycleSpeed();
});

// The game pauses by itself while the page is hidden. Coming back, the
// clock starts fresh, so no time jumped ahead while the page was hidden.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    ui.paused = true;
    updatePauseBtn();
  } else {
    clock.reset();
    lastTime = performance.now();
  }
});

againBtn.addEventListener('click', (ev) => {
  if (ev.detail > 0) againBtn.blur();
  ui.game = newGame();
  clock.reset();
  ui.selectedType = null;
  ui.panelTowerId = null;
  ui.previewCell = null;
  ui.paused = false;
  ui.speed = 1;
  prevPos = new Map();
  clearFx(fx);
  bannerEl.hidden = true;
  toastEl.hidden = true;
  updatePauseBtn();
  speedBtn.textContent = `${ui.speed}x`;
  towerButtons.update();
});

// --- toast ------------------------------------------------------------------

let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, TOAST_MS);
}

// --- building -----------------------------------------------------------------

function tryBuild(c, r) {
  const res = ui.game.command({ type: 'build', tower: ui.selectedType, c, r });
  if (!res.ok) {
    toast(res.error);
    return;
  }
  ui.previewCell = null; // the built tower takes the preview's place
}

// --- size and layout ----------------------------------------------------------

function resize() {
  const rect = mapEl.getBoundingClientRect();
  cssW = Math.max(0, Math.floor(rect.width));
  cssH = Math.max(0, Math.floor(rect.height));
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout = computeLayout(cssW, cssH, ui.game.grid.cols, ui.game.grid.rows);
}

new ResizeObserver(resize).observe(mapEl);
window.addEventListener('resize', resize);

// --- cell <-> client ---------------------------------------------------------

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
  get game() {
    return ui.game;
  },
  cellToClient,
  clientToCell,
};

// --- panel and input -----------------------------------------------------------

const panel = createPanel({ ui, toast, cellToClient, getLayout: () => layout });
wireInput({
  ui,
  canvas,
  towerTypes: TOWER_TYPES,
  clientToCell,
  actions: {
    chooseType,
    tryBuild,
    startWave,
    togglePause,
    cycleSpeed,
    upgrade: panel.doUpgrade,
    sell: panel.doSell,
  },
});

// --- game loop ----------------------------------------------------------------

function savePositions() {
  prevPos = new Map();
  for (const e of ui.game.state.enemies) prevPos.set(e.id, { x: e.x, y: e.y });
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === 'waveClear') {
      toast(waveClearText(ev.wave, ev.bonus));
    } else if (ev.type === 'won' || ev.type === 'lost') {
      bannerMsg.textContent = ev.type === 'won'
        ? `You won! All ${ui.game.state.waves.length} waves cleared.`
        : 'Defeated. The enemies broke through.';
      bannerEl.hidden = false;
      ui.panelTowerId = null;
      chooseType(null);
    } else {
      addEventFx(fx, ev); // shot, hit, chain; anything else is ignored
    }
  }
}

function updateHud() {
  const st = ui.game.state;
  moneyEl.textContent = String(st.money);
  livesEl.textContent = String(st.lives);
  waveEl.textContent = `${st.wave}/${st.waves.length}`;
  const next = nextWaveText(st.waves, st.wave);
  if (nextEl.textContent !== next) nextEl.textContent = next;
}

// The range of the tower in the panel, and the build preview, drawn on the map.
function buildOverlay() {
  const overlay = { selected: null, preview: null };
  if (ui.panelTowerId !== null) {
    const t = ui.game.state.towers.find((x) => x.id === ui.panelTowerId);
    if (t) {
      const def = TOWERS[t.type];
      overlay.selected = {
        c: t.c, r: t.r,
        range: def.levels[t.level - 1].range,
        color: def.color,
      };
    }
  }
  if (ui.selectedType !== null && ui.previewCell !== null) {
    overlay.preview = {
      c: ui.previewCell.c, r: ui.previewCell.r,
      type: ui.selectedType,
      range: TOWERS[ui.selectedType].levels[0].range,
      ok: ui.game.grid.isBuildable(ui.previewCell.c, ui.previewCell.r),
    };
  }
  return overlay;
}

function frame(now) {
  const elapsed = now - lastTime;
  lastTime = now;
  const ticks = clock.advance(elapsed, ui.paused ? 0 : ui.speed);
  for (let i = 0; i < ticks; i++) {
    savePositions();
    handleEvents(ui.game.step());
  }
  tickFx(fx);
  updateHud();
  towerButtons.update();
  panel.update();
  renderFrame(ctx, cssW, cssH, layout, ui.game.grid, ui.game.state, fx,
    clock.alpha, prevPos, buildOverlay());
  requestAnimationFrame(frame);
}

resize();
updateHud();
towerButtons.update();
updatePauseBtn();
speedBtn.textContent = `${ui.speed}x`;
requestAnimationFrame(frame);