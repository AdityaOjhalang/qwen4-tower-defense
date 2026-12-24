// Drawing one frame on the canvas: tiles, towers, enemies, shots, lightning
// and short hit flashes. UI code, so Math.random is fine here (lightning
// jitter). Reads game state, never changes it.

import { ENEMIES, TOWERS } from '../data.js';

const BG = '#12141a';

const TILE_COLORS = {
  '.': '#2e4d38', // ground
  '_': '#6e5b40', // road
  '#': '#454b55', // rock
  '~': '#20617f', // water
  'S': '#7c3548', // spawn
  'G': '#35704a', // goal
};

const TOWER_SHAPES = {
  arrow: 'triangle',
  cannon: 'circle',
  frost: 'diamond',
  venom: 'hex',
  sniper: 'cross',
  tesla: 'bolt',
};

const ENEMY_SHAPES = {
  grunt: 'circle',
  runner: 'triangle',
  tank: 'square',
  flyer: 'circle',
  healer: 'circle',
  splitter: 'diamond',
  mini: 'circle',
  boss: 'hex',
};

const TAU = Math.PI * 2;

function poly(ctx, x, y, r, n, rot) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function roundRect(ctx, x, y, w, h, rad) {
  const r = Math.min(rad, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * TAU;
    const rad = i % 2 === 0 ? r : r * 0.45;
    const px = x + Math.cos(a) * rad;
    const py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function traceShape(ctx, shape, x, y, r) {
  switch (shape) {
    case 'triangle': poly(ctx, x, y, r, 3, -Math.PI / 2); break;
    case 'square': roundRect(ctx, x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7, r * 0.3); break;
    case 'diamond': poly(ctx, x, y, r, 4, -Math.PI / 2); break;
    case 'hex': poly(ctx, x, y, r, 6, 0); break;
    default: ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); break; // circle
  }
}

function drawTile(ctx, ch, x, y, cell) {
  ctx.fillStyle = TILE_COLORS[ch] ?? '#000';
  ctx.fillRect(x, y, cell, cell);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
  const cx = x + cell / 2;
  const cy = y + cell / 2;
  if (ch === '~') {
    ctx.strokeStyle = 'rgba(160, 220, 255, 0.35)';
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.beginPath();
    ctx.moveTo(x + cell * 0.2, cy - cell * 0.12);
    ctx.lineTo(x + cell * 0.5, cy - cell * 0.12);
    ctx.moveTo(x + cell * 0.45, cy + cell * 0.15);
    ctx.lineTo(x + cell * 0.8, cy + cell * 0.15);
    ctx.stroke();
  } else if (ch === 'S') {
    ctx.fillStyle = 'rgba(255, 120, 130, 0.85)';
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.18, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 120, 130, 0.5)';
    ctx.lineWidth = Math.max(1, cell * 0.05);
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.32, 0, TAU);
    ctx.stroke();
  } else if (ch === 'G') {
    ctx.fillStyle = '#ffd54f';
    star(ctx, cx, cy, cell * 0.3);
    ctx.fill();
  }
}

function drawTower(ctx, t, layout) {
  const def = TOWERS[t.type];
  const x = layout.ox + t.c * layout.cell;
  const y = layout.oy + t.r * layout.cell;
  const cell = layout.cell;
  ctx.fillStyle = '#1c222c';
  roundRect(ctx, x + cell * 0.08, y + cell * 0.08, cell * 0.84, cell * 0.84, cell * 0.18);
  ctx.fill();
  ctx.strokeStyle = def.color;
  ctx.lineWidth = Math.max(1, cell * 0.04);
  ctx.stroke();
  const cx = x + cell / 2;
  const cy = y + cell / 2 - cell * 0.04;
  const r = cell * 0.26;
  const shape = TOWER_SHAPES[t.type] ?? 'circle';
  ctx.fillStyle = def.color;
  if (shape === 'cross') {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r * 1.4, cy);
    ctx.lineTo(cx + r * 1.4, cy);
    ctx.moveTo(cx, cy - r * 1.4);
    ctx.lineTo(cx, cy + r * 1.4);
    ctx.stroke();
  } else if (shape === 'bolt') {
    ctx.beginPath();
    const pts = [[0.2, -0.55], [-0.32, 0.1], [-0.06, 0.1], [-0.2, 0.55], [0.32, -0.1], [0.06, -0.1]];
    for (let i = 0; i < pts.length; i++) {
      const px = cx + pts[i][0] * r * 1.6;
      const py = cy + pts[i][1] * r * 1.6;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    traceShape(ctx, shape, cx, cy, r);
    ctx.fill();
  }
  // Level pips along the bottom of the tile.
  const dotR = Math.max(1.5, cell * 0.05);
  const gap = cell * 0.2;
  const py = y + cell * 0.84;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < t.level; i++) {
    ctx.beginPath();
    ctx.arc(cx + (i - (t.level - 1) / 2) * gap, py, dotR, 0, TAU);
    ctx.fill();
  }
}

