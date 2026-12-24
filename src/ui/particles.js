// A small particle system for the game canvas: sparks, expanding rings,
// short streaks and rising "+money" numbers. Plain JavaScript with no DOM
// access at import time, so Node tests can use it. Units match the game:
// x, y and size are in cells, vx and vy in cells per second, life in real
// seconds. Never more than `max` alive: the oldest are dropped first, and a
// particle never lives longer than MAX_LIFE, so the list cannot grow.

const MAX_LIFE = 4; // seconds, whatever the caller asks for
const KINDS = new Set(['dot', 'ring', 'spark', 'text']);

function num(v, d) {
  return Number.isFinite(v) ? v : d;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class Particles {
  constructor(max = 400) {
    this.max = clamp(Math.round(num(max, 400)), 1, 100000);
    this.list = [];
  }

  get count() {
    return this.list.length;
  }

  // One new particle. Every option is checked: missing, NaN or wrong types
  // fall back to a sane default, so garbage can never break the frame loop.
  spawn(o) {
    if (o === null || typeof o !== 'object') return;
    const life = clamp(num(o.life, 0.5), 0.02, MAX_LIFE);
    const p = {
      x: num(o.x, 0),
      y: num(o.y, 0),
      vx: num(o.vx, 0),
      vy: num(o.vy, 0),
      life,
      ttl: life,
      size: clamp(num(o.size, 0.1), 0.005, 3),
      color: typeof o.color === 'string' ? o.color : '#ffffff',
      kind: KINDS.has(o.kind) ? o.kind : 'dot',
      text: typeof o.text === 'string' ? o.text.slice(0, 16) : '',
      gravity: clamp(num(o.gravity, 0), -50, 50),
      drag: clamp(num(o.drag, 0), 0, 30),
      grow: clamp(num(o.grow, 0), 0, 30),
    };
    this.list.push(p);
    while (this.list.length > this.max) this.list.shift();
  }

  // Age everything by `seconds` of real time and drop the dead. A zero,
  // negative or NaN step changes nothing (the game is paused or frozen).
  update(dt) {
    if (!(dt > 0)) return;
    const list = this.list;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.ttl -= dt;
      if (p.ttl <= 0) {
        list.splice(i, 1);
        continue;
      }
      if (p.gravity !== 0) p.vy += p.gravity * dt;
      if (p.drag !== 0) {
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k;
        p.vy *= k;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  // Draw every alive particle. Solid colours and alpha only: no gradients,
  // no shadow, no canvas reads, so hundreds are cheap on a phone.
  draw(ctx, layout) {
    const list = this.list;
    if (list.length === 0) return;
    const cell = layout.cell;
    if (!(cell > 0)) return;
    let textFont = false;
    for (const p of list) {
      const t = clamp(p.ttl / p.life, 0, 1); // 1 at birth, 0 at death
      const px = layout.ox + p.x * cell;
      const py = layout.oy + p.y * cell;
      ctx.globalAlpha = t < 0.4 ? t * 2.5 : 1; // full, then fade out
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.kind === 'dot') {
        const r = p.size * cell * (1 + p.grow * (1 - t));
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.5, r), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'ring') {
        const r = (p.size + p.grow * (1 - t)) * cell;
        ctx.lineWidth = Math.max(1, cell * 0.05);
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.5, r), 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'spark') {
        ctx.lineWidth = Math.max(1, p.size * cell * 0.8);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - p.vx * cell * 0.05, py - p.vy * cell * 0.05);
        ctx.stroke();
      } else {
        // text: a rising number such as "+8"
        if (!textFont) {
          ctx.font = `700 ${Math.max(10, Math.round(cell * 0.3))}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          textFont = true;
        }
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillText(p.text, px + 1, py + 1);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, px, py);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Forget everything (used by "Play again").
  clear() {
    this.list.length = 0;
  }
}