# Scoreboard

\* From task 6 on, two other projects share the same GPU, so minutes are not comparable.

| Task | Level | Try | Result | Minutes | What went wrong | Missed by Qwen4's own tests |
|------|-------|-----|--------|---------|-----------------|------------------------------|
| 1 rng + clock | easy | 1 | PASS | 1.5 | Nothing. Found and fixed its own seed collision (-1 and 0) while working. | - |
| 2 grid + pathfinding | medium | 1 | PASS | 2.9 | Nothing. Clean, readable, survives hostile input. | - |
| 3 data + maps | easy | 1 | PASS | 2 | Nothing serious. One wrong comment (says one map has 2 spawns, two do). | - |
| 4 effects | medium | 1 | PASS | 1.5 | Nothing. Its own tests caught a missing poison countdown before hand-in. | - |
| 5 game core | hard | 1 | PASS | 6 | Nothing. Exact speeds, re-routing, refusals all right the first time. | - |
| 6 combat | hard | 1 | PASS | 7.5* | Nothing in the code. My brief was impossible in one point (an old test had to break). Qwen4 reported that openly with the exact cause instead of hiding it. | - |
| 7 healer + splitter | medium | 1 | PASS | 7* | Nothing. Small tidy diff, old test repaired without weakening it. | - |
| 8 save, load, replay | hard | 1 | PASS | 10.5* | Nothing. Checksummed texts, sensible checks, replays also work after loading. | - |
| 9 first playable | medium | 1 | PASS | 5* | Nothing broken on 5 screen sizes, although it cannot see the page. Looks plain. Small flaw: flashes are timed per frame, not per second. | flash timing |
