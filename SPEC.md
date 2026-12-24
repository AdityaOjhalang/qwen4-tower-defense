# SPEC - shared facts for every task

Read section 0 plus the sections your task names. Names and shapes here are a contract. Do not change them.

## 0. Rules for all code
- Plain JavaScript ES modules (`package.json` has `"type": "module"`). No libraries, no installs, no build step.
- Tests: `node --test` (Node 24), files in `test/*.test.js`, using only `node:test` and `node:assert/strict`.
- Files in `src/` (but not `src/ui/`) are the engine. They never use the DOM, `Date`, `performance`, timers or `Math.random`.
- Same map + same seed + same commands at the same ticks = exactly the same result, always.
- `game.state` is plain JSON-safe data: no class instances, Map, Set, functions, `undefined`, `NaN` or `Infinity`.
- Units: positions are in cells. The centre of cell (c, r) is x = c + 0.5, y = r + 0.5. c = column, r = row.
  Speeds are in cells per second. Durations are in ticks. 60 ticks = 1 second.
- Keep files small and readable (about 300 lines at most).

## 1. rng.js and clock.js
`src/rng.js`: `class Rng`
- `new Rng(seed)`: seed is any integer (0 and negative included).
- `next()`: float, 0 <= x < 1. `int(min, max)`: integer, both ends included, even spread. `pick(array)`: random element.
- `getState()`: JSON-safe value. `setState(value)`: continues exactly from there.

`src/clock.js`: `class FixedClock` turns real frame time into whole ticks.
- `new FixedClock({ tickRate = 60, maxTicks = 30 })`
- `advance(elapsedMs, speed = 1)`: returns how many ticks to run now (integer). The unused part is kept for the next call.
  No drift: many small calls give the same total as one big one (within 1 tick). At most `maxTicks` per call; time above that is thrown away, not saved up.
  Negative, NaN or infinite `elapsedMs` counts as 0. `speed` 0 means paused: returns 0 and saves nothing up.
- `alpha`: 0 <= alpha < 1, how far we are into the next tick (for smooth drawing). `reset()`: forget saved time.

## 2. Map and grid
A map is plain data: `{ name: 'Meadow', tiles: ['....', '....'] }`. Every string is one row, all the same length.
Tile characters: `.` ground (walk + build), `_` road (walk, no build), `#` rock (no walk, no build), `~` water (no walk, no build), `S` spawn (walk, no build), `G` goal (walk, no build).
Limits: 8 to 24 columns, 6 to 16 rows, 1 to 4 spawns, exactly 1 goal, every spawn can walk to the goal, name 1 to 24 characters.

`src/grid.js`:
- `validateMap(map)`: `{ ok: true }` or `{ ok: false, error: 'text' }`. Never throws, whatever it is given.
- `class Grid`, `new Grid(map)`: fields `cols`, `rows`, `spawns: [{c, r}]` (row by row, left to right), `goal: {c, r}`.
- `inBounds(c, r)`, `tile(c, r)` (character, or `null` outside).
- `isWalkable(c, r)`: walk tile and no tower. `isBuildable(c, r)`: `.` tile and no tower. Both `false` outside the map.
- `setTower(c, r, present)`: mark or clear a tower, distances update.
- `dist(c, r)`: number of 4-direction steps to the goal around rocks and towers. `Infinity` if there is no way or the cell cannot be walked.
- `nextStep(c, r)`: neighbour `{c, r}` with dist one smaller. Ties: right, down, left, up. `null` at the goal or if there is no way.
- `canPlace(c, r, walkers = [])`: may a tower go here? `walkers` is a list of cells `{c, r}` in use by enemies. True only if the cell is buildable, no walker is on it, and after placing it every spawn and every walker can still reach the goal. It must leave the grid unchanged.

## 3. Data (src/data.js, src/maps.js)
`TICK_RATE = 60`, `MAX_LEVEL = 3`, `SELL_RATE = 0.7`, `TARGET_MODES = ['first', 'last', 'strongest', 'closest']`, `START = { money, lives: 20 }`.

`TOWERS[type] = { name, desc, color, ground: bool, air: bool, pierce: bool, projectileSpeed, levels: [3 entries] }`
Level entry: `{ cost, damage, range, cooldown, splash?, slow?: {factor, ticks}, poison?: {dps, ticks}, chain?: {jumps, radius, falloff} }`.
`levels[0].cost` is the build price, the next ones are upgrade prices. `projectileSpeed: 0` means it hits instantly. `splash` is a radius in cells.
Types: `arrow` (cheap, ground + air), `cannon` (splash, ground only), `frost` (slow, ground + air), `venom` (poison, ground + air), `sniper` (long range, pierce, instant, ground + air), `tesla` (chain, instant, ground + air).

