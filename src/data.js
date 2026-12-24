// Game numbers: constants, towers, enemies, waves. Pure data plus two small
// helpers (enemyHp, waveBonus). No grid, DOM or randomness here.

// How these numbers were chosen (task 16 tuned them with the bot via
// tools/balance.js on seeds 1..10 and with the arrows-only players in
// tools/arrows-strong.js on seeds 101..108, then checked on seeds nobody
// tuned with):
// - Income: the 80 start buys 4 arrows; wave 1 pays 36 (8 grunts x 3 bounty
//   + 12 bonus). Early waves pay 36-130, late waves 350-550, about 5300 over
//   a whole run. Enemy hp grows 20% per wave and the counts grow with it, so
//   money buys less the further you get: upgrades and counter-picks matter
//   more as waves go on.
// - Difficulty: total hp per wave rises steadily (the test checks it never
//   drops), one new enemy type per wave, bosses at wave 10 and 20 (four at
//   the end). Tank armor 11 and boss armor 10 punish plain damage (sniper
//   pierces, venom's poison ignores armor); fast runners and mini swarms
//   punish single-target only; healers out-heal a thin defence. A lone wall
//   of arrows carries the first waves and stalls before the end: every
//   arrows-only player in tools/arrows-strong.js wins at most 30% on every
//   map, while a mixed defence still wins everywhere.
// - Towers: arrow (20) is the cheap baseline and the right start: its level
//   1 is untouched and wins the first waves for a beginner. Its level 3 is
//   deliberately weak (16 damage per 22 ticks) so a wall of maxed arrows
//   cannot chew through the armoured late waves. Every other tower costs
//   30-50 and trades raw damage for a job: splash, slow, poison, range+
//   pierce or chain, each worth building against what the waves bring.
//   No tower is better than another in every stat for less money.

export const TICK_RATE = 60;
export const MAX_LEVEL = 3;
export const SELL_RATE = 0.7;
export const TARGET_MODES = ['first', 'last', 'strongest', 'closest'];
export const START = { money: 80, lives: 20 };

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
      { cost: 25, damage: 13, range: 2.7, cooldown: 24 },
      { cost: 35, damage: 16, range: 2.9, cooldown: 22 },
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
      { cost: 35, damage: 3, range: 2.3, cooldown: 42, poison: { dps: 10, ticks: 150 } },
      { cost: 40, damage: 5, range: 2.5, cooldown: 38, poison: { dps: 15, ticks: 170 } },
      { cost: 55, damage: 8, range: 2.7, cooldown: 34, poison: { dps: 22, ticks: 190 } },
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
      { cost: 45, damage: 14, range: 2.4, cooldown: 44, chain: { jumps: 2, radius: 1.8, falloff: 0.75 } },
      { cost: 50, damage: 20, range: 2.6, cooldown: 40, chain: { jumps: 3, radius: 2.0, falloff: 0.75 } },
      { cost: 70, damage: 28, range: 2.8, cooldown: 36, chain: { jumps: 4, radius: 2.2, falloff: 0.8 } },
    ],
  },
};

export const ENEMIES = {
  grunt: {
    name: 'Grunt', color: '#b0bec5', hp: 30, speed: 1.1, armor: 0,
    flying: false, bounty: 3, lifeCost: 1, slowResist: 0, size: 0.3,
  },
  runner: {
    name: 'Runner', color: '#ffca28', hp: 22, speed: 1.45, armor: 0,
    flying: false, bounty: 3, lifeCost: 1, slowResist: 0, size: 0.25,
  },
  tank: {
    name: 'Tank', color: '#8d6e63', hp: 90, speed: 0.7, armor: 11,
    flying: false, bounty: 8, lifeCost: 1, slowResist: 0, size: 0.4,
  },
  flyer: {
    name: 'Flyer', color: '#4dd0e1', hp: 32, speed: 1.3, armor: 0,
    flying: true, bounty: 5, lifeCost: 1, slowResist: 0, size: 0.25,
  },
  healer: {
    name: 'Healer', color: '#f48fb1', hp: 45, speed: 0.9, armor: 0,
    flying: false, bounty: 7, lifeCost: 1, slowResist: 0, size: 0.3,
    heal: { amount: 16, radius: 2.0, every: 70 },
  },
  splitter: {
    name: 'Splitter', color: '#26a69a', hp: 55, speed: 0.9, armor: 0,
    flying: false, bounty: 6, lifeCost: 1, slowResist: 0, size: 0.35,
    split: { type: 'mini', count: 3 },
  },
  mini: {
    name: 'Mini', color: '#80cbc4', hp: 12, speed: 1.5, armor: 0,
    flying: false, bounty: 1, lifeCost: 1, slowResist: 0, size: 0.2,
  },
  boss: {
    name: 'Boss', color: '#ff1744', hp: 1300, speed: 0.55, armor: 10,
    flying: false, bounty: 50, lifeCost: 3, slowResist: 0.3, size: 0.5,
  },
};

