import test from 'node:test';
import assert from 'node:assert/strict';
import {
  damage, addSlow, slowFactor, addPoison, tickEffects, heal,
} from '../src/effects.js';
import { Rng } from '../src/rng.js';

function enemy(type = 'grunt', over = {}) {
  const base = { grunt: 30, tank: 90, boss: 800, runner: 22 }[type] ?? 30;
  return { type, hp: base, maxHp: base, slows: [], poisons: [], ...over };
}

const near = (a, b, msg) =>
  assert.ok(Math.abs(a - b) < 1e-12, `${msg ?? ''} ${a} != ${b}`);

// --- dead enemies: nothing changes, every function returns 0 -------------

test('dead enemy: all effects return 0 and change nothing', () => {
  const e = enemy('grunt', { hp: 0 });
  const before = JSON.stringify(e);
  assert.equal(damage(e, 10), 0);
  assert.equal(addSlow(e, 0.5, 100), 0);
  assert.equal(addPoison(e, 30, 60), 0);
  assert.equal(tickEffects(e), 0);
  assert.equal(heal(e, 12), 0);
  assert.equal(JSON.stringify(e), before);
  const dead = enemy('grunt', { hp: -5 });
  assert.equal(damage(dead, 10), 0);
  assert.equal(tickEffects(dead), 0);
  assert.equal(heal(dead, 12), 0);
});

// --- damage: armor, pierce, floor of 1, never below 0 --------------------

test('damage uses armor from ENEMIES (grunt 0, tank 11)', () => {
  const g = enemy('grunt'); // armor 0
  assert.equal(damage(g, 10), 10);
  assert.equal(g.hp, 20);
  const t = enemy('tank'); // armor 11
  assert.equal(damage(t, 20), 9);
  assert.equal(t.hp, 81);
});

test('damage never loses less than 1, even against heavy armor', () => {
  const t = enemy('tank'); // armor 6
  assert.equal(damage(t, 2), 1); // max(1, 2 - 6)
  assert.equal(damage(t, 3), 1); // max(1, 0)
  assert.equal(t.hp, 88);
  const b = enemy('boss'); // armor 9
  assert.equal(damage(b, 4), 1);
});

test('pierce ignores armor', () => {
  const t = enemy('tank');
  assert.equal(damage(t, 10, { pierce: true }), 10);
  assert.equal(t.hp, 80);
  const b = enemy('boss');
  assert.equal(damage(b, 40, { pierce: true }), 40);
});

test('hp never goes below 0; damage returns hp really lost', () => {
  const g = enemy('grunt'); // hp 30
  assert.equal(damage(g, 100), 30);
  assert.equal(g.hp, 0);
  assert.equal(damage(g, 100), 0); // now dead
});

test('non-positive or garbage amount is no hit', () => {
  const g = enemy('grunt');
  assert.equal(damage(g, 0), 0);
  assert.equal(damage(g, -5), 0);
  assert.equal(damage(g, NaN), 0);
  assert.equal(g.hp, 30);
});

// --- slow: strongest counts, no multiplying, takeover, pruning -----------

test('slowFactor is 1 with no slows', () => {
  assert.equal(slowFactor(enemy('grunt')), 1);
});

test('factor 0.6 means 60% speed; slows do not multiply', () => {
  const e = enemy('grunt');
  addSlow(e, 0.6, 120);
  near(slowFactor(e), 0.6);
  addSlow(e, 0.5, 120);
  near(slowFactor(e), 0.5); // strongest, not 0.6 * 0.5
  assert.equal(e.slows.length, 1); // equal-strength old entry pruned
});

test('a weaker slow that lasts longer takes over when the strong one ends', () => {
  const e = enemy('grunt');
  addSlow(e, 0.5, 2); // strong, short
  addSlow(e, 0.6, 5); // weak, longer: both kept
  assert.equal(e.slows.length, 2);
  near(slowFactor(e), 0.5);
  tickEffects(e);
  tickEffects(e); // strong one finished
  assert.equal(e.slows.length, 1);
  near(slowFactor(e), 0.6);
  for (let i = 0; i < 5; i++) tickEffects(e);
  assert.equal(e.slows.length, 0);
  assert.equal(slowFactor(e), 1);
});

