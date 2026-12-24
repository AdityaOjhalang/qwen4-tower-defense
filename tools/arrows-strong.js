// Strong arrows-only players for balance tuning (task 16, try 2): players
// that build and upgrade ONLY arrow towers but spend the money better than
// the `arrows` bot in src/bot.js. Like the bots they only use game.command
// and game.step, they read the state and never touch it, and they are
// deterministic. Variants:
//   set   - best cell per money: every build goes on the cell with the most
//           walk coverage (coverage stacks), builds and upgrades compete by
//           value per money.
//   deep  - upgrades first: a few well covered towers, maxed out before any
//           new tower goes down.
//   wide  - only new towers: never upgrades, covers the walk as wide as the
//           money allows.
//   save  - saves up: seeds the walk with 3 towers right away, then waits
//           for 100 money and spends it in one burst on builds and upgrades.
// Usage: node tools/arrows-strong.js [firstSeed] [lastSeed] [variant|all]

import { Game } from '../src/game.js';
import { MAPS } from '../src/maps.js';
import { ENEMIES, MAX_LEVEL, START, TOWERS } from '../src/data.js';
import { pathCells } from '../src/botplan.js';

const VARIANTS = ['set', 'deep', 'wide', 'save'];
const REPLAN_TICKS = 20; // replan at least this often, and after every build
const SAVE_AT = 100; // the `save` variant waits for this much money

const ARROW = TOWERS.arrow;
const dpsOf = (lv) => lv.damage / lv.cooldown;

// Cells in use by ground enemies, like game._build checks them.
function walkers(game) {
  const w = [];
  for (const e of game.state.enemies) {
    if (ENEMIES[e.type].flying) continue;
    w.push({ c: e.c, r: e.r });
    if (e.nc !== null) w.push({ c: e.nc, r: e.nr });
  }
  return w;
}

// How many path cells (c, r) covers at `range`.
function coverOf(pts, c, r, range) {
  const r2 = range * range;
  let n = 0;
  for (const p of pts) {
    const dx = p.c - c;
    const dy = p.r - r;
    if (dx * dx + dy * dy <= r2) n += 1;
  }
  return n;
}

// The ranked action list for one variant. Coverage stacks: two towers over
// the same walk cell hit the same enemy twice, so a build is worth the whole
// coverage of its cell times its damage rate, and an upgrade is worth what
// the next level adds to (damage rate x coverage) of that one tower.
export function makePlan(game, variant) {
  const grid = game.grid;
  const st = game.state;
  const path = pathCells(grid);
  if (!path.length) return [];
  const pts = path.map((p) => ({ c: p.c, r: p.r }));
  const lv0 = ARROW.levels[0];
  const builds = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      if (!grid.isBuildable(c, r)) continue;
      const cover = coverOf(pts, c, r, lv0.range);
      if (cover <= 0) continue;
      builds.push({ kind: 'build', c, r, cost: lv0.cost, value: (cover * dpsOf(lv0)) / lv0.cost });
    }
  }
  const ups = [];
  for (const t of st.towers) {
    if (t.level >= MAX_LEVEL) continue;
    const cost = ARROW.levels[t.level].cost;
    const now = dpsOf(ARROW.levels[t.level - 1]) * coverOf(pts, t.c, t.r, ARROW.levels[t.level - 1].range);
    const next = dpsOf(ARROW.levels[t.level]) * coverOf(pts, t.c, t.r, ARROW.levels[t.level].range);
    const value = (next - now) / cost;
    if (value > 0) ups.push({ kind: 'upgrade', id: t.id, level: t.level, cost, value });
  }
  const byValue = (a, b) => b.value - a.value;
  if (variant === 'wide') return builds.sort(byValue);
  if (variant === 'deep') {
    // A few well covered towers first, then max them, then widen.
    if (st.towers.length < 4) return builds.sort(byValue);
    if (ups.length) return ups.sort(byValue);
    return builds.sort(byValue);
  }
  if (variant === 'save') {
    // Seed the defence with 3 towers right away, then save up and spend in
    // bursts of 100 (builds and upgrades together).
    if (st.towers.length < 3) return builds.sort(byValue);
    if (st.money < SAVE_AT) return [];
    return [...builds, ...ups].sort(byValue);
  }
  // 'set': builds and upgrades compete by value per money.
  return [...builds, ...ups].sort(byValue);
}

// Plays one whole game with one arrows-only variant.
export function playArrows({ map, seed, variant, waves, money = START.money, lives = START.lives, maxTicks = 400000 }) {
  const game = new Game({ map, seed, waves, money, lives });
  const st = game.state;
  let plan = [];
  let planTick = -1;
  let sig = '';
  let ticks = 0;
  while (st.phase !== 'won' && st.phase !== 'lost' && ticks < maxTicks) {
    if (st.phase === 'build') game.command({ type: 'startWave' });
    const s = st.towers.map((t) => `${t.id}:${t.level}`).join(',');
    if (s !== sig || st.tick - planTick >= REPLAN_TICKS) {
      plan = makePlan(game, variant);
      sig = s;
      planTick = st.tick;
    }
    for (const a of plan) {
      if (st.money < a.cost) continue;
      let ok;
      if (a.kind === 'build') {
        if (!game.grid.isBuildable(a.c, a.r)) continue;
        if (!game.grid.canPlace(a.c, a.r, walkers(game))) continue;
        ok = game.command({ type: 'build', tower: 'arrow', c: a.c, r: a.r }).ok;
      } else {
        const t = st.towers.find((x) => x.id === a.id);
        if (!t || t.level !== a.level) continue;
        ok = game.command({ type: 'upgrade', id: t.id }).ok;
      }
      if (ok) break; // one action per tick; the plan refreshes after a build
    }
    game.step();
    ticks += 1;
  }
  return { phase: st.phase, wave: st.wave, lives: st.lives, game };
}

function main() {
  const first = Number(process.argv[2] || 1);
  const last = Number(process.argv[3] || first + 7);
  const games = last - first + 1;
  const arg = process.argv[4];
  const which = arg && arg !== 'all' ? [arg] : VARIANTS;
  for (const v of which) {
    if (!VARIANTS.includes(v)) {
      console.error(`unknown variant '${v}' (one of: ${VARIANTS.join(', ')}, all)`);
      process.exit(1);
    }
  }
  console.log(`arrows-only players: seeds ${first}..${last} (${games} games per map)`);
  const head = ['Map', 'Player', 'Wins', 'Win%', 'AvgWave', 'AvgLives'];
  const widths = [12, 7, 5, 6, 8, 9];
  const row = (cells) => cells.map((x, i) => String(x).padEnd(widths[i])).join(' ');
  console.log(row(head));
  console.log(widths.map((w) => '-'.repeat(w)).join(' '));
  for (const map of MAPS) {
    for (const v of which) {
      let wins = 0;
      let waveSum = 0;
      let livesSum = 0;
      for (let seed = first; seed <= last; seed++) {
        const r = playArrows({ map, seed, variant: v });
        waveSum += r.wave;
        livesSum += r.lives;
        if (r.phase === 'won') wins += 1;
      }
      console.log(row([map.name, v, `${wins}/${games}`,
        ((100 * wins) / games).toFixed(0), (waveSum / games).toFixed(1), (livesSum / games).toFixed(1)]));
    }
  }
}

// Only run the report when this file is the one node was asked to run.
const entry = (process.argv[1] || '').replace(/\\/g, '/');
if (entry.endsWith('tools/arrows-strong.js')) main();