// 20 waves. A group { type, count, gap, delay }: the first enemy after
// `delay` ticks from wave start, then one every `gap` ticks.
export const WAVES = [
  [{ type: 'grunt', count: 8, gap: 40, delay: 0 }],
  [{ type: 'grunt', count: 8, gap: 40, delay: 0 },
   { type: 'runner', count: 3, gap: 50, delay: 200 }],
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
  [{ type: 'splitter', count: 6, gap: 85, delay: 0 },
   { type: 'grunt', count: 14, gap: 32, delay: 80 },
   { type: 'runner', count: 9, gap: 40, delay: 160 },
   { type: 'flyer', count: 7, gap: 50, delay: 320 }],
  [{ type: 'mini', count: 12, gap: 30, delay: 0 },
   { type: 'splitter', count: 6, gap: 80, delay: 60 },
   { type: 'tank', count: 3, gap: 85, delay: 260 },
   { type: 'grunt', count: 16, gap: 30, delay: 180 }],
  [{ type: 'tank', count: 7, gap: 70, delay: 0 },
   { type: 'grunt', count: 14, gap: 30, delay: 80 },
   { type: 'flyer', count: 9, gap: 45, delay: 200 },
   { type: 'healer', count: 2, gap: 95, delay: 340 }],
  [{ type: 'splitter', count: 7, gap: 75, delay: 0 },
   { type: 'tank', count: 6, gap: 70, delay: 150 },
   { type: 'grunt', count: 18, gap: 28, delay: 240 },
   { type: 'flyer', count: 7, gap: 50, delay: 380 }],
  [{ type: 'boss', count: 1, gap: 0, delay: 0 },
   { type: 'tank', count: 5, gap: 80, delay: 120 },
   { type: 'grunt', count: 14, gap: 35, delay: 300 }],
  [{ type: 'runner', count: 20, gap: 32, delay: 0 },
   { type: 'healer', count: 4, gap: 90, delay: 150 },
   { type: 'flyer', count: 15, gap: 42, delay: 250 },
   { type: 'mini', count: 15, gap: 28, delay: 350 },
   { type: 'grunt', count: 23, gap: 30, delay: 420 },
   { type: 'tank', count: 6, gap: 75, delay: 500 }],
  [{ type: 'tank', count: 10, gap: 65, delay: 0 },
   { type: 'splitter', count: 9, gap: 70, delay: 120 },
   { type: 'grunt', count: 26, gap: 28, delay: 220 },
   { type: 'mini', count: 18, gap: 26, delay: 320 }],
  [{ type: 'flyer', count: 18, gap: 40, delay: 0 },
   { type: 'runner', count: 20, gap: 30, delay: 100 },
   { type: 'healer', count: 4, gap: 85, delay: 280 },
   { type: 'tank', count: 8, gap: 65, delay: 340 },
   { type: 'grunt', count: 20, gap: 28, delay: 400 },
   { type: 'mini', count: 15, gap: 26, delay: 460 }],
  [{ type: 'splitter', count: 10, gap: 70, delay: 0 },
   { type: 'tank', count: 10, gap: 60, delay: 140 },
   { type: 'mini', count: 20, gap: 24, delay: 240 },
   { type: 'runner', count: 15, gap: 32, delay: 340 },
   { type: 'grunt', count: 18, gap: 30, delay: 440 }],
  [{ type: 'grunt', count: 29, gap: 24, delay: 0 },
   { type: 'runner', count: 20, gap: 30, delay: 120 },
   { type: 'flyer', count: 15, gap: 42, delay: 240 },
   { type: 'healer', count: 4, gap: 80, delay: 320 },
   { type: 'tank', count: 8, gap: 60, delay: 400 }],
  [{ type: 'tank', count: 14, gap: 58, delay: 0 },
   { type: 'splitter', count: 10, gap: 68, delay: 100 },
   { type: 'mini', count: 23, gap: 22, delay: 220 },
   { type: 'runner', count: 18, gap: 30, delay: 300 },
   { type: 'flyer', count: 9, gap: 45, delay: 420 }],
  [{ type: 'flyer', count: 20, gap: 38, delay: 0 },
   { type: 'runner', count: 23, gap: 28, delay: 80 },
   { type: 'healer', count: 6, gap: 80, delay: 200 },
   { type: 'tank', count: 10, gap: 60, delay: 300 },
   { type: 'grunt', count: 18, gap: 30, delay: 380 }],
  [{ type: 'splitter', count: 11, gap: 65, delay: 0 },
   { type: 'grunt', count: 32, gap: 22, delay: 100 },
   { type: 'tank', count: 12, gap: 55, delay: 240 },
   { type: 'flyer', count: 11, gap: 42, delay: 340 },
   { type: 'mini', count: 18, gap: 24, delay: 420 }],
  [{ type: 'runner', count: 26, gap: 26, delay: 0 },
   { type: 'mini', count: 23, gap: 22, delay: 80 },
   { type: 'tank', count: 14, gap: 55, delay: 200 },
   { type: 'healer', count: 6, gap: 75, delay: 300 },
   { type: 'flyer', count: 15, gap: 40, delay: 380 },
   { type: 'grunt', count: 23, gap: 28, delay: 460 }],
  [{ type: 'boss', count: 4, gap: 600, delay: 0 },
   { type: 'tank', count: 10, gap: 55, delay: 100 },
   { type: 'splitter', count: 10, gap: 60, delay: 200 },
   { type: 'runner', count: 23, gap: 25, delay: 300 },
   { type: 'healer', count: 4, gap: 75, delay: 400 }],
];

// Integer hp of `type` at waveIndex (0-based). Base hp at wave 0, then it
// grows 20% per wave.
export function enemyHp(type, waveIndex) {
  return Math.round(ENEMIES[type].hp * (1 + 0.20 * waveIndex));
}

// Integer money for clearing wave `waveIndex` (0-based).
export function waveBonus(waveIndex) {
  return 12 + 4 * waveIndex;
}