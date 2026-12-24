// Starts the page: builds the tower buttons, wires the input, runs the
// game loop (requestAnimationFrame + FixedClock) and calls the renderer.
// UI code: DOM, Math.random and performance.now are fine here. The game
// state is only ever changed through game.command and game.step.

import { Game } from '../game.js';
import { MAPS } from '../maps.js';
import { FixedClock } from '../clock.js';
import { TOWERS } from '../data.js';
import { computeLayout, cellCenter, pixelToCell } from './view.js';
import { renderFrame } from './render.js';

const MAP = MAPS[0]; // the first map for now
const SEED = 1;
const TRACER_TTL = 5;
const FLASH_TTL = 8;
const BOLT_TTL = 8;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const mapEl = document.getElementById('map');
const moneyEl = document.getElementById('money');
const livesEl = document.getElementById('lives');
const waveEl = document.getElementById('wave');
const startBtn = document.getElementById('start');
const bannerEl = document.getElementById('banner');
const bannerMsg = document.getElementById('banner-msg');
const againBtn = document.getElementById('again');
const toastEl = document.getElementById('toast');
const towersEl = document.getElementById('towers');

let game = newGame();
const clock = new FixedClock({ tickRate: 60, maxTicks: 30 });
let layout = { cell: 0, ox: 0, oy: 0 };
let cssW = 0;
let cssH = 0;
let selected = null; // chosen tower type, stays chosen after a build
let prevPos = new Map(); // enemy id -> { x, y } at the previous tick
const fx = { flashes: [], bolts: [], tracers: [] };

function newGame() {
  return new Game({ map: MAP, seed: SEED });
}

// --- buttons ---------------------------------------------------------------

const buttons = [];
for (const type of Object.keys(TOWERS)) {
  const def = TOWERS[type];
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'tower-btn';
  btn.dataset.tower = type;
  const name = document.createElement('span');
  name.className = 'tower-name';
  name.textContent = def.name;
  const cost = document.createElement('span');
  cost.className = 'tower-cost';
  cost.textContent = String(def.levels[0].cost);
  btn.append(name, cost);
  btn.addEventListener('click', () => {
    selected = type;
    updateButtons();
  });
  towersEl.append(btn);
  buttons.push(btn);
}

function updateButtons() {
  const money = game.state.money;
  for (const btn of buttons) {
    const type = btn.dataset.tower;
    btn.classList.toggle('selected', selected === type);
    btn.classList.toggle('poor', money < TOWERS[type].levels[0].cost);
  }
}

startBtn.addEventListener('click', () => {
  const res = game.command({ type: 'startWave' });
  if (!res.ok) toast(res.error);
});

againBtn.addEventListener('click', () => {
  game = newGame();
  clock.reset();
  selected = null;
  prevPos = new Map();
  fx.flashes.length = 0;
  fx.bolts.length = 0;
  fx.tracers.length = 0;
  bannerEl.hidden = true;
  toastEl.hidden = true;
  updateButtons();
});

// --- toast ------------------------------------------------------------------

let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2500);
}

// --- input ------------------------------------------------------------------

canvas.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  const cellRC = clientToCell(ev.clientX, ev.clientY);
  if (cellRC === null) return;
  if (selected === null) {
    toast('Choose a tower button first.');
    return;
  }
  const res = game.command({ type: 'build', tower: selected, c: cellRC.c, r: cellRC.r });
  if (!res.ok) toast(res.error);
  updateButtons();
});

// --- size and layout ----------------------------------------------------------

function resize() {
  const rect = mapEl.getBoundingClientRect();
  cssW = Math.max(0, Math.floor(rect.width));
  cssH = Math.max(0, Math.floor(rect.height));
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  layout = computeLayout(cssW, cssH, game.grid.cols, game.grid.rows);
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
  return pixelToCell(layout, game.grid.cols, game.grid.rows, x - rect.left, y - rect.top);
}

window.td = {
  get game() {
    return game;
  },
  cellToClient,
  clientToCell,
};

// --- game loop ----------------------------------------------------------------

function savePositions() {
  prevPos = new Map();
  for (const e of game.state.enemies) prevPos.set(e.id, { x: e.x, y: e.y });
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === 'shot') {
      fx.tracers.push({ x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, kind: ev.kind, ttl: TRACER_TTL });
    } else if (ev.type === 'hit') {
      fx.flashes.push({ x: ev.x, y: ev.y, radius: ev.radius, kind: ev.kind, ttl: FLASH_TTL });
    } else if (ev.type === 'chain') {
      fx.bolts.push({ points: ev.points, ttl: BOLT_TTL });
    } else if (ev.type === 'won' || ev.type === 'lost') {
      bannerMsg.textContent = ev.type === 'won'
        ? `You won! All ${game.state.waves.length} waves cleared.`
        : 'Defeated. The enemies broke through.';
      bannerEl.hidden = false;
    }
  }
}

function tickFx() {
  for (const list of [fx.flashes, fx.bolts, fx.tracers]) {
    for (const f of list) f.ttl -= 1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].ttl <= 0) list.splice(i, 1);
    }
  }
}

function updateHud() {
  const st = game.state;
  moneyEl.textContent = String(st.money);
  livesEl.textContent = String(st.lives);
  waveEl.textContent = `${st.wave}/${st.waves.length}`;
}

let lastTime = performance.now();

function frame(now) {
  const elapsed = now - lastTime;
  lastTime = now;
  const ticks = clock.advance(elapsed, 1);
  for (let i = 0; i < ticks; i++) {
    savePositions();
    handleEvents(game.step());
  }
  tickFx();
  updateHud();
  updateButtons();
  renderFrame(ctx, cssW, cssH, layout, game.grid, game.state, fx, clock.alpha, prevPos);
  requestAnimationFrame(frame);
}

resize();
updateHud();
updateButtons();
requestAnimationFrame(frame);