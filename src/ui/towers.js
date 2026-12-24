// Drawing the six towers: a dark base pad plus a head that turns to its
// target, with a small kick when it fires. The head is a big, bright, solid
// shape in the tower's colour family that stands clearly out from the pad
// (at least 3:1 contrast) at every level. The turning angles and the kick
// are UI-only state (createTowerAnims), fed from 'shot' events; nothing here
// touches game.state. Also draws the small icon for the tower buttons.

import { TOWERS } from '../data.js';

const TAU = Math.PI * 2;
// Light metal for the heads: 8.6:1 against the pad '#252c38'. Steel is the
// darker detail metal, still 3.9:1 on the pad.
const BODY = '#c3ccd6';
const STEEL = '#7d8899';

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

function fill(ctx, color) { ctx.fillStyle = color; ctx.fill(); }

// Pen for lines and rings, and the dark edge for a shape just filled.
function pen(ctx, color, lw) { ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, lw); }
function edge(ctx, lw) { pen(ctx, 'rgba(16, 22, 30, 0.5)', lw); ctx.stroke(); }

// UI-only animation state per tower: the angle the head points at and the
// firing kick (1 right after a shot, decays to 0).
export function createTowerAnims() {
  const map = new Map();
  const ensure = (id) => {
    let a = map.get(id);
    if (!a) { a = { angle: -Math.PI / 2, kick: 0 }; map.set(id, a); }
    return a;
  };
  return {
    onShot(ev) {
      const a = ensure(ev.tower);
      const dx = ev.tx - ev.x;
      const dy = ev.ty - ev.y;
      if (dx !== 0 || dy !== 0) a.angle = Math.atan2(dy, dx);
      a.kick = 1;
    },
    get(t) { return map.get(t.id) ?? null; },
    update(dt) {
      if (!(dt > 0)) return;
      for (const a of map.values()) a.kick = Math.max(0, a.kick - dt * 5);
    },
    // Drop towers that are gone (sold, or a new game).
    sync(towers) {
      const ids = new Set();
      for (const t of towers) ids.add(t.id);
      for (const id of map.keys()) if (!ids.has(id)) map.delete(id);
    },
    clear() { map.clear(); },
  };
}

// Draw one tower at the centre of its cell. `anims` may be null (the build
// preview draws a still tower).
export function drawTower(ctx, t, layout, anims) {
  const cell = layout.cell;
  const cx = layout.ox + (t.c + 0.5) * cell;
  const cy = layout.oy + (t.r + 0.5) * cell;
  const a = anims ? anims.get(t) : null;
  drawTowerAt(ctx, t.type, t.level, a ? a.angle : -Math.PI / 2,
    a ? a.kick : 0, cx, cy, cell);
  // Level pips along the bottom of the cell.
  const dotR = Math.max(1.5, cell * 0.045);
  const gap = cell * 0.18;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < t.level; i++) {
    circle(ctx, cx + (i - (t.level - 1) / 2) * gap, cy + cell * 0.36, dotR);
    ctx.fill();
  }
}

// The whole tower: pad, then the head turned to `angle` and pushed back by
// `kick`, centred on (cx, cy) with cells of size `cell`.
export function drawTowerAt(ctx, type, level, angle, kick, cx, cy, cell) {
  const color = TOWERS[type]?.color ?? '#ffffff';
  // Soft shadow, then the pad.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + cell * 0.3, cell * 0.36, cell * 0.13, 0, 0, TAU);
  ctx.fill();
  roundRect(ctx, cx - cell * 0.42, cy - cell * 0.40, cell * 0.84, cell * 0.80, cell * 0.18);
  fill(ctx, '#252c38');
  const base = ctx.globalAlpha;
  ctx.globalAlpha = base * 0.55;
  pen(ctx, color, cell * 0.035);
  ctx.stroke();
  // Extra trim and corner lights show the level on the pad itself.
  if (level >= 2) {
    ctx.globalAlpha = base * 0.35;
    roundRect(ctx, cx - cell * 0.35, cy - cell * 0.33, cell * 0.70, cell * 0.66, cell * 0.14);
    pen(ctx, color, cell * 0.025);
    ctx.stroke();
  }
  if (level >= 3) {
    ctx.globalAlpha = base * 0.85;
    for (const sx of [-1, 1]) {
      circle(ctx, cx + sx * cell * 0.29, cy - cell * 0.29, Math.max(1.2, cell * 0.04));
      fill(ctx, color);
    }
  }
  ctx.globalAlpha = base;
  // The head: pushed back a little while it kicks, always a big bright
  // shape covering a good part of the pad, growing with the level.
  const k = kick * cell * 0.07;
  const s = cell * (0.24 + 0.045 * (level - 1));
  ctx.save();
  ctx.translate(cx - Math.cos(angle) * k, cy - Math.sin(angle) * k);
  (HEADS[type] ?? simpleHead)(ctx, s, level, color, angle);
  ctx.restore();
}

