import test from 'node:test';
import assert from 'node:assert/strict';
import { Particles } from '../src/ui/particles.js';

// A fake 2d context that records nothing and accepts everything, so draw()
// can be checked in Node without a canvas.
function fakeCtx() {
  const noop = () => {};
  return {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    font: '', textAlign: '',
    beginPath: noop, arc: noop, fill: noop, stroke: noop, moveTo: noop,
    lineTo: noop, fillText: noop, save: noop, restore: noop,
  };
}

const LAYOUT = { cell: 30, ox: 0, oy: 0 };

test('a module import needs no page: it works in plain Node', () => {
  // Getting here at all proves the import did not touch the DOM.
  const p = new Particles();
  assert.equal(p.count, 0);
});

test('spawn applies the documented defaults', () => {
  const p = new Particles();
  p.spawn({ x: 1, y: 2 });
  assert.equal(p.count, 1);
  const o = p.list[0];
  assert.equal(o.vx, 0);
  assert.equal(o.vy, 0);
  assert.equal(o.life, 0.5);
  assert.equal(o.size, 0.1);
  assert.equal(o.color, '#ffffff');
  assert.equal(o.kind, 'dot');
});

test('spawn keeps the options it is given', () => {
  const p = new Particles();
  p.spawn({ x: 3, y: 4, vx: 2, vy: -1, life: 0.2, size: 0.3, color: '#f00', kind: 'ring' });
  const o = p.list[0];
  assert.equal(o.x, 3);
  assert.equal(o.vx, 2);
  assert.equal(o.life, 0.2);
  assert.equal(o.color, '#f00');
  assert.equal(o.kind, 'ring');
});

test('spawn survives garbage without throwing', () => {
  const p = new Particles();
  p.spawn(null);
  p.spawn(undefined);
  p.spawn('nonsense');
  assert.equal(p.count, 0);
  p.spawn({ x: NaN, y: Infinity, life: NaN, size: -5, color: 42, kind: 'bogus', vx: NaN });
  assert.equal(p.count, 1);
  const o = p.list[0];
  assert.ok(Number.isFinite(o.x) && Number.isFinite(o.vx) && Number.isFinite(o.life));
  assert.ok(o.size > 0);
  assert.equal(o.color, '#ffffff');
  assert.equal(o.kind, 'dot');
});

test('no particle lives forever: life is capped', () => {
  const p = new Particles();
  p.spawn({ life: 10000 });
  assert.ok(p.list[0].life <= 4);
  p.update(4); // four seconds is enough for any allowed life
  assert.equal(p.count, 0);
});

test('the list never grows past max: the oldest go first', () => {
  const p = new Particles(3);
  p.spawn({ x: 1 });
  p.spawn({ x: 2 });
  p.spawn({ x: 3 });
  p.spawn({ x: 4 });
  p.spawn({ x: 5 });
  assert.equal(p.count, 3);
  assert.deepEqual(p.list.map((o) => o.x), [3, 4, 5]);
  // Even a flood of hundreds stays capped.
  const q = new Particles(10);
  for (let i = 0; i < 500; i++) q.spawn({ x: i });
  assert.equal(q.count, 10);
  assert.equal(q.list[q.list.length - 1].x, 499);
});

test('update moves particles and removes the dead', () => {
  const p = new Particles();
  p.spawn({ x: 0, y: 0, vx: 2, vy: -1, life: 0.5 });
  p.update(0.25);
  const o = p.list[0];
  assert.ok(Math.abs(o.x - 0.5) < 1e-9);
  assert.ok(Math.abs(o.y + 0.25) < 1e-9);
  p.update(0.25); // the life is over
  assert.equal(p.count, 0);
});

test('update with zero, negative or NaN time changes nothing (paused)', () => {
  const p = new Particles();
  p.spawn({ x: 1, y: 1, life: 1 });
  const before = { ...p.list[0] };
  p.update(0);
  p.update(-1);
  p.update(NaN);
  assert.deepEqual(p.list[0], before);
  assert.equal(p.count, 1);
});

test('gravity and drag bend the movement', () => {
  const p = new Particles();
  p.spawn({ x: 0, y: 0, vy: -2, gravity: 4, life: 2 });
  p.update(0.25); // vy becomes -1, the enemy-puff style arc goes up first
  assert.ok(p.list[0].vy > -2);
  assert.ok(p.list[0].y < 0);
  const q = new Particles();
  q.spawn({ x: 0, y: 0, vx: 10, drag: 5, life: 2 });
  q.update(0.1);
  assert.ok(q.list[0].vx < 10); // drag slowed it down
});

test('clear forgets everything', () => {
  const p = new Particles();
  p.spawn({ x: 1 });
  p.spawn({ x: 2 });
  p.clear();
  assert.equal(p.count, 0);
});

test('draw runs on a bare context and resets the alpha', () => {
  const p = new Particles();
  const ctx = fakeCtx();
  p.draw(ctx, LAYOUT); // nothing alive: nothing to do
  for (const kind of ['dot', 'ring', 'spark', 'text']) {
    p.spawn({ kind, text: '+8', x: 1, y: 1, vx: 1, vy: 1, size: 0.1, grow: 1 });
  }
  p.draw(ctx, LAYOUT);
  assert.equal(ctx.globalAlpha, 1);
  // A layout without size draws nothing but must not throw either.
  p.draw(ctx, { cell: 0, ox: 0, oy: 0 });
});

test('the constructor guards its max', () => {
  assert.equal(new Particles(0).max, 1);
  assert.equal(new Particles(-5).max, 1);
  assert.equal(new Particles(NaN).max, 400);
  assert.equal(new Particles(2.7).max, 3);
});