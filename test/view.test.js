import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLayout, cellCenter, pixelToCell } from '../src/ui/view.js';
import { MAPS } from '../src/maps.js';

// Window sizes to check: phones (portrait and landscape), a small PC, a big
// PC, and a few odd or tiny ones.
const SIZES = [
  [360, 640], [844, 390], [320, 480], [375, 812], [1024, 640],
  [1280, 800], [1920, 1080], [2560, 1440], [250, 250], [40, 40],
  [1023, 641], [844, 388],
];

test('computeLayout fits the whole map and centres it', () => {
  const lay = computeLayout(1000, 400, 10, 5);
  assert.equal(lay.cell, 80); // height limits it
  assert.equal(lay.ox, 100); // (1000 - 800) / 2
  assert.equal(lay.oy, 0);
});

test('computeLayout picks the limiting dimension either way', () => {
  const a = computeLayout(400, 1000, 10, 5);
  assert.equal(a.cell, 40); // width limits it
  assert.equal(a.ox, 0);
  assert.equal(a.oy, 400); // (1000 - 200) / 2
  const b = computeLayout(100, 100, 10, 10);
  assert.equal(b.cell, 10);
  assert.equal(b.ox, 0);
  assert.equal(b.oy, 0);
});

test('computeLayout survives bad sizes and counts', () => {
  for (const [w, h, c, r] of [
    [-100, 500, 10, 5], [1000, NaN, 10, 5], [Infinity, 500, 10, 5],
    [1000, 500, 0, 5], [1000, 500, -3, 5], [1000, 500, 2.5, 5],
    [0, 0, 0, 0], [NaN, NaN, NaN, NaN],
  ]) {
    const lay = computeLayout(w, h, c, r);
    assert.ok(lay.cell >= 0 && Number.isFinite(lay.cell));
    assert.ok(lay.ox >= 0 && lay.oy >= 0);
    assert.ok(Number.isInteger(lay.cell) && Number.isInteger(lay.ox) && Number.isInteger(lay.oy));
  }
});

test('the map never sticks out of the available space', () => {
  for (const [w, h] of SIZES) {
    for (const map of MAPS) {
      const cols = map.tiles[0].length;
      const rows = map.tiles.length;
      const lay = computeLayout(w, h, cols, rows);
      assert.ok(lay.cell * cols <= w + 0.5, `width overflow at ${w}x${h}`);
      assert.ok(lay.cell * rows <= h + 0.5, `height overflow at ${w}x${h}`);
    }
  }
});

test('every cell centre maps back to its own cell, at every size and map', () => {
  for (const [w, h] of SIZES) {
    for (const map of MAPS) {
      const cols = map.tiles[0].length;
      const rows = map.tiles.length;
      const lay = computeLayout(w, h, cols, rows);
      if (lay.cell < 1) continue; // no room at all, nothing to check
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const p = cellCenter(lay, c, r);
          const back = pixelToCell(lay, cols, rows, p.x, p.y);
          assert.deepEqual(back, { c, r }, `cell ${c},${r} at ${w}x${h} on ${map.name}`);
        }
      }
    }
  }
});

test('points just outside the map give null, corners give the edge cell', () => {
  const lay = computeLayout(480, 320, 12, 8);
  assert.equal(lay.cell, 40);
  assert.equal(lay.ox, 0);
  assert.equal(lay.oy, 0);
  assert.deepEqual(pixelToCell(lay, 12, 8, 0, 0), { c: 0, r: 0 });
  assert.deepEqual(pixelToCell(lay, 12, 8, 479.9, 319.9), { c: 11, r: 7 });
  assert.equal(pixelToCell(lay, 12, 8, -1, 100), null);
  assert.equal(pixelToCell(lay, 12, 8, 100, -1), null);
  assert.equal(pixelToCell(lay, 12, 8, 480, 100), null); // right at the edge
  assert.equal(pixelToCell(lay, 12, 8, 100, 320), null); // bottom edge
});

test('a centred map: the outside points follow the offsets', () => {
  const lay = computeLayout(500, 400, 10, 5); // cell 40? no: min(50,80)=50
  assert.equal(lay.cell, 50);
  assert.equal(lay.ox, 0);
  assert.equal(lay.oy, 75); // (400 - 250) / 2
  assert.equal(pixelToCell(lay, 10, 5, 10, 70), null); // above the map
  assert.deepEqual(pixelToCell(lay, 10, 5, 25, 80), { c: 0, r: 0 });
  assert.equal(pixelToCell(lay, 10, 5, 25, 74), null); // one pixel too high
});

test('pixelToCell says null for a layout without size or bad points', () => {
  const zero = computeLayout(0, 0, 12, 8);
  assert.equal(zero.cell, 0);
  assert.equal(pixelToCell(zero, 12, 8, 5, 5), null);
  const lay = computeLayout(480, 320, 12, 8);
  assert.equal(pixelToCell(lay, 12, 8, NaN, 10), null);
  assert.equal(pixelToCell(lay, 12, 8, 10, Infinity), null);
  assert.equal(pixelToCell(lay, 0, 8, 10, 10), null);
});

test('cellCenter maths on a made-up layout', () => {
  const lay = { cell: 10, ox: 5, oy: 7 };
  assert.deepEqual(cellCenter(lay, 0, 0), { x: 10, y: 12 });
  assert.deepEqual(cellCenter(lay, 3, 2), { x: 40, y: 32 });
});