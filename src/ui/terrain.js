// The still part of the map, drawn once into an offscreen canvas and
// blitted every frame: one continuous meadow (a base colour plus big soft
// patches that flow across cell borders, never a checkerboard), rocks with
// light and shadow, ponds as one connected body of water with rounded soft
// shores and gentle ripples, roads, the spawn portal and the goal. Rebuilt
// only when the layout or the grid changes. UI code, but never the game.

const TAU = Math.PI * 2;

// Deterministic 0..1 from cell coordinates, stable between rebuilds.
function hash(c, r, s) {
  let h = (Math.imul(c + 1, 374761393) + Math.imul(r + 1, 668265263)
    + Math.imul(s + 1, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const GRASS = '#3f5c3b';

export function createTerrainCache() {
  return { canvas: null, key: '', cols: 0, rows: 0 };
}

// Returns the offscreen canvas with the whole map on it, rebuilt only when
// needed. `layout` gives the cell size in css pixels, `dpr` the pixel ratio.
export function ensureTerrain(cache, grid, layout, dpr) {
  const key = `${grid.cols}x${grid.rows}|${layout.cell}|${dpr}`;
  if (cache.key === key && cache.canvas) return cache.canvas;
  const cell = layout.cell;
  const w = Math.max(1, grid.cols * cell);
  const h = Math.max(1, grid.rows * cell);
  let canvas = cache.canvas;
  if (!canvas) canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paint(ctx, grid, cell);
  cache.canvas = canvas;
  cache.key = key;
  cache.cols = grid.cols;
  cache.rows = grid.rows;
  return canvas;
}

function paint(ctx, grid, cell) {
  paintMeadow(ctx, grid, cell);
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const ch = grid.tile(c, r);
      const x = c * cell;
      const y = r * cell;
      if (ch === '#') drawRock(ctx, x, y, cell, c, r);
      else if (ch === '_') drawRoad(ctx, grid, x, y, cell, c, r);
      else if (ch === 'S') drawSpawn(ctx, x, y, cell, c, r);
      else if (ch === 'G') drawGoal(ctx, x, y, cell, c, r);
    }
  }
  drawPonds(ctx, grid, cell); // on top: its shore blends into the meadow
  // A soft dark edge so the map reads as one piece on the page background.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.30)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, grid.cols * cell - 2, grid.rows * cell - 2);
}

// The ground as one continuous field: a single base colour, then large soft
// patches on a two-cell lattice. Every patch is bigger than a cell and its
// position comes from a coarse lattice hash, so the variation flows across
// cell borders with no visible step anywhere.
function paintMeadow(ctx, grid, cell) {
  ctx.fillStyle = GRASS;
  ctx.fillRect(0, 0, grid.cols * cell, grid.rows * cell);
  for (let pr = 0; pr * 2 <= grid.rows; pr++) {
    for (let pc = 0; pc * 2 <= grid.cols; pc++) {
      const cx = (pc * 2 + 0.1 + 0.8 * hash(pc, pr, 1)) * cell;
      const cy = (pr * 2 + 0.1 + 0.8 * hash(pc, pr, 2)) * cell;
      const rad = cell * (1.2 + 1.4 * hash(pc, pr, 3));
      const light = hash(pc, pr, 4) < 0.5;
      const a = 0.05 + 0.04 * hash(pc, pr, 5);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, light ? `rgba(255, 255, 255, ${a})` : `rgba(0, 0, 0, ${a})`);
      g.addColorStop(1, light ? 'rgba(255, 255, 255, 0)' : 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, TAU);
      ctx.fill();
    }
  }
  // A few blades of grass, scattered by hash over the whole field.
  ctx.strokeStyle = 'rgba(24, 44, 24, 0.35)';
  ctx.lineWidth = Math.max(1, cell * 0.03);
  ctx.beginPath();
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      for (let i = 0; i < 2; i++) {
        const gx = (c + 0.15 + 0.7 * hash(c, r, 10 + i)) * cell;
        const gy = (r + 0.2 + 0.65 * hash(c, r, 20 + i)) * cell;
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + cell * 0.04, gy - cell * 0.1);
      }
    }
  }
  ctx.stroke();
}

