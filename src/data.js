// Game numbers: constants, towers, enemies, waves. Pure data plus two small
// helpers (enemyHp, waveBonus). No grid, DOM or randomness here.

// How these numbers were chosen (rough fairness pass; task 16 tunes them with
// the bot):
// - Income: wave 1 pays about 34 (8 grunts x 3 bounty + 10 bonus), enough for
//   one arrow tower (20) or one upgrade. Late waves pay around 250. Money
//   grows slower than enemy hp (15% per wave plus growing counts), so
//   upgrades and counter-picks matter more as waves go on.
// - Difficulty: total hp per wave rises steadily (the test checks it never
//   drops), new enemy types arrive one per wave, bosses at wave 10 and 20.
// - Towers: arrow (20) is the cheap baseline; every other tower costs 30-50
//   and trades raw damage for a job: splash, slow, poison, range+pierce or
//   chain. No tower is better than another in every stat for less money.

export const TICK_RATE = 60;
export const MAX_LEVEL = 3;
export const SELL_RATE = 0.7;
export const TARGET_MODES = ['first', 'last', 'strongest', 'closest'];
export const START = { money: 60, lives: 20 };

export const TOWERS = {
  arrow: {
    name: 'Arrow Tower',
    desc: 'Cheap and quick, hits ground and air.',
    color: '#ffd54f',
    ground: true,
    air: true,
    pierce: false,
    projectileSpeed: 8,
    levels: [
      { cost: 20, damage: 8, range: 2.5, cooldown: 30 },
      { cost: 25, damage: 14, range: 2.8, cooldown: 24 },
      { cost: 35, damage: 24, range: 3.1, cooldown: 20 },
    ],
  },
  cannon: {
    name: 'Cannon',
    desc: 'Slow splash shots, ground only.',
    color: '#ff7043',
    ground: true,
    air: false,
    pierce: false,
    projectileSpeed: 5,
    levels: [
      { cost: 40, damage: 18, range: 2.2, cooldown: 70, splash: 1.0 },
      { cost: 45, damage: 30, range: 2.4, cooldown: 64, splash: 1.2 },
      { cost: 60, damage: 48, range: 2.6, cooldown: 58, splash: 1.5 },
    ],
  },
  frost: {
    name: 'Frost Tower',
    desc: 'Chills enemies, making them walk slower.',
    color: '#4fc3f7',
    ground: true,
    air: true,
    pierce: false,
    projectileSpeed: 6,
    levels: [
      { cost: 30, damage: 4, range: 2.2, cooldown: 40, slow: { factor: 0.6, ticks: 120 } },
      { cost: 35, damage: 7, range: 2.4, cooldown: 36, slow: { factor: 0.5, ticks: 140 } },
      { cost: 50, damage: 11, range: 2.6, cooldown: 32, slow: { factor: 0.4, ticks: 170 } },
    ],
  },
  venom: {
    name: 'Venom Tower',
    desc: 'Poison keeps hurting enemies over time.',
    color: '#b2ff59',
    ground: true,
    air: true,
    pierce: false,
    projectileSpeed: 7,
    levels: [
      { cost: 35, damage: 3, range: 2.3, cooldown: 45, poison: { dps: 6, ticks: 120 } },
      { cost: 40, damage: 5, range: 2.5, cooldown: 42, poison: { dps: 10, ticks: 150 } },
      { cost: 55, damage: 8, range: 2.7, cooldown: 38, poison: { dps: 16, ticks: 180 } },
    ],
  },
  sniper: {
    name: 'Sniper',
    desc: 'Very long range, pierces armor, hits at once.',
    color: '#e0e0e0',
    ground: true,
    air: true,
    pierce: true,
    projectileSpeed: 0,
    levels: [
      { cost: 50, damage: 40, range: 4.0, cooldown: 100 },
      { cost: 55, damage: 65, range: 4.5, cooldown: 92 },
      { cost: 75, damage: 110, range: 5.0, cooldown: 85 },
    ],
  },
  tesla: {
    name: 'Tesla Coil',
    desc: 'Lightning jumps between nearby enemies.',
    color: '#b388ff',
    ground: true,
    air: true,
    pierce: false,
    projectileSpeed: 0,
    levels: [
      { cost: 45, damage: 10, range: 2.0, cooldown: 50, chain: { jumps: 2, radius: 1.5, falloff: 0.7 } },
      { cost: 50, damage: 15, range: 2.2, cooldown: 46, chain: { jumps: 3, radius: 1.7, falloff: 0.7 } },
      { cost: 70, damage: 22, range: 2.4, cooldown: 42, chain: { jumps: 4, radius: 2.0, falloff: 0.75 } },
    ],
  },
};