test('entries that can never matter are not kept', () => {
  // weak + short, while a strong + long one is active: never counts
  const e = enemy('grunt');
  addSlow(e, 0.5, 10);
  addSlow(e, 0.6, 5);
  assert.equal(e.slows.length, 1);
  assert.deepEqual(e.slows, [{ factor: 0.5, ticks: 10 }]);
  // new slow at least as strong AND as long as an old one: old goes
  const f = enemy('grunt');
  addSlow(f, 0.7, 10);
  addSlow(f, 0.6, 12);
  assert.equal(f.slows.length, 1);
  assert.deepEqual(f.slows, [{ factor: 0.6, ticks: 12 }]);
  // a stream of entries each dominating the last keeps the list tiny
  const g = enemy('grunt');
  for (let i = 0; i < 50; i++) addSlow(g, 0.9 - i / 1000, 50);
  assert.equal(g.slows.length, 1, 'list stayed small');
  assert.deepEqual(g.slows, [{ factor: 0.9 - 49 / 1000, ticks: 50 }]);
});

test('invalid slow input is ignored', () => {
  const e = enemy('grunt');
  assert.equal(addSlow(e, 0, 100), 0);
  assert.equal(addSlow(e, 1, 100), 0);
  assert.equal(addSlow(e, 0.5, 0), 0);
  assert.equal(addSlow(e, 0.5, -3), 0);
  assert.equal(addSlow(e, 0.5, NaN), 0);
  assert.deepEqual(e.slows, []);
});

test('slowResist weakens the slow (boss 0.3)', () => {
  const e = enemy('boss');
  addSlow(e, 0.6, 120);
  // 1 - (1 - 0.6) * (1 - 0.3) = 0.72
  near(slowFactor(e), 0.72);
  const g = enemy('grunt'); // slowResist 0
  addSlow(g, 0.6, 120);
  near(slowFactor(g), 0.6);
});

// --- poison: stacking, cap of 5, exact total damage, ignores armor -------

test('poison stacks add up', () => {
  const e = enemy('grunt', { hp: 1000, maxHp: 1000 });
  addPoison(e, 30, 60); // 0.5 per tick
  addPoison(e, 90, 60); // 1.5 per tick
  assert.equal(e.poisons.length, 2);
  near(tickEffects(e), 2);
  assert.equal(e.hp, 998);
});

test('a poison of N ticks deals exactly N ticks of damage', () => {
  // dps 30 for 60 ticks: 0.5 every tick, 30 total, exact in binary
  const e = enemy('grunt', { hp: 1000, maxHp: 1000 });
  addPoison(e, 30, 60);
  let total = 0;
  for (let i = 0; i < 60; i++) total += tickEffects(e);
  near(total, 30, 'total poison damage');
  assert.equal(e.hp, 970);
  assert.deepEqual(e.poisons, []);
  // the 61st tick does nothing more
  assert.equal(tickEffects(e), 0);
  // another dps, exact too: 15/60 = 0.25, 120 ticks
  const f = enemy('grunt', { hp: 1000, maxHp: 1000 });
  addPoison(f, 15, 120);
  let total2 = 0;
  for (let i = 0; i < 120; i++) total2 += tickEffects(f);
  near(total2, 30, 'total poison damage 2');
});

test('poison ignores armor', () => {
  const t = enemy('tank', { hp: 1000, maxHp: 1000 }); // armor 3
  addPoison(t, 30, 60);
  let total = 0;
  for (let i = 0; i < 60; i++) total += tickEffects(t);
  near(total, 30, 'armor must not cut poison');
});

test('at most 5 poison stacks; a 6th replaces only if stronger', () => {
  const e = enemy('grunt', { hp: 100000, maxHp: 100000 });
  for (let i = 0; i < 5; i++) addPoison(e, 6, 60 + i); // 6 total left: 6*(60+i)
  assert.equal(e.poisons.length, 5);
  // weakest left damage is stack 0 (6*60 = 360)
  // a new one with less total damage left is refused
  addPoison(e, 1, 100); // 100 < 360
  assert.equal(e.poisons.length, 5);
  assert.deepEqual(e.poisons[0], { dps: 6, ticks: 60 });
  // a new one with more total damage left replaces the weakest stack
  addPoison(e, 10, 100); // 1000 > 360
  assert.equal(e.poisons.length, 5);
  assert.deepEqual(e.poisons[0], { dps: 10, ticks: 100 });
  assert.deepEqual(e.poisons[1], { dps: 6, ticks: 61 });
  // invalid input is ignored
  const f = enemy('grunt');
  addPoison(f, 0, 60);
  addPoison(f, 6, 0);
  addPoison(f, 6, -1);
  addPoison(f, NaN, 60);
  assert.deepEqual(f.poisons, []);
});

