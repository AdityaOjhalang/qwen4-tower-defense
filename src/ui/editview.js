// The editor's map preview: canvas sizing for high-dpi screens, the same
// terrain drawing the game uses with visible cell borders on top, and the
// cell <-> page pixel conversions. DOM code, but it never touches the game.

import { computeLayout, pixelToCell } from './view.js';
import { createTerrainCache, ensureTerrain } from './terrain.js';

export function createEditView(canvas, wrap) {
  const terrain = createTerrainCache();
  let layout = { cell: 0, ox: 0, oy: 0 };
  let cssW = 0;
  let cssH = 0;
  let cols = 0;
  let rows = 0;
  let draft = null; // the map being drawn; set by setDraft

  function setDraft(next) {
    const sizeChanged = cols !== next.tiles[0].length || rows !== next.tiles.length;
    draft = next;
    terrain.key = ''; // the terrain must be rebuilt from the new tiles
    cols = next.tiles[0].length;
    rows = next.tiles.length;
    // A size change (painting never changes it) refits the map into the
    // space, centred again, so cellToClient keeps matching the picture.
    if (sizeChanged) resize();
  }

  function resize() {
    const rect = wrap.getBoundingClientRect();
    cssW = Math.max(0, Math.floor(rect.width));
    cssH = Math.max(0, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    layout = computeLayout(cssW, cssH, cols, rows);
  }

  // Page pixels (clientX, clientY) to the cell under them, or null.
  function cellAt(x, y) {
    const rect = canvas.getBoundingClientRect();
    return pixelToCell(layout, cols, rows, x - rect.left, y - rect.top);
  }

  // Centre of cell (c, r) in page pixels.
  function cellToClient(c, r) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + layout.ox + (c + 0.5) * layout.cell,
      y: rect.top + layout.oy + (r + 0.5) * layout.cell,
    };
  }

  function draw() {
    if (draft === null || layout.cell === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const gridLike = {
      cols, rows,
      tile: (c, r) => (c >= 0 && r >= 0 && c < cols && r < rows ? draft.tiles[r][c] : null),
    };
    ctx.drawImage(ensureTerrain(terrain, gridLike, layout, dpr),
      layout.ox, layout.oy, cols * layout.cell, rows * layout.cell);
    // Visible cell borders while editing.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= cols; i++) {
      const x = layout.ox + i * layout.cell + 0.5;
      ctx.moveTo(x, layout.oy);
      ctx.lineTo(x, layout.oy + rows * layout.cell);
    }
    for (let i = 0; i <= rows; i++) {
      const y = layout.oy + i * layout.cell + 0.5;
      ctx.moveTo(layout.ox, y);
      ctx.lineTo(layout.ox + cols * layout.cell, y);
    }
    ctx.stroke();
  }

  // The size of the wrap element drives the layout, also when the window
  // changes while the editor is closed (then there is nothing to draw).
  new ResizeObserver(() => { resize(); draw(); }).observe(wrap);

  return { setDraft, resize, draw, cellAt, cellToClient };
}