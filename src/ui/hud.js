// HUD logic that needs no page: what a click or tap does in each situation,
// the texts of the tower panel, the summary of the next wave, where the
// panel goes. Pure functions, so test/hud.test.js can check them in Node.

import { TOWERS, ENEMIES, MAX_LEVEL, SELL_RATE, TICK_RATE } from '../data.js';

// The speed cycle: 1x, 2x, 4x, then back to 1x.
export const SPEED_STEPS = [1, 2, 4];

export function nextSpeed(current) {
  const i = SPEED_STEPS.indexOf(current);
  return SPEED_STEPS[(i + 1) % SPEED_STEPS.length]; // unknown value -> 1
}

// What a tap or click on a cell does. `cell` is { c, r } or null, `preview`
// is the cell the touch preview sits on (or null), `tower` is the tower on
// that cell (or null), `selected` the chosen tower type (or null).
// Mouse: a click with a type chosen builds at once, without a type it
// selects a tower or closes the panel. Touch with a type chosen: the first
// tap only shows the preview, a second tap on the same cell builds.
export function tapAction({ pointerType, selected, preview, cell, tower }) {
  if (!cell) return 'none';
  if (selected) {
    if (pointerType === 'mouse') return 'build';
    const same = preview !== null && preview !== undefined
      && preview.c === cell.c && preview.r === cell.r;
    return same ? 'build' : 'preview';
  }
  if (tower) return 'select';
  return 'close';
}

// Moving over the map shows the build preview only for the mouse and only
// with a tower type chosen.
export function hoverAction(pointerType, selected) {
  return pointerType === 'mouse' && selected ? 'preview' : 'none';
}

// What a keydown does: { action, preventDefault } or null for "nothing at
// all". action is 'pause', 'type' (with index 0..5 for keys 1..6), 'wave',
// 'speed', 'upgrade', 'sell', 'sound' (M toggles the sound), 'cancel' or
// null. A held key repeats with
// repeat: true and those repeats do nothing, so one press is exactly one
// action however long the key is held. Space always asks for preventDefault
// (it also stops a focused button from being pressed again), even on the
// repeats. Modifier combos and unknown keys give null. `ev` is anything with
// { key, code, repeat, ctrlKey, metaKey, altKey }.
export function keyAction(ev) {
  if (ev === null || ev === undefined) return null;
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return null;
  const key = ev.key;
  if (key === ' ' || ev.code === 'Space') {
    return { action: ev.repeat ? null : 'pause', preventDefault: true };
  }
  if (ev.repeat) return null; // held down: the first press already acted
  if (typeof key === 'string' && key >= '1' && key <= '6') {
    return { action: 'type', index: Number(key) - 1 };
  }
  const lower = typeof key === 'string' && key.length === 1 ? key.toLowerCase() : key;
  if (lower === 'n') return { action: 'wave' };
  if (lower === 'f') return { action: 'speed' };
  if (lower === 'u') return { action: 'upgrade' };
  if (lower === 'x') return { action: 'sell' };
  if (lower === 'm') return { action: 'sound' };
  if (key === 'Escape') return { action: 'cancel' };
  return null;
}

// The upgrade button: price in the text, disabled at the top level or when
// the money is not enough. Live, so the caller asks every frame.
export function upgradeInfo(tower, money) {
  if (!tower) return null;
  const def = TOWERS[tower.type];
  if (tower.level >= MAX_LEVEL) {
    return { price: 0, disabled: true, text: 'Max level' };
  }
  const price = def.levels[tower.level].cost;
  return { price, disabled: money < price, text: `Upgrade · ${price}` };
}

export function sellInfo(tower) {
  if (!tower) return null;
  const refund = Math.floor(tower.spent * SELL_RATE);
  return { refund, text: `Sell · +${refund}` };
}

const MODE_LABELS = { first: 'First', last: 'Last', strongest: 'Strong', closest: 'Nearest' };

export function modeLabel(mode) {
  return MODE_LABELS[mode] ?? mode;
}

export function modeButtons() {
  return ['first', 'last', 'strongest', 'closest'].map((mode) => ({
    mode, label: modeLabel(mode),
  }));
}