const HEADS = {
  // A crossbow: a chunky light body with a thick coloured bow and the bolt.
  arrow(ctx, s, level, color, angle) {
    ctx.rotate(angle);
    ctx.lineCap = 'round';
    roundRect(ctx, -s * 0.75, -s * 0.42, s * 1.25, s * 0.84, s * 0.3);
    fill(ctx, BODY); edge(ctx, s * 0.09);
    pen(ctx, color, s * 0.3); // the thick bow
    ctx.beginPath();
    ctx.arc(s * 0.15, 0, s * 0.78, -1.15, 1.15);
    ctx.stroke();
    if (level >= 2) { // a second, smaller bow behind
      pen(ctx, color, s * 0.2);
      ctx.beginPath();
      ctx.arc(-s * 0.35, 0, s * 0.55, -1.0, 1.0);
      ctx.stroke();
    }
    pen(ctx, '#f3edd6', s * 0.16); // the bolt on the string
    ctx.beginPath();
    ctx.moveTo(-s * 0.3, 0);
    ctx.lineTo(s * 1.0, 0);
    ctx.stroke();
    if (level >= 3) { // a gold bolt head
      ctx.beginPath();
      ctx.moveTo(s * 1.15, 0);
      ctx.lineTo(s * 0.8, -s * 0.22);
      ctx.lineTo(s * 0.8, s * 0.22);
      ctx.closePath();
      fill(ctx, color);
    }
  },
  // A cannon: a big light dome with a thick light barrel and orange muzzle.
  cannon(ctx, s, level, color, angle) {
    ctx.rotate(angle);
    const w = s * (level >= 2 ? 0.74 : 0.62);
    const len = s * (1.05 + 0.18 * level);
    roundRect(ctx, -s * 0.3, -w / 2, len + s * 0.3, w, w * 0.35);
    fill(ctx, BODY); edge(ctx, s * 0.08);
    roundRect(ctx, len - s * 0.44, -w / 2, s * 0.44, w, w * 0.22); // muzzle
    fill(ctx, color);
    circle(ctx, len - s * 0.15, 0, Math.max(1, w * 0.2)); // the bore
    fill(ctx, '#1c222c');
    circle(ctx, -s * 0.12, 0, s * 0.72); // the dome over the breech
    fill(ctx, BODY); edge(ctx, s * 0.08);
    circle(ctx, -s * 0.12, 0, s * 0.3);
    fill(ctx, color);
    if (level >= 3) { // a second, thinner barrel on top
      roundRect(ctx, -s * 0.1, -s * 0.82, s * 1.15, s * 0.36, s * 0.16);
      fill(ctx, STEEL);
      ctx.fillRect(s * 0.85, -s * 0.82, s * 0.2, s * 0.36);
      fill(ctx, color);
    }
  },
  // Frost: a bright crystal with shards that point at the target.
  frost(ctx, s, level, color, angle) {
    ctx.save();
    ctx.rotate(angle);
    pen(ctx, '#dff4ff', s * 0.18);
    ctx.beginPath();
    ctx.moveTo(s * 0.7, 0);
    ctx.lineTo(s * 1.35, 0);
    ctx.stroke();
    ctx.restore();
    ctx.beginPath(); // a diamond crystal
    ctx.moveTo(0, -s * 1.05);
    ctx.lineTo(s * 0.75, 0);
    ctx.lineTo(0, s * 1.05);
    ctx.lineTo(-s * 0.75, 0);
    ctx.closePath();
    fill(ctx, color); edge(ctx, s * 0.07);
    ctx.beginPath(); // the bright inner facet
    ctx.moveTo(0, -s * 0.55);
    ctx.lineTo(s * 0.28, 0);
    ctx.lineTo(0, s * 0.2);
    ctx.lineTo(-s * 0.28, 0);
    ctx.closePath();
    fill(ctx, 'rgba(255, 255, 255, 0.75)');
    if (level >= 3) { // three small spikes around the crystal
      pen(ctx, color, s * 0.16);
      ctx.beginPath();
      for (const a of [-2.2, -0.9, 2.2]) {
        ctx.moveTo(Math.cos(a) * s * 0.9, Math.sin(a) * s * 0.9);
        ctx.lineTo(Math.cos(a) * s * 1.4, Math.sin(a) * s * 1.4);
      }
      ctx.stroke();
    }
  },
  // Venom: a big light dome with a coloured top and a nozzle at the target.
  venom(ctx, s, level, color, angle) {
    ctx.save();
    ctx.rotate(angle);
    roundRect(ctx, s * 0.4, -s * 0.24, s * 0.95, s * 0.48, s * 0.22);
    fill(ctx, STEEL);
    circle(ctx, s * 1.3, 0, s * 0.22);
    fill(ctx, color);
    ctx.restore();
    circle(ctx, 0, 0, s * 0.95);
    fill(ctx, BODY); edge(ctx, s * 0.08);
    circle(ctx, 0, -s * 0.1, s * 0.62);
    fill(ctx, color);
    ctx.beginPath(); // two light bubbles
    ctx.arc(-s * 0.2, -s * 0.3, s * 0.16, 0, TAU);
    ctx.arc(s * 0.25, s * 0.05, s * 0.12, 0, TAU);
    fill(ctx, 'rgba(255, 255, 255, 0.5)');
    if (level >= 2) { // a drip at the rim
      circle(ctx, s * 0.55, s * 0.55, s * 0.18);
      fill(ctx, color);
    }
  },
  // Sniper: a solid light-steel rifle: big stock, thick barrel, scope.
  sniper(ctx, s, level, color, angle) {
    ctx.rotate(angle);
    const len = s * (1.45 + 0.25 * level);
    roundRect(ctx, -s * 0.4, -s * 0.19, len + s * 0.4, s * 0.38, s * 0.16);
    fill(ctx, BODY); edge(ctx, s * 0.07); // the thick barrel
    roundRect(ctx, -s * 0.8, -s * 0.32, s * 0.9, s * 0.64, s * 0.2);
    fill(ctx, BODY); edge(ctx, s * 0.07); // the solid stock
    roundRect(ctx, -s * 0.6, -s * 0.66, s * 0.62, s * 0.3, s * 0.12);
    fill(ctx, STEEL); // the scope
    circle(ctx, 0, -s * 0.51, Math.max(1, s * 0.11));
    fill(ctx, color); // its lens
    ctx.fillStyle = color; // the muzzle band
    ctx.fillRect(len - s * 0.3, -s * 0.24, s * 0.3, s * 0.48);
    if (level >= 3) { // a bipod near the muzzle
      pen(ctx, STEEL, s * 0.14);
      ctx.beginPath();
      ctx.moveTo(len * 0.7, 0);
      ctx.lineTo(len * 0.55, -s * 0.5);
      ctx.moveTo(len * 0.7, 0);
      ctx.lineTo(len * 0.55, s * 0.5);
      ctx.stroke();
    }
  },
  // Tesla: a coil sphere between two prongs that point at the target.
  tesla(ctx, s, level, color, angle) {
    ctx.save();
    ctx.rotate(angle);
    pen(ctx, STEEL, s * 0.2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(s * 1.25, -s * 0.45);
    ctx.moveTo(0, 0);
    ctx.lineTo(s * 1.25, s * 0.45);
    ctx.stroke();
    ctx.restore();
    circle(ctx, 0, 0, s * 0.55);
    fill(ctx, STEEL);
    circle(ctx, 0, -s * 0.15, s * (level >= 3 ? 0.72 : 0.55));
    fill(ctx, color);
    circle(ctx, -s * 0.18, -s * 0.35, s * 0.15);
    fill(ctx, 'rgba(255, 255, 255, 0.7)');
    if (level >= 2) { // a ring around the sphere
      const base = ctx.globalAlpha;
      ctx.globalAlpha = base * 0.6;
      pen(ctx, color, s * 0.1);
      circle(ctx, 0, -s * 0.15, s * 0.95);
      ctx.stroke();
      ctx.globalAlpha = base;
    }
  },
};

function simpleHead(ctx, s, color) {
  circle(ctx, 0, 0, s);
  fill(ctx, color);
}

// The small drawn icon on a tower button: the head facing up on its pad,
// scaled to fit a `px` by `px` box. Drawn once when the button is made.
export function drawTowerIcon(ctx, type, px) {
  ctx.clearRect(0, 0, px, px);
  drawTowerAt(ctx, type, 1, -Math.PI / 2, 0, px / 2, px / 2 + px * 0.03, px * 0.9);
}