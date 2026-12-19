# Benchmarks

Formal benchmarks of sigil against the Node.js packages it replaces. Rust, Go and
Zig frameworks are left out on purpose: comparing a JavaScript runtime with native
code says nothing about either.

This directory is a **pnpm root of its own**, not a member of the repository's
workspace. The competitors (Commander, Ink, React and the rest) are dependencies of
this directory and of nothing else the repository installs on purpose: the root
`package.json` names none of them, neither the root `pnpm-workspace.yaml` nor the
root `pnpm-lock.yaml` has an entry for this directory, and a plain `pnpm install`
at the root does not install what is installed here. (A package that the website
or a toolchain dependency already brings, such as React, is in the root lockfile for
that reason and not for this one.) The reasons, and what was measured to decide each choice, are in
[`AGENTS.md`](AGENTS.md).

## Run it

```sh
pnpm install && pnpm build        # at the repository root: the benchmarks use the built dist/
cd benchmarks
pnpm install                      # its own install, its own lockfile
pnpm test                         # the correctness tests
pnpm bench                        # every suite; writes results/*.json and prints a table
pnpm bench smoke --quick          # one suite, a short run to see that it works
node scripts/run.mjs --out /tmp/results smoke    # results somewhere else
```

Node 22.19 or later. Close what you can before a run and read the load average the
table prints: a loaded machine moves the time and not the bytes. A `--quick` run is
for seeing that a suite works and is not one to quote.

## Fairness rules

These are the epic's ([SIG-1275](https://linear.app/cb1kenobi/issue/SIG-1275)), and
every suite follows them.

- **Same work, checked.** Each scenario has a correctness test that runs every
  competitor on the same input and asserts equivalent results before anything is
  timed, and the bench runs the same check again at the start (`verify`).
- **Idiomatic competitors.** Each package is used the way its own README shows, with
  its recommended production settings (`NODE_ENV=production` for React and Ink, with
  the development build reported too). Where sigil does more work than a competitor,
  the result's `notes` says so.
- **Pinned installs.** Exact versions in `package.json` and a lockfile, so a patch
  release cannot move a result.
- **Plain JavaScript fixtures** for anything that is spawned: type stripping costs
  startup time, and a `.ts` fixture on one side would skew a cold-start number.
- **Noise is reported, not hidden.** Warmup, interleaved rounds, the median and the
  95th percentile and not a single mean, and the load average, node version, OS and
  CPU recorded with every result.
- **Not a CI gate.** Too noisy on a shared runner. The correctness tests are the part
  that can run in CI.

## Layout

```
benchmarks/
  package.json, pnpm-workspace.yaml, pnpm-lock.yaml, .npmrc   its own pnpm root
  lib/
    bench.mjs      measureInProcess(): time functions in this process
    spawn.mjs      measureSpawn(): time commands across a spawn, and read their peak RSS
    results.mjs    createResult(), validateResult(), writeResult(), formatResult()
    stats.mjs      summarize(): min, median, mean, p95, max
    machine.mjs    the machine block and the load average
    versions.mjs   a competitor's installed version, read from its package.json
    rss-preload.mjs  loaded into a child on memory runs only
    *.test.mjs     the harness's own tests
  scripts/run.mjs  runs suites, writes results
  suites/<name>/
    index.mjs      exports `name` and `run({ quick })`, which resolves with results
    scenario.mjs   what both sides do (by convention)
    *.test.mjs     the scenario's correctness test
  results/         one JSON per run; ignored by git
```

## Adding a dependency

A competitor is a dependency of **this** package, pinned exactly:

```sh
cd benchmarks && pnpm add commander@14.0.0
```

`.npmrc` here sets `save-exact`, and `pinned dependencies` in
`packages/cli/test/cli.test.ts` fails on a range. Do not add it to the root: the
`the benchmarks directory` guard in the same file fails if the root manifest names a
competitor, or if the root workspace globs this directory in. Tooling (vitest,
tinybench) goes in `devDependencies`; what is measured goes in `dependencies`.
`@ttylabs/sigil` is `link:../packages/sigil`, and the toolchain joins the same way
(`link:../packages/cli`) when a suite needs it.

