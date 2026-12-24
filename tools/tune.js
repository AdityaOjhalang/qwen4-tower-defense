// Tuning harness (task 16): runs the balance matrix over many seeds with the
// numbers in src/data.js, optionally overridden by the CONFIG below, and
// prints one compact line per map and skill. Used while tuning; the official
// report stays tools/balance.js. Usage: node tools/tune.js [firstSeed] [lastSeed]
//
// Note: the hp growth rate inside enemyHp and the waveBonus formula live in
// data.js itself; to try other values there, edit data.js and run again.

import { MAPS } from '../src/maps.js';
import { playBot } from '../src/bot.js';
import { ENEMIES, START, TOWERS, WAVES } from '../src/data.js';

const SKILLS = ['none', 'random', 'arrows', 'smart'];

// ---- snapshots so repeated runs in one process stay clean -------------------
const snap = (v) => structuredClone(v);
const base = {
  towers: snap(TOWERS),
  enemies: snap(ENEMIES),
  waves: snap(WAVES),
  money: START.money,
};

// ---- config ---------------------------------------------------------------
// Absolute replacements applied on top of data.js. Shapes mirror the exports:
// { towers: { type: { levels: [ {damage, range, cooldown, cost, ...}, x3 ] } },
//   enemies: { type: { hp, armor, speed, bounty, ... } },
//   waves: [ ...20 waves... ],   // full replacement of WAVES
//   money: START.money }
// A function of `base` may be used to derive waves from the shipped ones.
// The numbers that shipped were found by experiments with this harness; it
// now reports on src/data.js as it stands (CONFIG null). To try other
// settings while tuning, put them here, e.g.
//   const CONFIG = { enemies: { tank: { armor: 8 } }, money: 90 };
const CONFIG = null;

function applyConfig(cfg) {
  // restore baseline first
  for (const t of Object.keys(base.towers)) TOWERS[t] = snap(base.towers[t]);
  for (const e of Object.keys(base.enemies)) ENEMIES[e] = snap(base.enemies[e]);
  WAVES.length = 0;
  for (const w of base.waves) WAVES.push(snap(w));
  START.money = base.money;
  if (!cfg) return;
  if (cfg.towers) {
    for (const [type, def] of Object.entries(cfg.towers)) {
      if (def.levels) TOWERS[type].levels = def.levels.map((l) => ({ ...l }));
      for (const [k, v] of Object.entries(def)) {
        if (k !== 'levels') TOWERS[type][k] = v;
      }
    }
  }
  if (cfg.enemies) {
    for (const [type, vals] of Object.entries(cfg.enemies)) {
      Object.assign(ENEMIES[type], vals);
    }
  }
  if (cfg.waves) {
    WAVES.length = 0;
    for (const w of cfg.waves) WAVES.push(w);
  }
  if (cfg.money !== undefined) START.money = cfg.money;
}

function main() {
  const first = Number(process.argv[2] || 1);
  const last = Number(process.argv[3] || first + 9);
  const games = last - first + 1;
  const cfg = typeof CONFIG === 'function' ? CONFIG() : CONFIG;
  applyConfig(cfg);
  console.log(`tune: seeds ${first}..${last} (${games} games), config ${cfg ? 'yes' : 'data.js as is'}`);
  const head = ['Map', 'Skill', 'Win%', 'AvgWave', 'AvgLives', 'LivesLostPerWin'];
  const widths = [12, 7, 6, 8, 9, 17];
  const row = (cells) => cells.map((x, i) => String(x).padEnd(widths[i])).join(' ');
  console.log(row(head));
  console.log(widths.map((w) => '-'.repeat(w)).join(' '));
  let smartWon = 0;
  let smartLost = 0;
  for (const map of MAPS) {
    for (const skill of SKILLS) {
      let wins = 0;
      let waveSum = 0;
      let livesSum = 0;
      let lostWon = 0;
      for (let seed = first; seed <= last; seed++) {
        const r = playBot({ map, seed, skill });
        waveSum += r.wave;
        livesSum += r.lives;
        if (r.phase === 'won') {
          wins += 1;
          if (skill === 'smart') {
            smartWon += 1;
            smartLost += START.lives - r.lives;
            lostWon += START.lives - r.lives;
          }
        }
      }
      const lostPerWin = skill === 'smart' && wins > 0 ? (lostWon / wins).toFixed(2) : '-';
      console.log(row([
        map.name, skill,
        ((100 * wins) / games).toFixed(0),
        (waveSum / games).toFixed(1),
        (livesSum / games).toFixed(1),
        lostPerWin,
      ]));
    }
  }
  console.log(`smart: ${smartWon} won games, ${smartWon ? (smartLost / smartWon).toFixed(2) : '-'} lives lost per win overall`);
}

main();