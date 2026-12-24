// The page side of the sound: makes the sound engine (src/ui/sound.js, which
// needs no page), creates the AudioContext at the first click, tap or key,
// keeps the #sound button (its label and aria-pressed say the state) and the
// M key toggle, and provides the window.td.sound entry. DOM code, only
// called from main.js.

import { createSound } from './sound.js';

export function createGameSound({ ui }) {
  // localStorage can be blocked (private mode); sound.js guards every use.
  let store = null;
  try { store = window.localStorage; } catch { /* blocked: the choice is not kept */ }

  const sound = createSound({
    storage: store,
    getContext: () => new (window.AudioContext || window.webkitAudioContext)(),
    isMuted: () => ui.paused || document.hidden, // paused or hidden: no sounds
  });

  // The context is made at the first click, tap or key, never before.
  function unlock() {
    sound.unlock();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  }
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  const btn = document.getElementById('sound');

  function updateBtn() {
    const on = sound.enabled;
    btn.textContent = on ? '🔊' : '🔇';
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', `Sound: ${on ? 'on' : 'off'}`);
    btn.title = `Sound: ${on ? 'on' : 'off'} (M)`;
  }

  function toggle() {
    sound.toggle();
    updateBtn();
  }

  // A click with a real pointer drops the focus, so a later Space acts once.
  btn.addEventListener('click', (ev) => {
    if (ev.detail > 0) btn.blur();
    toggle();
  });
  updateBtn();

  return {
    sound,
    toggle,
    td: {
      get enabled() { return sound.enabled; },
      get active() { return sound.active; },
      get log() { return sound.log; },
    },
  };
}