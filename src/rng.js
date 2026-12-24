// Deterministic 32-bit RNG (mulberry32 core) with a well-mixed seed.
// Engine code: no Math.random, no Date, no DOM.

function mix32(n) {
  let t = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  t = Math.imul(t ^ (t >>> 12), 0x297a2d39);
  return (t ^ (t >>> 15)) >>> 0;
}

export class Rng {
  // seed: any integer (0 and negatives included). Nearby seeds give
  // unrelated streams because both 32-bit halves are mixed separately.
  constructor(seed = 0) {
    const s = Math.trunc(seed) || 0;
    this.s = (mix32(s | 0) + Math.imul(Math.floor(s / 0x100000000), 0x9e3779b1)) >>> 0;
  }

  // Float in [0, 1).
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t = (t ^ (t + Math.imul(t ^ (t >>> 7), t | 61))) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Integer in [min, max], both ends included, evenly spread.
  int(min, max) {
    if (max < min) throw new RangeError('max must be >= min');
    return min + Math.floor(this.next() * (max - min + 1));
  }

  // Random element of a non-empty array.
  pick(array) {
    if (!array.length) throw new RangeError('cannot pick from an empty array');
    return array[Math.floor(this.next() * array.length)];
  }

  // JSON-safe number; pass it to setState to continue exactly from here.
  getState() {
    return this.s;
  }

  setState(value) {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
      throw new TypeError('bad rng state');
    }
    this.s = value;
  }
}