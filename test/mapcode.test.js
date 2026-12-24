import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeMap, decodeMap } from '../src/mapcode.js';
import { validateMap } from '../src/grid.js';
import { MAPS } from '../src/maps.js';

// --- helpers ---------------------------------------------------------------

// Deterministic pseudo-random generator so failures are reproducible.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function makeMap(rng, cols, rows, name) {
  const tiles = [];
  for (let r = 0; r < rows; r++) {
    let row = '';
    for (let c = 0; c < cols; c++) {
      const x = rng();
      row += x < 0.7 ? '.' : x < 0.8 ? '#' : x < 0.9 ? '~' : x < 0.95 ? '_' : '.';
    }
    tiles.push(row);
  }
  // One spawn top-left corner area, one goal bottom-right corner area, both
  // on ground so the map is valid.
  tiles[0] = 'S' + tiles[0].slice(1);
  tiles[rows - 1] = tiles[rows - 1].slice(0, cols - 1) + 'G';
  return { name, tiles };
}

const REF_MAPS = [
  ...MAPS,
  // Plain-letter name, the size from the task rules.
  makeMap(mulberry32(1), 24, 16, 'abcdefghij'),
  // Smallest allowed map: 8 columns, 6 rows.
  {
    name: 'Tiny',
    tiles: [
      'S.......',
      '........',
      '........',
      '........',
      '........',
      '......G.',
    ],
  },
  // Unicode name: emoji, spaces, quotes, CJK, 4-byte code points, exactly
  // 24 code points (the maximum).
  {
    name: 'Map "of 🏰 éüñ 中文 𝕏" 你好呀！',
    tiles: [
      'S......._...',
      '..##........',
      '..##....~~..',
      '.......~~...',
      '####........',
      '........G...',
    ],
  },
  // Maximum name: 24 four-byte code points (96 UTF-8 bytes).
  {
    name: '🀀🁁🂂🃃🄄🅅🆆🇇🈈🉉🊊🋋🌌🍍🎎🏏🐐👑💒📓🔔🕕💖🶶'.slice(0, 24),
    tiles: [
      'S...............',
      '................',
      '................',
      '................',
      '................',
      '..............G.',
    ],
  },
];

// --- round trip -------------------------------------------------------------

test('every valid map round trips exactly', () => {
  for (const map of REF_MAPS) {
    assert.equal(validateMap(map).ok, true, `test map must be valid: ${map.name}`);
    const code = encodeMap(map);
    const result = decodeMap(code);
    assert.equal(result.ok, true, `decode failed: ${result.error}`);
    assert.deepEqual(result.map, map);
    assert.equal(result.map.name, map.name);
    assert.deepEqual(result.map.tiles, map.tiles);
  }
});

test('encoding a decoded map gives the same code again', () => {
  for (const map of REF_MAPS) {
    const code = encodeMap(map);
    const again = encodeMap(decodeMap(code).map);
    assert.equal(again, code);
  }
});

test('codes use only allowed characters and start with TD1-', () => {
  for (const map of REF_MAPS) {
    const code = encodeMap(map);
    assert.ok(code.startsWith('TD1-'));
    assert.match(code, /^[A-Za-z0-9\-_]+$/);
  }
});

test('24x16 map with a 10 letter plain name fits in 240 characters', () => {
  const map = makeMap(mulberry32(2), 24, 16, 'abcdefghij');
  const code = encodeMap(map);
  assert.ok(code.length <= 240, `code is ${code.length} characters`);
  assert.equal(decodeMap(code).ok, true);
});

test('surrounding spaces and line breaks are fine', () => {
  const code = encodeMap(REF_MAPS[0]);
  for (const wrapped of [`  ${code}`, `${code}\n`, '\t\r\n  ${code}  '.replace('${code}', code), `\n${code} \r\n`]) {
    const result = decodeMap(wrapped);
    assert.equal(result.ok, true, `wrapped code refused: ${result.error}`);
    assert.deepEqual(result.map, REF_MAPS[0]);
  }
});

// --- single character changes ----------------------------------------------

