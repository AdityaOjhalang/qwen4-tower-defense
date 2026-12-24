// Map share codes: encodeMap / decodeMap. Runs in the browser and in Node;
// no Buffer, no DOM, no timers, no Math.random.
//
// Code layout (all characters from ALPHABET):
//   "TD1-" + K1 K2 K3 K4 K5 K6 + payload
// K1..K6 are six check characters holding the 32-bit CRC-32 of the payload:
// polynomial 0x04C11DB7 (primitive), the payload read as a bit stream with
// the most significant bit first, register init 0, no final xor, six bits of
// the register per step (CRC_TABLE). The CRC has 32 bits but six characters
// carry 36, so K1 only ever takes the values 0..3 ('A'..'D'); decodeMap
// refuses any other K1, whose top four bits would otherwise wrap around and
// match the code with K1 minus 4.
//
// Why every single character change is refused for certain:
//   - a prefix character: the literal 'TD1-' check fails;
//   - a check character: the CRC recomputed from the payload cannot equal
//     the changed characters;
//   - a payload character: it flips at most 6 bits inside one character, a
//     burst of at most 6 bits, and CRC-32 detects every burst of up to 32 bits.
// Two and three changed characters are refused for certain as well: an
// exhaustive check over all character distances of the longest possible code
// (up to 1932 bits apart) found no undetected combination, and swapped
// neighbouring blocks of 2 to 4 characters change the remainder by C(x)
// times x^(6L) + 1 with deg C <= 23, which the primitive polynomial divides
// only when C is zero, that is when the blocks were identical. Damage of
// four or more characters is accepted only when the 32-bit CRC happens to
// match the check characters: about 1 chance in 4 billion (2^-32) for random
// damage.
//
// Payload bits (most significant first):
//   rows-6 (4 bits), cols-8 (5 bits), name byte length (7 bits),
//   name as strict UTF-8 bytes (8 bits each), then one 3-bit tile value per
//   cell, row by row. The last character is zero-padded and padding bits
//   that are not zero are refused, so every map has exactly one valid
//   spelling: for a given map the header, the name bytes, the tile bits and
//   the zero padding are fixed, and the CRC fixes the six check characters.
//
// decodeMap never throws and never returns an invalid map. encodeMap throws an
// Error for anything validateMap refuses (and for names with unpaired
// surrogates, which strict UTF-8 cannot represent).

import { validateMap } from './grid.js';

const PREFIX = 'TD1-';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CHECK_COUNT = 6; // six characters carry the 32-bit CRC

const CRC_POLY = 0x04C11DB7; // CRC-32 polynomial: primitive, constant term 1

// CRC_TABLE[i] is the xor of CRC_POLY << p over every set bit p of i (0 <= p < 6).
// It lets the CRC consume six payload bits (one character) per step:
//   crc = (crc << 6) ^ CRC_TABLE[((crc >>> 26) ^ value) & 63].
const CRC_TABLE = (() => {
  const table = new Array(64);
  for (let i = 0; i < 64; i++) {
    let v = 0;
    for (let p = 0; p < 6; p++) if ((i >> p) & 1) v = (v ^ (CRC_POLY << p)) >>> 0;
    table[i] = v;
  }
  return table;
})();

// CRC-32 of 6-bit values, init 0, no final xor: the pure remainder of the
// payload bit stream divided by the CRC polynomial.
function crc32(vals) {
  let crc = 0;
  for (let i = 0; i < vals.length; i++) {
    crc = ((crc << 6) >>> 0) ^ CRC_TABLE[((crc >>> 26) ^ vals[i]) & 63];
  }
  return crc >>> 0;
}

const TILE_TO_VALUE = { '.': 0, _: 1, '#': 2, '~': 3, S: 4, G: 5 };
const VALUE_TO_TILE = ['.', '_', '#', '~', 'S', 'G'];

