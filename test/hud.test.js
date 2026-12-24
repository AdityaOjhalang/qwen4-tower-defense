import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEED_STEPS, nextSpeed, tapAction, hoverAction, keyAction, upgradeInfo, sellInfo,
  modeButtons, statLines, nextLevelLines, nextWaveText, waveClearText, panelPosition,
} from '../src/ui/hud.js';
import { createFx, addEventFx, tickFx, clearFx } from '../src/ui/fx.js';
import { TOWERS, ENEMIES, WAVES, TARGET_MODES, SELL_RATE } from '../src/data.js';

// Window sizes from the task, plus a tiny one for the fallback path.
const SIZES = [
  [1024, 640], [1280, 800], [360, 640], [390, 844], [844, 390], [40, 40],
];

function tower(type, level, spent) {
  return { id: 1, type, c: 0, r: 0, level, mode: 'first', cooldown: 0, spent };
}

// --- speed --------------------------------------------------------------------

test('nextSpeed goes 1x, 2x, 4x and back', () => {
  assert.equal(nextSpeed(1), 2);
  assert.equal(nextSpeed(2), 4);
  assert.equal(nextSpeed(4), 1);
  assert.ok(SPEED_STEPS.includes(1) && SPEED_STEPS.includes(2) && SPEED_STEPS.includes(4));
  // An unknown value lands safely on the first step.
  assert.equal(nextSpeed(0), 1);
  assert.equal(nextSpeed(NaN), 1);
});

// --- what a tap does -----------------------------------------------------------

const CELL = { c: 3, r: 4 };
const TOWER_ON_CELL = { id: 7 };

test('mouse click with a type chosen builds at once', () => {
  assert.equal(tapAction({
    pointerType: 'mouse', selected: 'arrow', preview: null, cell: CELL, tower: null,
  }), 'build');
});

test('touch needs two taps on the same cell to build', () => {
  const base = { pointerType: 'touch', selected: 'arrow', cell: CELL, tower: null };
  assert.equal(tapAction({ ...base, preview: null }), 'preview');
  assert.equal(tapAction({ ...base, preview: { c: 1, r: 1 } }), 'preview');
  assert.equal(tapAction({ ...base, preview: { ...CELL } }), 'build');
  // Any pointer that is not the mouse behaves like touch.
  assert.equal(tapAction({ ...base, pointerType: 'pen', preview: null }), 'preview');
});

test('with no type chosen a tap selects a tower or closes the panel', () => {
  assert.equal(tapAction({
    pointerType: 'touch', selected: null, preview: null, cell: CELL, tower: TOWER_ON_CELL,
  }), 'select');
  assert.equal(tapAction({
    pointerType: 'mouse', selected: null, preview: null, cell: CELL, tower: null,
  }), 'close');
});

test('a tap outside the map does nothing', () => {
  assert.equal(tapAction({
    pointerType: 'mouse', selected: 'arrow', preview: null, cell: null, tower: null,
  }), 'none');
});

test('the hover preview is only for the mouse with a type chosen', () => {
  assert.equal(hoverAction('mouse', 'arrow'), 'preview');
  assert.equal(hoverAction('touch', 'arrow'), 'none');
  assert.equal(hoverAction('mouse', null), 'none');
});

// --- keys -----------------------------------------------------------------------

function key(partial) {
  return {
    key: '', code: '', repeat: false,
    ctrlKey: false, metaKey: false, altKey: false,
    ...partial,
  };
}

test('Space pauses once per press, however long the key is held', () => {
  const down = keyAction(key({ key: ' ', code: 'Space' }));
  assert.equal(down.action, 'pause');
  assert.equal(down.preventDefault, true);
  // The repeats of a held key still ask for preventDefault (no scrolling,
  // no pressing a focused button again) but never act.
  const held = keyAction(key({ key: ' ', code: 'Space', repeat: true }));
  assert.equal(held.action, null);
  assert.equal(held.preventDefault, true);
  // A whole hold of Space acts exactly once.
  const hold = [
    key({ key: ' ', code: 'Space' }),
    key({ key: ' ', code: 'Space', repeat: true }),
    key({ key: ' ', code: 'Space', repeat: true }),
    key({ key: ' ', code: 'Space', repeat: true }),
  ].map(keyAction).filter((a) => a !== null && a.action === 'pause').length;
  assert.equal(hold, 1);
});

test('holding U, N, F or X acts once, not once per repeat', () => {
  for (const [k, action] of [['u', 'upgrade'], ['n', 'wave'], ['f', 'speed'], ['x', 'sell']]) {
    const events = [key({ key: k }), key({ key: k, repeat: true }), key({ key: k, repeat: true })];
    const acts = events.map(keyAction).filter((a) => a !== null && a.action === action).length;
    assert.equal(acts, 1, `${k} acts exactly once while held`);
  }
});

