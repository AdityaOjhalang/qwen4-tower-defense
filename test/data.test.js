import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TICK_RATE, MAX_LEVEL, SELL_RATE, TARGET_MODES, START,
  TOWERS, ENEMIES, WAVES, enemyHp, waveBonus,
} from '../src/data.js';
import { MAPS } from '../src/maps.js';
import { validateMap, Grid } from '../src/grid.js';

const HEX = /^#[0-9a-fA-F]{6}$/;
const TOWER_TYPES = ['arrow', 'cannon', 'frost', 'venom', 'sniper', 'tesla'];
const ENEMY_TYPES = ['grunt', 'runner', 'tank', 'flyer', 'healer', 'splitter', 'mini', 'boss'];
const isInt = Number.isInteger;

test('constants match the spec', () => {
  assert.equal(TICK_RATE, 60);
  assert.equal(MAX_LEVEL, 3);
  assert.equal(SELL_RATE, 0.7);
  assert.deepEqual(TARGET_MODES, ['first', 'last', 'strongest', 'closest']);
  assert.equal(START.lives, 20);
  assert.ok(isInt(START.money) && START.money > 0);
});

test('start money buys 2 to 5 arrows', () => {
  const arrows = Math.floor(START.money / TOWERS.arrow.levels[0].cost);
  assert.ok(arrows >= 2 && arrows <= 5, `start money buys ${arrows} arrows`);
});

test('tower shape: names, descs, colors, flags, levels', () => {
  assert.deepEqual(Object.keys(TOWERS).sort(), [...TOWER_TYPES].sort());
  for (const type of TOWER_TYPES) {
    const t = TOWERS[type];
    assert.equal(typeof t.name, 'string');
    assert.ok(t.name.length > 0);
    assert.equal(typeof t.desc, 'string');
    assert.ok(t.desc.length > 0 && t.desc.length <= 80, `${type} desc too long`);
    assert.match(t.color, HEX, `${type} color`);
    assert.equal(typeof t.ground, 'boolean');
    assert.equal(typeof t.air, 'boolean');
    assert.equal(typeof t.pierce, 'boolean');
    assert.ok(typeof t.projectileSpeed === 'number' && t.projectileSpeed >= 0);
    assert.equal(t.levels.length, MAX_LEVEL);
  }
});

test('tower level numbers are integers, slow factor in (0, 1)', () => {
  for (const type of TOWER_TYPES) {
    for (const [i, lv] of TOWERS[type].levels.entries()) {
      const at = `${type} level ${i + 1}`;
      assert.ok(isInt(lv.cost) && lv.cost > 0, at);
      assert.ok(isInt(lv.damage) && lv.damage > 0, at);
      assert.ok(typeof lv.range === 'number' && lv.range > 0, at);
      assert.ok(isInt(lv.cooldown) && lv.cooldown > 0, at);
      if (lv.splash !== undefined) assert.ok(lv.splash > 0, at);
      if (lv.slow !== undefined) {
        assert.ok(lv.slow.factor > 0 && lv.slow.factor < 1, `${at} slow factor`);
        assert.ok(isInt(lv.slow.ticks) && lv.slow.ticks > 0, at);
      }
      if (lv.poison !== undefined) {
        assert.ok(isInt(lv.poison.dps) && lv.poison.dps > 0, at);
        assert.ok(isInt(lv.poison.ticks) && lv.poison.ticks > 0, at);
      }
      if (lv.chain !== undefined) {
        assert.ok(isInt(lv.chain.jumps) && lv.chain.jumps > 0, at);
        assert.ok(lv.chain.radius > 0, at);
        assert.ok(lv.chain.falloff > 0 && lv.chain.falloff <= 1, at);
      }
    }
  }
});

test('a higher level is never worse and always clearly better', () => {
  const dps = (lv) => (lv.damage / lv.cooldown) * TICK_RATE;
  for (const type of TOWER_TYPES) {
    const lv = TOWERS[type].levels;
    for (let i = 0; i < lv.length - 1; i++) {
      const a = lv[i];
      const b = lv[i + 1];
      const at = `${type} ${i + 1} -> ${i + 2}`;
      assert.ok(b.damage >= a.damage, `${at} damage`);
      assert.ok(b.range >= a.range, `${at} range`);
      assert.ok(b.cooldown <= a.cooldown, `${at} cooldown`);
      assert.ok(dps(b) > dps(a), `${at} dps must improve`);
      // effects never get weaker
      if (a.splash !== undefined) assert.ok(b.splash >= a.splash, `${at} splash`);
      if (a.slow !== undefined) {
        assert.ok(b.slow.factor <= a.slow.factor, `${at} slow factor`);
        assert.ok(b.slow.ticks >= a.slow.ticks, `${at} slow ticks`);
      }
      if (a.poison !== undefined) {
        assert.ok(b.poison.dps >= a.poison.dps, `${at} poison dps`);
        assert.ok(b.poison.ticks >= a.poison.ticks, `${at} poison ticks`);
      }
      if (a.chain !== undefined) {
        assert.ok(b.chain.jumps >= a.chain.jumps, `${at} chain jumps`);
        assert.ok(b.chain.radius >= a.chain.radius, `${at} chain radius`);
        assert.ok(b.chain.falloff >= a.chain.falloff, `${at} chain falloff`);
      }
      // clearly better in at least one number
      assert.ok(b.damage > a.damage || b.range > a.range || b.cooldown < a.cooldown,
        `${at} nothing improved`);
    }
  }
});

