// Map validation and grid pathfinding for the tower defense game.
// Engine code: no DOM, no Date, no Math.random. Everything is deterministic.

const TILE_CHARS = new Set(['.', '_', '#', '~', 'S', 'G']);
const WALK_TILES = new Set(['.', '_', 'S', 'G']);

const MIN_COLS = 8;
const MAX_COLS = 24;
const MIN_ROWS = 6;
const MAX_ROWS = 16;
const MIN_NAME = 1;
const MAX_NAME = 24;
const MAX_SPAWNS = 4;

function fail(error) {
  return { ok: false, error };
}

// Breadth-first flood from one start index over walkable, tower-free cells.
// Returns distances; Infinity where there is no way. `blocked` is one extra
// cell index that also blocks walking (-1 for none).
function flood(cols, cells, tower, start, blocked) {
  const dists = new Array(cells.length).fill(Infinity);
  dists[start] = 0;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const c = i % cols;
    const d = dists[i] + 1;
    const relax = (j) => {
      if (j === blocked || tower[j] || !WALK_TILES.has(cells[j])) return;
      if (dists[j] !== Infinity) return;
      dists[j] = d;
      queue.push(j);
    };
    if (c + 1 < cols) relax(i + 1); // right
    if (i + cols < cells.length) relax(i + cols); // down
    if (c > 0) relax(i - 1); // left
    if (i >= cols) relax(i - cols); // up
  }
  return dists;
}

function checkMap(map) {
  if (map === null || typeof map !== 'object') return fail('map must be an object');
  const name = map.name;
  if (typeof name !== 'string') return fail('name must be a string');
  const nameLen = [...name].length;
  if (nameLen < MIN_NAME || nameLen > MAX_NAME) return fail('name must be 1 to 24 characters');
  const tiles = map.tiles;
  if (!Array.isArray(tiles)) return fail('tiles must be an array of rows');
  if (tiles.length < MIN_ROWS || tiles.length > MAX_ROWS) return fail('map needs 6 to 16 rows');
  for (const row of tiles) {
    if (typeof row !== 'string') return fail('every row must be a string');
  }
  const cols = tiles[0].length;
  if (cols < MIN_COLS || cols > MAX_COLS) return fail('map needs 8 to 24 columns');
  for (const row of tiles) {
    if (row.length !== cols) return fail('all rows must have the same length');
  }
  let spawns = 0;
  let goals = 0;
  let goalIndex = -1;
  const spawnIndices = [];
  for (let r = 0; r < tiles.length; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = tiles[r][c];
      if (!TILE_CHARS.has(ch)) return fail(`unknown tile '${ch}' at column ${c}, row ${r}`);
      if (ch === 'S') {
        spawns++;
        spawnIndices.push(r * cols + c);
      } else if (ch === 'G') {
        goals++;
        goalIndex = r * cols + c;
      }
    }
  }
  if (spawns < 1) return fail('map needs 1 to 4 spawns');
  if (spawns > MAX_SPAWNS) return fail('map needs 1 to 4 spawns');
  if (goals !== 1) return fail('map needs exactly one goal');
  const dists = flood(cols, tiles.join(''), [], goalIndex, -1);
  for (const s of spawnIndices) {
    if (dists[s] === Infinity) return fail('every spawn must be able to walk to the goal');
  }
  return { ok: true };
}

// { ok: true } or { ok: false, error: 'text' }. Never throws, whatever it gets.
export function validateMap(map) {
  try {
    return checkMap(map);
  } catch {
    return fail('map could not be read');
  }
}

export class Grid {
  constructor(map) {
    const check = validateMap(map);
    if (!check.ok) throw new Error(`invalid map: ${check.error}`);
    this.cols = map.tiles[0].length;
    this.rows = map.tiles.length;
    this.spawns = [];
    this.goal = null;
    this.cells = new Array(this.cols * this.rows);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const ch = map.tiles[r][c];
        this.cells[r * this.cols + c] = ch;
        if (ch === 'S') this.spawns.push({ c, r });
        else if (ch === 'G') this.goal = { c, r };
      }
    }
    this.tower = new Uint8Array(this.cells.length);
    this._recompute();
  }

  // Distances to the goal, around rocks, water and towers.
  _recompute() {
    const start = this.goal.r * this.cols + this.goal.c;
    this.dists = flood(this.cols, this.cells, this.tower, start, -1);
  }

  inBounds(c, r) {
    return Number.isInteger(c) && Number.isInteger(r) &&
      c >= 0 && c < this.cols && r >= 0 && r < this.rows;
  }

  tile(c, r) {
    return this.inBounds(c, r) ? this.cells[r * this.cols + c] : null;
  }

  // Walk tile and no tower. False outside the map.
  isWalkable(c, r) {
    if (!this.inBounds(c, r)) return false;
    const i = r * this.cols + c;
    return WALK_TILES.has(this.cells[i]) && this.tower[i] === 0;
  }

  // '.' tile and no tower. False outside the map.
  isBuildable(c, r) {
    if (!this.inBounds(c, r)) return false;
    const i = r * this.cols + c;
    return this.cells[i] === '.' && this.tower[i] === 0;
  }

  // Mark or clear a tower; distances update. Off-map or non-ground cells are ignored.
  setTower(c, r, present) {
    if (!this.inBounds(c, r)) return;
    const i = r * this.cols + c;
    if (this.cells[i] !== '.') return;
    if (present && this.tower[i] === 1) return;
    if (!present && this.tower[i] === 0) return;
    this.tower[i] = present ? 1 : 0;
    this._recompute();
  }

  // Steps to the goal around rocks and towers. Infinity if no way or the
  // cell cannot be walked.
  dist(c, r) {
    if (!this.inBounds(c, r)) return Infinity;
    return this.dists[r * this.cols + c];
  }

  // Neighbour with dist one smaller. Ties: right, down, left, up.
  // Null at the goal or if there is no way.
  nextStep(c, r) {
    if (!this.inBounds(c, r)) return null;
    const d = this.dists[r * this.cols + c];
    if (!Number.isFinite(d) || d === 0) return null;
    const order = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // right, down, left, up
    for (const [dc, dr] of order) {
      const nc = c + dc;
      const nr = r + dr;
      if (this.inBounds(nc, nr) && this.dists[nr * this.cols + nc] === d - 1) {
        return { c: nc, r: nr };
      }
    }
    return null;
  }

  // May a tower go here? Buildable, no walker on it, and every spawn and
  // walker can still reach the goal afterwards. The grid stays unchanged.
  canPlace(c, r, walkers = []) {
    if (!this.isBuildable(c, r)) return false;
    for (const w of walkers) {
      if (!this.inBounds(w.c, w.r)) return false;
      if (w.c === c && w.r === r) return false;
    }
    const idx = r * this.cols + c;
    const start = this.goal.r * this.cols + this.goal.c;
    const dists = flood(this.cols, this.cells, this.tower, start, idx);
    for (const s of this.spawns) {
      if (dists[s.r * this.cols + s.c] === Infinity) return false;
    }
    for (const w of walkers) {
      if (dists[w.r * this.cols + w.c] === Infinity) return false;
    }
    return true;
  }
}