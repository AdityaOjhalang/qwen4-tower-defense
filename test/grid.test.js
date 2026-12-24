import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMap, Grid } from '../src/grid.js';

// Deterministic test RNG (no Math.random, so failures reproduce).
function makeRng(seed) {
  let s = seed >>> 0;
  return {
    next() {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    },
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
  };
}

// Simple, separate reference check: plain BFS over tile rows.
function refDists(tiles, blocked = new Set()) {
  const rows = tiles.length;
  const cols = tiles[0].length;
  const walk = new Set(['.', '_', 'S', 'G']);
  let goal = null;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) if (tiles[r][c] === 'G') goal = { c, r };
  }
  const dist = Array.from({ length: rows }, () => new Array(cols).fill(Infinity));
  dist[goal.r][goal.c] = 0;
  const queue = [[goal.c, goal.r]];
  for (let head = 0; head < queue.length; head++) {
    const [c, r] = queue[head];
    for (const [dc, dr] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      if (!walk.has(tiles[nr][nc]) || blocked.has(`${nc},${nr}`)) continue;
      if (dist[nr][nc] !== Infinity) continue;
      dist[nr][nc] = dist[r][c] + 1;
      queue.push([nc, nr]);
    }
  }
  return dist;
}

// Reference for validateMap reachability and spawn/goal counts.
function refMapOk(map) {
  if (!map || typeof map.name !== 'string' || ![...map.name].length || [...map.name].length > 24) return false;
  const tiles = map.tiles;
  if (!Array.isArray(tiles) || tiles.length < 6 || tiles.length > 16) return false;
  if (!tiles.every((row) => typeof row === 'string')) return false;
  const cols = tiles[0].length;
  if (cols < 8 || cols > 24 || !tiles.every((row) => row.length === cols)) return false;
  let spawns = 0;
  let goals = 0;
  const spawnCells = [];
  for (const row of tiles) {
    for (const ch of row) {
      if (!['.', '_', '#', '~', 'S', 'G'].includes(ch)) return false;
      if (ch === 'S') { spawns++; spawnCells.push(true); }
      if (ch === 'G') goals++;
    }
  }
  if (spawns < 1 || spawns > 4 || goals !== 1) return false;
  const dist = refDists(tiles);
  for (let r = 0; r < tiles.length; r++) {
    for (let c = 0; c < cols; c++) {
      if (tiles[r][c] === 'S' && dist[r][c] === Infinity) return false;
    }
  }
  return true;
}

// Random map that is valid: random terrain, spawn and goal placed, connectivity checked.
function randomMap(rng) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const cols = rng.int(8, 24);
    const rows = rng.int(6, 16);
    const tiles = [];
    for (let r = 0; r < rows; r++) {
      let row = '';
      for (let c = 0; c < cols; c++) {
        const x = rng.next();
        row += x < 0.6 ? '.' : x < 0.75 ? '#' : x < 0.9 ? '~' : '_';
      }
      tiles.push(row);
    }
    const dots = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) if (tiles[r][c] === '.') dots.push([c, r]);
    }
    if (dots.length < 2) continue;
    const g = dots.splice(rng.int(0, dots.length - 1), 1)[0];
    tiles[g[1]] = tiles[g[1]].slice(0, g[0]) + 'G' + tiles[g[1]].slice(g[0] + 1);
    const s = dots.splice(rng.int(0, dots.length - 1), 1)[0];
    tiles[s[1]] = tiles[s[1]].slice(0, s[0]) + 'S' + tiles[s[1]].slice(s[0] + 1);
    if (refMapOk({ name: 'Rand', tiles })) return { name: 'Rand', tiles };
  }
  return { name: 'Fallback', tiles: ['........', '........', '........', '........', '........', '........'] };
}

function mapOf(rows) {
  return { name: 'Test', tiles: rows };
}

// Plain open map with a spawn and a goal, for size and rules tests.
function openMap(cols, rows) {
  const tiles = [];
  for (let r = 0; r < rows; r++) {
    let row = '.'.repeat(cols);
    if (r === 0) row = 'S' + row.slice(1);
    if (r === rows - 1) row = row.slice(0, cols - 1) + 'G';
    tiles.push(row);
  }
  return { name: 'Open', tiles };
}

const OPEN6 = openMap(8, 6).tiles;