`ENEMIES[type] = { name, color, hp, speed, armor, flying, bounty, lifeCost, slowResist, size, heal?: {amount, radius, every}, split?: {type, count} }`
Types: `grunt`, `runner` (fast), `tank` (armor), `flyer` (flying), `healer` (heal), `splitter` (split into `mini`), `mini`, `boss` (much hp, slowResist > 0, lifeCost > 1).

`WAVES`: 20 waves. A wave is a list of groups `{ type, count, gap, delay }`: `count` enemies, the first after `delay` ticks from the wave start, then one every `gap` ticks.
`enemyHp(type, waveIndex)`: integer, base hp at waveIndex 0, grows with waveIndex. `waveBonus(waveIndex)`: integer money for clearing that wave.
`src/maps.js`: `MAPS`: at least 3 valid maps, different sizes, at least one with 2 spawns.

## 4. Effects (src/effects.js) - pure functions on one enemy object
An enemy has at least `{ type, hp, maxHp, slows: [{factor, ticks}], poisons: [{dps, ticks}] }`. Dead means `hp <= 0`. Nothing here changes a dead enemy (return 0).
- `damage(enemy, amount, { pierce = false } = {})`: hp lost = `max(1, amount - armor)`, or `amount` if pierce. hp never goes below 0. Returns hp really lost.
- `addSlow(enemy, factor, ticks)`: factor 0.6 = moves at 60% speed. Slows do not multiply. Only the strongest active one counts, but a weaker one that lasts longer takes over when the strong one ends. Entries that can never matter are not kept, so the list stays small.
- `slowFactor(enemy)`: speed multiplier now, 1 if none. `slowResist` weakens it: `1 - (1 - factor) * (1 - slowResist)`.
- `addPoison(enemy, dps, ticks)`: stacks add up, at most 5. A 6th replaces the stack with the least total damage left, but only if the new one has more damage left than that.
- `tickEffects(enemy)`: one tick. Every poison stack deals `dps / 60` (ignores armor), all durations go down by 1, finished ones are removed. A poison of N ticks deals exactly N ticks of damage. Returns hp lost.
- `heal(enemy, amount)`: never above maxHp. A poisoned enemy gets only half. Returns hp really gained.

## 5. Game (src/game.js, src/enemies.js, src/combat.js)
`new Game({ map, seed = 1, waves = WAVES, money = START.money, lives = START.lives })`. Fields: `map`, `grid`, `state`, `log`.
`state`: `{ seed, tick, rng, phase, wave, money, lives, nextId, waves, towers, enemies, projectiles, spawnQueue, stats: { kills, leaks, earned, spent } }`
- `phase`: `'build'`, `'wave'`, `'won'` or `'lost'`. `wave`: number of waves started so far (0 at first).
- tower: `{ id, type, c, r, level: 1..3, mode, cooldown (ticks left), spent }`
- enemy: `{ id, type, hp, maxHp, speed, x, y, c, r, nc, nr, p, slows, poisons, healIn }`

`command(cmd)` returns `{ ok: true, id? }` or `{ ok: false, error: 'text' }`. A refused command changes nothing. Any garbage input is refused, never throws. Accepted ones are added to `log` as `{ tick, cmd }` (a copy).
- `{ type: 'build', tower, c, r }`: needs money and `grid.canPlace` (walkers: both `(c, r)` and `(nc, nr)` of every ground enemy). New towers use mode `'first'`. Returns the tower id.
- `{ type: 'upgrade', id }`, `{ type: 'sell', id }` (refund `floor(spent * SELL_RATE)`), `{ type: 'target', id, mode }`.
- `{ type: 'startWave' }`: only in phase `'build'`.
- In `'won'` or `'lost'` every command is refused.

`step()` runs one tick and returns a list of events. In `'won'` or `'lost'` it changes nothing and returns `[]`. Order inside a tick:
1. `tick + 1`. 2. spawn due enemies. 3. move enemies, handle leaks. 4. `tickEffects` on each. 5. healers. 6. towers aim and fire. 7. projectiles move and hit. 8. remove the dead (bounty, splits). 9. lost / wave clear / won.

