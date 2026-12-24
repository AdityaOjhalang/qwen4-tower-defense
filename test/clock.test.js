import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedClock } from '../src/clock.js';

const tickMs = 1000 / 60;

test('constructor works with no arguments and with options', () => {
  const a = new FixedClock();
  assert.equal(a.tickRate, 60);
  assert.equal(a.maxTicks, 30);
  const b = new FixedClock({ tickRate: 10, maxTicks: 5 });
  assert.equal(b.tickRate, 10);
  assert.equal(b.maxTicks, 5);
});

test('exact whole ticks are returned', () => {
  const c = new FixedClock();
  assert.equal(c.advance(tickMs), 1);
  assert.equal(c.advance(2 * tickMs), 2);
  assert.equal(c.advance(0), 0);
});

test('leftover time is kept, not lost (no drift)', () => {
  const c = new FixedClock();
  assert.equal(c.advance(1.5 * tickMs), 1);
  assert.ok(c.alpha > 0.4 && c.alpha < 0.6, `alpha ${c.alpha}`);
  assert.equal(c.advance(0.5 * tickMs), 1); // the saved half tick finishes
  assert.equal(c.alpha, 0);
});

test('many small calls total the same as one big call (within 1 tick)', () => {
  const opts = { maxTicks: 1000 }; // no cap, so drift is what we measure
  const small = new FixedClock(opts);
  let total = 0;
  for (let i = 0; i < 120; i++) total += small.advance(1000 / 120);
  const big = new FixedClock(opts);
  const once = big.advance(1000);
  assert.ok(Math.abs(total - once) <= 1, `small ${total} vs big ${once}`);
  assert.ok(Math.abs(total - 60) <= 1, `total ${total} vs 60 ticks`);
});

test('at most maxTicks per call, excess thrown away, not saved up', () => {
  const c = new FixedClock();
  assert.equal(c.advance(10000), 30); // would be 600 ticks, capped
  assert.equal(c.advance(10000), 30); // no time was saved up from before
  assert.ok(c.alpha >= 0 && c.alpha < 1);
  const d = new FixedClock({ maxTicks: 3 });
  assert.equal(d.advance(5000), 3);
  assert.equal(d.advance(0), 0);
  assert.ok(d.alpha < 1);
});

test('negative, NaN and infinite elapsedMs count as 0', () => {
  const c = new FixedClock();
  for (const bad of [-100, -Infinity, NaN, Infinity]) {
    assert.equal(c.advance(bad), 0);
    assert.equal(c.alpha, 0);
  }
  // saved time from before still yields its tick, nothing new added
  assert.equal(c.advance(tickMs), 1);
});

test('speed scales time; speed 0 pauses and saves nothing up', () => {
  const c = new FixedClock();
  assert.equal(c.advance(2 * tickMs, 2), 4);
  const p = new FixedClock();
  assert.equal(p.advance(100, 0), 0);
  assert.equal(p.advance(100, 0), 0);
  assert.equal(p.alpha, 0);
  // the paused calls contributed nothing
  assert.equal(p.advance(2 * tickMs, 1), 2);
});

test('alpha stays in [0, 1) and grows into the tick', () => {
  const c = new FixedClock();
  assert.equal(c.alpha, 0);
  c.advance(0.25 * tickMs);
  const a1 = c.alpha;
  assert.ok(a1 > 0 && a1 < 1);
  c.advance(0.25 * tickMs);
  assert.ok(c.alpha > a1 && c.alpha < 1);
  for (let i = 0; i < 100; i++) {
    c.advance(7.3); // odd amounts
    assert.ok(c.alpha >= 0 && c.alpha < 1, `alpha ${c.alpha}`);
  }
});

test('reset forgets saved time', () => {
  const c = new FixedClock();
  c.advance(1.9 * tickMs);
  c.reset();
  assert.equal(c.alpha, 0);
  assert.equal(c.advance(0.5 * tickMs), 0); // the old 0.9 is gone
  assert.equal(c.advance(0.5 * tickMs), 1);
});

test('custom tickRate', () => {
  const c = new FixedClock({ tickRate: 10 }); // one tick = 100 ms
  assert.equal(c.advance(100), 1);
  assert.equal(c.advance(250), 2);
  assert.ok(Math.abs(c.alpha - 0.5) < 1e-9);
});