test('every single character change anywhere is refused, for every replacement', () => {
  for (const map of REF_MAPS) {
    const code = encodeMap(map);
    for (let pos = 0; pos < code.length; pos++) {
      for (const replacement of ALPHABET) {
        if (replacement === code[pos]) continue;
        const changed = code.slice(0, pos) + replacement + code.slice(pos + 1);
        const result = decodeMap(changed);
        assert.equal(result.ok, false,
          `change accepted at position ${pos} (${code[pos]} -> ${replacement}) of "${map.name}"`);
        assert.equal(typeof result.error, 'string');
        assert.ok(result.error.length > 0);
      }
    }
  }
});

test('the last characters and the prefix are covered too', () => {
  const code = encodeMap(REF_MAPS[1]);
  // Last character.
  const last = code.slice(0, -1) + ALPHABET[(ALPHABET.indexOf(code[code.length - 1]) + 1) % 64];
  assert.equal(decodeMap(last).ok, false);
  // Each prefix character.
  for (let i = 0; i < 4; i++) {
    for (const replacement of ALPHABET) {
      if (replacement === code[i]) continue;
      const changed = code.slice(0, i) + replacement + code.slice(i + 1);
      assert.equal(decodeMap(changed).ok, false, `prefix change ${i} accepted`);
    }
  }
});

// --- cut, longer, swapped ---------------------------------------------------

test('cut codes are refused at every position', () => {
  for (const map of REF_MAPS) {
    const code = encodeMap(map);
    for (let pos = 0; pos < code.length; pos++) {
      const cut = code.slice(0, pos) + code.slice(pos + 1);
      assert.equal(decodeMap(cut).ok, false,
        `cut at ${pos} accepted for "${map.name}"`);
    }
    // Cut from the end at every length.
    for (let len = 0; len < code.length; len++) {
      assert.equal(decodeMap(code.slice(0, len)).ok, false);
    }
  }
});

test('longer codes are refused', () => {
  for (const map of REF_MAPS) {
    const code = encodeMap(map);
    for (const extra of ['A', 'z', '-', '_', 'TD1-']) {
      assert.equal(decodeMap(code + extra).ok, false);
      assert.equal(decodeMap(extra + code).ok, false);
    }
    // Duplicate the whole code.
    assert.equal(decodeMap(code + code).ok, false);
  }
});

test('swapped neighbouring characters are refused', () => {
  for (const map of REF_MAPS) {
    const code = encodeMap(map);
    for (let pos = 0; pos + 1 < code.length; pos++) {
      if (code[pos] === code[pos + 1]) continue; // same string, not a change
      const swapped = code.slice(0, pos) + code[pos + 1] + code[pos] + code.slice(pos + 2);
      const result = decodeMap(swapped);
      assert.equal(result.ok, false,
        `swap at ${pos},${pos + 1} accepted for "${map.name}"`);
    }
  }
});

// --- one spelling per map ----------------------------------------------------

test('the format mirror in this file matches encodeMap exactly', () => {
  for (const map of REF_MAPS) {
    assert.equal(mirrorCode(map, map.name), encodeMap(map), `mirror differs for "${map.name}"`);
  }
});

test('every map has exactly one valid spelling', () => {
  let mapsWithPadding = 0;
  for (const map of REF_MAPS) {
    const originalLast = ALPHABET.indexOf(encodeMap(map).slice(-1));
    // How many bits of the last payload character are unused padding.
    const chars = mirrorPayloadChars(map, map.name, null);
    const nameBytes = mirrorNameBytes(map.name);
    const totalBits = 16 + 8 * nameBytes.length + 3 * map.tiles.length * map.tiles[0].length;
    const padBits = 6 * chars.length - totalBits;
    if (padBits > 0) mapsWithPadding++;
    let spellings = 0;
    for (let v = 0; v < 64; v++) {
      // A forger keeps everything but tries every last character, and
      // computes the only check characters that can match it.
      const candidate = mirrorCode(map, map.name, v);
      const result = decodeMap(candidate);
      if (!result.ok) continue;
      // The last character only touches tile bits, so a candidate that
      // decodes has the same name; count only candidates that are this map.
      const sameTiles = result.map.tiles.every((row, i) => row === map.tiles[i]);
      if (sameTiles && result.map.name === map.name) {
        spellings++;
      } else {
        assert.notEqual(v, originalLast, 'the original spelling must always decode');
      }
    }
    assert.equal(spellings, 1,
      `"${map.name}" has ${spellings} spellings among its 64 last-character variants`);
  }
  // The padding check must actually be exercised by these maps.
  assert.ok(mapsWithPadding > 0, 'no reference map has padding bits to refuse');
});