Enemies: `speed = base speed * (0.95 + 0.1 * rng.next())`, spawn picked by rng if there are several, hp from `enemyHp(type, waveIndex)`.
Ground enemies walk from cell centre to cell centre along `grid.nextStep`. `p` is 0..1 between (c, r) and (nc, nr). An enemy between two cells finishes that step, then follows the new path. Left-over movement carries into the next step, so speed is exact. It leaks when it reaches the goal centre.
Flyers go in a straight line to the goal centre, ignore towers and rocks, and never stop anyone from building.
Leak: `lives - lifeCost` (never below 0), no bounty, no split. At 0 lives: `'lost'`.
Healers: every `heal.every` ticks, heal every other living enemy within `heal.radius` (not itself).
Splitters: when killed, `split.count` children appear at the same place on the same path step. Children use the hp of the current wave.
Wave clear: nothing left to spawn and no enemies left: `waveBonus`, projectiles removed, phase `'build'`, or `'won'` after the last wave.

Combat (`src/combat.js`): range is from the tower's cell centre to the enemy's (x, y).
- Targets: living, in range, right kind (ground / air). `first` = least way left to the goal, `last` = most, `strongest` = most hp now, `closest` = nearest to the tower. Ties: lowest id. Way left: ground `grid.dist(nc, nr) + (1 - p)`, flyers straight distance.
- With a target always in range, a tower fires exactly every `cooldown` ticks. A new tower can fire in the next tick.
- Projectiles fly at `projectileSpeed` and follow their target. Their numbers are fixed when fired; selling or upgrading the tower later changes nothing. If the target is gone, they fly on to its last place: splash ones explode there, others vanish.
- Splash hits every enemy of the right kind within the radius: `damage * (1 - 0.5 * distance / radius)`. Slow and poison from a splash tower go on all of them.
- Chain: after the first hit, jump to the nearest enemy not hit yet within `chain.radius` of the last one hit, damage times `falloff` each jump, at most `jumps` jumps.
- One hit: damage first, then slow and poison.

Events: `{type:'spawn',id,enemy}` `{type:'shot',tower,kind,x,y,tx,ty}` `{type:'hit',kind,x,y,radius}` `{type:'chain',points:[{x,y}]}` `{type:'kill',id,enemy,x,y,bounty}` `{type:'leak',id,enemy,x,y,lives}` `{type:'heal',id,x,y,radius}` `{type:'waveClear',wave,bonus}` `{type:'won'}` `{type:'lost'}`. `kind` = tower type, `enemy` = enemy type.
`hash()`: short string made from the whole state. Equal states give equal hashes, any change gives a different one.

## 6. Save and replay (src/save.js)
- `saveGame(game)`: string. `loadGame(text)`: `{ ok: true, game }` or `{ ok: false, error }`, never throws. Works at any tick, also in the middle of a wave. The loaded game continues exactly like the original.
- `exportReplay(game)`: string with everything needed to play it again from tick 0. `runReplay(text)`: `{ ok: true, game, match }` where `match` says whether the final hash is the same, or `{ ok: false, error }`, never throws.
- `openReplay(text)`: `{ ok: true, player }`. `player.game`, `player.step()` (one tick with the right commands, returns events), `player.done`.

## 7. Map codes (src/mapcode.js)
- `encodeMap(map)`: string of only `A-Z a-z 0-9 - _`, starts with `TD1-`. `decodeMap(code)`: `{ ok: true, map }` or `{ ok: false, error }`, never throws, never returns an invalid map.