// Current numbers of a tower: damage, range, shots per second, special.
export function statLines(def, level) {
  const lv = def.levels[level - 1];
  const lines = [
    `Damage ${lv.damage}`,
    `Range ${lv.range}`,
    `Shots/s ${(TICK_RATE / lv.cooldown).toFixed(1)}`,
  ];
  if (lv.splash) lines.push(`Splash ${lv.splash} cells`);
  if (lv.slow) lines.push(`Slows to ${Math.round(lv.slow.factor * 100)}%`);
  if (lv.poison) lines.push(`Poison ${lv.poison.dps}/s`);
  if (lv.chain) lines.push(`Chain ${lv.chain.jumps} jumps`);
  if (def.pierce) lines.push('Pierces armor');
  lines.push(def.ground && !def.air ? 'Ground only' : 'Ground and air');
  return lines;
}

// What gets better at the next level; empty at the top level.
export function nextLevelLines(tower) {
  if (!tower || tower.level >= MAX_LEVEL) return [];
  const def = TOWERS[tower.type];
  const a = def.levels[tower.level - 1];
  const b = def.levels[tower.level];
  const lines = [];
  if (b.damage !== a.damage) lines.push(`Damage ${a.damage} → ${b.damage}`);
  if (b.range !== a.range) lines.push(`Range ${a.range} → ${b.range}`);
  const sa = TICK_RATE / a.cooldown;
  const sb = TICK_RATE / b.cooldown;
  if (sa !== sb) lines.push(`Shots/s ${sa.toFixed(1)} → ${sb.toFixed(1)}`);
  if (b.splash && (!a.splash || b.splash !== a.splash)) lines.push('Wider splash');
  if (b.slow && (!a.slow || b.slow.factor !== a.slow.factor || b.slow.ticks !== a.slow.ticks)) {
    lines.push('Stronger slow');
  }
  if (b.poison && (!a.poison || b.poison.dps !== a.poison.dps || b.poison.ticks !== a.poison.ticks)) {
    lines.push('Stronger poison');
  }
  if (b.chain && (!a.chain || b.chain.jumps !== a.chain.jumps
    || b.chain.radius !== a.chain.radius || b.chain.falloff !== a.chain.falloff)) {
    lines.push('Stronger chain');
  }
  return lines;
}

// Which enemies come in the next wave and how many. `wave` is the number of
// waves started, so the next one is at index `wave`. '' when there is none.
export function nextWaveText(waves, wave) {
  if (!Array.isArray(waves) || !Number.isInteger(wave) || wave < 0 || wave >= waves.length) {
    return '';
  }
  const counts = {};
  for (const g of waves[wave]) {
    counts[g.type] = (counts[g.type] ?? 0) + g.count;
  }
  const parts = Object.keys(counts).map((t) => `${counts[t]} ${ENEMIES[t]?.name ?? t}`);
  return `Next: ${parts.join(', ')}`;
}

// The short summary shown when a wave is cleared.
export function waveClearText(wave, bonus) {
  return `Wave ${wave} cleared. +${bonus} money.`;
}

// Where the panel goes, in page pixels (top-left corner of the panel). It
// tries right, below, left and above the tower, clamps into the window and
// never covers the tower tile (a square of `towerHalf` px around tx, ty).
// Returns { x, y }; when no side fits (tiny window), the clamped side that
// keeps the most distance from the tower wins.
export function panelPosition(tx, ty, towerHalf, winW, winH, pw, ph) {
  const maxX = Math.max(0, winW - pw);
  const maxY = Math.max(0, winH - ph);
  const clampX = (x) => Math.min(Math.max(0, x), maxX);
  const clampY = (y) => Math.min(Math.max(0, y), maxY);
  const th = Number.isFinite(towerHalf) && towerHalf > 0 ? towerHalf : 0;
  const g = th + 6;
  const cands = [
    { x: tx + g, y: ty - ph / 2 }, // right
    { x: tx - pw / 2, y: ty + g }, // below
    { x: tx - g - pw, y: ty - ph / 2 }, // left
    { x: tx - pw / 2, y: ty - g - ph }, // above
  ];
  const covers = (x, y) => x < tx + th && x + pw > tx - th && y < ty + th && y + ph > ty - th;
  let best = cands[0];
  let bestDist = -1;
  for (const cd of cands) {
    const x = clampX(cd.x);
    const y = clampY(cd.y);
    if (!covers(x, y)) return { x, y };
    const dx = x + pw / 2 - tx;
    const dy = y + ph / 2 - ty;
    const d = dx * dx + dy * dy;
    if (d > bestDist) {
      bestDist = d;
      best = { x, y };
    }
  }
  return best;
}