test('arrow is the cheapest tower and sniper the longest range at level 1', () => {
  const arrowCost = TOWERS.arrow.levels[0].cost;
  for (const type of TOWER_TYPES) {
    if (type !== 'arrow') {
      assert.ok(TOWERS[type].levels[0].cost > arrowCost, `${type} not dearer than arrow`);
    }
  }
  const sniperRange = TOWERS.sniper.levels[0].range;
  for (const type of TOWER_TYPES) {
    if (type !== 'sniper') {
      assert.ok(TOWERS[type].levels[0].range < sniperRange, `${type} range beats sniper`);
    }
  }
});

test('every tower has a clear job, none dominates another', () => {
  // Each special mechanic belongs to exactly one tower.
  const owners = (key) => TOWER_TYPES.filter((t) => TOWERS[t].levels[0][key] !== undefined);
  assert.deepEqual(owners('splash'), ['cannon']);
  assert.deepEqual(owners('slow'), ['frost']);
  assert.deepEqual(owners('poison'), ['venom']);
  assert.deepEqual(owners('chain'), ['tesla']);
  assert.equal(TOWERS.sniper.pierce, true);
  assert.equal(TOWERS.sniper.projectileSpeed, 0);
  assert.equal(TOWERS.tesla.projectileSpeed, 0);
  // No tower is better than another in every way for less money. "Every way"
  // includes the special effects: a tower without slow/poison/splash/chain/
  // pierce is worse in that way, whatever its raw numbers say.
  const stat = (t) => ({
    cost: TOWERS[t].levels[0].cost,
    damage: TOWERS[t].levels[0].damage,
    range: TOWERS[t].levels[0].range,
    dps: (TOWERS[t].levels[0].damage / TOWERS[t].levels[0].cooldown) * TICK_RATE,
  });
  const effects = (t) => {
    const lv = TOWERS[t].levels[0];
    const keys = ['splash', 'slow', 'poison', 'chain'].filter((k) => lv[k] !== undefined);
    if (TOWERS[t].pierce) keys.push('pierce');
    return keys;
  };
  for (const a of TOWER_TYPES) {
    for (const b of TOWER_TYPES) {
      if (a === b) continue;
      const sa = stat(a);
      const sb = stat(b);
      const hasAllEffectsOfB = effects(b).every((k) => effects(a).includes(k));
      const dominates = hasAllEffectsOfB && sa.cost <= sb.cost && sa.damage > sb.damage &&
        sa.range > sb.range && sa.dps > sb.dps;
      assert.ok(!dominates, `${a} dominates ${b} at level 1`);
    }
  }
});

test('enemy shape: fields, colors, integers', () => {
  assert.deepEqual(Object.keys(ENEMIES).sort(), [...ENEMY_TYPES].sort());
  for (const type of ENEMY_TYPES) {
    const e = ENEMIES[type];
    const at = `enemy ${type}`;
    assert.equal(typeof e.name, 'string');
    assert.match(e.color, HEX, `${at} color`);
    assert.ok(isInt(e.hp) && e.hp > 0, at);
    assert.ok(typeof e.speed === 'number' && e.speed > 0, at);
    assert.ok(isInt(e.armor) && e.armor >= 0, at);
    assert.equal(typeof e.flying, 'boolean', at);
    assert.ok(isInt(e.bounty) && e.bounty >= 0, at);
    assert.ok(isInt(e.lifeCost) && e.lifeCost >= 1, at);
    assert.ok(e.slowResist >= 0 && e.slowResist < 1, at);
    assert.ok(typeof e.size === 'number' && e.size > 0, at);
  }
});

test('enemy rules: boss, runner, mini, healer, splitter, flyer', () => {
  const boss = ENEMIES.boss;
  for (const type of ENEMY_TYPES) {
    if (type !== 'boss') {
      assert.ok(boss.hp >= 2 * ENEMIES[type].hp, `boss hp vs ${type}`);
    }
  }
  assert.ok(boss.slowResist > 0);
  assert.ok(boss.lifeCost > 1);
  assert.ok(ENEMIES.runner.speed >= 1.2 * ENEMIES.grunt.speed, 'runner must be >= 20% faster');
  assert.equal(ENEMIES.mini.split, undefined, 'mini must not split');
  const heal = ENEMIES.healer.heal;
  assert.ok(heal && isInt(heal.amount) && heal.amount > 0);
  assert.ok(heal.radius > 0 && isInt(heal.every) && heal.every > 0);
  const split = ENEMIES.splitter.split;
  assert.ok(split && split.type === 'mini' && isInt(split.count) && split.count >= 1);
  assert.equal(ENEMIES.flyer.flying, true);
  for (const type of ENEMY_TYPES) {
    if (type !== 'flyer') assert.equal(ENEMIES[type].flying, false, `${type} must be ground`);
  }
});

