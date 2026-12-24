// The lively parts of the frame that are not terrain, towers or enemies:
// particles from game events (muzzle flashes, splash explosions, death
// bursts, "+money" numbers, frost and poison puffs), the screen shake and
// the red leak flash, plus the shot tracers, hit flashes, chain bolts,
// projectiles with trails, the path hint, portal pulses and water shimmer.
// UI code: Math.random is fine here.

import { ENEMIES, TOWERS } from '../data.js';

const TAU = Math.PI * 2;

// --- screen shake and leak flash (UI-only, real seconds) --------------------

export function createScreenFx() {
  return { shake: 0, flash: 0 }; // both 0..1
}

// Decay the shake and the flash. With reduced motion the shake stays 0.
export function updateScreenFx(screen, dt, reduced) {
  if (reduced) screen.shake = 0;
  else if (screen.shake > 0) screen.shake = Math.max(0, screen.shake - dt * 2.5);
  if (screen.flash > 0) screen.flash = Math.max(0, screen.flash - dt * 1.2);
}

// A small random pixel offset for the whole scene, or null when calm.
export function shakeOffset(screen, cell) {
  if (screen.shake <= 0) return null;
  const m = screen.shake * Math.min(cell * 0.12, 8);
  return { x: (Math.random() * 2 - 1) * m, y: (Math.random() * 2 - 1) * m };
}

// The red edge flash when an enemy leaks.
export function drawLeakFlash(ctx, screen, w, h, cell) {
  if (screen.flash <= 0) return;
  const band = Math.max(6, Math.min(cell * 1.2, 42));
  ctx.globalAlpha = screen.flash * 0.4;
  ctx.fillStyle = '#dc2832';
  ctx.fillRect(0, 0, w, band); ctx.fillRect(0, h - band, w, band);
  ctx.fillRect(0, 0, band, h); ctx.fillRect(w - band, 0, band, h);
  ctx.globalAlpha = 1;
}

// --- particles from game events --------------------------------------------

// `scale` is 1 normally and much smaller with reduced motion; counts are
// rounded down to at least 1. The Particles object drops the oldest when
// full, so the lists can never grow, also at 4x speed.
export function onFxEvent(screen, particles, ev, scale) {
  const n = (base) => Math.max(1, Math.round(base * scale));
  switch (ev.type) {
    case 'shot': {
      const color = TOWERS[ev.kind]?.color ?? '#ffffff';
      const ang = Math.atan2(ev.ty - ev.y, ev.tx - ev.x);
      for (let i = 0; i < n(3); i++) {
        const a = ang + (Math.random() - 0.5) * 1.2;
        const sp = 1.5 + Math.random() * 1.5;
        particles.spawn({
          x: ev.x, y: ev.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.12 + Math.random() * 0.1, size: 0.05, color, kind: 'spark',
        });
      }
      break;
    }
    case 'hit': {
      if (!(ev.radius > 0)) {
        // A single hit: frost puffs and poison wisps instead of an explosion.
        if (ev.kind === 'frost' || ev.kind === 'venom') {
          const icy = ev.kind === 'frost';
          for (let i = 0; i < n(icy ? 4 : 3); i++) {
            particles.spawn({
              x: ev.x + (Math.random() - 0.5) * 0.3,
              y: ev.y + (Math.random() - 0.5) * 0.3,
              vx: (Math.random() - 0.5) * 0.8,
              vy: icy ? (Math.random() - 0.5) * 0.8 : -0.6 - Math.random() * 0.5,
              life: 0.35 + Math.random() * 0.25, size: 0.05,
              color: icy ? '#bfe9ff' : '#b2ff59',
            });
          }
        }
        break;
      }
      const color = TOWERS[ev.kind]?.color ?? '#ff7043';
      particles.spawn({
        x: ev.x, y: ev.y, life: 0.3, size: 0.15, grow: ev.radius * 0.9,
        color, kind: 'ring',
      });
      for (let i = 0; i < n(7); i++) {
        const a = Math.random() * TAU;
        const sp = 1 + Math.random() * 2;
        particles.spawn({
          x: ev.x, y: ev.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.25 + Math.random() * 0.25, size: 0.06, color,
          gravity: 3, kind: 'spark',
        });
      }
      break;
    }
    case 'kill': {
      const color = ENEMIES[ev.enemy]?.color ?? '#ffffff';
      const boss = ev.enemy === 'boss';
      for (let i = 0; i < n(boss ? 18 : 8); i++) {
        const a = Math.random() * TAU;
        const sp = (boss ? 1.5 : 1) + Math.random() * (boss ? 3 : 1.8);
        particles.spawn({
          x: ev.x, y: ev.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.5,
          life: 0.35 + Math.random() * 0.35, size: boss ? 0.09 : 0.06,
          color, gravity: 3, drag: 1.5, kind: 'dot',
        });
      }
      if (boss) {
        screen.shake = 1;
        particles.spawn({
          x: ev.x, y: ev.y, life: 0.45, size: 0.2, grow: 1.6, color, kind: 'ring',
        });
      }
      if (ev.bounty > 0) {
        particles.spawn({
          x: ev.x, y: ev.y - 0.3, vy: -0.9, life: 0.9, kind: 'text',
          text: `+${ev.bounty}`, color: '#ffd54f',
        });
      }
      break;
    }
    case 'leak': {
      screen.flash = 1; screen.shake = Math.max(screen.shake, 0.7);
      for (let i = 0; i < n(6); i++) {
        const a = Math.random() * TAU;
        const sp = 1 + Math.random() * 2;
        particles.spawn({
          x: ev.x, y: ev.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.4, size: 0.07, color: '#ff5252', kind: 'spark',
        });
      }
      break;
    }
    case 'heal': {
      particles.spawn({ x: ev.x, y: ev.y, life: 0.4, size: 0.2,
        grow: (ev.radius ?? 1) * 0.8, color: '#81c784', kind: 'ring' });
      for (let i = 0; i < n(4); i++) {
        particles.spawn({
          x: ev.x + (Math.random() - 0.5) * ev.radius,
          y: ev.y + (Math.random() - 0.5) * ev.radius,
          vy: -0.8, life: 0.5, size: 0.05, color: '#a5d6a7',
        });
      }
      break;
    }
    // spawn, waveClear, won, lost: no particles here.
    default:
      break;
  }
}