## 8. Page and UI (index.html, style.css, src/ui/)
- `serve.js`: tiny static server using only Node built-ins. `node serve.js [port]` (default 8080), listens on all addresses so a phone in the same Wi-Fi can open it, prints the addresses. Serves only `index.html`, `style.css` and files in `src/`. Everything else is 404. No way out of the folder.
- The UI never changes `game.state` itself. It uses `game.command`, `game.step` and reads state and events. `Math.random` and `performance.now` are fine in `src/ui/`.
- The loop: `requestAnimationFrame` + `FixedClock`. Drawing uses `alpha`, so movement is smooth on every screen.
- The page fills the window without scrolling on a PC (from 1024 x 640) and on a phone (from 360 x 640, portrait and landscape). The map is as big as possible and sharp on high-dpi screens. Touch targets are at least 40 px. No zoom, scroll or text selection by accident while playing.
- Element ids: `#game` (the canvas), `#money`, `#lives`, `#wave` (their text contains the number), `#start` (start wave), `#banner` (won / lost message, hidden otherwise), `#again` (play again, inside the banner). Tower buttons: `.tower-btn` with `data-tower="arrow"` and so on; the chosen one has class `selected`; too expensive ones have class `poor`.
- For checking and debugging: `window.td = { game, cellToClient(c, r), clientToCell(x, y) }`. `game` is always the running game (a getter). `cellToClient` gives the centre of a cell as `{ x, y }` in page pixels, `clientToCell` gives `{ c, r }` or `null` outside the map.
- Files: `src/ui/main.js` (start, loop, wiring), `src/ui/view.js` (size, cell <-> pixel), `src/ui/render.js` (drawing). Later: `hud.js`, `particles.js`, `sound.js`, `editor.js`, `menu.js`.

## 9. HUD and controls (src/ui/hud.js)
- Pick a tower: with no tower type chosen, a click or tap on a tower selects it. `#panel` shows its name, level and numbers (damage, range, shots per second, and its special effect), and for the next level what gets better. Its range is drawn on the map. A click on empty ground, `#close` or Escape closes it. Selling closes it. `#panel` never covers the selected tower and never leaves the window.
- In the panel: `#upgrade` (text has the price; `disabled` at the top level or without enough money, updates live while money changes), `#sell` (text has the refund), four `.mode-btn` with `data-mode`, the active one has class `selected`.
- `#pause` stops and continues the game. While paused, the player can still build, upgrade, sell and start a wave. `#speed` goes 1x, 2x, 4x, 1x; its text shows the speed. The game pauses by itself when the page is hidden, and does not jump ahead when it comes back.
- `#next` shows which enemies come in the next wave and how many.
- Refused actions show the reason in `#toast` for about 2 seconds.
- Mouse: moving over the map with a tower type chosen shows the tower and its range at that cell, green if allowed, red if not. A click builds, and the type stays chosen for the next one. Right click, Escape or a second click on the button ends building.
- Touch: the first tap on a cell only shows that preview. A second tap on the same cell builds. A tap on another cell moves the preview. Dragging moves the preview with the finger, lifting the finger does not build.
- Keys: 1 to 6 choose a tower type, Space pause, N start wave, F speed, U upgrade, X sell, Escape cancel.

## 10. Graphics and particles (src/ui/render.js, src/ui/particles.js)
- Effects run on real time in seconds, never on frames: the same on 60 Hz and 144 Hz. At 2x and 4x game speed they stay readable. While the game is paused, effects freeze.
- `src/ui/particles.js`: `class Particles` with `new Particles(max = 400)`, `spawn(options)`, `update(seconds)`, `draw(ctx, layout)`, `count`. Never more than `max` alive: the oldest go first. Dead ones are removed. No object is kept alive forever.
- `window.td.particles` is the running `Particles` object.
- Effects never touch the game: a game played in the browser and exported as a replay always gives `match: true`.
- With `prefers-reduced-motion: reduce` there is no screen shake and there are far fewer particles.

## 11. Sound (src/ui/sound.js)
- All sounds are made in code with the Web Audio API. No files. The `AudioContext` is created at the first click, tap or key, not before. If the browser has no audio, the game runs silently without errors.
- Own short sounds for: each tower type's shot, hit of a splash, enemy killed, boss killed, leak, build, upgrade, sell, refused, wave start, wave clear, won, lost.
- Many shots at once must not hurt: at most 12 sounds at the same time, the same sound at most every 50 ms, everything through one master volume and a compressor.
- `#sound` turns sound on and off (`aria-pressed`, text or label says the state). The choice is kept in `localStorage`. Muted means nothing is played at all. Paused or hidden page: no sounds.
- For checking: `window.td.sound = { enabled, active, log }`: `active` is the number of sounds playing now, `log` the names of the last 50 sounds started (`shot-arrow`, `shot-cannon`, ..., `splash`, `kill`, `boss-kill`, `leak`, `build`, `upgrade`, `sell`, `refused`, `wave-start`, `wave-clear`, `won`, `lost`).

