# The hidden tests

Claude wrote these checks. Qwen4 never saw them during the challenge. They were copied here after the last task.

- `t01` to `t17`: one file per task. Run all with `node --test --test-concurrency=1 judge/*.check.js` (about 15 minutes, needs Chrome or Edge for the page tests).
- `judgebot.mjs`: the lead's own bots for the balance test.
- `lead-errors.md`: mistakes in the briefs, the specification and these tests. They count against the lead, not against Qwen4.
- The code is dense because it was written fast and only for this purpose.