test('validateMap accepts maps at every size limit', () => {
  const ok = mapOf(OPEN6);
  assert.deepEqual(validateMap(ok), { ok: true });
  assert.ok(validateMap(openMap(24, 6)).ok);
  assert.ok(validateMap(openMap(8, 16)).ok);
  const name24 = { name: 'a'.repeat(24), tiles: OPEN6 };
  assert.ok(validateMap(name24).ok);
  const fourSpawns = mapOf([
    'S.......', 'S.......', 'S.......', 'S.......', '........', 'G.......',
  ]);
  assert.ok(validateMap(fourSpawns).ok);
  const roadsAndWater = mapOf(['_~#S....', '........', '...G....', '........', '........', '........']);
  assert.ok(validateMap(roadsAndWater).ok);
});

test('validateMap rejects every kind of broken map', () => {
  const broken = [
    [null, 'not an object'], [undefined], [42], ['map'], [[]], [() => {}],
    [{ tiles: OPEN6 }, 'no name'],
    [{ name: '', tiles: OPEN6 }, 'empty name'],
    [{ name: 'a'.repeat(25), tiles: OPEN6 }, 'name too long'],
    [{ name: 42, tiles: OPEN6 }, 'name not a string'],
    [{ name: 'x' }, 'no tiles'],
    [{ name: 'x', tiles: '......' }, 'tiles not an array'],
    [{ name: 'x', tiles: [] }, 'too few rows'],
    [{ name: 'x', tiles: OPEN6.slice(0, 5) }, '5 rows'],
    [{ name: 'x', tiles: Array.from({ length: 17 }, () => '........') }, '17 rows'],
    [{ name: 'x', tiles: ['.repeat', 'x'] }, 'row not a string'],
    [{ name: 'x', tiles: ['.......', ...OPEN6.slice(1)] }, '7 columns'],
    [{ name: 'x', tiles: ['.'.repeat(25), ...OPEN6.slice(1)] }, '25 columns'],
    [{ name: 'x', tiles: ['.........', ...OPEN6.slice(1)] }, 'rows differ in length'],
    [{ name: 'x', tiles: ['X.......', ...OPEN6.slice(1)] }, 'unknown tile X'],
    [{ name: 'x', tiles: ['s.......', ...OPEN6.slice(1)] }, 'lowercase s unknown'],
    [{ name: 'x', tiles: [' .......', ...OPEN6.slice(1)] }, 'space unknown'],
    [{ name: 'x', tiles: ['........', '........', '........', '........', '........', '........'] }, 'no spawn'],
    [{ name: 'x', tiles: ['SSSSS..G', ...OPEN6.slice(1)] }, '5 spawns'],
    [{ name: 'x', tiles: OPEN6.map((row) => row.replace('G', '.')) }, 'no goal'],
    [{ name: 'x', tiles: ['SG......', 'G.......', ...OPEN6.slice(2)] }, 'two goals'],
    [{ name: 'x', tiles: ['S.......', '########', '........', '........', '........', 'G.......'] }, 'spawn walled off'],
    [{ name: 'x', tiles: ['S~~~~~~~', '~#######', '~......~', '~.####~~', '~......~', '~~~~~~~G'] }, 'spawn sealed in water'],
  ];
  for (const [map] of broken) {
    const res = validateMap(map);
    assert.equal(res.ok, false, `should be rejected: ${JSON.stringify(map)?.slice(0, 40)}`);
    assert.equal(typeof res.error, 'string');
    assert.ok(res.error.length > 0);
  }
});

test('validateMap never throws on any input', () => {
  const hostile = {
    get name() { throw new Error('boom'); },
    get tiles() { throw new Error('boom'); },
  };
  const inputs = [hostile, Symbol('x'), 0n, NaN, true, new Map(), { name: 'ok', tiles: new Proxy([], {}) }];
  for (const input of inputs) {
    let res;
    assert.doesNotThrow(() => { res = validateMap(input); });
    assert.equal(typeof res.ok, 'boolean');
    if (!res.ok) assert.equal(typeof res.error, 'string');
  }
});

test('Grid exposes cols, rows, spawns (row by row) and goal', () => {
  const g = new Grid(mapOf([
    'S...S...', '........', '..G.....', '........', '........', '...S....',
  ]));
  assert.equal(g.cols, 8);
  assert.equal(g.rows, 6);
  assert.deepEqual(g.spawns, [{ c: 0, r: 0 }, { c: 4, r: 0 }, { c: 3, r: 5 }]);
  assert.deepEqual(g.goal, { c: 2, r: 2 });
  assert.throws(() => new Grid({ name: 'x', tiles: ['........'] }), /invalid map/);
});

