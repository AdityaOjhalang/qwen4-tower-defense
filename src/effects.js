// Effects on one enemy: damage with armor, slows, poison stacks, healing.
// Pure functions on the enemy object `{ type, hp, maxHp, slows, poisons }`.
// Dead means hp <= 0; nothing here changes a dead enemy (returns 0).
// Engine code: no DOM, no Date, no timers, no Math.random.

import { ENEMIES, TICK_RATE } from './data.js';

// Most poison stacks kept at once.
const MAX_POISON_STACKS = 5;

function armorOf(enemy) {
  return ENEMIES[enemy.type]?.armor ?? 0;
}

function slowResistOf(enemy) {
  return ENEMIES[enemy.type]?.slowResist ?? 0;
}

// hp lost = max(1, amount - armor), or `amount` when piercing. hp never goes
// below 0. Returns hp really lost. A non-positive or non-finite amount is no
// hit at all.
export function damage(enemy, amount, { pierce = false } = {}) {
  if (enemy.hp <= 0) return 0;
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  let lost = pierce ? amount : Math.max(1, amount - armorOf(enemy));
  if (lost > enemy.hp) lost = enemy.hp;
  enemy.hp -= lost;
  return lost;
}

// Slows do not multiply: only the strongest active one counts, but a weaker
// one that lasts longer takes over when the strong one ends. Entries that can
// never matter are not kept, so the list stays small.
export function addSlow(enemy, factor, ticks) {
  if (enemy.hp <= 0) return 0;
  if (!Number.isFinite(factor) || !Number.isFinite(ticks)) return 0;
  if (factor <= 0 || factor >= 1 || ticks < 1) return 0;
  // An entry the new slow is at least as strong as AND at least as long as
  // can never matter, so it goes.
  enemy.slows = enemy.slows.filter(
    (s) => !(factor <= s.factor && ticks >= s.ticks),
  );
  // Only add if no kept entry is at least as strong AND at least as long:
  // then the new one could never be the strongest while it lives.
  const dominated = enemy.slows.some(
    (s) => s.factor <= factor && s.ticks >= ticks,
  );
  if (!dominated) enemy.slows.push({ factor, ticks });
  return 0;
}

// Speed multiplier now, 1 if no slow is active. slowResist weakens it.
export function slowFactor(enemy) {
  let factor = 1;
  for (const s of enemy.slows) {
    if (s.ticks > 0 && s.factor < factor) factor = s.factor;
  }
  const resist = slowResistOf(enemy);
  return 1 - (1 - factor) * (1 - resist);
}

// Stacks add up, at most 5. A 6th replaces the stack with the least total
// damage left (dps * ticks / TICK_RATE), but only if the new one has more
// damage left than that.
export function addPoison(enemy, dps, ticks) {
  if (enemy.hp <= 0) return 0;
  if (!Number.isFinite(dps) || !Number.isFinite(ticks) || dps <= 0 || ticks < 1) {
    return 0;
  }
  if (enemy.poisons.length < MAX_POISON_STACKS) {
    enemy.poisons.push({ dps, ticks });
    return 0;
  }
  let weakest = 0;
  for (let i = 1; i < enemy.poisons.length; i++) {
    if (enemy.poisons[i].dps * enemy.poisons[i].ticks <
        enemy.poisons[weakest].dps * enemy.poisons[weakest].ticks) {
      weakest = i;
    }
  }
  if (dps * ticks > enemy.poisons[weakest].dps * enemy.poisons[weakest].ticks) {
    enemy.poisons[weakest] = { dps, ticks };
  }
  return 0;
}

// One tick. Every poison stack deals dps / TICK_RATE (ignores armor), all
// durations go down by 1, finished ones are removed. A poison of N ticks
// deals exactly N ticks of damage. Returns hp lost.
export function tickEffects(enemy) {
  if (enemy.hp <= 0) return 0;
  let lost = 0;
  for (const p of enemy.poisons) {
    const cut = Math.min(p.dps / TICK_RATE, enemy.hp);
    enemy.hp -= cut;
    lost += cut;
  }
  for (const s of enemy.slows) s.ticks -= 1;
  for (const p of enemy.poisons) p.ticks -= 1;
  enemy.slows = enemy.slows.filter((s) => s.ticks > 0);
  enemy.poisons = enemy.poisons.filter((p) => p.ticks > 0);
  return lost;
}

// Never above maxHp. A poisoned enemy gets only half. Returns hp really
// gained.
export function heal(enemy, amount) {
  if (enemy.hp <= 0) return 0;
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  let gain = enemy.poisons.length > 0 ? amount / 2 : amount;
  const room = enemy.maxHp - enemy.hp;
  if (gain > room) gain = room;
  if (gain <= 0) return 0;
  enemy.hp += gain;
  return gain;
}