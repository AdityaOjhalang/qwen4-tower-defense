// The map editor logic that needs no page: cloning a map, the line between
// two cells, painting one cell and a whole stroke, the resize rules, the
// spawn and goal rules, clear, and the undo / redo history. Pure functions
// on plain map data ({ name, tiles }), no DOM, so test/editmap.test.js can
// check them in Node. Nothing here ever changes a map it is given: every
// result that differs is a new object with new rows.

import { decodeMap } from '../mapcode.js';

export const MIN_COLS = 8;
export const MAX_COLS = 24;
export const MIN_ROWS = 6;
export const MAX_ROWS = 16;
export const MAX_SPAWNS = 4;
export const HISTORY_LIMIT = 50; // at least 50 undo steps are kept

const TILE_SET = new Set(['.', '_', '#', '~', 'S', 'G']);

export function cloneMap(map) {
  return { name: map.name, tiles: map.tiles.slice() };
}

export function countTile(map, ch) {
  let n = 0;
  for (const row of map.tiles) {
    for (const c of row) if (c === ch) n += 1;
  }
  return n;
}

// The cells on the straight line from a to b, both ends included (Bresenham),
// so a fast drag that jumps over many cells still paints every cell between.
// a and b are { c, r }; bad input gives [].
export function lineCells(a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return [];
  const { c: x0, r: y0 } = a;
  const { c: x1, r: y1 } = b;
  if (![x0, y0, x1, y1].every(Number.isInteger)) return [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let c = x0;
  let r = y0;
  const cells = [{ c, r }];
  while (c !== x1 || r !== y1) {
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; c += sx; }
    if (e2 <= dx) { err += dx; r += sy; }
    cells.push({ c, r });
  }
  return cells;
}

// Puts `tile` on cell (c, r). Rules: a new goal replaces the old one (the
// old goal cell becomes ground); a fifth spawn is refused with the reason
// and changes nothing. Out of bounds, a bad tile character or a cell that
// already has the tile all leave the map untouched. Returns
// { map, error }: error is null unless the spawn rule refused.
export function setTile(map, c, r, tile) {
  if (!TILE_SET.has(tile)) return { map, error: null };
  if (!Number.isInteger(c) || !Number.isInteger(r)) return { map, error: null };
  const rows = map.tiles.length;
  const cols = map.tiles[0].length;
  if (c < 0 || r < 0 || c >= cols || r >= rows) return { map, error: null };
  if (map.tiles[r][c] === tile) return { map, error: null };
  if (tile === 'S' && countTile(map, 'S') >= MAX_SPAWNS) {
    return { map, error: `A map can have at most ${MAX_SPAWNS} spawns.` };
  }
  let tiles = map.tiles.slice();
  if (tile === 'G') {
    // The old goal goes away: its cell becomes ground, so a map never has
    // two goals. (The painted cell cannot be the old goal; that was a no-op.)
    for (let rr = 0; rr < rows; rr++) {
      const cc = tiles[rr].indexOf('G');
      if (cc !== -1) {
        tiles[rr] = tiles[rr].slice(0, cc) + '.' + tiles[rr].slice(cc + 1);
        break;
      }
    }
  }
  const old = tiles[r];
  tiles[r] = old.slice(0, c) + tile + old.slice(c + 1);
  return { map: { name: map.name, tiles }, error: null };
}

// Paints every cell of `cells` with `tile`, in order. A refused cell (the
// fifth spawn) is skipped and its reason returned; the rest are still
// painted. Returns { map, error }, error is the last refusal or null.
export function paintCells(map, cells, tile) {
  let current = map;
  let error = null;
  for (const cell of cells) {
    const res = setTile(current, cell.c, cell.r, tile);
    if (res.error !== null) error = res.error;
    else current = res.map;
  }
  return { map: current, error };
}

// A size field value to a whole size inside the limits, or null when the
// value is empty, text, NaN or infinite (then the size stays as it is).
export function clampDim(value, min, max) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

// The map at a new size, counted from the top left: what still fits stays,
// new cells are ground. A null or out-of-range dimension keeps the current
// one, so the map always stays inside the limits. Returns the same object
// when nothing changes.
export function resizeMap(map, cols, rows) {
  const cols0 = map.tiles[0].length;
  const rows0 = map.tiles.length;
  const nc = clampDim(cols, MIN_COLS, MAX_COLS) ?? cols0;
  const nr = clampDim(rows, MIN_ROWS, MAX_ROWS) ?? rows0;
  if (nc === cols0 && nr === rows0) return map;
  const tiles = [];
  for (let r = 0; r < nr; r++) {
    let row = '';
    for (let c = 0; c < nc; c++) row += map.tiles[r]?.[c] ?? '.';
    tiles.push(row);
  }
  return { name: map.name, tiles };
}

// What the name and size fields of the editor show: always the map that is
// on screen now, never a half-typed or refused value.
export function fieldValues(map) {
  return { name: map.name, cols: String(map.tiles[0].length), rows: String(map.tiles.length) };
}

// One change of the size fields, as the editor applies it: the new map (the
// same object when nothing changes) and the values both fields get after
// the change. The fields always end up showing the real size, so the next
// change starts from what is on screen.
export function dimChange(map, colsValue, rowsValue) {
  const next = resizeMap(map, colsValue, rowsValue);
  const f = fieldValues(next);
  return { map: next, cols: f.cols, rows: f.rows };
}

// Every cell ground, the name and the size kept. May remove the goal or the
// spawns; that is allowed, the status then says what is missing.
export function clearMap(map) {
  const cols = map.tiles[0].length;
  const ground = '.'.repeat(cols);
  const tiles = [];
  for (let r = 0; r < map.tiles.length; r++) tiles.push(ground);
  return { name: map.name, tiles };
}

// A page address ending in #map=CODE: decodeMap's { ok, map } or
// { ok, error } for that code, or null when there is no #map= part. The
// code characters are URL-safe, so the raw hash text is the code.
export function mapFromHash(hash) {
  const m = /^#map=(.+)$/.exec(typeof hash === 'string' ? hash : '');
  if (m === null) return null;
  return decodeMap(m[1]); // never throws, never returns an invalid map
}

// --- undo / redo -------------------------------------------------------------

// The history is plain data: { past: [maps], future: [maps] }, most recent
// last in past. At most HISTORY_LIMIT steps are kept, the oldest go first.
export function createHistory() {
  return { past: [], future: [] };
}

// One step (a stroke, a resize, a clear, a load) before it is applied.
export function pushHistory(history, map) {
  return {
    past: [...history.past, map].slice(-HISTORY_LIMIT),
    future: [],
  };
}

// Undo: { map, history } or null when there is nothing to undo. `current`
// is the map on screen now, it goes to the redo side.
export function undoHistory(history, current) {
  if (history.past.length === 0) return null;
  const past = history.past.slice(0, -1);
  const map = history.past[history.past.length - 1];
  return {
    map,
    history: { past, future: [current, ...history.future].slice(0, HISTORY_LIMIT) },
  };
}

export function redoHistory(history, current) {
  if (history.future.length === 0) return null;
  const [map, ...future] = history.future;
  return {
    map,
    history: { past: [...history.past, current].slice(-HISTORY_LIMIT), future },
  };
}