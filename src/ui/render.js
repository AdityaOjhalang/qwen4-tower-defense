// Drawing one whole frame, in order: background, the cached still terrain,
// the water shimmer and portal pulses, the build grid while placing, the
// range and preview overlay, the path hint, towers, projectiles, enemies,
// the short effects and the particles; then the leak flash on top. The
// heavy lifting lives in terrain.js, towers.js, enemies.js and effects.js.
// Reads game state, never changes it.

import { ENEMIES, TOWERS } from '../data.js';
import { ensureTerrain } from './terrain.js';
import { drawTower } from './towers.js';
import { drawEnemy } from './enemies.js';
import {
  drawFxList, drawProjectiles, drawPathHint, drawPortalPulses,
  drawWaterShimmer, drawLeakFlash, shakeOffset,
} from './effects.js';

const TAU = Math.PI * 2;

function flying(e) {
  return ENEMIES[e.type]?.flying === true;
}

// The overlay data for drawOverlay: the range of the tower in the panel
// (panelTowerId) and the build preview (selectedType on previewCell). Reads
// the game and the UI state, changes nothing.
export function buildOverlay(game, panelTowerId, selectedType, previewCell) {
  const st = game.state;
  const overlay = { selected: null, preview: null };
  if (panelTowerId !== null) {
    const t = st.towers.find((x) => x.id === panelTowerId);
    if (t) {
      overlay.selected = { c: t.c, r: t.r,
        range: TOWERS[t.type].levels[t.level - 1].range, color: TOWERS[t.type].color };
    }
  }
  if (selectedType !== null && previewCell !== null) {
    overlay.preview = {
      c: previewCell.c, r: previewCell.r,
      type: selectedType,
      range: TOWERS[selectedType].levels[0].range,
      ok: game.grid.isBuildable(previewCell.c, previewCell.r),
    };
  }
  return overlay;
}

// The range circle of the tower in the panel, and the build preview
// (ghost tower plus range, green when the cell allows a build, red when
// not). `overlay` is { selected, preview }, either part may be null.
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
    drawTower(ctx, { type: pv.type, c: pv.c, r: pv.r, level: 1 }, layout, null);
    ctx.globalAlpha = 1;
  }
}

// The thin grid and the buildable highlight, only while a tower type is
// chosen for building.
function drawBuildGrid(ctx, grid, layout) {
  const cell = layout.cell;
  const w = grid.cols * cell;
  const h = grid.rows * cell;
  ctx.fillStyle = 'rgba(140, 220, 140, 0.07)';
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      if (grid.isBuildable(c, r)) {
        ctx.fillRect(layout.ox + c * cell + 1, layout.oy + r * cell + 1, cell - 2, cell - 2);
      }
    }
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 0; c <= grid.cols; c++) {
    const x = layout.ox + c * cell + 0.5;
    ctx.moveTo(x, layout.oy);
    ctx.lineTo(x, layout.oy + h);
  }
  for (let r = 0; r <= grid.rows; r++) {
    const y = layout.oy + r * cell + 0.5;
    ctx.moveTo(layout.ox, y);
    ctx.lineTo(layout.ox + w, y);
  }
  ctx.stroke();
}

// Draw one whole frame into a cssW x cssH canvas. `fx` holds the
// short-lived effects from events ({ flashes, bolts, tracers }); their ttl
// is counted down by the caller. `vis` carries everything that lives only
// in the UI: { terrain, particles, towerAnims, enemyAnims, time, screen,
// placing, dpr }.
export function renderFrame(ctx, cssW, cssH, layout, grid, state, fx, alpha,
  prevPos, overlay, vis) {
  ctx.fillStyle = '#0f1218';
  ctx.fillRect(0, 0, cssW, cssH);
  const off = shakeOffset(vis.screen, layout.cell);
  ctx.save();
  if (off) ctx.translate(off.x, off.y);
  // A soft backing so the map reads as one piece, then the still terrain.
  const cell = layout.cell;
  const mw = grid.cols * cell;
  const mh = grid.rows * cell;
  ctx.fillStyle = '#1a2029';
  ctx.beginPath();
  roundedRect(ctx, layout.ox - 6, layout.oy - 6, mw + 12, mh + 12, 10);
  ctx.fill();
  const terrain = ensureTerrain(vis.terrain, grid, layout, vis.dpr);
  if (terrain && cell > 0) ctx.drawImage(terrain, layout.ox, layout.oy, mw, mh);
  drawWaterShimmer(ctx, grid, layout, vis.time);
  drawPortalPulses(ctx, grid, layout, vis.time);
  if (vis.placing) drawBuildGrid(ctx, grid, layout);
  drawOverlay(ctx, layout, overlay);
  drawPathHint(ctx, state, grid, layout, vis.time);
  for (const t of state.towers) drawTower(ctx, t, layout, vis.towerAnims);
  drawProjectiles(ctx, state, layout);
  for (const e of state.enemies) {
    if (!flying(e)) drawEnemy(ctx, e, layout, alpha, prevPos, vis.enemyAnims);
  }
  for (const e of state.enemies) {
    if (flying(e)) drawEnemy(ctx, e, layout, alpha, prevPos, vis.enemyAnims);
  }
  drawFxList(ctx, fx, layout);
  if (vis.particles) vis.particles.draw(ctx, layout);
  ctx.restore();
  drawLeakFlash(ctx, vis.screen, cssW, cssH, layout.cell);
}

function roundedRect(ctx, x, y, w, h, rad) {
  const r = Math.min(rad, w / 2, h / 2);
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}