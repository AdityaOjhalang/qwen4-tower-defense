// Mouse, touch and keyboard input. The pointer state (a pointer down on the
// canvas, a finger dragged far enough) lives here; the game and the UI state
// are only changed through the actions main.js passes in. Keys: one press is
// one action, however long the key is held -- keyAction() ignores the
// browser's repeat events.

import { tapAction, hoverAction, keyAction } from './hud.js';

const DRAG_PX = 10; // a touch that moves further than this is a drag

export function wireInput({ ui, canvas, towerTypes, clientToCell, blocked, actions }) {
  let pointerIsDown = false; // a touch or mouse pointer is down on the canvas
  let touchDragged = false; // the finger moved far enough to count as a drag
  let downX = 0; // where the pointer went down, for the drag distance
  let downY = 0;

  function towerAt(c, r) {
    return ui.game.state.towers.find((t) => t.c === c && t.r === r) ?? null;
  }

  function handleTap(ev, cell) {
    if (cell === null || ui.readOnly) return; // a replay cannot be acted on
    const tower = towerAt(cell.c, cell.r);
    const action = tapAction({
      pointerType: ev.pointerType,
      selected: ui.selectedType,
      preview: ui.previewCell,
      cell,
      tower,
    });
    if (action === 'build') {
      actions.tryBuild(cell.c, cell.r);
    } else if (action === 'preview') {
      ui.previewCell = cell;
    } else if (action === 'select') {
      ui.panelTowerId = tower.id;
      actions.chooseType(null);
    } else if (action === 'close') {
      ui.panelTowerId = null;
    }
  }

  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    actions.chooseType(null); // right click ends the building
  });

  canvas.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (ui.readOnly) return; // a replay cannot be acted on
    if (ev.button !== 0 && ev.pointerType === 'mouse') return; // right and middle: ignore
    const cell = clientToCell(ev.clientX, ev.clientY);
    pointerIsDown = true;
    touchDragged = false;
    downX = ev.clientX;
    downY = ev.clientY;
    if (canvas.setPointerCapture) {
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch { /* the pointer is already gone */ }
    }
    if (ev.pointerType === 'mouse') {
      handleTap(ev, cell);
    }
    // Touch decides on pointerup: a drag must not build (see pointermove).
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (ui.readOnly) return;
    const cell = clientToCell(ev.clientX, ev.clientY);
    if (pointerIsDown && ev.pointerType !== 'mouse') {
      // Dragging moves the preview with the finger; lifting never builds.
      const dx = ev.clientX - downX;
      const dy = ev.clientY - downY;
      if (!touchDragged && dx * dx + dy * dy > DRAG_PX * DRAG_PX) touchDragged = true;
      if (touchDragged && cell !== null) ui.previewCell = cell;
      return;
    }
    if (hoverAction(ev.pointerType, ui.selectedType) === 'preview') {
      ui.previewCell = cell; // the mouse hover preview follows the pointer
    }
  });

  canvas.addEventListener('pointerup', (ev) => {
    if (!pointerIsDown) return;
    pointerIsDown = false;
    const wasDrag = touchDragged;
    touchDragged = false;
    if (ui.readOnly) return;
    if (ev.pointerType === 'mouse') return; // the mouse acted on pointerdown
    if (wasDrag) return; // a drag only moved the preview
    handleTap(ev, clientToCell(ev.clientX, ev.clientY));
  });

  canvas.addEventListener('pointercancel', () => {
    pointerIsDown = false;
    touchDragged = false;
  });

  canvas.addEventListener('pointerleave', (ev) => {
    // Only the mouse hover preview disappears when the pointer leaves; a
    // touch preview stays until the next tap or type change.
    if (ev.pointerType === 'mouse' && !pointerIsDown) ui.previewCell = null;
  });

  window.addEventListener('keydown', (ev) => {
    // Typing in a text field just types. While the menu or the editor is in
    // use no game key does anything at all, and during a replay only pause,
    // speed and sound work: the building controls are off.
    const t = ev.target;
    if (t !== null && t !== undefined
      && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (blocked !== undefined && blocked()) return;
    const a = keyAction(ev);
    if (a === null) return;
    if (ui.readOnly && a.action !== 'pause' && a.action !== 'speed' && a.action !== 'sound') {
      return;
    }
    if (a.preventDefault) ev.preventDefault();
    switch (a.action) {
      case 'pause':
        actions.togglePause();
        break;
      case 'type': {
        const type = towerTypes[a.index];
        actions.chooseType(ui.selectedType === type ? null : type);
        break;
      }
      case 'wave':
        actions.startWave();
        break;
      case 'speed':
        actions.cycleSpeed();
        break;
      case 'upgrade':
        actions.upgrade();
        break;
      case 'sell':
        actions.sell();
        break;
      case 'sound':
        actions.toggleSound();
        break;
      case 'cancel':
        if (ui.selectedType !== null) actions.chooseType(null); // cancel the building first
        else ui.panelTowerId = null; // otherwise close the panel
        break;
      default:
        break; // no action (e.g. a held Space): the press already acted once
    }
  });
}