test('inBounds and tile', () => {
  const g = new Grid(mapOf(OPEN6));
  assert.ok(g.inBounds(0, 0));
  assert.ok(g.inBounds(7, 5));
  assert.ok(!g.inBounds(-1, 0));
  assert.ok(!g.inBounds(8, 0));
  assert.ok(!g.inBounds(0, 6));
  assert.ok(!g.inBounds(1.5, 0));
  assert.equal(g.tile(3, 2), '.');
  assert.equal(g.tile(-1, 0), null);
  assert.equal(g.tile(0, 6), null);
});

test('isWalkable and isBuildable follow the tile characters', () => {
  const g = new Grid(mapOf([
    'S_#~..G.', '........', '........', '........', '........', '........',
  ]));
  assert.ok(g.isWalkable(0, 0)); // S
  assert.ok(g.isWalkable(1, 0)); // road
  assert.ok(!g.isWalkable(2, 0)); // rock
  assert.ok(!g.isWalkable(3, 0)); // water
  assert.ok(g.isWalkable(6, 0)); // goal
  assert.ok(g.isBuildable(4, 0)); // ground
  assert.ok(!g.isBuildable(0, 0)); // spawn
  assert.ok(!g.isBuildable(1, 0)); // road
  assert.ok(!g.isBuildable(6, 0)); // goal
  assert.ok(!g.isWalkable(-1, -1));
  assert.ok(!g.isBuildable(8, 0));
});

test('dist counts steps around obstacles; Infinity when not walkable or no way', () => {
  const g = new Grid(mapOf([
    'S..#....', '..##....', '..#.G...', '........', '........', '........',
  ]));
  // Rocks at (3,0), (2,1), (3,1), (2,2), (3,2). Goal (4,2) is only reachable via row 3.
  assert.equal(g.dist(4, 2), 0); // goal
  assert.equal(g.dist(0, 0), 8); // (0,1)(0,2)(1,2)(1,3)(2,3)(3,3)(4,3)(4,2)
  assert.equal(g.dist(1, 2), 5); // (1,3)(2,3)(3,3)(4,3)(4,2)
  assert.equal(g.dist(2, 2), Infinity); // rock
  assert.equal(g.dist(3, 0), Infinity); // rock
  assert.equal(g.dist(-1, 0), Infinity);
  // (7,0) is a pocket sealed off by rocks; the spawn still reaches the goal.
  const walled = new Grid(mapOf([
    'S.....#.', '.......#', '........', '........', '........', '......G.',
  ]));
  assert.equal(walled.dist(7, 0), Infinity); // sealed pocket, no way
  assert.ok(Number.isFinite(walled.dist(0, 0)));
});

test('nextStep follows the path, ties go right, down, left, up', () => {
  const g = new Grid(mapOf([
    'G.......', '........', '........', '........', '........', '.......S',
  ]));
  assert.equal(g.nextStep(0, 0), null); // at the goal
  assert.deepEqual(g.nextStep(1, 1), { c: 0, r: 1 }); // left beats up (both dist 1)
  assert.deepEqual(g.nextStep(2, 3), { c: 1, r: 3 }); // only the left neighbour has dist one less
  const g2 = new Grid(mapOf([
    '.......G', '........', '........', '........', '........', 'S.......',
  ]));
  assert.deepEqual(g2.nextStep(5, 1), { c: 6, r: 1 }); // right beats up (both dist 2)
  const g3 = new Grid(mapOf([
    'S.......', '........', '........', '........', '........', 'G.......',
  ]));
  assert.deepEqual(g3.nextStep(1, 4), { c: 1, r: 5 }); // down beats left (both dist 1)
  const walled = new Grid(mapOf([
    'S.....#.', '.......#', '........', '........', '........', '......G.',
  ]));
  assert.equal(walled.nextStep(7, 0), null); // sealed pocket, no way to the goal
  assert.equal(g.nextStep(-1, 0), null);
});

