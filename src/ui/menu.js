// The start menu (#menu): a small drawn picture of every map to choose from,
// the seed field, Play, Continue, Edit map, Load replay and Resume. DOM code;
// the rules that need no page (the seed, the save, the replay) live in
// session.js. Map names and pasted texts come from strangers and only ever
// go into textContent, .value or aria-label, never into HTML.

import { MAPS } from '../maps.js';
import { createTerrainCache, ensureTerrain } from './terrain.js';
import { randomSeed, parseSeed } from './session.js';

const PIC_W = 96; // the biggest picture width in css pixels
const PIC_H = 60; // and height

// A small picture of one map, drawn with the same terrain code the game uses
// and sharp on high-dpi screens. The canvas keeps its own size in style.
function makePicture(map) {
  const cols = map.tiles[0].length;
  const rows = map.tiles.length;
  const cell = Math.max(2, Math.floor(Math.min(PIC_W / cols, PIC_H / rows)));
  const dpr = window.devicePixelRatio || 1;
  const grid = {
    cols, rows,
    tile: (c, r) => (c >= 0 && r >= 0 && c < cols && r < rows ? map.tiles[r][c] : null),
  };
  const canvas = ensureTerrain(createTerrainCache(), grid, { cell, ox: 0, oy: 0 }, dpr);
  canvas.className = 'map-pic';
  canvas.style.width = `${cols * cell}px`;
  canvas.style.height = `${rows * cell}px`;
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}

export function createMenu({ ui, toast, actions }) {
  const $ = (id) => document.getElementById(id);
  const root = $('menu');
  const mapsEl = $('menu-maps');
  const seedEl = $('seed');
  const playBtn = $('play');
  const resumeBtn = $('resume');
  const menuBtn = $('menu-btn');
  const editBtn = $('edit');
  const loadReplayBtn = $('load-replay');
  const replayLoadEl = $('replay-load');

  let isOpen = false;
  let selected = 0; // the chosen map index, 0 at first
  let wasPaused = false; // the game's paused state before the menu opened
  let hiddenForOverlay = false; // the menu is logically open but not shown
  const buttons = [];

  // A click with a real pointer drops the focus, so a later Space acts once.
  const onBtn = (el, fn) => el.addEventListener('click', (ev) => {
    if (ev.detail > 0) el.blur();
    fn();
  });

  function select(index) {
    selected = Number.isInteger(index) && index >= 0 && index < MAPS.length ? index : 0;
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('selected', i === selected);
    }
  }

  function build() {
    for (let i = 0; i < MAPS.length; i++) {
      const map = MAPS[i];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-btn';
      btn.dataset.map = String(i);
      btn.title = map.name;
      btn.setAttribute('aria-label', `Map ${i + 1}: ${map.name}`);
      btn.append(makePicture(map));
      const name = document.createElement('span');
      name.className = 'map-name';
      name.textContent = map.name; // a stranger's name stays text
      btn.append(name);
      btn.addEventListener('click', (ev) => {
        if (ev.detail > 0) btn.blur();
        select(i);
      });
      mapsEl.append(btn);
      buttons.push(btn);
    }
    select(0);
  }

  // `resumable`: the menu was opened during a game, so #resume goes back to it.
  function show(resumable = false) {
    if (isOpen) return;
    isOpen = true;
    hiddenForOverlay = false;
    wasPaused = ui.paused;
    actions.setPaused(true); // the game waits while the menu is in use
    resumeBtn.hidden = !resumable;
    root.hidden = false;
    actions.refreshContinue(); // #continue only when there is a saved game
  }

  function hide() {
    if (!isOpen) return;
    isOpen = false;
    hiddenForOverlay = false;
    root.hidden = true;
    resumeBtn.hidden = true;
    replayLoadEl.hidden = true;
    actions.setPaused(wasPaused);
  }

  // The editor opens over the menu (#edit lives in the menu now); the menu
  // stays open behind it and comes back when the editor closes.
  function hideForOverlay() {
    if (!isOpen) return;
    hiddenForOverlay = true;
    root.hidden = true;
  }

  function showAfterOverlay() {
    if (isOpen) root.hidden = false;
  }

  function play() {
    const res = parseSeed(seedEl.value);
    if (!res.ok) {
      toast(res.error); // refused with a message, nothing starts
      seedEl.focus();
      seedEl.select();
      return;
    }
    const seed = res.random === true ? randomSeed() : res.seed;
    actions.play(MAPS[selected], seed);
  }

  onBtn(playBtn, play);
  // The top bar button opens the menu during a game; #resume goes back to it.
  onBtn(menuBtn, () => show(true));
  onBtn(resumeBtn, () => hide());
  onBtn(editBtn, () => actions.edit());
  onBtn(loadReplayBtn, () => {
    replayLoadEl.hidden = !replayLoadEl.hidden;
    if (!replayLoadEl.hidden) $('replay-input').focus();
  });
  seedEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); play(); }
  });

  build();

  return {
    show, hide, hideForOverlay, showAfterOverlay, select,
    isOpen: () => isOpen,
    get mapIndex() { return selected; },
    fillReplayInput(text) {
      replayLoadEl.hidden = false;
      $('replay-input').value = text;
      $('replay-input').focus();
      $('replay-input').select();
    },
  };
}