// --- random damage ------------------------------------------------------------

test('100000 randomly damaged codes are never accepted', () => {
  const rng = mulberry32(31337);
  let accepted = 0;
  let done = 0;
  while (done < 100000) {
    const map = REF_MAPS[done % REF_MAPS.length];
    const code = encodeMap(map);
    let damaged;
    switch (done % 4) {
      case 0:
      case 1: {
        // 2 to 5 characters changed to different random characters.
        const k = 2 + Math.floor(rng() * 4);
        const positions = new Set();
        while (positions.size < k) positions.add(Math.floor(rng() * code.length));
        const chars = code.split('');
        for (const pos of positions) {
          let replacement = ALPHABET[Math.floor(rng() * 64)];
          while (replacement === chars[pos]) replacement = ALPHABET[Math.floor(rng() * 64)];
          chars[pos] = replacement;
        }
        damaged = chars.join('');
        break;
      }
      case 2: {
        // Two neighbouring blocks of 2 to 4 characters swapped.
        const len = 2 + Math.floor(rng() * 3);
        const start = Math.floor(rng() * (code.length - 2 * len + 1));
        damaged = code.slice(0, start)
          + code.slice(start + len, start + 2 * len)
          + code.slice(start, start + len)
          + code.slice(start + 2 * len);
        break;
      }
      default: {
        // Two blocks of 2 to 4 characters swapped at unrelated positions.
        const len1 = 2 + Math.floor(rng() * 3);
        const len2 = 2 + Math.floor(rng() * 3);
        const p1 = Math.floor(rng() * (code.length - len1 - len2));
        const lo2 = p1 + len1 + 1;
        const p2 = lo2 + Math.floor(rng() * (code.length - len2 - lo2 + 1));
        damaged = code.slice(0, p1)
          + code.slice(p2, p2 + len2)
          + code.slice(p1 + len1, p2)
          + code.slice(p1, p1 + len1)
          + code.slice(p2 + len2);
        break;
      }
    }
    if (damaged === code) continue; // identical blocks: the swap changes nothing
    done++;
    const result = decodeMap(damaged);
    if (result.ok) {
      accepted++;
      // If anything ever gets through, it must at least be a valid map.
      assert.equal(validateMap(result.map).ok, true,
        `a damaged code of "${map.name}" was accepted`);
    }
  }
  assert.equal(accepted, 0, `${accepted} of ${done} damaged codes were accepted`);
});

// --- garbage input -----------------------------------------------------------

test('anything at all is refused with a text error, never an exception', () => {
  const valid = encodeMap(REF_MAPS[0]);
  const rng = mulberry32(7);
  const inputs = [
    undefined, null, 0, -1, 3.5, NaN, Infinity, true, false, {}, [], ['a'],
    () => {}, Symbol('x'), 10n, new Map(), valid.slice(0, 4), 'TD1-', 'TD1',
    'td1-' + valid.slice(4), 'XD1-' + valid.slice(4), 'TD1' + valid.slice(4),
    valid.replace(/-/g, '+'),
    'TD1-' + 'A'.repeat(400), // right prefix, way too long payload
  ];
  // Random broken strings.
  for (let i = 0; i < 200; i++) {
    let s = '';
    const len = Math.floor(rng() * 40);
    for (let j = 0; j < len; j++) s += ALPHABET[Math.floor(rng() * 64)];
    inputs.push(rng() < 0.5 ? s : 'TD1-' + s);
  }
  // A 5 million character string, and one that starts like a code.
  inputs.push('x'.repeat(5_000_000));
  inputs.push('TD1-' + 'A'.repeat(5_000_000));
  inputs.push(' '.repeat(1000)); // only whitespace

  for (const input of inputs) {
    let result;
    const start = process.hrtime.bigint();
    assert.doesNotThrow(() => {
      result = decodeMap(input);
    }, `decodeMap threw for ${String(input).slice(0, 40)}`);
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    assert.equal(result.ok, false, `accepted: ${String(input).slice(0, 40)}`);
    assert.equal(typeof result.error, 'string');
    assert.ok(result.error.length > 0, 'error text must not be empty');
    assert.ok(elapsedMs < 100, `decode took ${elapsedMs} ms`);
  }
});