test('waves: 20 waves, well-formed groups', () => {
  assert.equal(WAVES.length, 20);
  for (const [i, wave] of WAVES.entries()) {
    assert.ok(Array.isArray(wave) && wave.length > 0, `wave ${i + 1} empty`);
    for (const g of wave) {
      assert.ok(ENEMIES[g.type] !== undefined, `wave ${i + 1}: unknown type ${g.type}`);
      assert.ok(isInt(g.count) && g.count >= 1, `wave ${i + 1}: count`);
      assert.ok(isInt(g.gap) && g.gap >= 0, `wave ${i + 1}: gap`);
      assert.ok(isInt(g.delay) && g.delay >= 0, `wave ${i + 1}: delay`);
    }
  }
});

test('wave 1 has only grunts; types arrive one at a time', () => {
  assert.ok(WAVES[0].every((g) => g.type === 'grunt'));
  const seen = new Set();
  for (const [i, wave] of WAVES.entries()) {
    const fresh = [];
    for (const g of wave) {
      if (!seen.has(g.type)) fresh.push(g.type);
    }
    assert.ok(fresh.length <= 1, `wave ${i + 1} introduces ${fresh.length} new types: ${fresh}`);
    for (const t of fresh) seen.add(t);
  }
});

test('bosses come at wave 10 and wave 20 only', () => {
  const bossWaves = WAVES
    .map((wave, i) => (wave.some((g) => g.type === 'boss') ? i + 1 : 0))
    .filter((w) => w !== 0);
  assert.deepEqual(bossWaves, [10, 20]);
});

test('all enemy types appear in the waves', () => {
  const used = new Set(WAVES.flat().map((g) => g.type));
  for (const type of ENEMY_TYPES) {
    assert.ok(used.has(type), `${type} never appears in a wave`);
  }
});

test('waves get steadily harder: total hp never drops', () => {
  const totalHp = (wave, i) =>
    wave.reduce((sum, g) => sum + g.count * enemyHp(g.type, i), 0);
  for (let i = 1; i < WAVES.length; i++) {
    assert.ok(totalHp(WAVES[i], i) >= totalHp(WAVES[i - 1], i - 1),
      `wave ${i + 1} hp drops below wave ${i}`);
  }
});

test('enemyHp: integer, base at wave 0, grows with waves', () => {
  for (const type of ENEMY_TYPES) {
    assert.equal(enemyHp(type, 0), ENEMIES[type].hp, `${type} base hp`);
    let prev = enemyHp(type, 0);
    for (let w = 1; w < 20; w++) {
      const hp = enemyHp(type, w);
      assert.ok(isInt(hp) && hp > 0, `${type} wave ${w}`);
      assert.ok(hp >= prev, `${type} hp dropped at wave ${w}`);
      prev = hp;
    }
  }
});

test('waveBonus: integer money, grows with waves', () => {
  let prev = waveBonus(0);
  assert.ok(isInt(prev) && prev >= 0);
  for (let w = 1; w < 20; w++) {
    const b = waveBonus(w);
    assert.ok(isInt(b) && b >= 0);
    assert.ok(b >= prev, `bonus dropped at wave ${w}`);
    prev = b;
  }
});

test('maps: at least 3, different sizes, one with 2 spawns', () => {
  assert.ok(MAPS.length >= 3);
  const sizes = new Set(MAPS.map((m) => `${m.tiles[0].length}x${m.tiles.length}`));
  assert.equal(sizes.size, MAPS.length, 'maps must have different sizes');
  const twoSpawns = MAPS.filter((m) =>
    m.tiles.join('').split('').filter((ch) => ch === 'S').length >= 2);
  assert.ok(twoSpawns.length >= 1, 'no map has 2 spawns');
});

test('maps: valid, open enough, rocks and water, long walk to goal', () => {
  for (const map of MAPS) {
    const check = validateMap(map);
    assert.equal(check.ok, true, `${map.name}: ${check.error}`);
    const cells = map.tiles.join('');
    const dots = cells.split('').filter((ch) => ch === '.').length;
    assert.ok(dots > 30, `${map.name} has only ${dots} open cells`);
    assert.ok(cells.includes('#'), `${map.name} has no rocks`);
    assert.ok(cells.includes('~'), `${map.name} has no water`);
    const grid = new Grid(map);
    for (const s of grid.spawns) {
      const d = grid.dist(s.c, s.r);
      assert.ok(Number.isFinite(d) && d >= 8,
        `${map.name}: spawn (${s.c}, ${s.r}) is ${d} steps from the goal`);
    }
  }
});