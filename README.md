# diff-speed-repo

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/chanjume/diff-speed-repo/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/chanjume/diff-speed-repo/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

Fast Myers line diff — byte-identical makefun-diff 1.0.0 patches, much faster. `solve.js` is a dependency-free ES module whose `run({ old, new })` returns exactly the patch makefun-diff 1.0.0 returns, as one JSON string: same line splitting (only `\n` separates lines), same common prefix/suffix trim, same greedy Myers search with the same tie-break (deletion wins ties, no edge pruning), and the same hunks with 3 lines of context. It gets its speed from interning lines to small integers and running the search over one flat `Int32Array` trace (one slot per `(d, k)`, no path objects allocated), then walking the trace backwards to recover the exact edit script. `main.ts` is the harness driver: it reads the cases, answers each one with `run()`, and writes the answers in order.

## Run it

```sh
node main.ts
```

It reads `$MAKEFUN_INPUT_DIR/cases.json` (default `/input/cases.json`) and writes `$MAKEFUN_OUTPUT_DIR/answers.json` (default `/output/answers.json`). Requires Node 22 or later.

---

<sub>Entered on [make.fun](https://make.fun/?ref=2ms6gy71&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
