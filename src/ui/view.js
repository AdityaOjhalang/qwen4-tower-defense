// Map layout: fit the grid into the space between the bars, and convert
// between cell and pixel coordinates. Pure maths, no DOM, so the tests can
// import it and check it at any window size.

function positive(n) {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function wholePositive(n) {
  return Number.isInteger(n) && n > 0 ? n : 0;
}

// The largest whole cell size that fits, centred in the available space.
// Returns { cell, ox, oy }: cell is the pixel size of one cell, (ox, oy) the
// pixel of the top-left corner of cell (0, 0). Bad inputs give cell 0.
export function computeLayout(availW, availH, cols, rows) {
  const w = positive(availW);
  const h = positive(availH);
  const nc = wholePositive(cols);
  const nr = wholePositive(rows);
  let cell = 0;
  if (nc > 0 && nr > 0) cell = Math.floor(Math.min(w / nc, h / nr));
  if (cell < 1 && (nc > 0 || nr > 0)) cell = 0; // never negative
  const ox = Math.floor((w - cell * nc) / 2);
  const oy = Math.floor((h - cell * nr) / 2);
  return { cell: Math.max(0, cell), ox: Math.max(0, ox), oy: Math.max(0, oy) };
}

// Centre of cell (c, r) in pixels, as { x, y }.
export function cellCenter(layout, c, r) {
  return {
    x: layout.ox + (c + 0.5) * layout.cell,
    y: layout.oy + (r + 0.5) * layout.cell,
  };
}

// Pixel (x, y) to the cell containing it: { c, r }, or null when the point is
// outside the map (or the layout has no size).
export function pixelToCell(layout, cols, rows, x, y) {
  if (!(layout.cell > 0)) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const nc = wholePositive(cols);
  const nr = wholePositive(rows);
  if (nc === 0 || nr === 0) return null;
  const c = Math.floor((x - layout.ox) / layout.cell);
  const r = Math.floor((y - layout.oy) / layout.cell);
  if (c < 0 || r < 0 || c >= nc || r >= nr) return null;
  return { c, r };
}