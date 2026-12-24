// Turns real frame time (ms) into whole ticks. Engine code: no Date,
// no performance, no timers - elapsed time always comes in as a number.

export class FixedClock {
  constructor({ tickRate = 60, maxTicks = 30 } = {}) {
    this.tickRate = tickRate;
    this.maxTicks = maxTicks;
    this.acc = 0; // leftover ms, always less than one tick
  }

  // How many ticks to run now. The unused part of the time is kept for
  // the next call (no drift). At most maxTicks per call; time above
  // that is thrown away. Negative / NaN / infinite elapsedMs counts as 0.
  // speed 0 (or anything not a positive finite number) means paused:
  // returns 0 and saves nothing up.
  advance(elapsedMs, speed = 1) {
    const ms = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
    const s = Number.isFinite(speed) && speed > 0 ? speed : 0;
    if (s === 0) return 0;
    const tickMs = 1000 / this.tickRate;
    this.acc += ms * s;
    // +1e-9 absorbs float error so a whole number of ticks counts as whole.
    const full = Math.floor(this.acc / tickMs + 1e-9);
    this.acc = Math.max(0, this.acc - full * tickMs); // excess above maxTicks is dropped here
    return Math.min(full, this.maxTicks);
  }

  // How far we are into the next tick, 0 <= alpha < 1 (for smooth drawing).
  get alpha() {
    return this.acc / (1000 / this.tickRate);
  }

  reset() {
    this.acc = 0;
  }
}