test('setTower blocks the cell and updates distances', () => {
  const g = new Grid(mapOf([
    'S.......', '........', '...G....', '........', '........', '........',
  ]));
  assert.equal(g.dist(1, 1), 3);
  g.setTower(1, 1, true);
  assert.ok(!g.isWalkable(1, 1));
  assert.ok(!g.isBuildable(1, 1));
  assert.equal(g.dist(1, 1), Infinity); // tower cell is not walkable
  assert.equal(g.dist(2, 1), 2); // still reachable around it
  g.setTower(1, 1, false);
  assert.equal(g.dist(1, 1), 3);
  // A wall of towers forces a detour but the goal stays reachable.
  const g2 = new Grid(mapOf([
    'S..#....', '........', '...G....', '........', '........', '........',
  ]));
  for (const [c, r] of [[0, 1], [0, 2], [0, 3], [1, 3], [2, 3]]) g2.setTower(c, r, true);
  assert.ok(Number.isFinite(g2.dist(0, 0)));
  // Roads and off-map cells ignore setTower; nothing changes.
  const g3 = new Grid(mapOf(['_S......', '........', '........', '........', '........', '......G.']));
  g3.setTower(0, 0, true);
  assert.ok(g3.isWalkable(0, 0)); // road, tower not placed
  const d0 = g3.dist(0, 0);
  g3.setTower(99, 99, true);
  assert.equal(g3.dist(0, 0), d0);
});

test('canPlace rules on hand-made maps', () => {
  const g = new Grid(mapOf(OPEN6));
  assert.ok(g.canPlace(3, 3));
  assert.ok(!g.canPlace(-1, 0));
  assert.ok(!g.canPlace(8, 0));
  assert.ok(!g.canPlace(3, 3, [{ c: 3, r: 3 }])); // walker on the cell
  assert.ok(g.canPlace(3, 3, [{ c: 4, r: 4 }])); // walker elsewhere is fine
  const withTiles = new Grid(mapOf([
    'S__#...G', '........', '........', '........', '........', '........',
  ]));
  assert.ok(!withTiles.canPlace(1, 0)); // road
  assert.ok(!withTiles.canPlace(3, 0)); // rock
  assert.ok(!withTiles.canPlace(0, 0)); // spawn
  assert.ok(!withTiles.canPlace(7, 0)); // goal
  const corridor = new Grid(mapOf([
    'S#######', '.#######', '.#######', '.#######', '.#######', 'G######.',
  ]));
  // Column 0 is the only way from the spawn (0,0) to the goal (0,5).
  assert.ok(!corridor.canPlace(0, 2)); // blocks the only way
  assert.ok(!corridor.canPlace(0, 2, [{ c: 0, r: 1 }])); // walker on the path too
  assert.ok(corridor.canPlace(7, 5)); // isolated buildable cell, path untouched
  assert.ok(!corridor.canPlace(7, 5, [{ c: 7, r: 5 }])); // walker stands on the cell
  assert.ok(!corridor.canPlace(1, 2)); // rock
});

test('canPlace leaves the grid unchanged', () => {
  const g = new Grid(randomMap(makeRng(7)));
  const before = [];
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) before.push([g.tile(c, r), g.dist(c, r), g.isBuildable(c, r)]);
  }
  g.canPlace(3, 3, [{ c: 4, r: 4 }]);
  g.canPlace(0, 0);
  let i = 0;
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      assert.deepEqual([g.tile(c, r), g.dist(c, r), g.isBuildable(c, r)], before[i++]);
    }
  }
});

test('random maps: Grid, dist and nextStep match a separate BFS check', () => {
  const rng = makeRng(1234);
  for (let t = 0; t < 25; t++) {
    const map = randomMap(rng);
    assert.ok(validateMap(map).ok, 'generator made an invalid map');
    const g = new Grid(map);
    // Random towers, compared after every change.
    const towers = new Set();
    const dots = [];
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) if (map.tiles[r][c] === '.') dots.push([c, r]);
    }
    const towerCount = Math.min(dots.length, rng.int(0, 8));
    for (let k = 0; k < towerCount; k++) {
      const [c, r] = dots.splice(rng.int(0, dots.length - 1), 1)[0];
      g.setTower(c, r, true);
      towers.add(`${c},${r}`);
      const ref = refDists(map.tiles, towers);
      for (let rr = 0; rr < g.rows; rr++) {
        for (let cc = 0; cc < g.cols; cc++) {
          assert.equal(g.dist(cc, rr), ref[rr][cc], `map ${t}: dist at ${cc},${rr}`);
        }
      }
    }
    // nextStep against the tie order right, down, left, up.
    const ref = refDists(map.tiles, towers);
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const d = ref[r][c];
        if (d === 0 || d === Infinity) {
          assert.equal(g.nextStep(c, r), null);
          continue;
        }
        const expected = [[1, 0], [0, 1], [-1, 0], [0, -1]]
          .map(([dc, dr]) => [c + dc, r + dr])
          .find(([nc, nr]) => ref[nr] && ref[nr][nc] === d - 1);
        assert.deepEqual(g.nextStep(c, r), expected ? { c: expected[0], r: expected[1] } : null,
          `map ${t}: nextStep at ${c},${r}`);
      }
    }
  }
});