// --- drawing ------------------------------------------------------------------

// Shot tracers, hit flashes and chain bolts held in the fx object.
export function drawFxList(ctx, fx, layout) {
  const cell = layout.cell;
  for (const t of fx.tracers) {
    ctx.strokeStyle = TOWERS[t.kind]?.color ?? '#ffffff';
    ctx.globalAlpha = 0.7 * (t.ttl / 5);
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.beginPath();
    ctx.moveTo(layout.ox + t.x * cell, layout.oy + t.y * cell);
    ctx.lineTo(layout.ox + t.tx * cell, layout.oy + t.ty * cell);
    ctx.stroke();
  }
  for (const f of fx.flashes) {
    const life = f.ttl / 8; // 1 -> 0
    const r = (0.3 + 0.7 * (1 - life)) * (f.radius > 0 ? f.radius : 0.35) * cell;
    ctx.globalAlpha = 0.55 * life;
    ctx.fillStyle = TOWERS[f.kind]?.color ?? '#ffffff';
    ctx.beginPath();
    ctx.arc(layout.ox + f.x * cell, layout.oy + f.y * cell, Math.max(1, r), 0, TAU);
    ctx.fill();
  }
  for (const b of fx.bolts) {
    const alpha = b.ttl / 8;
    ctx.globalAlpha = 0.4 * alpha; // the wide glow under the bright core
    ctx.strokeStyle = '#b388ff';
    ctx.lineWidth = Math.max(3, cell * 0.12);
    boltPath(ctx, b.points, layout, cell);
    ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = '#ede7f6';
    ctx.lineWidth = Math.max(1, cell * 0.04);
    boltPath(ctx, b.points, layout, cell);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// One jagged polyline through the points, jitter redrawn each frame.
function boltPath(ctx, points, layout, cell) {
  ctx.beginPath();
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const ax = layout.ox + a.x * cell;
    const ay = layout.oy + a.y * cell;
    const dx = (layout.ox + b.x * cell - ax) / 3;
    const dy = (layout.oy + b.y * cell - ay) / 3;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    if (i === 0) ctx.moveTo(ax, ay);
    for (let s = 1; s <= 3; s++) {
      const j = s === 3 ? 0 : (Math.random() - 0.5) * cell * 0.3;
      ctx.lineTo(ax + dx * s + nx * j, ay + dy * s + ny * j);
    }
  }
}

// Projectiles as coloured dots with a short trail towards where they came.
export function drawProjectiles(ctx, state, layout) {
  const cell = layout.cell;
  for (const p of state.projectiles) {
    const x = layout.ox + p.x * cell;
    const y = layout.oy + p.y * cell;
    const dx = p.tx - p.x;
    const dy = p.ty - p.y;
    const d = Math.hypot(dx, dy) || 1;
    const color = TOWERS[p.type]?.color ?? '#ffffff';
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.max(1, cell * 0.05);
    ctx.beginPath();
    ctx.moveTo(x - (dx / d) * cell * 0.3, y - (dy / d) * cell * 0.3); ctx.lineTo(x, y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1.5, cell * (p.splash > 0 ? 0.09 : 0.06)), 0, TAU);
    ctx.fill();
  }
}