function drawEnemy(ctx, e, layout, alpha, prevPos) {
  const def = ENEMIES[e.type];
  const prev = prevPos.get(e.id) ?? e;
  const x = layout.ox + (prev.x + (e.x - prev.x) * alpha) * layout.cell;
  const y = layout.oy + (prev.y + (e.y - prev.y) * alpha) * layout.cell;
  const r = Math.max(2, def.size * layout.cell);
  if (def.flying === true) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.35, y + r * 0.75, r * 0.8, r * 0.35, 0, 0, TAU);
    ctx.fill();
  }
  const shape = ENEMY_SHAPES[e.type] ?? 'circle';
  ctx.fillStyle = def.color;
  traceShape(ctx, shape, x, y, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (e.type === 'healer') {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, r * 0.25);
    ctx.beginPath();
    ctx.moveTo(x - r * 0.5, y);
    ctx.lineTo(x + r * 0.5, y);
    ctx.moveTo(x, y - r * 0.5);
    ctx.lineTo(x, y + r * 0.5);
    ctx.stroke();
  } else if (def.flying === true) {
    ctx.strokeStyle = def.color;
    ctx.lineWidth = Math.max(1.5, r * 0.22);
    ctx.beginPath();
    ctx.moveTo(x - r * 1.5, y - r * 0.4);
    ctx.lineTo(x - r * 0.4, y);
    ctx.moveTo(x + r * 1.5, y - r * 0.4);
    ctx.lineTo(x + r * 0.4, y);
    ctx.stroke();
  }
  // Status signs: blue ring when slowed, green ring when poisoned.
  if (e.slows.length > 0) {
    ctx.strokeStyle = '#4fc3f7';
    ctx.lineWidth = Math.max(1.5, r * 0.18);
    ctx.beginPath();
    ctx.arc(x, y, r + 2.5, 0, TAU);
    ctx.stroke();
  }
  if (e.poisons.length > 0) {
    ctx.strokeStyle = '#b2ff59';
    ctx.lineWidth = Math.max(1.5, r * 0.18);
    ctx.beginPath();
    ctx.arc(x, y, r + 5.5, 0, TAU);
    ctx.stroke();
  }
  // Health bar once hurt.
  if (e.hp < e.maxHp) {
    const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
    const bw = Math.max(16, r * 2);
    const bh = 4;
    const bx = x - bw / 2;
    const by = y - r - bh - 4;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = `hsl(${Math.round(ratio * 110)}, 70%, 45%)`;
    ctx.fillRect(bx, by, bw * ratio, bh);
  }
}