function drawRoad(ctx, grid, x, y, cell, c, r) {
  ctx.fillStyle = '#7d6849'; // one colour for the whole road, no checker
  ctx.fillRect(x, y, cell, cell);
  // Pebbles.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let i = 0; i < 4; i++) {
    const px = x + cell * (0.15 + 0.7 * hash(c, r, 30 + i));
    const py = y + cell * (0.15 + 0.7 * hash(c, r, 40 + i));
    ctx.beginPath();
    ctx.arc(px, py, cell * (0.03 + 0.03 * hash(c, r, 50 + i)), 0, TAU);
    ctx.fill();
  }
  // Darker rim where the road meets something that is not road.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = Math.max(1, cell * 0.06);
  ctx.beginPath();
  const sides = [[0, -1, x, y, x + cell, y], [1, 0, x + cell, y, x + cell, y + cell],
    [0, 1, x, y + cell, x + cell, y + cell], [-1, 0, x, y, x, y + cell]];
  for (const [dc, dr, x1, y1, x2, y2] of sides) {
    if (grid.tile(c + dc, r + dr) !== '_') {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
  }
  ctx.stroke();
}

function drawRock(ctx, x, y, cell, c, r) {
  const cx = x + cell / 2;
  const cy = y + cell / 2;
  const rad = cell * (0.32 + 0.08 * hash(c, r, 5));
  // Shadow on the ground, away from the light (top left).
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.beginPath();
  ctx.ellipse(cx + rad * 0.18, cy + rad * 0.28, rad * 1.02, rad * 0.72, 0, 0, TAU);
  ctx.fill();
  // Body: an irregular polygon.
  ctx.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + hash(c, r, 6) * 2;
    const rr = rad * (0.85 + 0.25 * hash(c, r, 30 + i));
    const px = cx + Math.cos(a) * rr;
    const py = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#5b6470';
  ctx.fill();
  // Highlight on the top-left side.
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU - 2.4;
    const rr = rad * 0.55 * (0.8 + 0.3 * hash(c, r, 40 + i));
    const px = cx - rad * 0.15 + Math.cos(a) * rr;
    const py = cy - rad * 0.18 + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#7c8592';
  ctx.fill();
  // One crack towards the bottom right.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.lineWidth = Math.max(1, cell * 0.03);
  ctx.beginPath();
  ctx.moveTo(cx - rad * 0.1, cy - rad * 0.2);
  ctx.lineTo(cx + rad * 0.25, cy + rad * 0.15);
  ctx.lineTo(cx + rad * 0.1, cy + rad * 0.45);
  ctx.stroke();
}

