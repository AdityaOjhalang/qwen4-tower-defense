// One frame of the page: how many ticks to run now (FixedClock), the step of
// the game or of the replay, what every event does (sound, effects, the end
// banner, the autosave), the HUD texts and the drawing. It also owns the
// things that live only in the UI and never in game.state: particles, the
// cached terrain, the animation state, the screen shake and the effect clock.
// DOM code, called from main.js; the game changes only through game.step.

import { nextWaveText, waveClearText } from './hud.js';
import { addEventFx, tickFx, clearFx } from './fx.js';
import { renderFrame, buildOverlay } from './render.js';
import { Particles } from './particles.js';
import { createTerrainCache } from './terrain.js';
import { createTowerAnims } from './towers.js';
import { createEnemyAnims } from './enemies.js';
import { createScreenFx, onFxEvent, updateScreenFx } from './effects.js';

// Everything that is only visuals: it is cleared when the game on the screen
// changes (a new game, "Continue", a replay) and frozen while the game is
// paused, so effects run on real time and never on frames.
export function createVisuals() {
  const reduced = { on: false };
  try {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduced.on = mq.matches;
    mq.addEventListener('change', (ev) => { reduced.on = ev.matches; });
  } catch { /* no matchMedia: full motion */ }
  return {
    particles: new Particles(400),
    terrain: createTerrainCache(),
    towerAnims: createTowerAnims(),
    enemyAnims: createEnemyAnims(),
    screen: createScreenFx(),
    reduced,
    reset() {
      this.particles.clear();
      this.towerAnims.clear();
      this.enemyAnims.clear();
      this.screen.shake = 0;
      this.screen.flash = 0;
    },
  };
}

export function createLoop({
  ui, clock, canvas, ctx, fx, visuals, sound, toast, session, towerButtons, panel,
  chooseType, hud, getLayout, getSize,
}) {
  const { particles, terrain, towerAnims, enemyAnims, screen, reduced } = visuals;
  let prevPos = new Map(); // enemy id -> { x, y } at the previous tick
  let lastTime = performance.now();
  let visTime = 0; // real seconds the effects run on; frozen while paused
  let fxCarry = 0; // leftover time for the frame-based fx lists

  // Back to a clean state when the game on the screen changes. It never
  // touches game.state, so a continued game goes on exactly where it was.
  function reset() {
    prevPos = new Map();
    clearFx(fx);
    visuals.reset();
    clock.reset();
    lastTime = performance.now();
    visTime = 0;
    fxCarry = 0;
  }

  function savePositions() {
    prevPos = new Map();
    for (const e of ui.game.state.enemies) prevPos.set(e.id, { x: e.x, y: e.y });
  }

  function handleEvents(events) {
    for (const ev of events) {
      sound.playEvent(ev); // shot, splash, kill, leak, wave, won, lost
      if (ev.type === 'waveClear') {
        toast(waveClearText(ev.wave, ev.bonus));
        session.saveNow(); // the autosave also comes round when a wave ends
      } else if (ev.type === 'won' || ev.type === 'lost') {
        ui.panelTowerId = null;
        chooseType(null);
        session.showBanner(ev.type); // the title, the stats and the save rules
      } else {
        addEventFx(fx, ev); // shot, hit, chain; anything else is ignored
        if (ev.type === 'shot') towerAnims.onShot(ev);
        onFxEvent(screen, particles, ev, reduced.on ? 0.3 : 1);
      }
    }
  }

  function updateHud() {
    const st = ui.game.state;
    hud.money.textContent = String(st.money);
    hud.lives.textContent = String(st.lives);
    hud.wave.textContent = `${st.wave}/${st.waves.length}`;
    const next = nextWaveText(st.waves, st.wave);
    if (hud.next.textContent !== next) hud.next.textContent = next;
  }

  function frame(now) {
    const elapsed = now - lastTime;
    lastTime = now;
    const running = !ui.paused;
    const dt = Math.min(0.05, Math.max(0, elapsed / 1000)); // real seconds
    const ticks = clock.advance(elapsed, running ? ui.speed : 0);
    for (let i = 0; i < ticks; i++) {
      savePositions();
      // A replay runs its recorded commands at their exact ticks, at any speed.
      handleEvents(ui.replay === null ? ui.game.step() : ui.replay.step());
    }
    towerAnims.sync(ui.game.state.towers);
    if (running) {
      // Effects run on real time and freeze while paused.
      visTime += dt;
      particles.update(dt);
      fxCarry += dt;
      let aged = 0;
      while (fxCarry >= 1 / 60 && aged < 4) { tickFx(fx); fxCarry -= 1 / 60; aged += 1; }
      if (aged === 4) fxCarry = 0; // never save up a backlog
      updateScreenFx(screen, dt, reduced.on);
      towerAnims.update(dt);
      enemyAnims.update(dt, ui.game.state.enemies, prevPos);
    }
    session.tick(); // the autosave clock and the replay bar
    updateHud();
    towerButtons.update();
    panel.update();
    const size = getSize();
    renderFrame(ctx, size.w, size.h, getLayout(), ui.game.grid, ui.game.state, fx,
      clock.alpha, prevPos,
      buildOverlay(ui.game, ui.panelTowerId, ui.selectedType, ui.previewCell), {
        terrain, particles, towerAnims, enemyAnims,
        time: visTime, screen,
        placing: ui.selectedType !== null,
        dpr: window.devicePixelRatio || 1,
      });
    requestAnimationFrame(frame);
  }

  // The page came back from hidden: the clock starts fresh, so no time
  // jumped ahead while the page was away.
  function wake() {
    clock.reset();
    lastTime = performance.now();
  }

  return { frame, reset, wake, updateHud };
}