function drawEffects(ctx, fx, layout) {
  const cell = layout.cell;
  for (const t of fx.tracers) {
    const a = t.ttl / 5;
    ctx.strokeStyle = TOWERS[t.kind]?.color ?? '#ffffff';
    ctx.globalAlpha = 0.7 * a;
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.beginPath();
    ctx.moveTo(layout.ox + t.x * cell, layout.oy + t.y * cell);
    ctx.lineTo(layout.ox + t.tx * cell, layout.oy + t.ty * cell);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  for (const f of fx.flashes) {
    const life = f.ttl / 8; // 1 -> 0
    const base = f.radius > 0 ? f.radius : 0.35;
    const r = (0.3 + 0.7 * (1 - life)) * base * cell;
    ctx.globalAlpha = 0.55 * life;
    ctx.fillStyle = TOWERS[f.kind]?.color ?? '#ffffff';
    ctx.beginPath();
    ctx.arc(layout.ox + f.x * cell, layout.oy + f.y * cell, Math.max(1, r), 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  for (const b of fx.bolts) {
    const alpha = b.ttl / 8;
    ctx.globalAlpha = 0.4 * alpha;
    ctx.strokeStyle = '#b388ff';
    ctx.lineWidth = Math.max(3, cell * 0.12);
    boltPath(ctx, b.points, layout, cell);
    ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#ede7f6';
    ctx.lineWidth = Math.max(1, cell * 0.04);
    boltPath(ctx, b.points, layout, cell);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

// One jagged polyline through the points, jitter redrawn each frame.
function boltPath(ctx, points, layout, cell) {
  ctx.beginPath();
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const ax = layout.ox + a.x * cell;
    const ay = layout.oy + a.y * cell;
    const bx = layout.ox + b.x * cell;
    const by = layout.oy + b.y * cell;
    if (i === 0) ctx.moveTo(ax, ay);
    const segs = 3;
    const dx = (bx - ax) / segs;
    const dy = (by - ay) / segs;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    for (let s = 1; s <= segs; s++) {
      const j = s === segs ? 0 : (Math.random() - 0.5) * cell * 0.3;
      ctx.lineTo(ax + dx * s + nx * j, ay + dy * s + ny * j);
    }
  }
}

// The range circle of the tower in the panel, and the build preview
// (ghost tower plus range, green when the cell allows a build, red when
// not). `overlay` is { selected, preview }, either null.
function drawOverlay(ctx, layout, overlay) {
  if (!overlay) return;
  const cell = layout.cell;
  const rangeCircle = (c, r, range, color, fillAlpha) => {
    const cx = layout.ox + (c + 0.5) * cell;
    const cy = layout.oy + (r + 0.5) * cell;
    ctx.beginPath();
    ctx.arc(cx, cy, range * cell, 0, TAU);
    ctx.globalAlpha = fillAlpha;
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  const sel = overlay.selected;
  if (sel) rangeCircle(sel.c, sel.r, sel.range, sel.color ?? '#ffffff', 0.1);
  const pv = overlay.preview;
  if (pv) {
    const color = pv.ok ? '#66bb6a' : '#ef5350';
    rangeCircle(pv.c, pv.r, pv.range, color, 0.12);
    ctx.globalAlpha = 0.55;
    drawTower(ctx, { type: pv.type, c: pv.c, r: pv.r, level: 1 }, layout);
    ctx.globalAlpha = 1;
  }
}

// Draw one whole frame into a cssW x cssH canvas. `fx` holds the
// short-lived effects from events ({ flashes, bolts, tracers }); their ttl
// is counted down by the caller. `overlay` (optional) draws the range of
// the selected tower and the build preview.
export function renderFrame(ctx, cssW, cssH, layout, grid, state, fx, alpha, prevPos, overlay) {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, cssW, cssH);
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const ch = grid.cells[r * grid.cols + c];
      drawTile(ctx, ch, layout.ox + c * layout.cell, layout.oy + r * layout.cell, layout.cell);
    }
  }
  drawOverlay(ctx, layout, overlay);
  for (const t of state.towers) drawTower(ctx, t, layout);
  for (const p of state.projectiles) {
    const rad = Math.max(2, layout.cell * (p.splash > 0 ? 0.1 : 0.07));
    ctx.fillStyle = TOWERS[p.type]?.color ?? '#ffffff';
    ctx.beginPath();
    ctx.arc(layout.ox + p.x * layout.cell, layout.oy + p.y * layout.cell, rad, 0, TAU);
    ctx.fill();
  }
  for (const e of state.enemies) {
    if (ENEMIES[e.type]?.flying !== true) drawEnemy(ctx, e, layout, alpha, prevPos);
  }
  for (const e of state.enemies) {
    if (ENEMIES[e.type]?.flying === true) drawEnemy(ctx, e, layout, alpha, prevPos);
  }
  drawEffects(ctx, fx, layout);
}