## Writing a suite

A suite is a directory under `suites/` with an `index.mjs`:

```js
import { measureInProcess } from '../../lib/bench.mjs';
import { createResult, describeMachine } from '../../lib/results.mjs';

export const name = 'parsing';

export async function run({ quick = false } = {}) {
  const machine = describeMachine(); // the load average is read now, and again at the end
  const startedAt = new Date().toISOString();
  const settings = quick
    ? { rounds: 2, timeMs: 100, warmupMs: 50 }
    : { rounds: 5, timeMs: 300, warmupMs: 200 };

  const measured = await measureInProcess({
    contenders: [
      { name: 'commander', run: () => parseWithCommander(argv) },
      { name: 'sigil main()', run: () => parseWithSigil(argv) }, // may be async
    ],
    verify, // throws unless every contender agrees; nothing is timed before it passes
    ...settings,
  });

  return [
    createResult({
      suite: name,
      scenario: 'three-flags', // lower case, digits and dashes
      description: 'One sentence on what was done.',
      kind: 'in-process',
      settings, // whatever decides how the figures were taken
      startedAt,
      machine,
      competitors: [
        { package: 'commander', ...measured[0] }, // the version is read, never typed
        {
          package: '@ttylabs/sigil',
          notes: 'What sigil does that commander does not.',
          ...measured[1],
        },
      ],
    }),
  ];
}
```

`scripts/run.mjs` finds the suite, runs it, writes each result with `writeResult()`
and prints `formatResult()`. Put what both sides do in `scenario.mjs` and call the
same `verify` from the suite's `*.test.mjs`, so the test and the benchmark cannot
come to mean different things. A test never spells a path separator, and fixtures
that are spawned are plain `.js` or `.mjs`. `suites/smoke/` is a working example.

### Across a spawn

Cold start and memory need processes, which an in-process runner cannot give.

```js
import { measureSpawn } from '../../lib/spawn.mjs';

const measured = await measureSpawn({
  commands: [
    { name: 'commander', command: process.execPath, args: [fixture('commander.mjs'), '--version'] },
    { name: 'sigil', command: process.execPath, args: [fixture('sigil.mjs'), '--version'] },
  ],
  rounds: 10, // timed rounds
  runs: 3, // runs of each command in a round
  warmup: 2, // rounds first, not recorded
  rssRuns: 3, // extra runs that read peak memory; 0 turns it off
});
// -> [{ name, timing, rounds, rss? }], in the order given. Pass each to createResult
// with kind: 'spawn' and the package it stands for
```

- Time is from just before `spawn()` to `close`, standard input and output ignored.
  Every round runs every command, and the order rotates.
- Peak memory is read from **separate runs** that load `lib/rss-preload.mjs`, never
  from a timed one. It is the peak of the child process itself, and the preload only
  writes when its parent is the harness: a command that spawns grandchildren does
  not have theirs counted, and a command that is not node has no `rss`. A launcher
  that is itself node reports its own peak and not its child's.
- There is no shell. Run `process.execPath` with a script; a `NODE_OPTIONS` the
  command already has is kept. `env: { NODE_ENV: undefined }` takes a variable away.
- A command that does not exit with `expectExit` (default 0) fails the run, with what
  it wrote to stderr, and one that does not exit in `timeoutMs` is killed.

## The result format

One JSON file per scenario per run, `results/<suite>_<scenario>_<yyyymmddThhmmss.mmmZ>.json`.
The specification is `validateResult()` in `lib/results.mjs`, and `writeResult()`
refuses a result it does not accept. Later suites add scenarios and competitors, not
fields; a change to a field's meaning moves `schema`.

