// Short-lived visual effects on the map: shot tracers, hit flashes and chain
// bolts. Plain data, no DOM: render.js draws the lists, main.js fills them
// from game events and counts them down once per frame.

const TRACER_TTL = 5;
const FLASH_TTL = 8;
const BOLT_TTL = 8;

export function createFx() {
  return { flashes: [], bolts: [], tracers: [] };
}

// One game event becomes an effect. Events that are not visual (spawn, kill,
// leak, heal, ...) leave the fx unchanged.
export function addEventFx(fx, ev) {
  if (ev.type === 'shot') {
    fx.tracers.push({ x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, kind: ev.kind, ttl: TRACER_TTL });
  } else if (ev.type === 'hit') {
    fx.flashes.push({ x: ev.x, y: ev.y, radius: ev.radius, kind: ev.kind, ttl: FLASH_TTL });
  } else if (ev.type === 'chain') {
    fx.bolts.push({ points: ev.points, ttl: BOLT_TTL });
  }
}

// One frame: every effect ages by one tick, finished ones are removed.
export function tickFx(fx) {
  for (const list of [fx.flashes, fx.bolts, fx.tracers]) {
    for (const f of list) f.ttl -= 1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].ttl <= 0) list.splice(i, 1);
    }
  }
}

export function clearFx(fx) {
  fx.flashes.length = 0;
  fx.bolts.length = 0;
  fx.tracers.length = 0;
}