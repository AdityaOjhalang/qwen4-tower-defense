// The tower panel (#panel): its four mode buttons, the texts inside, the
// upgrade and sell buttons, and where the panel is placed on the page. DOM
// code. Reads ui.panelTowerId and ui.game; changes the game only through
// game.command, and shows refused actions through the toast.

import { TOWERS, MAX_LEVEL } from '../data.js';
import {
  upgradeInfo, sellInfo, modeButtons, modeLabel, statLines, nextLevelLines, panelPosition,
} from './hud.js';

export function createPanel({ ui, toast, cellToClient, getLayout, playSound = () => {} }) {
  const panelEl = document.getElementById('panel');
  const panelTitleEl = document.getElementById('panel-title');
  const panelLevelEl = document.getElementById('panel-level');
  const panelStatsEl = document.getElementById('panel-stats');
  const panelNextEl = document.getElementById('panel-next');
  const panelModesEl = document.getElementById('panel-modes');
  const upgradeBtn = document.getElementById('upgrade');
  const sellBtn = document.getElementById('sell');
  const closeBtn = document.getElementById('close');
  const mapEl = document.getElementById('map');

  let panelSig = '';

  const modeBtns = [];
  for (const { mode, label } of modeButtons()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mode-btn';
    btn.dataset.mode = mode;
    btn.textContent = label;
    btn.addEventListener('click', (ev) => {
      if (ev.detail > 0) btn.blur();
      if (ui.readOnly || ui.panelTowerId === null) return; // no acting on a replay
      const res = ui.game.command({ type: 'target', id: ui.panelTowerId, mode });
      if (!res.ok) toast(res.error);
    });
    panelModesEl.append(btn);
    modeBtns.push(btn);
  }

  function doUpgrade() {
    if (ui.readOnly || ui.panelTowerId === null) return;
    const res = ui.game.command({ type: 'upgrade', id: ui.panelTowerId });
    if (!res.ok) { toast(res.error); playSound('refused'); return; }
    playSound('upgrade');
  }

  function doSell() {
    if (ui.readOnly || ui.panelTowerId === null) return;
    const res = ui.game.command({ type: 'sell', id: ui.panelTowerId });
    if (!res.ok) {
      toast(res.error);
      playSound('refused');
      return;
    }
    playSound('sell');
    ui.panelTowerId = null; // selling closes the panel
  }

  closeBtn.addEventListener('click', (ev) => {
    if (ev.detail > 0) closeBtn.blur();
    ui.panelTowerId = null;
  });
  upgradeBtn.addEventListener('click', (ev) => {
    if (ev.detail > 0) upgradeBtn.blur();
    doUpgrade();
  });
  sellBtn.addEventListener('click', (ev) => {
    if (ev.detail > 0) sellBtn.blur();
    doSell();
  });

  function fillLines(el, lines) {
    el.textContent = '';
    for (const line of lines) {
      const div = document.createElement('div');
      div.textContent = line;
      el.append(div);
    }
  }

  // The panel never covers the selected tower and never leaves the window.
  function place(tower) {
    const center = cellToClient(tower.c, tower.r);
    const rect = mapEl.getBoundingClientRect();
    const pw = panelEl.offsetWidth;
    const ph = panelEl.offsetHeight;
    const pos = panelPosition(
      center.x, center.y, getLayout().cell / 2 + 4,
      window.innerWidth, window.innerHeight, pw, ph,
    );
    panelEl.style.left = `${pos.x - rect.left}px`;
    panelEl.style.top = `${pos.y - rect.top}px`;
  }

  // Called every frame: hides itself when no tower is selected, refreshes
  // the texts and moves the panel next to the tower.
  function update() {
    const st = ui.game.state;
    if (ui.readOnly) ui.panelTowerId = null; // the panel is off during a replay
    if (st.phase === 'won' || st.phase === 'lost') ui.panelTowerId = null;
    if (ui.panelTowerId !== null
      && !st.towers.some((t) => t.id === ui.panelTowerId)) {
      ui.panelTowerId = null; // the tower is gone (sold or restarted)
    }
    if (ui.panelTowerId === null) {
      if (!panelEl.hidden) {
        panelEl.hidden = true;
        panelSig = '';
      }
      return;
    }
    if (panelEl.hidden) panelEl.hidden = false;
    const tower = st.towers.find((t) => t.id === ui.panelTowerId);
    const def = TOWERS[tower.type];
    panelTitleEl.textContent = def.name;
    const levelText = `Level ${tower.level}/${MAX_LEVEL}`;
    if (panelLevelEl.textContent !== levelText) panelLevelEl.textContent = levelText;
    // The body only changes with the tower itself; the price and the disabled
    // state of #upgrade change with the money, so they update every frame.
    const sig = `${tower.id}:${tower.type}:${tower.level}:${tower.mode}`;
    if (sig !== panelSig) {
      panelSig = sig;
      fillLines(panelStatsEl, statLines(def, tower.level));
      const next = nextLevelLines(tower);
      fillLines(panelNextEl, next.length > 0 ? [`Next level: ${next.join(', ')}`] : []);
      for (const btn of modeBtns) {
        btn.classList.toggle('selected', btn.dataset.mode === tower.mode);
        btn.title = modeLabel(btn.dataset.mode);
      }
    }
    const up = upgradeInfo(tower, st.money);
    upgradeBtn.textContent = up.text;
    upgradeBtn.disabled = up.disabled;
    sellBtn.textContent = sellInfo(tower).text;
    place(tower);
  }

  return { update, doUpgrade, doSell };
}