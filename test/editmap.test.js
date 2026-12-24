import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cloneMap, countTile, lineCells, setTile, paintCells, clampDim, resizeMap,
  clearMap, createHistory, pushHistory, undoHistory, redoHistory, mapFromHash,
  fieldValues, dimChange,
  HISTORY_LIMIT, MAX_SPAWNS, MAX_COLS, MAX_ROWS,
} from '../src/ui/editmap.js';
import { validateMap } from '../src/grid.js';
import { encodeMap, decodeMap } from '../src/mapcode.js';

// A small valid map: spawn top left, goal bottom right, ground between.
function baseMap() {
  const tiles = [];
  for (let r = 0; r < 6; r++) tiles.push('........');
  tiles[0] = 'S.......';
  tiles[5] = '.......G';
  return { name: 'Test', tiles };
}

// --- clone and count ---------------------------------------------------------

test('cloneMap copies the map independently', () => {
  const m = baseMap();
  const c = cloneMap(m);
  assert.deepEqual(c, m);
  assert.notEqual(c, m);
  assert.notEqual(c.tiles, m.tiles);
});

test('countTile counts spawns and goals', () => {
  const m = baseMap();
  assert.equal(countTile(m, 'S'), 1);
  assert.equal(countTile(m, 'G'), 1);
  assert.equal(countTile(m, '#'), 0);
});

// --- the line between two cells ------------------------------------------------

test('lineCells: one cell and straight lines', () => {
  assert.deepEqual(lineCells({ c: 2, r: 3 }, { c: 2, r: 3 }), [{ c: 2, r: 3 }]);
  assert.deepEqual(lineCells({ c: 0, r: 1 }, { c: 3, r: 1 }),
    [{ c: 0, r: 1 }, { c: 1, r: 1 }, { c: 2, r: 1 }, { c: 3, r: 1 }]);
  assert.deepEqual(lineCells({ c: 4, r: 0 }, { c: 4, r: 2 }),
    [{ c: 4, r: 0 }, { c: 4, r: 1 }, { c: 4, r: 2 }]);
});

test('lineCells: a fast drag leaves no gaps', () => {
  const cells = lineCells({ c: 0, r: 0 }, { c: 10, r: 3 });
  assert.deepEqual(cells[0], { c: 0, r: 0 });
  assert.deepEqual(cells[cells.length - 1], { c: 10, r: 3 });
  // Every step moves at most one cell in each direction, so the painted
  // line is connected.
  for (let i = 1; i < cells.length; i++) {
    const dc = Math.abs(cells[i].c - cells[i - 1].c);
    const dr = Math.abs(cells[i].r - cells[i - 1].r);
    assert.ok(dc <= 1 && dr <= 1 && dc + dr > 0, `gap at step ${i}`);
  }
});

test('lineCells: bad input gives an empty line', () => {
  assert.deepEqual(lineCells(null, { c: 1, r: 1 }), []);
  assert.deepEqual(lineCells({ c: 1, r: 1 }, undefined), []);
  assert.deepEqual(lineCells({ c: 0.5, r: 0 }, { c: 2, r: 2 }), []);
});

// --- painting one cell ------------------------------------------------------------

test('setTile paints and never changes the map it is given', () => {
  const m = baseMap();
  const res = setTile(m, 3, 2, '#');
  assert.equal(res.error, null);
  assert.equal(res.map.tiles[2][3], '#');
  assert.equal(m.tiles[2][3], '.'); // the original is untouched
  assert.equal(res.map.name, 'Test');
});

test('setTile ignores out of bounds, bad tiles and no-ops', () => {
  const m = baseMap();
  for (const [c, r, t] of [[-1, 0, '#'], [8, 0, '#'], [0, 6, '#'], [0, -1, '#'], [2, 2, 'X']]) {
    const res = setTile(m, c, r, t);
    assert.equal(res.map, m, `(${c},${r}) should change nothing`);
    assert.equal(res.error, null);
  }
  assert.equal(setTile(m, 0, 0, 'S').map, m); // already a spawn
});

test('a fifth spawn is refused with the reason', () => {
  const m = baseMap();
  let map = m;
  for (const [c, r] of [[3, 0], [4, 0], [5, 0]]) {
    map = setTile(map, c, r, 'S').map;
  }
  assert.equal(countTile(map, 'S'), MAX_SPAWNS);
  const res = setTile(map, 6, 0, 'S');
  assert.equal(res.map, map); // nothing changed
  assert.match(res.error, /at most 4 spawns/);
});

test('a new goal replaces the old one', () => {
  const m = baseMap(); // the goal is at (7, 5); it is NOT removed by hand
  const moved = setTile(m, 2, 3, 'G').map; // painted straight over the map
  assert.equal(countTile(moved, 'G'), 1); // one goal, not two
  assert.equal(moved.tiles[3][2], 'G');
  assert.equal(moved.tiles[5][7], '.'); // the old goal cell is ground
  assert.equal(m.tiles[5][7], 'G'); // the original is untouched
});