test('thousands of random codes are refused quickly', () => {
  const rng = mulberry32(99);
  const start = process.hrtime.bigint();
  let accepted = 0;
  for (let i = 0; i < 5000; i++) {
    // Random length, random alphabet characters, half with the right prefix.
    const len = 6 + Math.floor(rng() * 340);
    let s = '';
    for (let j = 0; j < len; j++) s += ALPHABET[Math.floor(rng() * 64)];
    if (rng() < 0.5) s = 'TD1-' + s.slice(4);
    const result = decodeMap(s);
    if (result.ok) {
      accepted++;
      // If anything ever gets through, it must at least be a valid map.
      assert.equal(validateMap(result.map).ok, true);
    } else {
      assert.equal(typeof result.error, 'string');
    }
  }
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  assert.equal(accepted, 0, `${accepted} random codes were accepted`);
  assert.ok(elapsedMs < 10000, `5000 decodes took ${elapsedMs} ms`);
});

test('a code with a right checksum but an invalid map is refused', () => {
  // Build codes by hand: take a valid code, change the map inside it, then
  // fix the six check characters so only the map itself is wrong.
  const base = {
    name: 'Fake',
    tiles: [
      'S.......',
      '........',
      '........',
      '........',
      '........',
      '......G.',
    ],
  };
  assert.equal(validateMap(base).ok, true);
  const code = encodeMap(base);

  // Variant 1: no goal at all (all ground, one spawn).
  const noGoal = { name: 'Fake', tiles: base.tiles.map((r) => r.replace('G', '.')) };
  assert.equal(validateMap(noGoal).ok, false, 'no-goal map must fail validateMap');
  const codeNoGoal = encodeMapWithFixedChecksums(code, noGoal);
  const result = decodeMap(codeNoGoal);
  assert.equal(result.ok, false);
  assert.match(result.error, /valid map/);

  // Variant 2: spawn walled off from the goal by rocks.
  const walled = {
    name: 'Fake',
    tiles: [
      'S.######',
      '########',
      '########',
      '########',
      '########',
      '######G.',
    ],
  };
  assert.equal(validateMap(walled).ok, false);
  // Encode the tiles anyway by hand, with correct check characters.
  const codeWalled = encodeWithChecksums(walled, 'Fake');
  const result2 = decodeMap(codeWalled);
  assert.equal(result2.ok, false);
  assert.match(result2.error, /valid map/);
});

// --- format mirror (copies of the src/mapcode.js rules) ---------------------

// These helpers copy the packing and the CRC of src/mapcode.js so the tests
// can build codes a forger could compute: any payload together with the only
// check characters that can match it. The faithfulness test below proves the
// copies agree with encodeMap on every reference map, so the uniqueness test
// really does try every spelling a forger can produce.

const MIRROR_TILE_TO_VALUE = { '.': 0, _: 1, '#': 2, '~': 3, S: 4, G: 5 };