export const ENEMIES = {
  grunt: {
    name: 'Grunt', color: '#b0bec5', hp: 30, speed: 1.0, armor: 0,
    flying: false, bounty: 3, lifeCost: 1, slowResist: 0, size: 0.3,
  },
  runner: {
    name: 'Runner', color: '#ffca28', hp: 22, speed: 1.3, armor: 0,
    flying: false, bounty: 3, lifeCost: 1, slowResist: 0, size: 0.25,
  },
  tank: {
    name: 'Tank', color: '#8d6e63', hp: 90, speed: 0.6, armor: 3,
    flying: false, bounty: 8, lifeCost: 1, slowResist: 0, size: 0.4,
  },
  flyer: {
    name: 'Flyer', color: '#4dd0e1', hp: 25, speed: 1.1, armor: 0,
    flying: true, bounty: 5, lifeCost: 1, slowResist: 0, size: 0.25,
  },
  healer: {
    name: 'Healer', color: '#f48fb1', hp: 45, speed: 0.8, armor: 0,
    flying: false, bounty: 7, lifeCost: 1, slowResist: 0, size: 0.3,
    heal: { amount: 12, radius: 2.0, every: 90 },
  },
  splitter: {
    name: 'Splitter', color: '#26a69a', hp: 55, speed: 0.8, armor: 0,
    flying: false, bounty: 6, lifeCost: 1, slowResist: 0, size: 0.35,
    split: { type: 'mini', count: 3 },
  },
  mini: {
    name: 'Mini', color: '#80cbc4', hp: 12, speed: 1.4, armor: 0,
    flying: false, bounty: 1, lifeCost: 1, slowResist: 0, size: 0.2,
  },
  boss: {
    name: 'Boss', color: '#ff1744', hp: 800, speed: 0.45, armor: 5,
    flying: false, bounty: 50, lifeCost: 3, slowResist: 0.5, size: 0.5,
  },
};