// A subtle moving hint of where the enemies are going: a dashed line from
// each enemy towards its next cell (flyers go straight to the goal).
export function drawPathHint(ctx, state, grid, layout, time) {
  if (state.enemies.length === 0) return;
  const cell = layout.cell;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = Math.max(1, cell * 0.05);
  ctx.setLineDash([cell * 0.18, cell * 0.3]);
  ctx.lineDashOffset = -time * cell * 0.9;
  ctx.beginPath();
  const gx = layout.ox + (grid.goal.c + 0.5) * cell;
  const gy = layout.oy + (grid.goal.r + 0.5) * cell;
  for (const e of state.enemies) {
    ctx.moveTo(layout.ox + e.x * cell, layout.oy + e.y * cell);
    ctx.lineTo(e.nc !== null ? layout.ox + (e.nc + 0.5) * cell : gx,
      e.nr !== null && e.nc !== null ? layout.oy + (e.nr + 0.5) * cell : gy);
  }
  ctx.stroke();
  ctx.restore();
}

// Gentle pulses on the spawn portals and the goal, so they catch the eye.
export function drawPortalPulses(ctx, grid, layout, time) {
  const cell = layout.cell;
  ctx.lineWidth = Math.max(1, cell * 0.04);
  grid.spawns.forEach((s, i) => {
    const t = ((time + i * 0.4) % 1.6) / 1.6;
    ctx.globalAlpha = (1 - t) * 0.45;
    ctx.strokeStyle = '#e07a9a';
    ctx.beginPath();
    ctx.arc(layout.ox + (s.c + 0.5) * cell, layout.oy + (s.r + 0.5) * cell,
      cell * (0.16 + 0.3 * t), 0, TAU);
    ctx.stroke();
  });
  const t = (time % 2) / 2;
  ctx.globalAlpha = (1 - t) * 0.4;
  ctx.strokeStyle = '#ffd54f';
  ctx.beginPath();
  ctx.arc(layout.ox + (grid.goal.c + 0.5) * cell, layout.oy + (grid.goal.r + 0.5) * cell,
    cell * (0.2 + 0.28 * t), 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// A slow shimmer on the water: small moving arcs that drift across the pond.
export function drawWaterShimmer(ctx, grid, layout, time) {
  const cell = layout.cell;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = Math.max(1, cell * 0.035);
  ctx.beginPath();
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      if (grid.tile(c, r) !== '~') continue;
      const ph = Math.sin(c * 12.9898 + r * 78.233) * 43758.5453;
      const drift = Math.sin(time * 1.2 + ph) * cell * 0.12;
      const cx = layout.ox + (c + 0.5 + drift * 0.01) * cell;
      const cy = layout.oy + (r + 0.35 + 0.3 * (ph - Math.floor(ph))) * cell;
      ctx.moveTo(cx - cell * 0.18 + drift, cy);
      ctx.quadraticCurveTo(cx + drift, cy - cell * 0.06, cx + cell * 0.18 + drift, cy);
    }
  }
  ctx.stroke();
}