test('poison can kill, hp never goes below 0', () => {
  const e = enemy('grunt', { hp: 2 });
  addPoison(e, 300, 60); // 5 per tick
  assert.equal(tickEffects(e), 2);
  assert.equal(e.hp, 0);
  assert.equal(tickEffects(e), 0); // dead next tick
});

// --- tickEffects: durations go down, finished ones are removed -----------

test('tickEffects shortens all durations and removes finished ones', () => {
  const e = enemy('grunt');
  addSlow(e, 0.6, 2);
  addPoison(e, 30, 2);
  tickEffects(e);
  assert.deepEqual(e.slows, [{ factor: 0.6, ticks: 1 }]);
  assert.deepEqual(e.poisons, [{ dps: 30, ticks: 1 }]);
  tickEffects(e);
  assert.deepEqual(e.slows, []);
  assert.deepEqual(e.poisons, []);
});

test('tickEffects returns hp really lost', () => {
  const e = enemy('grunt', { hp: 100, maxHp: 100 });
  addPoison(e, 30, 10);
  near(tickEffects(e), 0.5);
  assert.equal(e.hp, 99.5);
  assert.equal(tickEffects(e), 0.5);
  assert.equal(e.hp, 99);
});

// --- heal: capped at maxHp, halved when poisoned -------------------------

test('heal caps at maxHp and returns hp really gained', () => {
  const e = enemy('grunt'); // hp 30, maxHp 30
  e.hp = 10;
  assert.equal(heal(e, 12), 12);
  assert.equal(e.hp, 22);
  assert.equal(heal(e, 100), 8); // only room to maxHp
  assert.equal(e.hp, 30);
  assert.equal(heal(e, 5), 0); // already full
});

test('a poisoned enemy heals only half', () => {
  const e = enemy('grunt');
  e.hp = 10;
  addPoison(e, 6, 60);
  assert.equal(heal(e, 12), 6);
  assert.equal(e.hp, 16);
  // half, then capped by maxHp
  e.hp = 28;
  assert.equal(heal(e, 12), 2);
  assert.equal(e.hp, 30);
  // no poison left: full heal again
  e.poisons = [];
  e.hp = 10;
  assert.equal(heal(e, 10), 10);
});

test('non-positive or garbage heal amount gains nothing', () => {
  const e = enemy('grunt');
  e.hp = 10;
  assert.equal(heal(e, 0), 0);
  assert.equal(heal(e, -5), 0);
  assert.equal(heal(e, NaN), 0);
  assert.equal(e.hp, 10);
});

// --- random test: pruned slows equal a keep-everything model -------------

test('random: pruning never changes the strongest active slow', () => {
  for (const seed of [1, 42, -7, 123456789]) {
    const rng = new Rng(seed);
    const e = enemy('grunt', { hp: 1e9, maxHp: 1e9 });
    // reference: keep every slow ever added, never prune
    const ref = { slows: [] };
    for (let step = 0; step < 4000; step++) {
      if (rng.next() < 0.55) {
        const factor = rng.int(30, 90) / 100; // 0.30 .. 0.90
        const ticks = rng.int(1, 200);
        addSlow(e, factor, ticks);
        ref.slows.push({ factor, ticks });
      } else {
        tickEffects(e);
        for (const s of ref.slows) s.ticks -= 1;
        ref.slows = ref.slows.filter((s) => s.ticks > 0);
      }
      // strongest active factor from the keep-everything list
      let want = 1;
      for (const s of ref.slows) if (s.ticks > 0 && s.factor < want) want = s.factor;
      near(slowFactor(e), want, `seed ${seed} step ${step}`);
      assert.ok(e.slows.length <= ref.slows.length, 'pruned list is never bigger');
      // every kept entry can still matter: no two entries where one is at
      // least as strong AND at least as long as the other
      for (const a of e.slows) {
        for (const b of e.slows) {
          if (a !== b) {
            assert.ok(!(a.factor <= b.factor && a.ticks >= b.ticks),
              `redundant entry kept: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
          }
        }
      }
    }
  }
});