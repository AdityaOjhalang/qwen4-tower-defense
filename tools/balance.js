// Balance report (task 15): plays `games` seeds for every map and every bot
// skill, prints one table row per map and skill, then a PASS or FAIL line
// for every target of SPEC section 13. Exit code 0 only if all targets are
// met. Usage: node tools/balance.js [games]

import { MAPS } from '../src/maps.js';
import { playBot } from '../src/bot.js';
import { START } from '../src/data.js';

const SKILLS = ['none', 'random', 'arrows', 'smart'];
const WIN_LIMIT = { random: 0.1, arrows: 0.3, smart: 0.7 };
const SPEED_LIMIT_MS = 10000;

function parseGames(args) {
  if (args.length === 0) return 10;
  const n = Number(args[0]);
  if (!Number.isInteger(n) || n < 1) {
    console.error(`usage: node tools/balance.js [games]  (games: whole number >= 1, got '${args[0]}')`);
    process.exit(1);
  }
  return n;
}

function pad(s, w) {
  return String(s).padEnd(w);
}

function main() {
  const games = parseGames(process.argv.slice(2));
  console.log(`Tower defense balance report: ${games} game(s) per map and skill, seeds 1..${games}`);
  console.log();

  // results[mapName][skill] = per-game records
  const results = new Map();
  for (const map of MAPS) {
    const perSkill = {};
    for (const skill of SKILLS) {
      perSkill[skill] = { wins: 0, waveSum: 0, livesSum: 0, noneMaxWave: 0, livesLostWon: 0, wonGames: 0, times: [] };
    }
    results.set(map.name, perSkill);
    for (const skill of SKILLS) {
      const acc = perSkill[skill];
      for (let seed = 1; seed <= games; seed++) {
        const t0 = performance.now();
        const r = playBot({ map, seed, skill });
        const ms = performance.now() - t0;
        acc.waveSum += r.wave;
        acc.livesSum += r.lives;
        if (r.phase === 'won') {
          acc.wins += 1;
          if (skill === 'smart') {
            acc.wonGames += 1;
            acc.livesLostWon += START.lives - r.lives;
          }
        }
        if (skill === 'none') acc.noneMaxWave = Math.max(acc.noneMaxWave, r.wave);
        if (skill === 'smart') acc.times.push(ms);
      }
    }
  }

  // The table.
  const head = ['Map', 'Skill', 'Games', 'Wins', 'Win %', 'Avg wave', 'Avg lives', 'Avg s/game'];
  const widths = [head[0].length, head[1].length, 5, 4, 5, 8, 9, 11];
  const row = (cells) => cells.map((x, i) => pad(x, widths[i])).join('  ');
  console.log(row(head));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const map of MAPS) {
    for (const skill of SKILLS) {
      const acc = results.get(map.name)[skill];
      const avgMs = skill === 'smart'
        ? (acc.times.reduce((a, b) => a + b, 0) / acc.times.length / 1000).toFixed(2)
        : '-';
      console.log(row([
        map.name, skill, games, acc.wins,
        ((100 * acc.wins) / games).toFixed(1),
        (acc.waveSum / games).toFixed(1),
        (acc.livesSum / games).toFixed(1),
        avgMs,
      ]));
    }
  }
  console.log();

  // The targets of SPEC section 13.
  const lines = [];
  const check = (label, ok, detail) => lines.push({ label, ok, detail });
  for (const map of MAPS) {
    const acc = results.get(map.name);
    const none = acc.none;
    check(`${map.name}: none loses by wave 4`,
      none.wins === 0 && none.noneMaxWave <= 4,
      `wins ${none.wins}, deepest wave ${none.noneMaxWave}`);
    for (const skill of ['random', 'arrows', 'smart']) {
      const a = acc[skill];
      const share = a.wins / games;
      const ok = skill === 'smart' ? share >= WIN_LIMIT.smart : share <= WIN_LIMIT[skill];
      check(
        `${map.name}: ${skill} wins ${skill === 'smart' ? 'at least' : 'at most'} ${Math.round(WIN_LIMIT[skill] * 100)}%`,
        ok, `${a.wins}/${games} = ${(100 * share).toFixed(1)}%`,
      );
    }
    // Per map: arrows reaches wave 5 or later on average, so a beginner who
    // only knows the arrow tower still gets a real game.
    const arrowsAvgWave = acc.arrows.waveSum / games;
    check(`${map.name}: arrows reaches wave 5 or later on average`,
      arrowsAvgWave >= 5,
      `average wave ${arrowsAvgWave.toFixed(1)}`);
  }
  // Over all maps: smart loses at least 2 lives per won game on average.
  let wonGames = 0;
  let livesLost = 0;
  let maxSmartMs = 0;
  for (const map of MAPS) {
    const a = results.get(map.name).smart;
    wonGames += a.wonGames;
    livesLost += a.livesLostWon;
    for (const ms of a.times) maxSmartMs = Math.max(maxSmartMs, ms);
  }
  const avgLost = wonGames === 0 ? 0 : livesLost / wonGames;
  check('all maps: smart loses at least 2 lives per won game',
    wonGames > 0 && avgLost >= 2,
    wonGames === 0 ? 'no smart game was won' : `${avgLost.toFixed(2)} lives over ${wonGames} won game(s)`);
  check(`all maps: one smart game under ${SPEED_LIMIT_MS / 1000} s`,
    maxSmartMs < SPEED_LIMIT_MS,
    `slowest ${(maxSmartMs / 1000).toFixed(2)} s`);

  let allOk = true;
  for (const { label, ok, detail } of lines) {
    allOk = allOk && ok;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}  (${detail})`);
  }
  console.log();
  console.log(allOk ? 'ALL TARGETS MET' : 'SOME TARGETS MISSED');
  process.exit(allOk ? 0 : 1);
}

main();