## 12. Map editor (src/ui/editor.js)
- `#edit` opens the editor (`#editor`), `#editor-close` goes back. The running game is paused meanwhile and is still there afterwards.
- `.tile-btn` with `data-tile` (`.`, `_`, `#`, `~`, `S`, `G`), the chosen one has class `selected`. Click, tap or drag paints with mouse and finger. A fast drag leaves no gaps. A new goal replaces the old one. A fifth spawn is refused with the reason.
- `#ed-cols` and `#ed-rows` (number fields): change the size within the limits, keeping what still fits, counted from the top left. New cells are ground.
- `#ed-name`: the map name. `#ed-status`: says live whether the map is valid or what is wrong. `#ed-play` starts a new game on this map, `disabled` while the map is not valid.
- `#ed-undo`, `#ed-redo` (also Ctrl+Z, Ctrl+Y): one stroke, resize, clear or load is one step, at least 50 steps. `#ed-clear`: all ground.
- `#ed-code`: read-only field with the share code of the current map, empty while not valid. `#ed-copy` copies it. `#ed-input` + `#ed-load`: load a pasted code. A bad code shows the reason and changes nothing.
- A page address ending in `#map=CODE` starts the game on that map. A bad code there gives a message and the normal first map.
- The draft is kept in `localStorage`, broken or missing storage is no problem. Names and codes come from strangers: never put them into HTML.
- For checking: `window.td.editor = { open, map, cellToClient(c, r) }` (`map` is a copy of the map being edited).
- Works from 360 x 640 up without page scrolling, touch targets at least 40 px.


## 13. Bot (src/bot.js, tools/balance.js)
- `playBot({ map, seed = 1, skill = 'smart', waves?, money?, lives?, maxTicks = 400000 })` plays one whole game without graphics and returns `{ phase, wave, lives, ticks, towers, game }`. It uses only `game.command` and `game.step`, never changes the state, and is deterministic: same input, same result, and its replay gives `match: true`.
- Skills: `none` builds nothing. `random` builds random towers at random places. `arrows` builds and upgrades only arrow towers at sensible places. `smart` plays like a good human: covers the path, builds a maze, mixes towers for what comes next (at least 3 kinds in every normal 20-wave game), upgrades, builds during waves.
- `node tools/balance.js [games]` plays `games` (default 10) seeds for every map and skill, prints one table row per map and skill (wins, average wave reached, average lives left) and then PASS or FAIL for each target. Exit code 0 only if all targets are met.
- Targets, per map: `none` loses by wave 4. `random` wins at most 10%. `arrows` wins at most 30%. `smart` wins at least 70%. And over all maps, `smart` loses at least 2 lives per won game on average, so the game is not trivial.
- Also per map: `arrows` reaches wave 5 or later on average, so a beginner gets a game and not a wall. The targets must hold for seeds that nobody tuned with (tolerance: one game in ten), and other sensible players with their own ideas must see the same picture.
- Speed: one whole `smart` game takes less than 10 seconds on any map.

## 14. Menu, saving and replays in the page (src/ui/menu.js)
- The page opens with `#menu`: a small drawn picture of every map (`.map-btn` with `data-map` = index, the chosen one has class `selected`, at first map 0), `#play`, a seed field `#seed` (whole number from 0 to 4294967295; empty = random; anything else is refused with a message), `#continue` (only visible if there is a saved game), `#edit`, `#load-replay`. `#menu-btn` in the top bar opens the menu during a game: the game pauses, and `#resume` (only visible then) goes back to it.
- While the menu, the editor or a text field is in use, no game key does anything.
- `#edit` moves from the top bar into the menu. `#editor-close` goes back to where the editor was opened, with the running game untouched.
- With `#map=CODE` in the address the game starts at once on that map. With a bad code the menu opens and shows the reason.
- Autosave to `localStorage` every 5 seconds, when a wave ends and when the page is hidden. `#continue` goes on exactly there, also in the middle of a wave, paused. A broken save is ignored with a message. A finished game deletes the save. Broken, full or missing storage is never a problem.
- After a game `#banner` also shows kills, waves and money earned, `#watch` (replay of this game) and `#copy-replay`.
- Replay mode: `#replay-bar` is visible, the controls for building are off, speed and pause work, `#replay-exit` leaves to the menu. At the end `#replay-bar` says whether the result matches. A replay never touches the autosave.
- `#load-replay` opens a text field `#replay-input` with `#replay-go`. Damaged text shows the reason and changes nothing.
- Messages use `#toast`. Works from 360 x 640 up, also sideways at 844 x 390, without page scrolling, touch targets at least 40 px.