const MAX_NAME_BYTES = 96; // 24 code points, at most 4 UTF-8 bytes each
const MAX_PAYLOAD_BITS = 16 + 8 * MAX_NAME_BYTES + 3 * 24 * 16;
const MAX_CODE_LEN = PREFIX.length + CHECK_COUNT + Math.ceil(MAX_PAYLOAD_BITS / 6);

function fail(error) {
  return { ok: false, error };
}

// --- UTF-8 (strict, hand written so browser and Node behave the same) ------

// Throws for names that strict UTF-8 cannot encode.
function utf8Bytes(str) {
  const bytes = [];
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) {
      throw new Error('map name contains an unpaired surrogate character');
    }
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

// Strict UTF-8: no overlong forms, no encoded surrogates, nothing above
// U+10FFFF. Returns the string, or null if the bytes are not valid text.
function utf8Decode(bytes) {
  let out = '';
  let i = 0;
  const n = bytes.length;
  while (i < n) {
    const b0 = bytes[i];
    let cp;
    let size;
    let minNext; // lowest allowed value of the next byte
    let maxNext; // highest allowed value of the next byte
    if (b0 < 0x80) {
      out += String.fromCodePoint(b0);
      i += 1;
      continue;
    } else if (b0 >= 0xc2 && b0 <= 0xdf) {
      cp = b0 & 0x1f;
      size = 2;
      minNext = 0x80;
      maxNext = 0xbf;
    } else if (b0 === 0xe0) {
      cp = 0;
      size = 3;
      minNext = 0xa0;
      maxNext = 0xbf;
    } else if (b0 >= 0xe1 && b0 <= 0xec || b0 >= 0xee && b0 <= 0xef) {
      cp = b0 & 0x0f;
      size = 3;
      minNext = 0x80;
      maxNext = 0xbf;
    } else if (b0 === 0xed) {
      cp = 0xd;
      size = 3;
      minNext = 0x80;
      maxNext = 0x9f; // excludes encoded surrogates
    } else if (b0 === 0xf0) {
      cp = 0;
      size = 4;
      minNext = 0x90;
      maxNext = 0xbf;
    } else if (b0 >= 0xf1 && b0 <= 0xf3) {
      cp = b0 & 0x07;
      size = 4;
      minNext = 0x80;
      maxNext = 0xbf;
    } else if (b0 === 0xf4) {
      cp = 0;
      size = 4;
      minNext = 0x80;
      maxNext = 0x8f; // keeps the code point at most U+10FFFF
    } else {
      return null;
    }
    if (i + size > n) return null;
    for (let k = 1; k < size; k++) {
      const b = bytes[i + k];
      if (b < minNext || b > maxNext) return null;
      cp = (cp << 6) | (b & 0x3f);
      if (k === 1) {
        minNext = 0x80;
        maxNext = 0xbf;
      }
    }
    out += String.fromCodePoint(cp);
    i += size;
  }
  return out;
}

// --- encode ----------------------------------------------------------------

export function encodeMap(map) {
  const check = validateMap(map);
  if (!check.ok) throw new Error(`cannot encode map: ${check.error}`);
  const tiles = map.tiles;
  const rows = tiles.length;
  const cols = tiles[0].length;
  const nameBytes = utf8Bytes(map.name); // may throw for lone surrogates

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
    acc &= (1 << cnt) - 1; // keep only the bits not written out yet
  };

  write(rows - 6, 4);
  write(cols - 8, 5);
  write(nameBytes.length, 7);
  for (const b of nameBytes) write(b, 8);
  for (const row of tiles) {
    for (const ch of row) write(TILE_TO_VALUE[ch], 3);
  }
  if (cnt > 0) chars.push(ALPHABET[(acc << (6 - cnt)) & 63]); // zero padding

  const crc = crc32(chars.map((ch) => ALPHABET.indexOf(ch)));
  let checkChars = '';
  for (let shift = 30; shift >= 0; shift -= 6) checkChars += ALPHABET[(crc >>> shift) & 63];
  return PREFIX + checkChars + chars.join('');
}

