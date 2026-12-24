# Can a free local model code? Qwen4 builds a tower defense game

**Status:** finished, all 17 tasks (Dec 24, 2026).

## 1. Question and answer

How well does Qwen4, a free model on a home PC, write real code when a stronger model plans and checks its work?

It wrote a complete, working game: all 17 tasks passed, 10 of them on the first try, and nobody else touched the code. But in the second half only 1 of 8 tasks passed first time, and most of those failures came with passing tests of its own, so without a strict check the game would have shipped with serious bugs.

**Grade: 7.5 out of 10** as a coder that works under a lead (the lead's opinion).

![The game on a PC](docs/game-pc.png)

*A staged test scene with extra money and lives, to show all towers at once.*

## 2. Setup

| Part | Details |
|---|---|
| Coder | Qwen4-35B-A3B (NVFP4) on Basalt 0.11.0 |
| PC | RTX 5080 with 16 GB, 62 GB RAM |
| Lead and judge | Claude Opus 5.6 |
| Project | Browser tower defense, plain JavaScript, no libraries, no build step, PC and phone |
| Size | about 8,300 lines of code and 6,500 lines of tests, all by Qwen4 |

The game has 6 towers, 8 enemies, 20 waves, 4 maps, mazes, saving in the middle of a wave, exact replays, a map editor with share codes, sound made in code, and bots that test the balance.

## 3. Method

- **Qwen4 wrote all project code and its own tests.** Claude wrote the plan ([TASKS.md](TASKS.md)), the interfaces ([SPEC.md](SPEC.md)), the briefs, the hidden tests, the scores and this report. Claude did not write or fix any project code.
- Each try was a new session with a written brief. Qwen4 could not see earlier chats.
- Claude judged each try with hidden tests, read the changes, and looked at screenshots. The 152 hidden tests are now in [judge/](judge/). A search of all 25 Qwen4 sessions found no mention of the folder they were in.
- Up to 3 tries per task. After a failure, Qwen4 was told what behaved wrongly, but not how it was tested.
- If the brief or the hidden test was wrong, that counted against Claude and cost Qwen4 no try.

**Rules that changed on the way**

- From task 6 on, other projects used the same GPU. Minutes before and after that are not comparable.
- There was no fixed time limit at first. A limit of 60 minutes per try came later. Only the first try of task 16 passed that mark (61.5 minutes). It was allowed to finish.
- The project was local only until task 15. Until then only accepted work was committed, so the failed first versions of tasks 10, 11, 13 and 14 are described in the scoreboard but are not in the history. From task 15 on, every try is committed.
- After the first tries of tasks 14 and 17 failed, Claude added stricter checks for the reported bugs. No check was made easier. Checks that were simply wrong were corrected, see [judge/lead-errors.md](judge/lead-errors.md).
- The specification said that the smart bot "mixes towers", without a number. After the first try of task 15 the lead added "at least 3 kinds". The try still counts as failed, because the bot built only one kind on two maps.
- Before the first try of task 16, the lead added a target (beginners must reach wave 5) and raised its level from medium to hard. Task 17 went from medium to hard too, because its description grew.
- One Qwen4 session (task 15, first try) read the scoreboard. It held only results of earlier tasks.

## 4. Results

| Level | Tasks | First try | After fixes | Failed |
|---|---|---|---|---|
| Easy | 3 | 3 | 0 | 0 |
| Medium | 5 | 4 | 1 | 0 |
| Hard | 9 | 3 | 6 | 0 |
| **All** | **17** | **10** | **7** | **0** |

| # | Task | Level | Passed on try | Minutes, all tries |
|---|---|---|---|---|
| 1 | Random numbers and clock | easy | 1 | 1.5 |
| 2 | Grid and pathfinding | medium | 1 | 2.9 |
| 3 | Game data and maps | easy | 1 | 2 |
| 4 | Slow, poison and other effects | medium | 1 | 1.5 |
| 5 | Game core | hard | 1 | 6 |
| 6 | Combat | hard | 1 | 7.5* |
| 7 | Healer and splitter enemies | medium | 1 | 7* |
| 8 | Save, load, exact replay | hard | 1 | 10.5* |
| 9 | First playable version | medium | 1 | 5* |
| 10 | Controls for mouse, keys and touch | hard | 2 | 15* |
| 11 | Graphics and particles | medium | 3 | 37* |
| 12 | Sound made in code | easy | 1 | 9.5* |
| 13 | Map share codes | hard | 2 | 25.5* |
| 14 | Map editor | hard | 2 | 14* |
| 15 | Bot that plays the game | hard | 2 | 40.5* |
| 16 | Balance | hard | 2 | 98.5* |
| 17 | Menu, saving, replays in the page | hard | 2 | 25.5* |

\* GPU shared with other projects. Every try with its problems is in [SCOREBOARD.md](SCOREBOARD.md).

**Cost, measured:** Qwen4 worked about 5.2 hours in 25 tries and wrote 1.69 million output tokens. Claude used about 226,000 output tokens to lead and judge.

## 5. What it did well, and where it failed

**Good**

- **Exact logic from a clear description.** The whole engine (tasks 1 to 8) passed on the first try, including saving in the middle of a wave and replays that end in exactly the same state.
- **Good repairs.** Six of the seven failed tasks were right on the second try. In task 17 it did not patch five symptoms, but moved the rules into one small module:

  ```js
  canSave() {
    return this.replay === null && this.game !== null && this.started.has(this.game);
  }
  ```

- **Honest reports.** It named an impossible point in a brief, missed balance targets, and the fact that it had not used a browser.

**Repeated mistakes**

- **Tests and comments that claim too much.** In the map editor, a comment said a new goal replaces the old one. It did not. Its test was named "a new goal replaces the old one", but first removed the old goal by hand:

  ```js
  const moved = setTile(setTile(m, 7, 5, '.').map, 2, 3, 'G').map;
  assert.equal(countTile(moved, 'G'), 1);
  ```

  The bot had the same problem. Its test was named "smart builds a mixed defence", but never looked at which towers were built. On two maps the bot built only snipers.
- **Good parts that do not work together.** The first version of the menu passed all of its 297 tests. In a real browser, opening the page saved an empty game over the player's save, and a pasted replay was always refused.
- **It checks what it thought of, not what else could happen.** The first balance looked fine with its own arrows-only bot (4 wins in 40 games). Another arrows-only player, which spent its money better, won 15 of 32. The brief had warned that other players would test it.
- **It cannot see the page.** The first graphics had dark towers on a dark background. The fix for that made the map shrink on a phone held sideways.
- **Numbers without labels.** On phones, money, lives and wave were three bare numbers at first. In the map editor it later removed the labels of the two size fields to save space.

## 6. Limits

- One run, one project, one judge. Another run could give another score.
- **Measured:** passes and failures, tries, test results, tokens. Minutes are measured too, but the shared GPU affects them.
- **Opinion:** the grade, the level of each task, and whether something looks good.
- Claude also planned the tasks and designed the interfaces, and found nearly all the bugs behind the failed tries. This shows Qwen4 working under a lead, not alone.
- Claude made mistakes as well: one impossible brief, two unclear sentences in the specification, and several faulty hidden tests. All were corrected without using up a try.
- Nobody has listened to the sound yet. It was only checked by numbers.
- The balance was tested only with bots, not with people. A mixed defence wins with the Qwen4 bot (32 of 32 games) and with the lead's own bot (26 of 32, but only 2 of 8 on Meadow). A simple script that played by clicking won Meadow on PC and phone and lost Twin Rivers at wave 10.
- Small things left: the "Wave cleared" message has the red look of an error, and `style.css` (773 lines) and one bot function (about 180 lines) are too long.

## 7. Run it

You need Node.js (tested with version 24). Nothing has to be installed.

```
node serve.js
```

Then open `http://localhost:8080`. A phone in the same Wi-Fi can use the address that is printed. Run Qwen4's own tests with `node --test`.

<img src="docs/game-phone.png" alt="The game on a phone" width="300">