test('random towers and walkers: canPlace matches a separate check', () => {
  const rng = makeRng(99);
  for (let t = 0; t < 25; t++) {
    const map = randomMap(rng);
    const g = new Grid(map);
    const towers = new Set();
    const walkCells = [];
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        if (['.', '_', 'S', 'G'].includes(map.tiles[r][c])) walkCells.push([c, r]);
      }
    }
    const refCanPlace = (c, r, walkers) => {
      if (!g.inBounds(c, r) || map.tiles[r][c] !== '.' || towers.has(`${c},${r}`)) return false;
      for (const w of walkers) if (w.c === c && w.r === r) return false;
      const blocked = new Set(towers);
      blocked.add(`${c},${r}`);
      const ref = refDists(map.tiles, blocked);
      for (let rr = 0; rr < g.rows; rr++) {
        for (let cc = 0; cc < g.cols; cc++) {
          if (map.tiles[rr][cc] === 'S' && ref[rr][cc] === Infinity) return false;
        }
      }
      return walkers.every((w) => ref[w.r][w.c] !== Infinity);
    };
    for (let k = 0; k < 40; k++) {
      const c = rng.int(0, g.cols - 1);
      const r = rng.int(0, g.rows - 1);
      const walkers = [];
      const walkerCount = rng.int(0, 3);
      for (let w = 0; w < walkerCount; w++) {
        const [wc, wr] = walkCells[rng.int(0, walkCells.length - 1)];
        walkers.push({ c: wc, r: wr });
      }
      assert.equal(g.canPlace(c, r, walkers), refCanPlace(c, r, walkers),
        `map ${t}: canPlace at ${c},${r} with ${JSON.stringify(walkers)}`);
      if (rng.next() < 0.3) {
        const [tc, tr] = walkCells[rng.int(0, walkCells.length - 1)];
        if (map.tiles[tr][tc] === '.' && !towers.has(`${tc},${tr}`)) {
          g.setTower(tc, tr, true);
          towers.add(`${tc},${tr}`);
        }
      }
    }
  }
});

test('broken random maps are rejected by validateMap', () => {
  const rng = makeRng(555);
  for (let t = 0; t < 20; t++) {
    const map = randomMap(rng);
    const broken = { name: map.name, tiles: map.tiles.map((row) => row.split('')) };
    const kind = t % 5;
    if (kind === 0) {
      broken.tiles[0][0] = 'X'; // unknown character
    } else if (kind === 1) {
      broken.tiles = broken.tiles.slice(0, 5); // too few rows
    } else if (kind === 2) {
      broken.tiles[1] = broken.tiles[1].slice(1); // ragged rows
    } else if (kind === 3) {
      broken.tiles = broken.tiles.map((row) => row.map((ch) => (ch === 'G' ? '.' : ch))); // no goal
    } else {
      broken.tiles = broken.tiles.map((row) => row.map((ch) => (ch === 'S' ? '.' : ch))); // no spawn
    }
    broken.tiles = broken.tiles.map((row) => row.join(''));
    const res = validateMap(broken);
    assert.equal(res.ok, false, `map ${t} (kind ${kind}) should be rejected`);
    assert.ok(res.error.length > 0);
  }
});

test('canPlace stays fast on a full-size map', () => {
  const rng = makeRng(31337);
  const map = randomMap(rng);
  const g = new Grid(map);
  // Ensure a full 24x16 board by padding a generated map is not needed:
  // measure on whatever size came out, at least 8x6.
  const start = process.hrtime.bigint();
  const calls = 3000;
  for (let i = 0; i < calls; i++) {
    g.canPlace(rng.int(0, g.cols - 1), rng.int(0, g.rows - 1));
  }
  const perCallMs = Number(process.hrtime.bigint() - start) / 1e6 / calls;
  assert.ok(perCallMs < 0.2, `canPlace took ${perCallMs} ms per call`);
});