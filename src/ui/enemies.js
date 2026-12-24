// Drawing the enemies: each type its own silhouette, a walking or flapping
// movement, looking where it walks; the boss clearly big and dangerous;
// slowed and poisoned told apart at a glance; smooth health bars. All
// animation state is UI-only, keyed by enemy id, pruned every frame.

import { ENEMIES } from '../data.js';

const TAU = Math.PI * 2;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Turn `cur` towards `target` by at most `k` of the way, shortest arc.
function turnToward(cur, target, k) {
  let d = target - cur;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return cur + d * clamp(k, 0, 1);
}

// UI-only animation state per enemy id: facing angle, walk phase and the
// smoothed health-bar value.
export function createEnemyAnims() {
  const map = new Map();
  return {
    update(dt, enemies, prevPos) {
      const seen = new Set();
      for (const e of enemies) {
        seen.add(e.id);
        let a = map.get(e.id);
        if (!a) {
          a = { angle: -Math.PI / 2, phase: (e.id % 10) * 0.63, hp: e.hp };
          map.set(e.id, a);
        }
        const prev = prevPos.get(e.id) ?? e;
        const dx = e.x - prev.x; const dy = e.y - prev.y;
        if (dx !== 0 || dy !== 0) a.angle = turnToward(a.angle, Math.atan2(dy, dx), dt * 12);
        a.phase += Math.hypot(dx, dy) * 14; // the movement drives the legs
        // Smooth hp: at most maxHp * 2 per second, so a hit drains it fast.
        const rate = e.maxHp * 2 * dt;
        a.hp = clamp(a.hp + clamp(e.hp - a.hp, -rate, rate), 0, e.maxHp);
      }
      for (const id of map.keys()) if (!seen.has(id)) map.delete(id);
    },
    get(e) { return map.get(e.id) ?? null; },
    clear() { map.clear(); },
  };
}

