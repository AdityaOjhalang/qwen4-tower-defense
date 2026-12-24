// Starts the page: builds the tower buttons, keeps the shared UI state, runs
// the game loop (requestAnimationFrame + FixedClock) and calls the renderer,
// panel, input and effects. UI code: DOM, Math.random and performance.now are
// fine here. Game state changes only through game.command and game.step.

import { Game } from '../game.js';
import { MAPS } from '../maps.js';
import { FixedClock } from '../clock.js';
import { TOWERS } from '../data.js';
import { computeLayout, cellCenter, pixelToCell } from './view.js';
import { renderFrame } from './render.js';
import { nextSpeed, nextWaveText, waveClearText } from './hud.js';
import { createFx, addEventFx, tickFx, clearFx } from './fx.js';
import { Particles } from './particles.js';
import { createTerrainCache } from './terrain.js';
import { createTowerAnims } from './towers.js';
import { createEnemyAnims } from './enemies.js';
import { createScreenFx, onFxEvent, updateScreenFx } from './effects.js';
import { createTowerButtons } from './towerbuttons.js';
import { createPanel } from './panel.js';
import { wireInput } from './input.js';

const MAP = MAPS[0]; // the first map for now
const SEED = 1;
const TOAST_MS = 2000; // refused actions show for about 2 seconds
const TOWER_TYPES = Object.keys(TOWERS); // keys 1 to 6 pick these, in order

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const mapEl = $('map');
const moneyEl = $('money');
const livesEl = $('lives');
const waveEl = $('wave');
const nextEl = $('next');
const startBtn = $('start');
const pauseBtn = $('pause');
const speedBtn = $('speed');
const bannerEl = $('banner');
const bannerMsg = $('banner-msg');
const againBtn = $('again');
const toastEl = $('toast');

// The shared UI state (panel.js and input.js read and write it). `game` is
// replaced by "Play again"; window.td.game always sees the new one.
const ui = {
  game: null,
  paused: false,
  speed: 1,
  selectedType: null, // chosen tower type, stays chosen after a build
  panelTowerId: null, // tower shown in #panel, null when closed
  previewCell: null, // cell the build preview sits on (mouse hover or touch)
};
ui.game = new Game({ map: MAP, seed: SEED });

const clock = new FixedClock({ tickRate: 60, maxTicks: 30 });
let layout = { cell: 0, ox: 0, oy: 0 };
let cssW = 0;
let cssH = 0;
let prevPos = new Map(); // enemy id -> { x, y } at the previous tick
let lastTime = performance.now();
const fx = createFx();

// Everything that lives only in the UI, never in game.state: particles, the
// cached terrain, animation state, screen shake, leak flash, effect clock.
const particles = new Particles(400);
const terrain = createTerrainCache();
const towerAnims = createTowerAnims();
const enemyAnims = createEnemyAnims();
const screen = createScreenFx();
let visTime = 0; // real seconds the effects run on; frozen while paused
let fxCarry = 0; // leftover time for the frame-based fx lists
const reduced = { on: false };
try {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduced.on = mq.matches;
  mq.addEventListener('change', (ev) => { reduced.on = ev.matches; });
} catch { /* no matchMedia: full motion */ }

// --- buttons ---------------------------------------------------------------

const towerButtons = createTowerButtons({ ui, towerTypes: TOWER_TYPES });
const { chooseType } = towerButtons;

function startWave() {
  const res = ui.game.command({ type: 'startWave' });
  if (!res.ok) toast(res.error);
}

function togglePause() { ui.paused = !ui.paused; updatePauseBtn(); }

function updatePauseBtn() { pauseBtn.textContent = ui.paused ? 'Resume' : 'Pause'; }

function cycleSpeed() {
  ui.speed = nextSpeed(ui.speed);
  speedBtn.textContent = `${ui.speed}x`;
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
onRealClick(againBtn, playAgain);

// The game pauses by itself while the page is hidden. Coming back, the
// clock starts fresh, so no time jumped ahead while the page was hidden.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ui.paused = true; updatePauseBtn(); }
  else { clock.reset(); lastTime = performance.now(); }
});

function playAgain() {
  ui.game = new Game({ map: MAP, seed: SEED });
  clock.reset();
  Object.assign(ui, {
    selectedType: null, panelTowerId: null, previewCell: null,
    paused: false, speed: 1,
  });
  prevPos = new Map();
  clearFx(fx);
  particles.clear();
  towerAnims.clear();
  enemyAnims.clear();
  screen.shake = 0; screen.flash = 0; visTime = 0; fxCarry = 0;
  bannerEl.hidden = true;
  toastEl.hidden = true;
  updatePauseBtn();
  speedBtn.textContent = `${ui.speed}x`;
  towerButtons.update();
}

// --- toast ------------------------------------------------------------------

let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, TOAST_MS);
}

// --- building -----------------------------------------------------------------

function tryBuild(c, r) {
  const res = ui.game.command({ type: 'build', tower: ui.selectedType, c, r });
  if (!res.ok) { toast(res.error); return; }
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
  get game() { return ui.game; },
  cellToClient,
  clientToCell,
  particles,
};

// --- panel and input -----------------------------------------------------------

const panel = createPanel({ ui, toast, cellToClient, getLayout: () => layout });
wireInput({
  ui, canvas, towerTypes: TOWER_TYPES, clientToCell,
  actions: {
    chooseType, tryBuild, startWave, togglePause, cycleSpeed,
    upgrade: panel.doUpgrade, sell: panel.doSell,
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
      if (ev.type === 'shot') towerAnims.onShot(ev);
      onFxEvent(screen, particles, ev, reduced.on ? 0.3 : 1);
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
      overlay.selected = { c: t.c, r: t.r,
        range: TOWERS[t.type].levels[t.level - 1].range, color: TOWERS[t.type].color };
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
  const running = !ui.paused;
  const dt = Math.min(0.05, Math.max(0, elapsed / 1000)); // real seconds
  const ticks = clock.advance(elapsed, running ? ui.speed : 0);
  for (let i = 0; i < ticks; i++) {
    savePositions();
    handleEvents(ui.game.step());
  }
  towerAnims.sync(ui.game.state.towers);
  if (running) {
    // Effects run on real time and freeze while paused.
    visTime += dt;
    particles.update(dt);
    fxCarry += dt;
    let aged = 0;
    while (fxCarry >= 1 / 60 && aged < 4) { tickFx(fx); fxCarry -= 1 / 60; aged += 1; }
    if (aged === 4) fxCarry = 0; // never save up a backlog
    updateScreenFx(screen, dt, reduced.on);
    towerAnims.update(dt);
    enemyAnims.update(dt, ui.game.state.enemies, prevPos);
  }
  updateHud();
  towerButtons.update();
  panel.update();
  renderFrame(ctx, cssW, cssH, layout, ui.game.grid, ui.game.state, fx,
    clock.alpha, prevPos, buildOverlay(), {
      terrain, particles, towerAnims, enemyAnims,
      time: visTime, screen,
      placing: ui.selectedType !== null,
      dpr: window.devicePixelRatio || 1,
    });
  requestAnimationFrame(frame);
}

resize();
updateHud();
towerButtons.update();
updatePauseBtn();
speedBtn.textContent = `${ui.speed}x`;
requestAnimationFrame(frame);