// Strict UTF-8 encoding of the name (copy of mapcode.js, no surrogate check:
// the reference maps have no lone surrogates).
function mirrorNameBytes(name) {
  const bytes = [];
  for (const ch of name) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

// Payload characters of `map` with `name`, zero-padded; if lastCharValue is
// a number 0..63, the last character is replaced with it (the forgery).
function mirrorPayloadChars(map, name, lastCharValue) {
  const rows = map.tiles.length;
  const cols = map.tiles[0].length;
  const nameBytes = mirrorNameBytes(name);
  let acc = 0;
  let cnt = 0;
  const chars = [];
  const write = (value, n) => {
    acc = (acc << n) | value;
    cnt += n;
    while (cnt >= 6) {
      cnt -= 6;
      chars.push(ALPHABET[(acc >>> cnt) & 63]);
    }
    acc &= (1 << cnt) - 1;
  };
  write(rows - 6, 4);
  write(cols - 8, 5);
  write(nameBytes.length, 7);
  for (const b of nameBytes) write(b, 8);
  for (const row of map.tiles) {
    for (const ch of row) write(MIRROR_TILE_TO_VALUE[ch] ?? 0, 3);
  }
  if (cnt > 0) chars.push(ALPHABET[(acc << (6 - cnt)) & 63]);
  if (lastCharValue !== null && lastCharValue !== undefined) {
    chars[chars.length - 1] = ALPHABET[lastCharValue];
  }
  return chars;
}

// The six check characters for payload values: CRC-32, polynomial
// 0x04C11DB7, six bits of register at a time, init 0, no final xor.
function mirrorCheckChars(vals) {
  const table = new Array(64);
  for (let i = 0; i < 64; i++) {
    let v = 0;
    for (let p = 0; p < 6; p++) if ((i >> p) & 1) v = (v ^ (0x04C11DB7 << p)) >>> 0;
    table[i] = v;
  }
  let crc = 0;
  for (const v of vals) crc = ((crc << 6) >>> 0) ^ table[((crc >>> 26) ^ v) & 63];
  let check = '';
  for (let shift = 30; shift >= 0; shift -= 6) check += ALPHABET[(crc >>> shift) & 63];
  return check;
}

function mirrorCode(map, name, lastCharValue = null) {
  const chars = mirrorPayloadChars(map, name, lastCharValue);
  const vals = chars.map((ch) => ALPHABET.indexOf(ch));
  return 'TD1-' + mirrorCheckChars(vals) + chars.join('');
}

// Used by the "right checksum but an invalid map" test: payload and check
// characters are right, only the map content can make the code fail.
function encodeWithChecksums(map, name) {
  return mirrorCode(map, name);
}

function encodeMapWithFixedChecksums(_code, map) {
  return encodeWithChecksums(map, map.name);
}

// --- encodeMap refuses invalid maps -----------------------------------------

test('encodeMap throws an Error for invalid maps', () => {
  const good = REF_MAPS[0];
  const invalid = [
    null,
    undefined,
    42,
    'map',
    {},
    { ...good, name: '' },
    { ...good, name: 'x'.repeat(25) },
    { ...good, name: 42 },
    { ...good, tiles: 'not an array' },
    { ...good, tiles: [] },
    { ...good, tiles: good.tiles.slice(0, 5) }, // too few rows
    { ...good, tiles: [...good.tiles, ...good.tiles] }, // too many rows
    { ...good, tiles: good.tiles.map((r) => r + 'x') }, // ragged / unknown char
    { ...good, tiles: good.tiles.map((r) => r.replace(/S/g, '.')) }, // no spawn
    { ...good, tiles: good.tiles.map((r) => r.replace(/G/g, '.')) }, // no goal
    { name: 'Two', tiles: ['S.......', '........', '........', '........', '........', 'GG......'] }, // two goals
  ];
  for (const map of invalid) {
    assert.throws(() => encodeMap(map), Error, `encodeMap did not throw for ${JSON.stringify(map)}`);
  }
});

test('encodeMap throws for a name with an unpaired surrogate', () => {
  const map = { name: 'bad\ud800name', tiles: REF_MAPS[0].tiles };
  assert.throws(() => encodeMap(map), Error);
});

// --- decoded maps are always valid ------------------------------------------

test('anything decodeMap accepts passes validateMap with the same tiles', () => {
  const rng = mulberry32(123);
  for (let i = 0; i < 300; i++) {
    // Mutate a valid code in one or two places, including the header area.
    const code = encodeMap(REF_MAPS[i % REF_MAPS.length]);
    const mutations = 1 + Math.floor(rng() * 2);
    let mutated = code;
    for (let m = 0; m < mutations; m++) {
      const pos = 6 + Math.floor(rng() * (code.length - 6));
      mutated = mutated.slice(0, pos) + ALPHABET[Math.floor(rng() * 64)] + mutated.slice(pos + 1);
    }
    const result = decodeMap(mutated);
    if (result.ok) {
      assert.equal(validateMap(result.map).ok, true, 'accepted an invalid map');
      // Round trip must be exact from here on.
      assert.equal(encodeMap(result.map), mutated);
    }
  }
});