// Draw one enemy, interpolated between ticks with `alpha`.
export function drawEnemy(ctx, e, layout, alpha, prevPos, anims) {
  const def = ENEMIES[e.type];
  if (!def) return;
  const prev = prevPos.get(e.id) ?? e;
  const cell = layout.cell;
  const x = layout.ox + (prev.x + (e.x - prev.x) * alpha) * cell;
  const y = layout.oy + (prev.y + (e.y - prev.y) * alpha) * cell;
  const r = Math.max(2, def.size * cell);
  const a = anims ? anims.get(e) : null;
  const angle = a ? a.angle : Math.atan2(e.y - prev.y, e.x - prev.x) || -Math.PI / 2;
  const phase = a ? a.phase : 0;
  const flying = def.flying === true;
  if (flying) { // flying enemies hover a little above their shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.2, y + r * 0.8, r * 0.75, r * 0.3, 0, 0, TAU); ctx.fill();
  }
  const bob = flying ? Math.sin(phase) * r * 0.12 : Math.abs(Math.sin(phase)) * r * 0.08;
  const py = y - (flying ? r * 0.35 : 0) - bob;
  ctx.save();
  ctx.translate(x, py);
  SHAPES[e.type] ? SHAPES[e.type](ctx, def, r, angle, phase) : blob(ctx, def, r);
  ctx.restore();
  // Status: an icy tint and ring when slowed, green bubbles when poisoned.
  if (e.slows.length > 0) {
    ctx.fillStyle = 'rgba(79, 195, 247, 0.30)';
    circle(ctx, x, py, r * 1.05); ctx.fill();
    ctx.strokeStyle = '#4fc3f7';
    ctx.lineWidth = Math.max(1.2, r * 0.14);
    circle(ctx, x, py, r + 2); ctx.stroke();
  }
  if (e.poisons.length > 0) {
    ctx.fillStyle = 'rgba(178, 255, 89, 0.22)';
    circle(ctx, x, py, r * 1.05); ctx.fill();
    ctx.fillStyle = '#b2ff59';
    for (let i = 0; i < 3; i++) {
      const ba = phase * 0.7 + (i / 3) * TAU;
      circle(ctx, x + Math.cos(ba) * r * 0.9, py - r * 0.4 + Math.sin(ba) * r * 0.35,
        Math.max(1, r * 0.14));
      ctx.fill();
    }
  }
  // Health bar once hurt, smoothed.
  const hp = a ? a.hp : e.hp;
  if (hp < e.maxHp - 0.01 || e.hp < e.maxHp) {
    const ratio = clamp(hp / e.maxHp, 0, 1);
    const bw = Math.max(14, r * 2);
    const bh = Math.max(3, r * 0.28);
    const bx = x - bw / 2; const by = py - r - bh - Math.max(3, r * 0.35);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    roundRect(ctx, bx - 1, by - 1, bw + 2, bh + 2, (bh + 2) / 2);
    ctx.fill();
    ctx.fillStyle = `hsl(${Math.round(ratio * 110)}, 70%, 45%)`;
    if (ratio > 0) {
      roundRect(ctx, bx, by, Math.max(bh, bw * ratio), bh, bh / 2);
      ctx.fill();
    }
  }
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

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

function outline(ctx, r) {
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.stroke();
}

function eyes(ctx, r, angle, color) {
  // Two eyes looking towards `angle`.
  const ex = Math.cos(angle) * r * 0.45; const ey = Math.sin(angle) * r * 0.45;
  const px = -Math.sin(angle) * r * 0.3; const py = Math.cos(angle) * r * 0.3;
  ctx.fillStyle = color ?? '#1c222c';
  for (const s of [-1, 1]) {
    circle(ctx, ex + px * s, ey + py * s, Math.max(1, r * 0.16));
    ctx.fill();
  }
}

const SHAPES = {
  // A round body with feet that shuffle and eyes that look ahead.
  grunt(ctx, def, r, angle, phase) {
    const step = Math.sin(phase) * r * 0.18;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.35, r * 0.75 + step, r * 0.22, r * 0.14, 0, 0, TAU);
    ctx.ellipse(r * 0.35, r * 0.75 - step, r * 0.22, r * 0.14, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = def.color;
    circle(ctx, 0, 0, r);
    ctx.fill();
    outline(ctx, r);
    eyes(ctx, r, angle);
  },
  // A sleek arrow that points where it runs.
  runner(ctx, def, r, angle, phase) {
    ctx.rotate(angle);
    const kick = Math.sin(phase) * r * 0.25;
    ctx.strokeStyle = def.color;
    ctx.globalAlpha *= 0.5;
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.beginPath(); // speed lines behind
    ctx.moveTo(-r * 1.1 - kick, -r * 0.3); ctx.lineTo(-r * 1.8 - kick, -r * 0.3);
    ctx.moveTo(-r * 1.1 + kick, r * 0.3); ctx.lineTo(-r * 1.7 + kick, r * 0.3);
    ctx.stroke();
    ctx.globalAlpha /= 0.5;
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.moveTo(r * 1.2, 0); ctx.lineTo(-r * 0.8, -r * 0.75);
    ctx.lineTo(-r * 0.4, 0); ctx.lineTo(-r * 0.8, r * 0.75);
    ctx.closePath();
    ctx.fill();
    outline(ctx, r);
  },
  // A heavy armoured box with a front wedge and treads.
  tank(ctx, def, r, angle, phase) {
    ctx.rotate(angle);
    const step = Math.sin(phase) * r * 0.15;
    ctx.fillStyle = '#3a3f47';
    roundRect(ctx, -r * 0.95, -r * 1.0 + step, r * 1.9, r * 0.4, r * 0.15);
    ctx.fill();
    roundRect(ctx, -r * 0.95, r * 0.6 - step, r * 1.9, r * 0.4, r * 0.15);
    ctx.fill();
    ctx.fillStyle = def.color;
    roundRect(ctx, -r * 0.85, -r * 0.75, r * 1.7, r * 1.5, r * 0.3);
    ctx.fill();
    outline(ctx, r);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)'; // armour plates
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, -r * 0.75); ctx.lineTo(-r * 0.2, r * 0.75);
    ctx.moveTo(r * 0.35, -r * 0.75); ctx.lineTo(r * 0.35, r * 0.75);
    ctx.stroke();
    ctx.fillStyle = '#5d4037';
    ctx.beginPath(); // front wedge
    ctx.moveTo(r * 0.85, -r * 0.45); ctx.lineTo(r * 1.25, 0); ctx.lineTo(r * 0.85, r * 0.45);
    ctx.closePath();
    ctx.fill();
  },
  // A body with two wings that flap.
  flyer(ctx, def, r, angle, phase) {
    const flap = Math.sin(phase * 2) * 0.7;
    ctx.fillStyle = def.color;
    ctx.globalAlpha *= 0.8;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * r * 0.9, -r * 0.2 - flap * r * 0.4, r * 0.85, r * 0.3,
        s * (0.5 + flap * 0.5), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha /= 0.8;
    circle(ctx, 0, 0, r * 0.75);
    ctx.fill();
    outline(ctx, r * 0.75);
    eyes(ctx, r * 0.75, angle);
  },
  // A healer: a round body with a cross, the cross staying upright.
  healer(ctx, def, r, angle, phase) {
    ctx.fillStyle = 'rgba(244, 143, 177, 0.35)';
    circle(ctx, 0, 0, r * (1.25 + 0.1 * Math.sin(phase))); ctx.fill();
    ctx.fillStyle = def.color;
    circle(ctx, 0, 0, r); ctx.fill();
    outline(ctx, r);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, r * 0.28);
    ctx.beginPath(); // the upright cross
    ctx.moveTo(-r * 0.5, 0); ctx.lineTo(r * 0.5, 0);
    ctx.moveTo(0, -r * 0.5); ctx.lineTo(0, r * 0.5); ctx.stroke();
  },
  // A splitter: a soft diamond that wobbles, with a seam down the middle.
  splitter(ctx, def, r, angle, phase) {
    const w = 1 + Math.sin(phase) * 0.12;
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.1 * w); ctx.lineTo(r * 0.95, 0);
    ctx.lineTo(0, r * 1.1 * w); ctx.lineTo(-r * 0.95, 0);
    ctx.closePath();
    ctx.fill();
    outline(ctx, r);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.lineWidth = Math.max(1, r * 0.12);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.9 * w); ctx.lineTo(0, r * 0.9 * w);
    ctx.stroke();
    eyes(ctx, r * 0.8, angle);
  },
  // A mini: just a small bouncing ball with a highlight.
  mini(ctx, def, r, angle, phase) {
    ctx.fillStyle = def.color;
    circle(ctx, 0, 0, r);
    ctx.fill();
    outline(ctx, r);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    circle(ctx, -r * 0.3, -r * 0.3, r * 0.3);
    ctx.fill();
  },
  // The boss: a big spiked body, dark inside, with angry glowing eyes.
  boss(ctx, def, r, angle, phase) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.85, r * 0.95, r * 0.3, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = def.color;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + phase * 0.1;
      const rad = i % 2 === 0 ? r * 1.0 : r * 0.72;
      const px = Math.cos(a) * rad; const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.stroke();
    ctx.fillStyle = '#7f0f22';
    circle(ctx, 0, 0, r * 0.62);
    ctx.fill();
    // Glowing eyes looking towards where it walks.
    const ex = Math.cos(angle) * r * 0.25; const ey = Math.sin(angle) * r * 0.25;
    const px = -Math.sin(angle) * r * 0.24; const py = Math.cos(angle) * r * 0.24;
    ctx.fillStyle = '#ffeb3b';
    for (const s of [-1, 1]) {
      circle(ctx, ex + px * s, ey + py * s, Math.max(1.5, r * 0.13));
      ctx.fill();
    }
  },
};

function blob(ctx, def, r) {
  ctx.fillStyle = def.color;
  circle(ctx, 0, 0, r);
  ctx.fill();
  outline(ctx, r);
}