// --- decode ----------------------------------------------------------------

export function decodeMap(code) {
  if (typeof code !== 'string') return fail('That is not a map code.');
  const text = code.trim(); // spaces and line breaks around the code are fine
  if (text.length < PREFIX.length + CHECK_COUNT) return fail('That map code is cut short.');
  if (text.length > MAX_CODE_LEN) return fail('That map code is too long to be a map.');
  if (!text.startsWith(PREFIX)) {
    return fail('That is not a map code. Map codes start with TD1-.');
  }

  // Characters and their 6-bit values.
  const vals = new Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const v = ALPHABET.indexOf(text[i]);
    if (v === -1) {
      return i < PREFIX.length
        ? fail('That is not a map code. Map codes start with TD1-.')
        : fail('That map code contains a character that is not allowed.');
    }
    vals[i] = v;
  }

  // K1 carries only the top two bits of the CRC, so it is at most 'D' (3).
  // Larger values would wrap around in the reconstruction below and match
  // the code with K1 minus 4, giving a map a second spelling.
  if (vals[PREFIX.length] > 3) return fail('That map code is damaged or was changed.');

  const payload = vals.slice(PREFIX.length + CHECK_COUNT);
  if (payload.length < 3) return fail('That map code is cut short.'); // the header needs 16 bits

  // Bit reader over the payload characters.
  let acc = 0;
  let cnt = 0;
  let pos = 0;
  const read = (n) => {
    while (cnt < n) {
      acc = (acc << 6) | payload[pos++];
      cnt += 6;
    }
    cnt -= n;
    const v = (acc >>> cnt) & ((1 << n) - 1);
    acc &= (1 << cnt) - 1; // keep only the bits not read yet
    return v;
  };

  // Header: size and name length.
  const rows = 6 + read(4);
  const cols = 8 + read(5);
  const nameLen = read(7);
  if (rows > 16) return fail('That map code describes a map with too many rows.');
  if (cols > 24) return fail('That map code describes a map with too many columns.');
  if (nameLen > MAX_NAME_BYTES) return fail('That map code has a name that is too long.');

  // The length must match the header exactly, so cut or extended codes fail.
  const totalBits = 16 + 8 * nameLen + 3 * rows * cols;
  const wantChars = Math.ceil(totalBits / 6);
  if (payload.length !== wantChars) {
    return fail(payload.length < wantChars
      ? 'That map code is cut short.'
      : 'That map code has extra characters at the end.');
  }

  // The padding bits of the last character must be zero. Without this check
  // the same map could also be spelled with a last character that keeps the
  // used bits and changes only the padding.
  const padBits = 6 * wantChars - totalBits;
  if (padBits > 0 && (payload[payload.length - 1] & ((1 << padBits) - 1)) !== 0) {
    return fail('That map code is damaged or was changed.');
  }

  // Check characters: the 32-bit CRC of the payload, K1 first.
  let stored = 0;
  for (let i = 0; i < CHECK_COUNT; i++) {
    stored = ((stored << 6) | vals[PREFIX.length + i]) >>> 0;
  }
  if (crc32(payload) !== stored) {
    return fail('That map code is damaged or was changed.');
  }

  // Name bytes.
  const nameBytes = [];
  for (let i = 0; i < nameLen; i++) nameBytes.push(read(8));
  const name = utf8Decode(nameBytes);
  if (name === null) return fail('The name in that map code is not valid text.');

  // Tiles, row by row.
  const tiles = [];
  for (let r = 0; r < rows; r++) {
    let row = '';
    for (let c = 0; c < cols; c++) {
      const v = read(3);
      if (v > 5) return fail('That map code contains a tile we do not know.');
      row += VALUE_TO_TILE[v];
    }
    tiles.push(row);
  }

  const map = { name, tiles };
  const check = validateMap(map);
  if (!check.ok) return fail(`That map code does not describe a valid map: ${check.error}`);
  return { ok: true, map };
}