test('the keys map to their actions', () => {
  assert.equal(keyAction(key({ key: '1' })).action, 'type');
  assert.equal(keyAction(key({ key: '1' })).index, 0);
  assert.equal(keyAction(key({ key: '6' })).index, 5);
  assert.equal(keyAction(key({ key: 'n' })).action, 'wave');
  assert.equal(keyAction(key({ key: 'N' })).action, 'wave'); // case does not matter
  assert.equal(keyAction(key({ key: 'f' })).action, 'speed');
  assert.equal(keyAction(key({ key: 'u' })).action, 'upgrade');
  assert.equal(keyAction(key({ key: 'x' })).action, 'sell');
  assert.equal(keyAction(key({ key: 'Escape' })).action, 'cancel');
  // A key with no code but a space character, and the other way round.
  assert.equal(keyAction(key({ key: ' ' })).action, 'pause');
  assert.equal(keyAction(key({ code: 'Space' })).action, 'pause');
});

test('modifier combos, unknown keys and garbage do nothing', () => {
  assert.equal(keyAction(key({ key: ' ', code: 'Space', ctrlKey: true })), null);
  assert.equal(keyAction(key({ key: 'n', metaKey: true })), null);
  assert.equal(keyAction(key({ key: 'Escape', altKey: true })), null);
  assert.equal(keyAction(key({ key: 'a' })), null);
  assert.equal(keyAction(key({ key: 'ArrowLeft' })), null);
  assert.equal(keyAction(key({})), null); // no key at all
  assert.equal(keyAction(null), null);
  assert.equal(keyAction(undefined), null);
});

// --- visual effects ---------------------------------------------------------------

