// The six tower buttons under the map: building them, marking the chosen
// type (`selected`) and the ones that are too expensive right now (`poor`).
// DOM code. The chosen type lives in ui.selectedType and only changes
// through chooseType(), which also clears the build preview.

import { TOWERS } from '../data.js';
import { drawTowerIcon } from './towers.js';

// The small drawn icon of the tower on its button, drawn once.
function makeIcon(type) {
  const size = 22;
  const dpr = window.devicePixelRatio || 1;
  const icon = document.createElement('canvas');
  icon.className = 'tower-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.width = Math.max(1, Math.round(size * dpr));
  icon.height = icon.width;
  icon.style.width = `${size}px`;
  icon.style.height = `${size}px`;
  const ictx = icon.getContext('2d');
  ictx.scale(dpr, dpr);
  drawTowerIcon(ictx, type, size);
  return icon;
}

export function createTowerButtons({ ui, towerTypes }) {
  const towersEl = document.getElementById('towers');
  const buttons = [];
  for (const type of towerTypes) {
    const def = TOWERS[type];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tower-btn';
    btn.dataset.tower = type;
    const icon = makeIcon(type);
    const name = document.createElement('span');
    name.className = 'tower-name';
    name.textContent = def.name;
    const cost = document.createElement('span');
    cost.className = 'tower-cost';
    cost.textContent = String(def.levels[0].cost);
    btn.append(icon, name, cost);
    // A click with a real pointer drops the focus, so a later Space pauses
    // exactly once and does not also press the focused button again.
    btn.addEventListener('click', (ev) => {
      if (ev.detail > 0) btn.blur();
      if (ui.readOnly) return; // the building controls are off during a replay
      chooseType(ui.selectedType === type ? null : type);
    });
    towersEl.append(btn);
    buttons.push(btn);
  }

  // Choosing a type (or ending the building with null) clears the preview,
  // so a stale touch preview cannot turn the next tap into an instant build.
  function chooseType(type) {
    ui.selectedType = type;
    ui.previewCell = null;
    update();
  }

  // Called every frame: the affordability depends on the money, and during a
  // replay the buttons are switched off altogether.
  function update() {
    const money = ui.game.state.money;
    for (const btn of buttons) {
      const type = btn.dataset.tower;
      btn.disabled = ui.readOnly === true;
      btn.classList.toggle('selected', ui.selectedType === type);
      btn.classList.toggle('poor', money < TOWERS[type].levels[0].cost);
    }
  }

  return { chooseType, update };
}