test('a drag stroke with the goal tile leaves only one goal', () => {
  const m = baseMap(); // the goal is at (7, 5)
  const res = paintCells(m, lineCells({ c: 7, r: 5 }, { c: 2, r: 3 }), 'G');
  assert.equal(res.error, null);
  assert.equal(countTile(res.map, 'G'), 1); // the whole stroke, one goal
  assert.equal(res.map.tiles[3][2], 'G'); // it ends where the stroke ends
  assert.equal(res.map.tiles[5][7], '.'); // the old goal cell is ground
  assert.equal(m.tiles[5][7], 'G'); // the original is untouched
});

// --- painting a whole stroke --------------------------------------------------------

test('paintCells paints every cell of the line', () => {
  const m = baseMap();
  const res = paintCells(m, lineCells({ c: 1, r: 2 }, { c: 4, r: 2 }), '#');
  assert.equal(res.error, null);
  for (let c = 1; c <= 4; c++) assert.equal(res.map.tiles[2][c], '#');
  assert.equal(m.tiles[2][1], '.'); // the original is untouched
});

test('paintCells skips a refused spawn and reports the reason', () => {
  const m = baseMap();
  let map = m;
  for (const [c, r] of [[3, 0], [4, 0], [5, 0]]) {
    map = setTile(map, c, r, 'S').map;
  }
  const res = paintCells(map, lineCells({ c: 3, r: 0 }, { c: 7, r: 0 }), 'S');
  assert.match(res.error, /at most 4 spawns/);
  assert.equal(countTile(res.map, 'S'), MAX_SPAWNS); // the fifth never lands
});

// --- size limits and resizing ----------------------------------------------------------

test('clampDim: empty, text and endless values give null', () => {
  assert.equal(clampDim('', 8, 24), null);
  assert.equal(clampDim('   ', 8, 24), null);
  assert.equal(clampDim(null, 8, 24), null);
  assert.equal(clampDim('abc', 8, 24), null);
  assert.equal(clampDim(Infinity, 8, 24), null);
  assert.equal(clampDim(NaN, 8, 24), null);
});

test('clampDim: rounds decimals and clamps into the limits', () => {
  assert.equal(clampDim('12', 8, 24), 12);
  assert.equal(clampDim('10.5', 6, 16), 11); // rounded to a whole cell count
  assert.equal(clampDim(9999, 8, 24), 24);
  assert.equal(clampDim(-5, 6, 16), 6);
});

test('resizeMap keeps what fits from the top left, new cells are ground', () => {
  const m = baseMap(); // 8 x 6
  const bigger = resizeMap(m, 12, 8);
  assert.equal(bigger.tiles.length, 8);
  assert.equal(bigger.tiles[0].length, 12);
  assert.equal(bigger.tiles[0], 'S...........'); // the spawn stays
  assert.equal(bigger.tiles[5], '.......G....'); // so does the goal
  assert.equal(bigger.tiles[6], '............'); // new rows are ground
  assert.equal(bigger.name, 'Test');
});

test('resizeMap shrinks from the top left and may drop the goal', () => {
  let m = resizeMap(baseMap(), 12, 8);
  m = setTile(setTile(m, 7, 5, '.').map, 11, 7, 'G').map; // a goal in the corner
  const small = resizeMap(m, 9, 7); // the goal at (11, 7) does not fit
  assert.equal(small.tiles.length, 7);
  assert.equal(small.tiles[0].length, 9);
  assert.equal(countTile(small, 'G'), 0);
  assert.equal(countTile(small, 'S'), 1); // the spawn at (0, 0) stays
});

test('resizeMap: bad values keep the size, huge ones clamp', () => {
  const m = baseMap();
  assert.equal(resizeMap(m, 'abc', ''), m); // nothing to change, same object
  assert.equal(resizeMap(m, null, undefined), m);
  const huge = resizeMap(m, 9999, 9999);
  assert.equal(huge.tiles[0].length, MAX_COLS);
  assert.equal(huge.tiles.length, MAX_ROWS);
});

// --- what the fields show ----------------------------------------------------------------

test('a size change leaves both fields showing the real size', () => {
  const m = resizeMap(baseMap(), 12, 8); // 12 x 8 on screen
  const first = dimChange(m, '10', '8'); // cols 12 -> 10
  assert.equal(first.map.tiles[0].length, 10);
  assert.equal(first.cols, '10'); // the field shows 10, not the old 12
  assert.equal(first.rows, '8');
  // The next change starts from what the fields show, so rows 8 -> 9 gives
  // 10 x 9, not the old 12 x 9.
  const second = dimChange(first.map, first.cols, '9');
  assert.equal(second.map.tiles[0].length, 10);
  assert.equal(second.map.tiles.length, 9);
  assert.deepEqual(fieldValues(second.map), { name: 'Test', cols: '10', rows: '9' });
});