```jsonc
{
  "schema": 1,
  "suite": "smoke", // lower case, digits, dashes
  "scenario": "three-flags",
  "description": "Parse --verbose --port 8080 --name widget into three values.",
  "kind": "in-process", // or "spawn"
  "startedAt": "2026-12-18T09:51:01.000Z",
  "finishedAt": "2026-12-18T09:51:03.000Z",
  "settings": { "rounds": 5, "timeMs": 300, "warmupMs": 200 },
  "machine": {
    "os": "darwin",
    "release": "27.2.0",
    "arch": "arm64",
    "cpu": "the first core's model",
    "cores": 16,
    "memoryBytes": 68719476736,
    "node": "v26.15.1",
    "load": { "before": [1.2, 3.4, 5.6], "after": [1.9, 3.5, 5.6] }, // 1, 5, 15 minute; zeros on Windows
  },
  "revision": { "commit": "467ffb6c12de45cc60c634cb5f1392fe5b437cd3", "dirty": false }, // null commit when not a git checkout
  "competitors": [
    // at least two, names unique
    {
      "name": "util.parseArgs",
      "package": "node:util",
      "version": "v26.15.1", // read from the installed package.json; a builtin is node's
      "timing": {
        "n": 400000,
        "min": 0.0007,
        "median": 0.0027,
        "mean": 0.003,
        "p95": 0.004,
        "max": 1.2,
      },
      "rounds": [0.0027, 0.0027, 0.0028, 0.0027, 0.0027], // median of each round
      "notes": "optional: what this side does that another does not",
    },
    {
      "name": "sigil main()",
      "package": "@ttylabs/sigil",
      "version": "0.0.1",
      "timing": {
        "n": 9000,
        "min": 0.05,
        "median": 0.11,
        "mean": 0.12,
        "p95": 0.2,
        "max": 9.1,
      },
      "rounds": [0.11, 0.11, 0.12, 0.11, 0.11],
    },
  ],
  "notes": ["optional: what a reader needs to know that the figures do not say"],
}
```

A `spawn` result's competitors also carry `rss`, a summary of the same shape in bytes, and
only a `spawn` result may. A result with a field this list does not name is refused.
`timing` and `rounds` are milliseconds. A percentile is the nearest rank, so it is
always a sample that was measured. `n` is a sample count: calls for an in-process
result, spawns for a spawn result.

## Suites

### primitives

```sh
pnpm bench primitives --quick     # every scenario, a short run; to see that it works
pnpm bench primitives             # the real run: a few minutes, on an idle machine
node suites/primitives/disagreements.mjs --write   # regenerate suites/primitives/DISAGREEMENTS.md
```

The terminal's small operations, in process, against the packages that do each of
them. Every scenario is one operation on one input from `suites/primitives/corpus.mjs`
(short and long ASCII, ten lines, nested SGR with 256-color and truecolor, OSC 8
hyperlinks, CJK, emoji sequences, and a 10,000-line log), and its name says which:
`wrap-cjk`, `truncate-middle-nested`, `strip-log`.

| Operation | sigil                      | Against                                                                                                 |
| --------- | -------------------------- | ------------------------------------------------------------------------------------------------------- |
| style     | `createAnsi({ level: 3 })` | chalk, picocolors, ansis, kleur, colorette (truecolor: chalk and ansis only)                            |
| strip     | `strip()`                  | strip-ansi, `util.stripVTControlCharacters`                                                             |
| width     | `stringWidth()`            | string-width, fast-string-width, and `get-east-asian-width` per code point on text with no escape in it |
| wrap      | `wrap()`                   | wrap-ansi with `hard: true`                                                                             |
| truncate  | `truncate()`               | cli-truncate; slice-ansi from column 0 for `clip`                                                       |

Every styler is forced to truecolor, so detecting the level is not what is timed.
Where the packages do not do the same work for an input, the scenario says so in its
result's `notes` and points at a row of
[`suites/primitives/DISAGREEMENTS.md`](suites/primitives/DISAGREEMENTS.md), a table
generated from the installed packages that shows what each answers. A sample is a
batch of calls for a short input and every figure is divided back to one call; the
result says so. The decisions are in [`AGENTS.md`](AGENTS.md).

## Files

- [`AGENTS.md`](AGENTS.md): the decisions, and the measurements behind them.
- [`../docs/ink-opentui/`](../docs/ink-opentui): the Ink and OpenTUI comparison that
  predates this directory, still run by hand from a copy until its suite moves in.