// The pond: deep water fills every water cell exactly and rounds only the
// convex corners inside it, so no water lands on a land cell. Sand is the
// shape grown by 12% of a cell; a shallow rim and ripples follow the shore.
function drawPonds(ctx, grid, cell) {
  const isWater = (c, r) => grid.tile(c, r) === '~';
  const cells = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) if (isWater(c, r)) {
      cells.push({ c, r });
      minX = Math.min(minX, c * cell);
      maxX = Math.max(maxX, (c + 1) * cell);
      minY = Math.min(minY, r * cell);
      maxY = Math.max(maxY, (r + 1) * cell);
    }
  }
  if (cells.length === 0) return;
  const reach = cell * 0.12, rad = cell * 0.3; // sand reach, corner rounding
  const sand = new Path2D(), water = new Path2D(), shore = new Path2D();
  for (const { c, r } of cells) {
    const x = c * cell;
    const y = r * cell;
    const up = !isWater(c, r - 1), down = !isWater(c, r + 1);
    const left = !isWater(c - 1, r), right = !isWater(c + 1, r);
    const tl = up && left, tr = up && right, br = down && right, bl = down && left;
    const rw = [tl ? rad : 0, tr ? rad : 0, br ? rad : 0, bl ? rad : 0];
    roundedSquare(water, x, y, cell, rw);
    roundedSquare(sand, x - reach, y - reach, cell + 2 * reach, rw.map((v) => v + reach));
    if (up) { shore.moveTo(x + (tl ? rad : 0), y); shore.lineTo(x + cell - (tr ? rad : 0), y); }
    if (right) { shore.moveTo(x + cell, y + (tr ? rad : 0)); shore.lineTo(x + cell, y + cell - (br ? rad : 0)); }
    if (down) { shore.moveTo(x + cell - (br ? rad : 0), y + cell); shore.lineTo(x + (bl ? rad : 0), y + cell); }
    if (left) { shore.moveTo(x, y + cell - (bl ? rad : 0)); shore.lineTo(x, y + (tl ? rad : 0)); }
    if (tl) { shore.moveTo(x, y + rad); shore.arc(x + rad, y + rad, rad, Math.PI, Math.PI * 1.5); }
    if (tr) { shore.moveTo(x + cell - rad, y); shore.arc(x + cell - rad, y + rad, rad, -Math.PI / 2, 0); }
    if (br) { shore.moveTo(x + cell, y + cell - rad); shore.arc(x + cell - rad, y + cell - rad, rad, 0, Math.PI / 2); }
    if (bl) { shore.moveTo(x + rad, y + cell); shore.arc(x + rad, y + cell - rad, rad, Math.PI / 2, Math.PI); }
  }
  ctx.fillStyle = '#8f7d55'; ctx.fill(sand); // sand shore into the meadow
  ctx.fillStyle = '#2b6a8c'; ctx.fill(water); // deep water
  ctx.save();
  ctx.clip(water);
  ctx.strokeStyle = '#5b9dbd'; // shallow rim just inside the shore
  ctx.lineWidth = cell * 0.3;
  ctx.stroke(shore);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'; // gentle ripples
  ctx.lineWidth = Math.max(1, cell * 0.045);
  for (let k = 0; k < 3; k++) {
    const yBase = minY + ((maxY - minY) * (k + 1)) / 4;
    ctx.beginPath();
    let first = true;
    for (let x = minX; x <= maxX + 0.01; x += cell * 0.25) {
      const y = yBase + Math.sin(x / (cell * 0.9) + k * 2.1) * cell * 0.09;
      if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// A rounded square sub-path at (x, y), side s; rr = corner radii [tl, tr, br, bl], 0 leaves it square.
function roundedSquare(path, x, y, s, rr) {
  const [a, b, c, d] = rr;
  path.moveTo(x + a, y);
  path.lineTo(x + s - b, y);
  if (b) path.arc(x + s - b, y + b, b, -Math.PI / 2, 0);
  path.lineTo(x + s, y + s - c);
  if (c) path.arc(x + s - c, y + s - c, c, 0, Math.PI / 2);
  path.lineTo(x + d, y + s);
  if (d) path.arc(x + d, y + s - d, d, Math.PI / 2, Math.PI);
  path.lineTo(x, y + a);
  if (a) path.arc(x + a, y + a, a, Math.PI, Math.PI * 1.5);
  path.closePath();
}

function drawSpawn(ctx, x, y, cell, c, r) {
  const cx = x + cell / 2;
  const cy = y + cell / 2;
  // A dark stone ring around the portal.
  ctx.strokeStyle = '#3c4250';
  ctx.lineWidth = cell * 0.12;
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.36, 0, TAU);
  ctx.stroke();
  // The portal itself: three nested discs, darkest outside.
  ctx.fillStyle = '#57283c';
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.30, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#7c3a58';
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.21, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#a34e74';
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.11, 0, TAU);
  ctx.fill();
}

function drawGoal(ctx, x, y, cell, c, r) {
  const cx = x + cell / 2;
  const cy = y + cell / 2;
  // A stone pad with a gold star on it.
  ctx.fillStyle = '#4a4438';
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.4, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 213, 79, 0.5)';
  ctx.lineWidth = Math.max(1, cell * 0.04);
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.33, 0, TAU);
  ctx.stroke();
  ctx.fillStyle = '#ffd54f';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * TAU;
    const rad = i % 2 === 0 ? cell * 0.24 : cell * 0.11;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}