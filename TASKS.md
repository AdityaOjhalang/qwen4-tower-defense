# Tower defense - plan

All project code is written by Qwen4 (local model), one task per session. The lead writes the plan, briefs, checks and notes, never code.
Contract between modules: `SPEC.md`. Results: `SCOREBOARD.md`. One git commit per accepted task. Up to 3 tries per task.

| # | Task | Files | Level | Status |
|---|------|-------|-------|--------|
| 1 | Seeded random and fixed clock | package.json, src/rng.js, src/clock.js | easy | done (try 1) |
| 2 | Grid, pathfinding, map check | src/grid.js | medium | done (try 1) |
| 3 | Towers, enemies, waves, maps data | src/data.js, src/maps.js | easy | done (try 1) |
| 4 | Effects: armor, slow, poison, heal | src/effects.js | medium | done (try 1) |
| 5 | Game core: commands, waves, movement, win/lose | src/game.js, src/enemies.js | hard | done (try 1) |
| 6 | Combat: targeting, projectiles, splash, chain | src/combat.js, src/game.js | hard | done (try 1) |
| 7 | Healer, splitter, flyer, boss in the game | src/enemies.js, src/game.js | medium | done (try 1) |
| 8 | Save, load, replay | src/save.js | hard | done (try 1) |
| 9 | First playable: page, server, canvas, mouse | index.html, serve.js, src/ui/ | medium | done (try 1) |
| 10 | HUD: build bar, tower panel, pause, speed, touch | src/ui/ | hard | done (try 2) |
| 11 | Graphics: particles, effects, polish | src/ui/ | medium | done (try 3) |
| 12 | Sound made in code | src/ui/sound.js | easy | done (try 1) |
| 13 | Map share codes | src/mapcode.js | hard | done (try 2) |
| 14 | Map editor | src/ui/editor.js | hard | done (try 2) |
| 15 | Bot and balance report | src/bot.js, tools/balance.js | hard | done (try 2) |
| 16 | Balance tuning with the bot | src/data.js | hard | done (try 2) |
| 17 | Menu, save/load/replay buttons, final fixes | src/ui/ | hard | done (try 2) |