test('a size change with an empty or bad value keeps the size and the fields', () => {
  const m = resizeMap(baseMap(), 12, 8);
  const res = dimChange(m, 'abc', '');
  assert.equal(res.map, m); // nothing changed, the same object
  assert.equal(res.cols, '12');
  assert.equal(res.rows, '8');
  const clamped = dimChange(m, '9999', '1');
  assert.equal(clamped.cols, String(MAX_COLS));
  assert.equal(clamped.rows, '6'); // MIN_ROWS is 6
});

test('after undo, redo or load the fields show the map on screen', () => {
  const small = baseMap(); // Test, 8 x 6
  const big = resizeMap(small, 12, 8);
  const renamed = { name: 'Renamed', tiles: big.tiles };
  const h = pushHistory(createHistory(), big);
  const undone = undoHistory(h, renamed); // back to `big`
  assert.deepEqual(fieldValues(undone.map), { name: 'Test', cols: '12', rows: '8' });
  const redone = redoHistory(undone.history, undone.map);
  assert.deepEqual(fieldValues(redone.map), { name: 'Renamed', cols: '12', rows: '8' });
  // A loaded map shows its own name and size in the fields.
  const loaded = decodeMap(encodeMap(small));
  assert.equal(loaded.ok, true);
  assert.deepEqual(fieldValues(loaded.map), { name: 'Test', cols: '8', rows: '6' });
});

// --- clear -----------------------------------------------------------------------------

test('clearMap makes everything ground and keeps name and size', () => {
  const m = resizeMap(baseMap(), 12, 8);
  const cleared = clearMap(m);
  assert.equal(cleared.name, 'Test');
  assert.equal(cleared.tiles.length, 8);
  for (const row of cleared.tiles) assert.equal(row, '.'.repeat(12));
  assert.equal(countTile(cleared, 'S'), 0); // removing the spawns is allowed
  assert.equal(m.tiles[0][0], 'S'); // the original is untouched
});

// --- undo and redo ----------------------------------------------------------------------------

test('undo and redo do nothing when there is nothing to undo', () => {
  const m = baseMap();
  const h = createHistory();
  assert.equal(undoHistory(h, m), null);
  assert.equal(redoHistory(h, m), null);
});

test('one push is one undo step, redo brings it back', () => {
  const a = baseMap();
  const b = setTile(a, 2, 2, '#').map;
  let h = pushHistory(createHistory(), a);
  const back = undoHistory(h, b);
  assert.equal(back.map, a);
  const again = redoHistory(back.history, back.map);
  assert.equal(again.map, b);
  assert.equal(undoHistory(again.history, again.map).map, a); // back to a
});

test('the history keeps at least 50 steps, the oldest go first', () => {
  assert.ok(HISTORY_LIMIT >= 50);
  let h = createHistory();
  const maps = [];
  for (let i = 0; i < 60; i++) {
    const m = { name: `M${i}`, tiles: ['........'] };
    maps.push(m);
    h = pushHistory(h, m);
  }
  assert.equal(h.past.length, HISTORY_LIMIT);
  assert.equal(h.past[0], maps[60 - HISTORY_LIMIT]); // the oldest was dropped
  // Undoing all the way reaches the oldest kept step.
  let current = maps[59];
  let steps = 0;
  while (steps < HISTORY_LIMIT) {
    const res = undoHistory(h, current);
    assert.notEqual(res, null);
    current = res.map;
    h = res.history;
    steps += 1;
  }
  assert.equal(current, maps[60 - HISTORY_LIMIT]);
  assert.equal(undoHistory(h, current), null);
});

// --- #map= links ------------------------------------------------------------------------------

test('mapFromHash reads #map=CODE addresses', () => {
  assert.equal(mapFromHash(''), null);
  assert.equal(mapFromHash('#other'), null);
  assert.equal(mapFromHash(undefined), null);
  const bad = mapFromHash('#map=TD1-not-a-code');
  assert.equal(bad.ok, false);
  assert.equal(typeof bad.error, 'string');
  const good = mapFromHash(`#map=${encodeMap(baseMap())}`);
  assert.equal(good.ok, true);
  assert.deepEqual(good.map, baseMap());
});

// --- the rules together ------------------------------------------------------------------------

test('a painted map that follows the rules is valid', () => {
  let m = baseMap();
  m = paintCells(m, lineCells({ c: 1, r: 2 }, { c: 6, r: 2 }), '#').map;
  m = paintCells(m, lineCells({ c: 3, r: 0 }, { c: 3, r: 5 }), '_').map;
  m = resizeMap(m, 10, 7);
  const check = validateMap(m);
  assert.equal(check.ok, true, check.error);
});