// The six tower buttons under the map: building them, marking the chosen
// type (`selected`) and the ones that are too expensive right now (`poor`).
// DOM code. The chosen type lives in ui.selectedType and only changes
// through chooseType(), which also clears the build preview.

import { TOWERS } from '../data.js';

export function createTowerButtons({ ui, towerTypes }) {
  const towersEl = document.getElementById('towers');
  const buttons = [];
  for (const type of towerTypes) {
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
    // A click with a real pointer drops the focus, so a later Space pauses
    // exactly once and does not also press the focused button again.
    btn.addEventListener('click', (ev) => {
      if (ev.detail > 0) btn.blur();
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

  // Called every frame: the affordability depends on the money.
  function update() {
    const money = ui.game.state.money;
    for (const btn of buttons) {
      const type = btn.dataset.tower;
      btn.classList.toggle('selected', ui.selectedType === type);
      btn.classList.toggle('poor', money < TOWERS[type].levels[0].cost);
    }
  }

  return { chooseType, update };
}