// 20 waves. A group { type, count, gap, delay }: the first enemy after
// `delay` ticks from wave start, then one every `gap` ticks.
export const WAVES = [
  [{ type: 'grunt', count: 8, gap: 40, delay: 0 }],
  [{ type: 'grunt', count: 8, gap: 40, delay: 0 },
   { type: 'runner', count: 4, gap: 50, delay: 200 }],
  [{ type: 'grunt', count: 10, gap: 38, delay: 0 },
   { type: 'runner', count: 5, gap: 48, delay: 150 },
   { type: 'tank', count: 2, gap: 90, delay: 400 }],
  [{ type: 'runner', count: 6, gap: 45, delay: 0 },
   { type: 'grunt', count: 10, gap: 36, delay: 60 },
   { type: 'tank', count: 2, gap: 85, delay: 380 },
   { type: 'flyer', count: 4, gap: 55, delay: 300 }],
  [{ type: 'tank', count: 4, gap: 80, delay: 0 },
   { type: 'grunt', count: 12, gap: 32, delay: 60 },
   { type: 'healer', count: 2, gap: 100, delay: 300 },
   { type: 'flyer', count: 4, gap: 55, delay: 420 }],
  [{ type: 'splitter', count: 5, gap: 85, delay: 0 },
   { type: 'grunt', count: 12, gap: 32, delay: 80 },
   { type: 'runner', count: 8, gap: 40, delay: 160 },
   { type: 'flyer', count: 6, gap: 50, delay: 320 }],
  [{ type: 'mini', count: 10, gap: 30, delay: 0 },
   { type: 'splitter', count: 5, gap: 80, delay: 60 },
   { type: 'tank', count: 3, gap: 85, delay: 260 },
   { type: 'grunt', count: 14, gap: 30, delay: 180 }],
  [{ type: 'tank', count: 6, gap: 70, delay: 0 },
   { type: 'grunt', count: 12, gap: 30, delay: 80 },
   { type: 'flyer', count: 8, gap: 45, delay: 200 },
   { type: 'healer', count: 2, gap: 95, delay: 340 }],
  [{ type: 'splitter', count: 6, gap: 75, delay: 0 },
   { type: 'tank', count: 5, gap: 70, delay: 150 },
   { type: 'grunt', count: 16, gap: 28, delay: 240 },
   { type: 'flyer', count: 6, gap: 50, delay: 380 }],
  [{ type: 'boss', count: 1, gap: 0, delay: 0 },
   { type: 'tank', count: 4, gap: 80, delay: 120 },
   { type: 'grunt', count: 12, gap: 35, delay: 300 }],
  [{ type: 'runner', count: 14, gap: 32, delay: 0 },
   { type: 'healer', count: 3, gap: 90, delay: 150 },
   { type: 'flyer', count: 10, gap: 42, delay: 250 },
   { type: 'mini', count: 10, gap: 28, delay: 350 },
   { type: 'grunt', count: 16, gap: 30, delay: 420 },
   { type: 'tank', count: 4, gap: 75, delay: 500 }],
  [{ type: 'tank', count: 7, gap: 65, delay: 0 },
   { type: 'splitter', count: 6, gap: 70, delay: 120 },
   { type: 'grunt', count: 18, gap: 28, delay: 220 },
   { type: 'mini', count: 12, gap: 26, delay: 320 }],
  [{ type: 'flyer', count: 12, gap: 40, delay: 0 },
   { type: 'runner', count: 14, gap: 30, delay: 100 },
   { type: 'healer', count: 3, gap: 85, delay: 280 },
   { type: 'tank', count: 5, gap: 65, delay: 340 },
   { type: 'grunt', count: 14, gap: 28, delay: 400 },
   { type: 'mini', count: 10, gap: 26, delay: 460 }],
  [{ type: 'splitter', count: 7, gap: 70, delay: 0 },
   { type: 'tank', count: 7, gap: 60, delay: 140 },
   { type: 'mini', count: 14, gap: 24, delay: 240 },
   { type: 'runner', count: 10, gap: 32, delay: 340 },
   { type: 'grunt', count: 12, gap: 30, delay: 440 }],
  [{ type: 'grunt', count: 20, gap: 24, delay: 0 },
   { type: 'runner', count: 14, gap: 30, delay: 120 },
   { type: 'flyer', count: 10, gap: 42, delay: 240 },
   { type: 'healer', count: 3, gap: 80, delay: 320 },
   { type: 'tank', count: 5, gap: 60, delay: 400 }],
  [{ type: 'tank', count: 9, gap: 58, delay: 0 },
   { type: 'splitter', count: 7, gap: 68, delay: 100 },
   { type: 'mini', count: 16, gap: 22, delay: 220 },
   { type: 'runner', count: 12, gap: 30, delay: 300 },
   { type: 'flyer', count: 6, gap: 45, delay: 420 }],
  [{ type: 'flyer', count: 14, gap: 38, delay: 0 },
   { type: 'runner', count: 16, gap: 28, delay: 80 },
   { type: 'healer', count: 4, gap: 80, delay: 200 },
   { type: 'tank', count: 6, gap: 60, delay: 300 },
   { type: 'grunt', count: 12, gap: 30, delay: 380 }],
  [{ type: 'splitter', count: 8, gap: 65, delay: 0 },
   { type: 'grunt', count: 22, gap: 22, delay: 100 },
   { type: 'tank', count: 8, gap: 55, delay: 240 },
   { type: 'flyer', count: 8, gap: 42, delay: 340 },
   { type: 'mini', count: 12, gap: 24, delay: 420 }],
  [{ type: 'runner', count: 18, gap: 26, delay: 0 },
   { type: 'mini', count: 16, gap: 22, delay: 80 },
   { type: 'tank', count: 9, gap: 55, delay: 200 },
   { type: 'healer', count: 4, gap: 75, delay: 300 },
   { type: 'flyer', count: 10, gap: 40, delay: 380 },
   { type: 'grunt', count: 16, gap: 28, delay: 460 }],
  [{ type: 'boss', count: 2, gap: 600, delay: 0 },
   { type: 'tank', count: 8, gap: 55, delay: 100 },
   { type: 'splitter', count: 8, gap: 60, delay: 200 },
   { type: 'runner', count: 16, gap: 25, delay: 300 },
   { type: 'healer', count: 4, gap: 75, delay: 400 }],
];

// Integer hp of `type` at waveIndex (0-based). Base hp at wave 0, then it
// grows 15% per wave.
export function enemyHp(type, waveIndex) {
  return Math.round(ENEMIES[type].hp * (1 + 0.15 * waveIndex));
}

// Integer money for clearing wave `waveIndex` (0-based).
export function waveBonus(waveIndex) {
  return 10 + 4 * waveIndex;
}