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
| 10 HUD + touch | hard | 1 | FAIL | 9* | Almost everything right (panel, modes, two-tap building, speeds, pause). But holding Space flips pause on and off many times, on phones money / lives / wave are three numbers without labels, and main.js grew to 567 lines (limit about 300). | Space repeat, missing labels |
| 10 HUD + touch | hard | 2 | PASS | 6* | All three fixed. Clean split of main.js into 5 modules without breaking anything. | - |
| 11 graphics + particles | medium | 1 | FAIL | 11.5* | Very good for a coder that cannot see: nice enemies, rocks, effects, smooth, all technical checks right. But Cannon and Sniper are dark on dark and hardly visible, the ground looks like a checkerboard, ponds have hard frames. | Visibility: it cannot check what it draws |
| 11 graphics + particles | medium | 2 | FAIL | 15* | Towers, ground and ponds now look really good. But moving the next-wave text broke the sideways phone view: the longer the text, the smaller the map (48 to 29 px per cell). Ponds spill almost half a cell over land. | Layout with long text at 844 x 390 |
| 11 graphics + particles | medium | 3 | PASS | 10.5* | Fixed: narrow side bar, map size no longer depends on text, ponds stay on water cells. | - |
| 12 sound | easy | 1 | PASS | 9.5* | Nothing. Clean code, silent when muted, paused or without audio. (I cannot hear it: checked by numbers only.) | - |
| 13 map codes | hard | 1 | FAIL | 5.5* | Format, limits and hostile input all right. But the unused bits at the end are never checked, so a map has up to 4 valid codes, while a comment claims this is refused. Home-made 12-bit checksum is too weak: 1 in 9 codes with swapped blocks was accepted. | Wrong claim in its own comment, not tested |
| 13 map codes | hard | 2 | PASS | 20* | Both fixed with a real CRC-32 and proven by exhaustive search. It even found a third hole (a wrapped check character) by itself. Slow: much time spent on proofs. | - |
| 14 map editor | hard | 1 | FAIL | 10* | A second goal does not replace the first (map ends with 2 goals), although the comment says it does. After a resize the size field jumps back to the old number, so changing rows undoes the new columns. Map is not re-fitted after a resize. Fields keep old values after undo. | All of them: its goal test removes the old goal by hand before placing the new one, so it proves nothing |
| 14 map editor | hard | 2 | PASS | 4* | All four bugs fixed with real tests that fail on the old code. Small step back: to save space it removed the words Cols and Rows, so two bare numbers remain (same mistake as task 10). Goes into the final fixes. | - |
| 15 bot + balance report | hard | 1 | FAIL | 16* | Honest, fair and fast bots, clean report tool, wins everywhere, missed balance targets reported openly. But the smart bot does not mix towers: on two maps it builds 52 to 55 snipers and nothing else, elsewhere snipers plus a few arrows. So its wave reading has no real effect. (The spec said "mixes towers" without a number. The lead added "at least 3 kinds" afterwards.) | Its test "smart builds a mixed defence" never looks at the kinds of towers. The hand-in called it "sniper-heavy" |
| 15 bot + balance report | hard | 2 | PASS | 21* | Real fix, no quota: a tower is now worth what it adds to the towers already there (overkill, slow, splash, overlap). Smart uses 3 to 4 kinds in every game I tried and answers different waves differently. Says openly that venom and tesla are never picked. One function is very long (about 180 lines). | - |
| 16 balance | hard | 1 | FAIL | 61.5* | Good tuning by its own numbers: all six towers are now used, smart always wins but loses 5 to 6 lives, all its targets pass and it names the narrow one. But it only fits its own arrow player. A different arrows-only player, which spends its money better, still wins 15 of 32 games (5 of 8 on Stone Pass, 6 of 8 on Crossroads). The limit set beforehand was 13. | It tested with other seeds, but not with another player, although the brief asked for that |
