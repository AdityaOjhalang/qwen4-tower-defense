import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/rng.js';

test('next() stays in [0, 1) for many seeds, 0 and negatives included', () => {
  for (const seed of [0, 1, -1, 42, -12345, 2147483647, 4294967296, -9876543210]) {
    const r = new Rng(seed);
    for (let i = 0; i < 500; i++) {
      const x = r.next();
      assert.ok(x >= 0 && x < 1, `seed ${seed}: got ${x}`);
    }
  }
});

test('nearby seeds give unrelated first numbers (golden values)', () => {
  // Fixed by the implementation; guards against seed correlation.
  const golden = {
    0: 0.266429208685,
    1: 0.317911302438,
    2: 0.518674480030,
    3: 0.915638977429,
    '-1': 0.103872231208,
    '-2': 0.461411081487,
  };
  for (const [seed, expected] of Object.entries(golden)) {
    assert.equal(new Rng(Number(seed)).next().toFixed(12), expected.toFixed(12));
  }
});

test('nearby seeds give different streams and a sane average', () => {
  const streams = [];
  for (let seed = 1; seed <= 6; seed++) {
    const r = new Rng(seed);
    streams.push(Array.from({ length: 20 }, () => r.next()));
  }
  for (let i = 0; i < streams.length; i++) {
    for (let j = i + 1; j < streams.length; j++) {
      assert.notDeepEqual(streams[i], streams[j], `seeds ${i + 1} and ${j + 1} agree`);
    }
  }
  // Even spread: mean close to 0.5 over 200 draws.
  const r = new Rng(7);
  let sum = 0;
  for (let i = 0; i < 200; i++) sum += r.next();
  assert.ok(Math.abs(sum / 200 - 0.5) < 0.1, `mean ${sum / 200}`);
});

test('int(min, max) includes both ends and spreads evenly', () => {
  const r = new Rng(99);
  const counts = new Map();
  for (let i = 0; i < 6000; i++) {
    const v = r.int(1, 6);
    assert.ok(Number.isInteger(v) && v >= 1 && v <= 6, `got ${v}`);
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  assert.equal(counts.size, 6);
  for (const n of counts.values()) assert.ok(n > 700 && n < 1300, `count ${n}`);
});

test('int edge cases: single value, negatives, zeros', () => {
  const r = new Rng(5);
  assert.equal(r.int(3, 3), 3);
  assert.equal(r.int(0, 0), 0);
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(r.int(-5, 5));
  assert.equal(seen.size, 11);
  assert.ok(seen.has(-5) && seen.has(5));
  assert.throws(() => r.int(5, 4), RangeError);
});

test('pick returns members only, throws on empty array', () => {
  const r = new Rng(11);
  const arr = ['a', 'b', 'c'];
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const v = r.pick(arr);
    assert.ok(arr.includes(v));
    seen.add(v);
  }
  assert.equal(seen.size, 3);
  assert.equal(r.pick([42]), 42);
  assert.throws(() => r.pick([]), RangeError);
});

test('getState is JSON-safe and setState continues exactly', () => {
  const r1 = new Rng(42);
  r1.next(); r1.int(0, 10); r1.next();
  const state = r1.getState();
  assert.equal(state, JSON.parse(JSON.stringify(state)));
  assert.ok(Number.isInteger(state));

  const r2 = new Rng(-999); // different seed on purpose
  r2.setState(state);
  for (let i = 0; i < 50; i++) assert.equal(r2.next(), r1.next());

  // Save, load, keep going: same sequence as not stopping.
  const r3 = new Rng(42);
  r3.next(); r3.int(0, 10);
  const mid = r3.getState();
  const restA = [];
  for (let i = 0; i < 10; i++) restA.push(r3.next());
  const r4 = new Rng(1);
  r4.setState(mid);
  const restB = [];
  for (let i = 0; i < 10; i++) restB.push(r4.next());
  assert.deepEqual(restB, restA);
});

test('setState refuses garbage', () => {
  const r = new Rng(1);
  for (const bad of [-1, 0x100000000, 1.5, NaN, Infinity, 'x', null, undefined]) {
    assert.throws(() => r.setState(bad), TypeError);
  }
});