test('game events become effects, other events change nothing', () => {
  const fx = createFx();
  addEventFx(fx, { type: 'shot', kind: 'arrow', x: 1, y: 2, tx: 3, ty: 4 });
  addEventFx(fx, { type: 'hit', kind: 'cannon', x: 1, y: 1, radius: 1.2 });
  addEventFx(fx, { type: 'chain', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
  addEventFx(fx, { type: 'spawn', id: 3 }); // not visual
  addEventFx(fx, { type: 'kill', id: 3 }); // not visual
  assert.equal(fx.tracers.length, 1);
  assert.equal(fx.flashes.length, 1);
  assert.equal(fx.bolts.length, 1);
});

test('effects age out: tracers after 5 ticks, flashes and bolts after 8', () => {
  const fx = createFx();
  addEventFx(fx, { type: 'shot', kind: 'arrow', x: 0, y: 0, tx: 1, ty: 1 });
  addEventFx(fx, { type: 'hit', kind: 'arrow', x: 0, y: 0, radius: 1 });
  addEventFx(fx, { type: 'chain', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] });
  for (let i = 0; i < 4; i++) tickFx(fx);
  assert.equal(fx.tracers.length, 1); // still alive at tick 4
  tickFx(fx); // tick 5: the tracer is gone
  assert.equal(fx.tracers.length, 0);
  assert.equal(fx.flashes.length, 1);
  assert.equal(fx.bolts.length, 1);
  for (let i = 0; i < 3; i++) tickFx(fx); // ticks 6, 7, 8
  assert.equal(fx.flashes.length, 0);
  assert.equal(fx.bolts.length, 0);
});

test('clearFx empties every list', () => {
  const fx = createFx();
  addEventFx(fx, { type: 'shot', kind: 'arrow', x: 0, y: 0, tx: 1, ty: 1 });
  addEventFx(fx, { type: 'hit', kind: 'arrow', x: 0, y: 0, radius: 1 });
  addEventFx(fx, { type: 'chain', points: [{ x: 0, y: 0 }] });
  clearFx(fx);
  assert.deepEqual(fx, { flashes: [], bolts: [], tracers: [] });
});

// --- the panel buttons -----------------------------------------------------------

test('upgradeInfo: price in the text, disabled at max level or without money', () => {
  const price = TOWERS.arrow.levels[1].cost; // the level 2 price
  const t = tower('arrow', 1, 20);
  const poor = upgradeInfo(t, price - 1);
  assert.equal(poor.disabled, true);
  assert.ok(poor.text.includes(String(price)));
  const rich = upgradeInfo(t, price);
  assert.equal(rich.disabled, false);
  assert.equal(rich.price, price);
  const maxed = upgradeInfo(tower('arrow', 3, 80), 9999);
  assert.equal(maxed.disabled, true);
  assert.equal(maxed.text, 'Max level');
  assert.equal(upgradeInfo(null, 10), null);
});

test('sellInfo: the refund is floor(spent * SELL_RATE) and in the text', () => {
  const spent = TOWERS.arrow.levels[0].cost + TOWERS.arrow.levels[1].cost;
  const info = sellInfo(tower('arrow', 2, spent));
  assert.equal(info.refund, Math.floor(spent * SELL_RATE));
  assert.ok(info.text.includes(String(info.refund)));
  assert.equal(sellInfo(null), null);
});

test('there are four mode buttons with the right data-modes', () => {
  const btns = modeButtons();
  assert.deepEqual(btns.map((b) => b.mode), TARGET_MODES);
  for (const b of btns) assert.ok(b.label.length > 0);
});

// --- panel texts ------------------------------------------------------------------

test('statLines show damage, range, shots per second and the special', () => {
  const arrow = statLines(TOWERS.arrow, 1);
  assert.ok(arrow.includes('Damage 8'));
  assert.ok(arrow.includes('Range 2.5'));
  assert.ok(arrow.includes('Shots/s 2.0')); // 60 / 30 ticks
  const cannon = statLines(TOWERS.cannon, 1);
  assert.ok(cannon.some((l) => l.startsWith('Splash')));
  assert.ok(cannon.includes('Ground only'));
  assert.ok(statLines(TOWERS.frost, 1).some((l) => l.startsWith('Slows')));
  assert.ok(statLines(TOWERS.venom, 1).some((l) => l.startsWith('Poison')));
  assert.ok(statLines(TOWERS.tesla, 1).some((l) => l.startsWith('Chain')));
  assert.ok(statLines(TOWERS.sniper, 1).includes('Pierces armor'));
  assert.ok(statLines(TOWERS.arrow, 1).includes('Ground and air'));
});

test('nextLevelLines show what gets better and stop at the top level', () => {
  const l1 = nextLevelLines(tower('arrow', 1, 20));
  assert.ok(l1.includes('Damage 8 → 14'));
  assert.ok(l1.some((l) => l.startsWith('Shots/s')));
  const l2 = nextLevelLines(tower('cannon', 2, 85));
  assert.ok(l2.includes('Wider splash'));
  assert.deepEqual(nextLevelLines(tower('arrow', 3, 80)), []);
  assert.deepEqual(nextLevelLines(null), []);
});

// --- the next wave summary ----------------------------------------------------------

test('nextWaveText lists the enemies of the next wave with their counts', () => {
  assert.equal(nextWaveText(WAVES, 0), 'Next: 8 Grunt');
  assert.equal(nextWaveText(WAVES, 2), 'Next: 10 Grunt, 5 Runner, 2 Tank');
  // All names come from the data.
  const text = nextWaveText(WAVES, 0);
  assert.ok(text.includes(ENEMIES.grunt.name));
});

test('nextWaveText adds up groups of the same type', () => {
  const waves = [[
    { type: 'grunt', count: 3, gap: 10, delay: 0 },
    { type: 'runner', count: 2, gap: 10, delay: 0 },
    { type: 'grunt', count: 4, gap: 10, delay: 50 },
  ]];
  assert.equal(nextWaveText(waves, 0), 'Next: 7 Grunt, 2 Runner');
});

test('nextWaveText is empty after the last wave and for bad input', () => {
  assert.equal(nextWaveText(WAVES, WAVES.length), '');
  assert.equal(nextWaveText(WAVES, WAVES.length + 3), '');
  assert.equal(nextWaveText(WAVES, -1), '');
  assert.equal(nextWaveText(null, 0), '');
  assert.equal(nextWaveText([], 0), '');
});

test('waveClearText summarises the wave', () => {
  const text = waveClearText(3, 22);
  assert.ok(text.includes('3'));
  assert.ok(text.includes('22'));
});

// --- where the panel goes -----------------------------------------------------------

function covers(pos, pw, ph, tx, ty, th) {
  return pos.x < tx + th && pos.x + pw > tx - th
    && pos.y < ty + th && pos.y + ph > ty - th;
}

test('the panel stays in the window and off the tower, at every corner', () => {
  const pw = 248;
  const ph = 220;
  const th = 24;
  for (const [winW, winH] of SIZES) {
    if (winW < pw || winH < ph) continue; // the fallback test below covers this
    // Towers in the four corners and in the middle of the window.
    for (const [tx, ty] of [
      [th, th], [winW - th, th], [th, winH - th], [winW - th, winH - th],
      [winW / 2, winH / 2],
    ]) {
      const pos = panelPosition(tx, ty, th, winW, winH, pw, ph);
      assert.ok(pos.x >= 0 && pos.x + pw <= winW, `x in window at ${tx},${ty} of ${winW}x${winH}`);
      assert.ok(pos.y >= 0 && pos.y + ph <= winH, `y in window at ${tx},${ty} of ${winW}x${winH}`);
      if (tx !== winW / 2 || ty !== winH / 2) {
        assert.ok(!covers(pos, pw, ph, tx, ty, th), 'panel does not cover the tower');
      }
    }
  }
});

test('the panel keeps the most distance when no side fits (tiny window)', () => {
  for (const [winW, winH] of [[40, 40], [100, 80]]) {
    const pos = panelPosition(20, 20, 10, winW, winH, 248, 220);
    assert.ok(Number.isFinite(pos.x) && Number.isFinite(pos.y));
    assert.ok(pos.x >= 0 && pos.x <= winW);
    assert.ok(pos.y >= 0 && pos.y <= winH);
  }
});

test('a tower next to the window edge still keeps the panel clear of it', () => {
  // Tower at the right edge of a 1024 wide window: the panel fits beside
  // or below it, never on top of the tower tile.
  const pos = panelPosition(1000, 300, 24, 1024, 640, 248, 220);
  assert.ok(pos.x >= 0 && pos.x + 248 <= 1024);
  assert.ok(pos.y >= 0 && pos.y + 220 <= 640);
  assert.ok(!covers(pos, 248, 220, 1000, 300, 24), 'panel does not cover the tower');
});