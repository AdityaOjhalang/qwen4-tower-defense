// The map editor page: the #editor overlay, the #edit button, painting,
// tools, undo and share codes. Map rules live in editmap.js, the preview
// drawing in editview.js. Opening pauses the running game and leaves it
// there; #ed-play starts a new game on a copy of the draft, so editing
// later never touches a running game. The draft is kept in localStorage
// (broken or missing storage is no problem). Names and codes come from
// strangers and only ever go into textContent or .value.

import { validateMap } from '../grid.js';
import { encodeMap, decodeMap } from '../mapcode.js';
import { createEditView } from './editview.js';
import {
  cloneMap, lineCells, paintCells, resizeMap, clearMap,
  createHistory, pushHistory, undoHistory, redoHistory,
  fieldValues, dimChange,
} from './editmap.js';

const DRAFT_KEY = 'td-editor-draft-1';
const MSG_MS = 2500;

export function createEditor({ ui, setPaused, getBaseMap, onPlay }) {
  const $ = (id) => document.getElementById(id);
  const overlay = $('editor');
  const canvas = $('ed-canvas');
  const view = createEditView(canvas, $('ed-map'));
  const nameEl = $('ed-name');
  const colsEl = $('ed-cols');
  const rowsEl = $('ed-rows');
  const statusEl = $('ed-status');
  const playBtn = $('ed-play');
  const undoBtn = $('ed-undo');
  const redoBtn = $('ed-redo');
  const codeEl = $('ed-code');
  const inputEl = $('ed-input');
  const msgEl = $('ed-msg');
  const tileBtns = Array.from(overlay.querySelectorAll('.tile-btn'));

  let opened = false;
  let draft = null; // the map being edited, plain data
  let history = createHistory();
  let tile = '.'; // the chosen tile character
  let strokeId = null; // pointerId of the running stroke, null when none
  let strokeCell = null; // last cell painted in this stroke
  let strokeBefore = null; // the draft when the stroke began
  let wasPaused = false; // the game's paused state before the editor opened

  // A click with a real pointer drops the focus, so a later Space acts once.
  const onBtn = (id, fn) => $(id).addEventListener('click', (ev) => {
    if (ev.detail > 0) ev.currentTarget.blur();
    fn();
  });

  function saneDraft(m) {
    return m !== null && typeof m === 'object' && typeof m.name === 'string'
      && Array.isArray(m.tiles) && m.tiles.length >= 1
      && m.tiles.every((t) => typeof t === 'string' && t.length > 0)
      && m.tiles.every((t) => t.length === m.tiles[0].length);
  }

  function loadDraft() {
    try {
      const text = localStorage.getItem(DRAFT_KEY);
      if (text === null) return null;
      const m = JSON.parse(text)?.map;
      if (!saneDraft(m)) return null;
      // The stored size is clamped into the limits, what fits stays.
      return resizeMap({ name: m.name, tiles: m.tiles }, m.tiles[0].length, m.tiles.length);
    } catch {
      return null; // broken or missing storage: start from the game's map
    }
  }

  const saveDraft = () => {
    if (draft === null) return;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ map: draft })); } catch { /* none */ }
  };

  // Every change goes through here: status, buttons, share code, storage,
  // drawing. `next === draft` means nothing changed.
  function applyMap(next) {
    if (next === draft) return;
    draft = next;
    view.setDraft(draft); // refits the picture when the size changed
    syncMapFields();
    refresh();
  }

  function refresh() {
    if (draft === null) return;
    const check = validateMap(draft);
    statusEl.textContent = check.ok ? 'The map is valid.' : `Not playable yet: ${check.error}`;
    playBtn.disabled = !check.ok;
    undoBtn.disabled = history.past.length === 0;
    redoBtn.disabled = history.future.length === 0;
    let code = '';
    try { code = encodeMap(draft); } catch { code = ''; } // not valid: empty
    codeEl.value = code;
    saveDraft();
    view.draw();
  }

  let msgTimer = 0;
  function showMsg(text) {
    msgEl.textContent = text;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => { msgEl.textContent = ''; }, MSG_MS);
  }

  // The name and size fields always show the map that is on screen, after
  // every change: painting, a size change, undo, redo, clear and load.
  function syncMapFields() {
    const f = fieldValues(draft);
    nameEl.value = f.name;
    colsEl.value = f.cols;
    rowsEl.value = f.rows;
  }

  function syncFields() {
    syncMapFields();
    inputEl.value = '';
  }

  function open() {
    if (opened) return;
    draft = loadDraft() ?? cloneMap(getBaseMap());
    history = createHistory();
    tile = '.';
    syncTileButtons();
    syncFields();
    wasPaused = ui.paused;
    setPaused(true); // the running game waits, and is still there afterwards
    opened = true;
    overlay.hidden = false;
    view.setDraft(draft);
    view.resize();
    refresh();
  }

  function close() {
    if (!opened) return;
    opened = false;
    endStroke(null);
    overlay.hidden = true;
    saveDraft();
    setPaused(wasPaused);
  }

  const isOpen = () => opened;

  function paintAt(x, y) {
    const cell = view.cellAt(x, y);
    if (cell === null) return; // outside the map; the line joins when it returns
    const cells = lineCells(strokeCell ?? cell, cell); // a fast drag leaves no gaps
    strokeCell = cell;
    const res = paintCells(draft, cells, tile);
    if (res.error !== null) showMsg(res.error);
    applyMap(res.map);
  }

  // The stroke ends on release, also outside the map or the window, and on
  // pointercancel. Capture sends the events to the canvas; the window
  // listeners are the fallback when capture was lost.
  function endStroke(ev) {
    if (strokeId === null) return;
    if (ev != null && ev.pointerId !== strokeId) return;
    strokeId = null;
    if (strokeBefore !== null && strokeBefore !== draft) {
      history = pushHistory(history, strokeBefore); // one stroke, one step
    }
    strokeBefore = null;
    strokeCell = null;
    refresh(); // the undo / redo buttons may have changed
  }

  canvas.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (strokeId !== null) return; // a second finger must not start a stroke
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    strokeId = ev.pointerId;
    strokeBefore = draft;
    strokeCell = null;
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* the pointer is gone */ }
    paintAt(ev.clientX, ev.clientY);
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (ev.pointerId === strokeId) paintAt(ev.clientX, ev.clientY);
  });

  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);
  canvas.addEventListener('lostpointercapture', endStroke);
  window.addEventListener('pointerup', endStroke);
  window.addEventListener('pointercancel', endStroke);
  window.addEventListener('blur', () => endStroke(null));

  function syncTileButtons() {
    for (const btn of tileBtns) btn.classList.toggle('selected', btn.dataset.tile === tile);
  }

  for (const btn of tileBtns) {
    btn.addEventListener('click', (ev) => {
      if (ev.detail > 0) btn.blur();
      tile = btn.dataset.tile;
      syncTileButtons();
    });
  }

  const step = (mapFn) => {
    history = pushHistory(history, draft); // one step for resize, clear, load
    applyMap(mapFn(draft));
  };

  onBtn('ed-clear', () => step(clearMap));

  function onDimChange() {
    const res = dimChange(draft, colsEl.value, rowsEl.value);
    if (res.map !== draft) step(() => res.map);
    // The fields show the real size of the map now, also when the typed
    // value was empty, text or out of range and nothing changed.
    syncMapFields();
  }
  colsEl.addEventListener('change', onDimChange);
  rowsEl.addEventListener('change', onDimChange);

  // Typing the name is not a history step.
  nameEl.addEventListener('input', () => applyMap({ name: nameEl.value, tiles: draft.tiles }));

  function applyStep(stepFn) {
    const res = stepFn(history, draft);
    if (res === null) return;
    history = res.history;
    applyMap(res.map);
  }

  const doUndo = () => applyStep(undoHistory);
  const doRedo = () => applyStep(redoHistory);
  onBtn('ed-undo', doUndo);
  onBtn('ed-redo', doRedo);

  // Ctrl+Z / Ctrl+Y undo and redo; Escape closes. Inside the name or code
  // fields everything just types (only Escape still acts).
  window.addEventListener('keydown', (ev) => {
    if (!opened) return;
    if (ev.key === 'Escape') { ev.preventDefault(); close(); return; }
    const t = ev.target;
    if (t != null && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    const k = typeof ev.key === 'string' ? ev.key.toLowerCase() : '';
    if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); doUndo(); }
    else if (k === 'y' || (k === 'z' && ev.shiftKey)) { ev.preventDefault(); doRedo(); }
  });

  onBtn('ed-copy', () => {
    const code = codeEl.value;
    if (code === '') { showMsg('The map is not valid yet, so there is no code.'); return; }
    // Copying may fail (no clipboard permission): then select the text.
    const fallback = () => { codeEl.focus(); codeEl.select(); };
    try {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(code).then(() => showMsg('Code copied.'), fallback);
      } else fallback();
    } catch {
      fallback();
    }
  });

  onBtn('ed-load', () => {
    const res = decodeMap(inputEl.value);
    if (!res.ok) { showMsg(res.error); return; } // a bad code changes nothing
    history = pushHistory(history, draft);
    applyMap(cloneMap(res.map));
    syncFields();
    showMsg('Map loaded.');
  });

  onBtn('ed-play', () => {
    if (!validateMap(draft).ok) return;
    onPlay(cloneMap(draft)); // a copy: editing later never changes the game
  });

  onBtn('editor-close', close);

  window.td = window.td || {};
  window.td.editor = {
    open,
    get map() { return cloneMap(draft ?? getBaseMap()); },
    cellToClient: (c, r) => view.cellToClient(c, r),
  };

  return { open, close, isOpen };
}

// Wires the editor to the page: the #edit button in the top bar, the pause
// state of the running game and starting a new game from the draft.
export function wireEditor({ ui, refreshPauseBtn, startGame }) {
  const editor = createEditor({
    ui,
    setPaused: (v) => { ui.paused = v; refreshPauseBtn(); },
    getBaseMap: () => ui.game.map,
    onPlay: (map) => { editor.close(); startGame(map); },
  });
  const editBtn = document.getElementById('edit');
  editBtn.addEventListener('click', (ev) => {
    if (ev.detail > 0) editBtn.blur();
    editor.open();
  });
  return editor;
}