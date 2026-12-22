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
pnpm bench                        # every suite, in a fixed order; writes results/<date>-<host-hash>.json
pnpm bench smoke --quick          # one suite, a short run to see that it works
pnpm bench tui                    # sigil against Ink: five scenarios, a few minutes
pnpm bench:report                 # the newest run in results/ as Markdown, on standard output
pnpm bench:report --out report.md results/2026-12-20-1a2b3c4d.json    # a file in, a file out
node scripts/run.mjs --out /tmp/results smoke    # results somewhere else
```

`pnpm bench` checks that `dist/` is current before it starts, for the three packages this
directory links (`@ttylabs/sigil`, `@ttylabs/cli` and `@ttylabs/pty`): a `dist/` that is missing, or
older than the `src/` beside it, is refused with a message that says to run `pnpm build` at the
repository root. It saves the suites finished so far to `<name>.partial.json` after each one, so a run that fails or is
stopped keeps them, and replaces that file with the whole run at the end. It also refuses to overwrite a run that is already there (`--force` replaces
it), and a run of some suites, or a `--quick` one, gets a name of its own so that it never takes
the whole run's. The file name carries a hash of the hardware (CPU, cores, memory, OS), which the file states in full, and no host
name or user name is written to the file or to a report. When it refuses a stale build and `pnpm build` changes
nothing, delete the `dist/` it names and build again: turbo restores a build from its cache but does not rewrite
a file whose content it finds unchanged, so a `src/` file that was only touched keeps the refusal.

Node 22.19 or later. Close what you can before a run and read the load average the
table prints: a loaded machine moves the time and not the bytes. A `--quick` run is
for seeing that a suite works and is not one to quote.

## The baseline

The numbers below are one run on one machine, recorded with the two commands that follow, on a
checkout of `main` with a clean tree and a built `dist/`, with nothing else running. They are what the
code did on that machine on that day, and a number from another machine says nothing about them.

```sh
pnpm install && pnpm build        # at the repository root, then:
cd benchmarks
pnpm bench:baseline               # every suite, written to baseline/<date>-<host-hash>.json
pnpm bench:summary                # rewrites the table below from the one run in baseline/
```

The run can also be made on the project's self-hosted x64 Linux machine, by hand: the **Benchmarks**
workflow in the Actions tab (`.github/workflows/benchmarks.yml`) runs every suite, or the ones it is
given, and uploads the run file and its report as an artifact named `benchmarks`. It refuses to start
while another job is running on that machine. To make that run the baseline, put its file in
`baseline/` in place of the old one, run `pnpm bench:summary`, and commit both.

```sh
gh workflow run benchmarks.yml                                  # every suite
gh workflow run benchmarks.yml -f suites=smoke -f quick=true    # a short check that the machine can run them
gh run download <run-id> --name benchmarks --dir /tmp/bench    # the run file and report.md, once it has finished
```

`pnpm bench:report baseline/<file>.json` writes every table of that run, with the p95 and what each
side does that another does not. `pnpm bench:summary --check` fails when the table below is not what
the run says. `baseline/` holds the one run the table is written from; replacing the baseline means
deleting the old file and running both commands again. The run is written as the repository's formatter
leaves it, so the file is committed as it was written and `pnpm check` passes without a formatting step.

<!-- bench:summary:start -->

Recorded 2026-12-22 on Intel(R) Core(TM) Ultra 7 270K Plus, 24 cores, 30 GiB, linux 7.0.0-48-generic x64, node v26.15.0, at commit 363e5d8fe9ef. Suites: smoke, primitives, parse, startup, footprint, components, tui.

| Scenario                                    | sigil, median                     | Fastest competitor                            | Slowest competitor                                                                        |
| ------------------------------------------- | --------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------- |
| smoke / three-flags                         | sigil main() 18.0 µs              | util.parseArgs 791 ns (0.04x)                 | util.parseArgs 791 ns (0.04x)                                                             |
| primitives / style-basic-short              | sigil 23.1 ns                     | picocolors 12.1 ns (0.52x)                    | ansis 14.4 ns (0.62x)                                                                     |
| primitives / style-basic-paragraph          | sigil 48.8 ns                     | picocolors 17.0 ns (0.35x)                    | ansis 24.0 ns (0.49x)                                                                     |
| primitives / style-chain-short              | sigil 20.6 ns                     | chalk 12.9 ns (0.63x)                         | kleur 252 ns (12.26x)                                                                     |
| primitives / style-nested-short             | sigil 113 ns                      | picocolors 48.1 ns (0.43x)                    | ansis 64.2 ns (0.57x)                                                                     |
| primitives / style-truecolor-short          | sigil 113 ns                      | ansis 77.7 ns (0.69x)                         | chalk 79.7 ns (0.71x)                                                                     |
| primitives / style-basic-nested             | sigil 315 ns                      | picocolors 73.5 ns (0.23x)                    | chalk 89.7 ns (0.29x)                                                                     |
| primitives / style-basic-multiline          | sigil 188 ns                      | picocolors 16.6 ns (0.09x)                    | ansis 433 ns (2.31x)                                                                      |
| primitives / strip-short                    | sigil 10.9 ns                     | util.stripVTControlCharacters 10.1 ns (0.93x) | strip-ansi 10.2 ns (0.94x)                                                                |
| primitives / strip-paragraph                | sigil 37.6 ns                     | util.stripVTControlCharacters 16.8 ns (0.45x) | strip-ansi 17.0 ns (0.45x)                                                                |
| primitives / strip-nested                   | sigil 190 ns                      | strip-ansi 222 ns (1.17x)                     | util.stripVTControlCharacters 256 ns (1.35x)                                              |
| primitives / strip-hyperlinks               | sigil 131 ns                      | util.stripVTControlCharacters 96.3 ns (0.74x) | strip-ansi 132 ns (1.01x)                                                                 |
| primitives / strip-log                      | sigil 484 µs                      | util.stripVTControlCharacters 468 µs (0.97x)  | strip-ansi 527 µs (1.09x)                                                                 |
| primitives / width-short                    | sigil 24.9 ns                     | string-width 33.5 ns (1.35x)                  | get-east-asian-width 175 ns (7.03x)                                                       |
| primitives / width-paragraph                | sigil 175 ns                      | string-width 200 ns (1.14x)                   | get-east-asian-width 2.55 µs (14.58x)                                                     |
| primitives / width-nested                   | sigil 331 ns                      | string-width 301 ns (0.91x)                   | fast-string-width 606 ns (1.83x)                                                          |
| primitives / width-hyperlinks               | sigil 230 ns                      | string-width 217 ns (0.94x)                   | fast-string-width 374 ns (1.62x)                                                          |
| primitives / width-cjk                      | sigil 585 ns                      | fast-string-width 1.79 µs (3.07x)             | string-width 10.1 µs (17.34x)                                                             |
| primitives / width-emoji                    | sigil 679 ns                      | fast-string-width 826 ns (1.22x)              | string-width 5.18 µs (7.63x)                                                              |
| primitives / width-log                      | sigil 2.51 ms                     | fast-string-width 2.27 ms (0.90x)             | string-width 4.18 ms (1.66x)                                                              |
| primitives / wrap-paragraph                 | sigil 5.47 µs                     | wrap-ansi 9.93 µs (1.82x)                     | wrap-ansi 9.93 µs (1.82x)                                                                 |
| primitives / wrap-nested                    | sigil 5.26 µs                     | wrap-ansi 11.5 µs (2.19x)                     | wrap-ansi 11.5 µs (2.19x)                                                                 |
| primitives / wrap-hyperlinks                | sigil 2.38 µs                     | wrap-ansi 6.40 µs (2.69x)                     | wrap-ansi 6.40 µs (2.69x)                                                                 |
| primitives / wrap-cjk                       | sigil 4.68 µs                     | wrap-ansi 53.9 µs (11.52x)                    | wrap-ansi 53.9 µs (11.52x)                                                                |
| primitives / wrap-emoji                     | sigil 3.03 µs                     | wrap-ansi 19.3 µs (6.36x)                     | wrap-ansi 19.3 µs (6.36x)                                                                 |
| primitives / wrap-log                       | sigil 15.1 ms                     | wrap-ansi 40.6 ms (2.69x)                     | wrap-ansi 40.6 ms (2.69x)                                                                 |
| primitives / truncate-end-short             | sigil 32.3 ns                     | cli-truncate 4.86 µs (150.30x)                | cli-truncate 4.86 µs (150.30x)                                                            |
| primitives / truncate-end-paragraph         | sigil 190 ns                      | cli-truncate 8.67 µs (45.65x)                 | cli-truncate 8.67 µs (45.65x)                                                             |
| primitives / truncate-end-nested            | sigil 1.12 µs                     | cli-truncate 11.2 µs (9.99x)                  | cli-truncate 11.2 µs (9.99x)                                                              |
| primitives / truncate-end-hyperlinks        | sigil 718 ns                      | cli-truncate 6.73 µs (9.37x)                  | cli-truncate 6.73 µs (9.37x)                                                              |
| primitives / truncate-end-cjk               | sigil 2.29 µs                     | cli-truncate 36.0 µs (15.73x)                 | cli-truncate 36.0 µs (15.73x)                                                             |
| primitives / truncate-end-emoji             | sigil 1.85 µs                     | cli-truncate 17.1 µs (9.23x)                  | cli-truncate 17.1 µs (9.23x)                                                              |
| primitives / truncate-end-log               | sigil 8.30 ms                     | cli-truncate 160 ms (19.25x)                  | cli-truncate 160 ms (19.25x)                                                              |
| primitives / truncate-start-paragraph       | sigil 183 ns                      | cli-truncate 80.0 µs (436.78x)                | cli-truncate 80.0 µs (436.78x)                                                            |
| primitives / truncate-start-nested          | sigil 2.65 µs                     | cli-truncate 25.5 µs (9.64x)                  | cli-truncate 25.5 µs (9.64x)                                                              |
| primitives / truncate-middle-paragraph      | sigil 190 ns                      | cli-truncate 84.6 µs (445.23x)                | cli-truncate 84.6 µs (445.23x)                                                            |
| primitives / truncate-middle-nested         | sigil 2.63 µs                     | cli-truncate 31.9 µs (12.14x)                 | cli-truncate 31.9 µs (12.14x)                                                             |
| primitives / truncate-clip-paragraph        | sigil 184 ns                      | slice-ansi 7.91 µs (42.91x)                   | cli-truncate 8.12 µs (44.01x)                                                             |
| primitives / truncate-clip-nested           | sigil 1.14 µs                     | slice-ansi 10.0 µs (8.77x)                    | cli-truncate 10.5 µs (9.16x)                                                              |
| parse / flags                               | sigil main() 25.4 µs              | util.parseArgs 1.33 µs (0.05x)                | yargs 172 µs (6.79x)                                                                      |
| parse / flags-prebuilt                      | -                                 | util.parseArgs 1.32 µs                        | yargs 30.4 µs                                                                             |
| parse / floor-flags                         | -                                 | mri 316 ns                                    | yargs-parser 13.0 µs                                                                      |
| parse / typed                               | sigil main() 21.6 µs              | commander 4.01 µs (0.19x)                     | yargs 179 µs (8.30x)                                                                      |
| parse / typed-prebuilt                      | -                                 | commander 1.59 µs                             | yargs 28.6 µs                                                                             |
| parse / floor-typed                         | -                                 | mri 336 ns                                    | yargs-parser 11.4 µs                                                                      |
| parse / subcommands                         | sigil main() 31.3 µs              | commander 5.33 µs (0.17x)                     | yargs 644 µs (20.54x)                                                                     |
| parse / subcommands-prebuilt                | -                                 | commander 2.10 µs                             | yargs 391 µs                                                                              |
| parse / inherited                           | sigil main() 33.4 µs              | commander 5.83 µs (0.17x)                     | yargs 646 µs (19.33x)                                                                     |
| parse / inherited-prebuilt                  | -                                 | commander 2.21 µs                             | yargs 441 µs                                                                              |
| parse / wide-tree                           | sigil main() 501 µs               | citty 10.5 µs (0.02x)                         | clipanion 2.28 ms (4.54x)                                                                 |
| parse / wide-tree-prebuilt                  | -                                 | commander 3.37 µs                             | clipanion 1.68 ms                                                                         |
| parse / variadic                            | sigil main() 28.4 µs              | util.parseArgs 2.64 µs (0.09x)                | clipanion 536 µs (18.87x)                                                                 |
| parse / variadic-prebuilt                   | -                                 | commander 2.10 µs                             | clipanion 528 µs                                                                          |
| parse / floor-variadic                      | -                                 | mri 365 ns                                    | yargs-parser 52.9 µs                                                                      |
| parse / errors                              | sigil main() 34.5 µs              | citty 3.17 µs (0.09x)                         | yargs 163 µs (4.73x)                                                                      |
| parse / errors-prebuilt                     | -                                 | citty 2.59 µs                                 | yargs 27.7 µs                                                                             |
| parse / construction                        | -                                 | citty 2.84 µs                                 | clipanion 262 µs                                                                          |
| startup / version                           | sigil (source, routed) 43.3 ms    | node -e '' 22.9 ms (0.53x)                    | oclif (no manifest) 157 ms (3.62x)                                                        |
| startup / help-root                         | sigil (source, routed) 60.4 ms    | node -e '' 21.8 ms (0.36x)                    | oclif (no manifest) 159 ms (2.63x)                                                        |
| startup / help-leaf                         | sigil (source, routed) 64.9 ms    | node -e '' 22.1 ms (0.34x)                    | oclif (no manifest) 160 ms (2.47x)                                                        |
| startup / run-leaf                          | sigil (source, routed) 47.2 ms    | node -e '' 22.2 ms (0.47x)                    | oclif (no manifest) 157 ms (3.33x)                                                        |
| startup / unknown-command                   | sigil (source, routed) 43.2 ms    | node -e '' 22.6 ms (0.52x)                    | oclif (no manifest) 157 ms (3.64x)                                                        |
| footprint / parser-only                     | @ttylabs/sigil 33.4 ms            | node (no imports) 21.5 ms (0.64x)             | @oclif/core 59.4 ms (1.78x)                                                               |
| footprint / typical-cli                     | @ttylabs/sigil 80.8 ms            | node (no imports) 21.5 ms (0.27x)             | commander + chalk + ora + cli-table3 + @inquirer/prompts + dotenv + debug 74.0 ms (0.92x) |
| footprint / full-screen                     | @ttylabs/sigil 80.0 ms            | node (no imports) 21.0 ms (0.26x)             | ink + react + ink-text-input + ink-select-input 140 ms (1.75x)                            |
| footprint / toolchain                       | @ttylabs/cli --version 42.2 ms    | node (no imports) 19.8 ms (0.47x)             | rolldown + oxc-parser + node-pty 42.0 ms (0.99x)                                          |
| footprint / sigil-subpaths                  | @ttylabs/sigil 30.4 ms            | node (no imports) 19.1 ms (0.63x)             | node -e '' 19.2 ms (0.63x)                                                                |
| components / table-ascii                    | sigil table() 28.6 ms             | console.table 1.28 ms (0.04x)                 | cli-table3 (default borders) 71.3 ms (2.49x)                                              |
| components / table-cjk                      | sigil table() 29.6 ms             | console.table 1.98 ms (0.07x)                 | cli-table3 (default borders) 78.0 ms (2.63x)                                              |
| components / spinner-tty                    | sigil createSpinner() 2.30 ms     | ora 2.74 ms (1.19x)                           | ora 2.74 ms (1.19x)                                                                       |
| components / spinner-pipe                   | sigil createSpinner() 1.97 ms     | ora 8.95 µs (0.00x)                           | ora 8.95 µs (0.00x)                                                                       |
| components / progress-tty                   | sigil createProgress() 782 µs     | cli-progress 96.8 µs (0.12x)                  | cli-progress 96.8 µs (0.12x)                                                              |
| components / progress-pipe                  | sigil createProgress() 148 µs     | cli-progress 554 ns (0.00x)                   | cli-progress 554 ns (0.00x)                                                               |
| components / prompt-text-first-frame        | sigil prompts 98.4 µs             | prompts 3.72 µs (0.04x)                       | @inquirer/prompts 33.9 µs (0.34x)                                                         |
| components / prompt-text-answer             | sigil prompts 187 µs              | prompts 16.0 µs (0.09x)                       | enquirer 6.12 ms (32.68x)                                                                 |
| components / prompt-confirm-first-frame     | sigil prompts 76.9 µs             | prompts 3.37 µs (0.04x)                       | @inquirer/prompts 38.5 µs (0.50x)                                                         |
| components / prompt-confirm-answer          | sigil prompts 57.6 µs             | prompts 4.90 µs (0.09x)                       | @inquirer/prompts 55.5 µs (0.96x)                                                         |
| components / prompt-select-first-frame      | sigil prompts 309 µs              | prompts 7.50 µs (0.02x)                       | enquirer 450 µs (1.45x)                                                                   |
| components / prompt-select-answer           | sigil prompts 1.46 ms             | prompts 197 µs (0.14x)                        | enquirer 32.2 ms (22.09x)                                                                 |
| components / prompt-multiselect-first-frame | sigil prompts 454 µs              | prompts 14.5 µs (0.03x)                       | enquirer 571 µs (1.26x)                                                                   |
| components / prompt-multiselect-answer      | sigil prompts 3.07 ms             | prompts 317 µs (0.10x)                        | enquirer 45.1 ms (14.71x)                                                                 |
| components / import-spinner                 | sigil components/spinner 44.4 ms  | node (empty file) 26.0 ms (0.59x)             | ora 57.8 ms (1.30x)                                                                       |
| components / import-progress                | sigil components/progress 41.4 ms | node (empty file) 21.6 ms (0.52x)             | cli-progress 27.1 ms (0.65x)                                                              |
| components / import-table                   | sigil components/table 34.5 ms    | node (empty file) 21.4 ms (0.62x)             | cli-table3 22.4 ms (0.65x)                                                                |
| components / import-prompts                 | sigil components/prompt 48.7 ms   | node (empty file) 24.8 ms (0.51x)             | @inquirer/prompts 50.4 ms (1.04x)                                                         |
| tui / static-render                         | sigil 179 µs                      | ink 388 µs (2.16x)                            | ink (development) 566 µs (3.16x)                                                          |
| tui / stress-frame                          | sigil 1.73 ms                     | ink 3.59 ms (2.07x)                           | ink incremental (development) 8.23 ms (4.75x)                                             |
| tui / incremental-update                    | sigil 134 µs                      | ink 2.85 ms (21.23x)                          | ink (development) 3.43 ms (25.48x)                                                        |
| tui / list-scroll                           | sigil 191 µs                      | ink 350 µs (1.83x)                            | ink incremental (development) 547 µs (2.87x)                                              |
| tui / first-frame                           | sigil 63.0 ms                     | ink 161 ms (2.55x)                            | ink (development) 161 ms (2.56x)                                                          |

Median times, with the ratio to sigil in brackets: above `1.00x` is slower than sigil. `pnpm bench:report` writes every table with the p95 and what each side does that another does not.
<!-- bench:summary:end -->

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
  that runs in CI, in the `benchmarks` job of `test.yml` (SIG-1330).

## Layout

```
benchmarks/
  package.json, pnpm-workspace.yaml, pnpm-lock.yaml, .npmrc   its own pnpm root
  lib/
    bench.mjs      measureInProcess(): time functions in this process
    spawn.mjs      measureSpawn(): time commands across a spawn, and read their peak RSS
    results.mjs    createResult(), validateResult(), writeResult(), formatResult()
    run.mjs        SUITE_ORDER, createRun(), validateRun(), writeRun(), readRun(): one run is one file
    report.mjs     renderReport(), renderSummary(), replaceBlock(): a run as Markdown
    build-check.mjs  whether the linked packages' dist/ is as new as their src/
    stats.mjs      summarize(): min, median, mean, p95, max
    machine.mjs    the machine block and the load average
    versions.mjs   a competitor's installed version, read from its package.json
    rss-preload.mjs  loaded into a child on memory runs only
    *.test.mjs     the harness's own tests
  scripts/run.mjs  runs the suites in order, writes one run file
  scripts/report.mjs, scripts/summary.mjs  a run as a report, and as the table in this file
  suites/<name>/
    index.mjs      exports `name` and `run({ quick })`, which resolves with results
    scenario.mjs   what both sides do (by convention)
    *.test.mjs     the scenario's correctness test
  suites/startup/  the cold-start suite: tree.mjs, generate.mjs, variants.mjs, scenarios.mjs
  suites/tui/      sigil against Ink (see "The tui suite"): scenario.mjs, sigil.mjs, ink.mjs, child.mjs
  results/         one JSON per run; ignored by git
  baseline/        the run the table above is written from; committed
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

`scripts/run.mjs` finds the suite, runs it, prints `formatResult()` and gathers the
results into the run it writes. A suite's `*.test.mjs` may still call `writeResult()`. Put what both sides do in `scenario.mjs` and call the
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

A **result** is one scenario and a **run** is every result one `pnpm bench` produced:
`results/<yyyy-mm-dd>-<host-hash>.json`, `{ schema, host, startedAt, finishedAt, quick, suites,
results }`, which `validateRun()` in `lib/run.mjs` specifies by holding each entry of `results` to
`validateResult()` and requiring that they all ran on one machine at one commit. The rest of this
section is a result. The specification is `validateResult()` in `lib/results.mjs`, and `writeResult()`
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
only a `spawn` result may. A competitor may also carry `footprint`, what installing or
importing it weighs, as non-negative integers: `packedBytes` (the tarballs of everything
in the installed tree), `unpackedBytes`, `codeBytes` (`.js`, `.mjs` and `.cjs`),
`nativeBytes` (`.node`, `.wasm`, `.so`, `.dylib`), `packages`, `files`, `installScripts`,
`modules` and `staticBytes` (the bundles a static `import` of one entry loads). No other
key is accepted. `from` in `createResult()` names a directory with its own `node_modules`
to read a competitor's version from, for a suite that installs what it measures somewhere
of its own.

Any result's competitors, not only a `spawn` result's, may also carry `bytes` (bytes written
per iteration: to the terminal for a frame, the length of a string for a render) and
`allocated` (bytes V8 allocated per iteration, `v8.getHeapStatistics().total_allocated_bytes`,
so the heap and nothing native), summaries of the same shape as `timing`, where a sample is
one iteration. A competitor key this section does not name is refused.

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

## The parse suite

`pnpm bench parse` times argument parsing in process, with startup left out (cold
start is its own suite), against **Commander** (the headline row), yargs, cac,
citty, Clipanion and `node:util`'s `parseArgs()`. The decisions behind it, and what
each framework is n/a for and why, are in [`AGENTS.md`](AGENTS.md).

| Scenario      | What every framework is given                                                         |
| ------------- | ------------------------------------------------------------------------------------- |
| `flags`       | Five booleans and two valued options on one command                                   |
| `typed`       | An int, a number, a `choices` list and a repeated option (`--tag a --tag b`), coerced |
| `subcommands` | `app db migrate up --dry-run --env staging`: three levels, options on the leaf        |
| `inherited`   | The same tree, with `--verbose` declared on the root and used after `up`              |
| `wide-tree`   | Fifty sibling commands with ten options each, dispatching to the last one             |
| `variadic`    | `<files...>` given a hundred entries, and a flag                                      |
| `errors`      | An unknown command, timed to the point where the error exists, and not rendered       |

Each scenario writes up to three results, and they are never one table:

- `<scenario>` is **build + parse**: every call builds the program and parses. It is
  the only comparison sigil is in, because `parse()` is not exported and `main()`
  initializes the schema it is handed on every call.
- `<scenario>-prebuilt` is **parse against a program built once**, for the frameworks
  that allow it. sigil is n/a.
- `floor-<scenario>` is the raw tokenizers (minimist, mri, yargs-parser), which have no
  commands and validate nothing, so they do less than any framework above. They are a
  floor to read the tables against and not competitors.

`construction` is the build of the wide tree alone, which is what "build + parse"
includes and "prebuilt" leaves out, and its result says so: its mode is `construction`
and every competitor's note names the build rather than a parse. Before anything is timed, every framework is
checked to have produced the scenario's values, and a reused program is checked to
carry nothing from the argv before it; `pnpm test` runs the same checks. What
"equivalent" means per scenario is `expected` in `suites/parse/scenarios.mjs`.

**n/a**, and never emulated:

| Framework        | Scenarios it cannot take, and why                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| `util.parseArgs` | `typed` (strings only, no `choices`), `subcommands`, `inherited`, `wide-tree`, `errors` (no commands)    |
| cac              | `typed` (no `choices`), `subcommands` and `inherited` (no nesting), `errors` (an event and not an error) |
| citty            | `typed` (no number type, no repeated option), `inherited` (options are not inherited), `variadic`        |
| Clipanion        | `inherited` (a base class declares them again on each command)                                           |
| sigil            | the prebuilt results: no public entry parses against a schema built once                                 |

### What the numbers say, and what they do not

Read this before quoting anything: the figures below are from one run on a loaded,
shared machine (load average 11 to 15 throughout) and are **not quotable**. The
baseline is a run on an idle machine. They are here for the shape, which is the part
that does not move.

- **sigil's `main()` is slower than Commander on every build + parse scenario: about
  7x on `flags`, 8x on `typed`, 10x on `subcommands`, 9x on `inherited`, 13x on
  `variadic`, 5x on `wide-tree` and 5x on `errors`** (27 microseconds against 4 on
  `flags`). That is sigil doing more against Commander doing less, and the `notes` on
  each result say so: `main()` initializes and validates the whole schema, parses,
  calls the matched command's `run()` and resolves with a `RunResult`, and it is
  always async. Most of the gap looks like initialization: a CPU profile of a loop of
  `flags` calls puts about a third of the time in functions of the option registry
  chunk (declaring and validating options) and 13 percent in garbage collection. The
  profile is of the minified `dist/`, so it names the file and not the function.
- **The prebuilt rows show what a program that builds once would pay, and sigil has no
  such row.** Commander parses `flags` against a built program in about 2 microseconds
  and its build + parse is about 4, so most of what it spends in "build + parse" is the
  build; the wide tree shows it most (0.19 ms against 0.004 ms). That is the cost
  sigil pays on every call and cannot avoid today. A public parse against a schema built
  once would complete the comparison, and SIG-1345 declined one: it would not move this
  benchmark, which times build + parse for every framework. What it did instead is lock a
  declared child only when something asks for it, which is part of the build.
- **yargs is the slowest framework on every scenario but `wide-tree`**: 30 to 180x
  Commander on build + parse and 6 to 230x on a prebuilt program. Two causes show:
  building a yargs instance is itself expensive (`flags`, which has no commands, is
  131 microseconds to build and parse and 28 prebuilt), and a command's builder runs
  when the command is reached, so a tree declares its options during the parse even
  when the instance was built once. Most of the build is the file system: every
  `yargs()` guesses the app's version for `--version`, by walking up from the entry
  script with `readdirSync` until it finds a `package.json` and then reading it, and
  caches the answer on that instance only. In a CPU profile of a loop of bare `yargs()`
  calls, `readdir` and `readFileUtf8` are the two largest items by self time (SIG-1351).
  A CLI builds one instance a process, so that is paid once; the startup suite is where
  it shows as a cost a user would see.
- **Clipanion is slowest on the wide tree and on variadic arguments** (1.5 ms and 0.7
  ms), and the prebuilt rows are the same figures as build + parse. That one is
  Clipanion's design: `Cli#process()` compiles every registered command into a state
  machine on each call, so a program built once is compiled again by every parse, and
  the compile grows with the number of commands and options.
- **`util.parseArgs` is the fastest framework on `flags`** (about a microsecond) and
  mri the fastest tokenizer (0.3 microseconds); Commander is faster than
  `parseArgs` on `variadic`.
- A slowdown that is a defect, rather than the design above, was not found here: that
  sigil initializes its schema on every `main()` call is the `init*()` rule (copy,
  never decorate), and a CLI calls `main()` once per process. The wide tree is one
  size, so how the cost grows with the tree is not measured.

## The startup suite

`pnpm bench startup`: how long a CLI with **60 commands in three levels** takes to print
its first output, in a spawned process, and how much memory it peaks at. Each of
the five scenarios is one result file, with `node -e ''` as the first row of
every table because every other number sits on it.

| App                              | What it is                                                                        |
| -------------------------------- | --------------------------------------------------------------------------------- |
| sigil (source, routed)           | a `commands/` directory run from source; a group's `index.js` describes it        |
| sigil (source, commands.json)    | the same, with a `commands.json` per level                                        |
| sigil (sigil build)              | `sigil build` output: the tree baked in, the runtime bundled, one chunk a command |
| commander (eager / lazy import)  | every command module imported up front / an `import()` in the action              |
| yargs (eager / lazy import)      | command modules imported up front / an `import()` in the handler                  |
| citty (eager / lazy subCommands) | objects / functions that import their module                                      |
| oclif (no manifest / manifest)   | `commands/` found by pattern / the same after `oclif manifest`                    |

The scenarios are `--version`, `--help` at the root, `--help` for a leaf three levels
down, running that leaf (one printed line) and an unknown command (which must fail
and name it). Each runs every app through the same check before it is timed, and
the result says in each competitor's notes how many of the 60 command modules that
run read.

The apps are written when the suite runs, from one description of the tree
(`suites/startup/tree.mjs`), into `suites/startup/apps/` (ignored by git) and removed
afterwards. cac is not measured: it matches only the first word of the command line,
so a tree three levels deep cannot be declared in it.

**What the structure says, before any number does.** Which command modules a run
reads is deterministic, and it is the thing the apps differ in. An eager app (Commander,
yargs and citty written the usual way, and oclif without a manifest) reads all 60
on every run, including `--version`. The lazy ones read none for `--version`, the
root `--help` and an unknown command and one for a run; sigil reads the same from
source and built. What that costs is the gap between an eager row and the floor,
and the numbers are the baseline's, in the table above, and not from the machine that
wrote this paragraph.

## The footprint suite

`pnpm bench footprint` weighs sigil against the stacks it replaces and times the import of
each. It needs a network (npm installs each stack) and `pnpm build` at the root.

| Scenario         | sigil                                    | Against                                                                                                             |
| ---------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `parser-only`    | `@ttylabs/sigil`                         | commander, yargs, `@oclif/core`, cac, citty, one install each                                                       |
| `typical-cli`    | the root, `/ansi`, `/components`         | commander, chalk, ora, cli-table3, `@inquirer/prompts`, dotenv, debug                                               |
| `full-screen`    | `/app`, `/components`, `/jsx-runtime`    | ink, react, ink-text-input, ink-select-input                                                                        |
| `toolchain`      | `@ttylabs/cli`, reported on its own      | (`rolldown` and `oxc-parser`, which it loads, and `@ttylabs/mcp` and `@ttylabs/pty`; a devDependency, not compared) |
| `sigil-subpaths` | every public subpath of `@ttylabs/sigil` | (itself: what an app pays for what it imports)                                                                      |

Each stack is installed into a fresh directory under `os.tmpdir()` with **npm**, from the
`package.json` and `package-lock.json` in `suites/footprint/stacks/<stack>/` (`npm ci`, install
scripts off), with npm's cache, configuration and registry set inside that directory so
nothing touches `~/.npm`. sigil and the toolchain are `pnpm pack`ed from this checkout, which
is the tarball a publish ships, and installed from it. The directory is removed afterwards.

Every result carries, for each stack, what the install weighs and how long a fresh `node`
takes to import its entry points, beside `node -e ''` and `node` running the same script with
nothing to import. Import time is not subtracted in the result; a report subtracts. sigil
loads its parser and help screen at `main()`, so its import is less work than a package that
does its work at load, and each result says so. Not a CI gate and not part of `pnpm test`:
the correctness tests (`pnpm test` here) install the stacks and import every entry, and
`SIGIL_BENCH_OFFLINE=1` skips the part that needs a network.

### What it found

As of the change that added it, measured on macOS arm64 with node 26.15.1. Bytes and counts
do not depend on load, so they can be quoted; times are not here, and are the baseline's,
in the table above. The native figure is the platform's.

| Install                                                          | Packages | Files |  Packed | Unpacked |             Of which code |
| ---------------------------------------------------------------- | -------: | ----: | ------: | -------: | ------------------------: |
| `@ttylabs/sigil` (whole tarball)                                 |        1 |   659 | 2.05 MB |  6.32 MB |                   1.24 MB |
| commander                                                        |        1 |    12 | 52.6 kB |   207 kB |                    127 kB |
| yargs                                                            |       15 |   150 |  147 kB |   558 kB |                    310 kB |
| `@oclif/core`                                                    |       39 |   567 |  699 kB |  2.63 MB |                   1.27 MB |
| cac                                                              |        1 |     5 | 13.3 kB |  41.7 kB |                   19.1 kB |
| citty                                                            |        1 |     7 | 10.3 kB |  34.6 kB |                   18.8 kB |
| commander + chalk + ora + cli-table3 + inquirer + dotenv + debug |       49 |   369 |  347 kB |  1.16 MB |                    537 kB |
| ink + react + ink-text-input + ink-select-input                  |       47 | 5,248 | 1.55 MB |  8.88 MB |                   4.73 MB |
| `@ttylabs/cli` + sigil + rolldown + oxc-parser (devDependency)   |        9 |   782 | 14.0 MB |  35.1 MB | 3.57 MB (+25.8 MB native) |

Read it for what it says. sigil is **one package with no install scripts and no dependencies**,
and that is the claim it makes. It is not the smallest thing on disk: it is larger than every
parser it is set against taken alone, larger than the seven-package CLI stack, and smaller
than Ink's tree only in unpacked bytes and file count. What sigil ships is the parser **and**
the terminal, the components, the renderer and the toolchain's runtime; the bytes of the
tarball are 1.24 MB of runtime code (`dist/` `.mjs`) and the rest is declarations (1.74 MB),
`registry/` (the sources `sigil add` copies, 2.19 MB) and the package's README (748 kB). An
app imports a subpath, not the tarball: `sigil-subpaths` has the static graph of each, from
1.3 kB (`/suggest`) to 841 kB (`/components`).

## The components suite

`pnpm bench components` ([SIG-1281](https://linear.app/cb1kenobi/issue/SIG-1281)):
sigil's spinner, progress bar, table and prompts against the packages an ordinary
command-line program reaches for. This is the path that does not take over the
screen, which is what the Ink suite is for.

| Component | sigil                                      | Against                                              |
| --------- | ------------------------------------------ | ---------------------------------------------------- |
| Spinner   | `createSpinner()`                          | ora                                                  |
| Progress  | `createProgress()`                         | cli-progress                                         |
| Table     | `table()`                                  | cli-table3, and `console.table()` as a floor         |
| Prompts   | `text`, `confirm`, `select`, `multiselect` | @inquirer/prompts, @clack/prompts, Enquirer, prompts |

Eighteen scenarios, one result file each:

- `import-spinner`, `import-progress`, `import-table`, `import-prompts` (spawned): start
  node, import the component's entry, exit. An empty file is the floor in each.
- `table-ascii`, `table-cjk`: 1,000 rows by 6 columns, rendered to a string.
- `spinner-tty`, `spinner-pipe`, `progress-tty`, `progress-pipe`: a thousand updates, on
  a stream that claims to be a terminal and on one that does not. The bytes and the
  writes are in each competitor's `notes`: the result format has no field for them.
- `prompt-<kind>-first-frame` and `prompt-<kind>-answer` for `text`, `confirm`,
  `select` (200 choices, the 26th is taken) and `multiselect` (200 choices, three are
  taken). The first is the call until the question is on screen; the second is the
  first typed key until the value comes back.

```sh
pnpm bench components            # all eighteen, a few minutes
pnpm bench components --quick    # to see that it works; not for quoting
pnpm test                        # includes this suite's correctness tests
```

**A terminal is a fake one, and the same fake for every library.** `suites/components/
fake-tty.mjs` is an output stream that claims to be a TTY, counts what it is written
and keeps nothing during a timed run, plus an input stream a script types into. Every
library was given it through the option its own documentation names (`stream`,
`input`/`output`, `stdin`/`stdout`), and none needed a real pty. Colour is forced to
truecolor while anything draws and put back afterwards, so a run from a terminal and
a run from a pipe measure the same work.

**What each side is allowed to differ in is reported, not removed.** sigil's
documented rule for a log -- a spinner writes a line per change, a bar writes a line
every ten percent -- is not what ora or cli-progress do, and the pipe scenarios exist to
show it. The rest is in each result's `notes` and in [`AGENTS.md`](AGENTS.md).

### What the suite has found so far

Facts that do not depend on how loaded the machine was; the timings are the baseline's,
in the table above, and are not repeated here.

- **`table()` has no borders**, and no option for them, so a bordered table is
  not-applicable for sigil. The like-for-like row is cli-table3 with its borders taken
  off; its default borders are a second row in the same result.
- **cli-progress cannot be made to paint on every update.** It records the value and
  paints from a timer at ten frames a second, so a loop that never yields draws the
  first frame and the last. sigil asks for a frame whenever what the bar would draw
  changes, which is 120 of the 1,000 updates for a forty-cell bar, so the two do
  different work by design: 313 bytes in 13 writes against 1,833 in 126 for a thousand
  updates.
- **Where there is no terminal they disagree on purpose.** For a thousand spinner updates
  ora writes two lines (35 bytes) and sigil writes a thousand and two (8,926 bytes);
  for the bar, cli-progress writes nothing unless `noTTYOutput` is on and sigil writes
  eleven lines.
- **On a terminal sigil's spinner writes a seventh of ora's bytes** for the same
  thousand updates (6,247 bytes in 1,009 writes against 45,989 in 5,009), because its
  canvas writes what changed and ora clears and redraws the line.
- **Enquirer's Ctrl-C throws on node 26** (`ERR_USE_AFTER_CLOSE` from a `pause()` on a
  readline interface it just closed), so no scenario cancels a prompt.

The byte counts are for a Unicode locale, and are the same on macOS and on Linux. Where
Unicode is not supported (`TERM=linux`) both draw an ASCII spinner frame, two bytes fewer
a frame: 43,987 bytes for ora and 6,239 for sigil.

## The tui suite

sigil's renderer against [Ink](https://github.com/vadimdemedes/ink) 8 and React 19, on
what a full-screen app goes through. `pnpm bench tui` runs it; `pnpm bench tui --quick`
proves that it works and is not a run to quote.

| Scenario             | What one sample is                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `static-render`      | One call: a 40-element tree (boxes, borders, flex rows, text) rendered to a string at 80 columns                            |
| `stress-frame`       | One frame: SIG-933's screen, a thousand rows sorted in the frame and four chart panels as strings, 200 by 60                |
| `incremental-update` | One update: a counter in one row of a 500-row list changes, and the frame it causes                                         |
| `list-scroll`        | One frame: a 10,000-item list scrolled by one row                                                                           |
| `first-frame`        | One run: from just before the process starts on a pty until the first frame is on it, with the peak memory of separate runs |

Ink runs in React's production and development builds and with `incrementalRendering` on
and off, and each of those is a contender with its own row. `bytes` is bytes written to
the terminal per frame, which is where a terminal spends its time and what a paint diff is
for; `allocated` is V8 heap bytes per frame, and reading the counter allocates a little
itself (a read costs roughly 0.2 to 0.35 MiB), which is in every frame sample of every
contender: read `allocated` as a comparison between rows, and a small allocation as
below its floor.

Before anything is timed, `verify()` mounts every contender, reads the screen back
through a terminal emulator and compares it with sigil's: the same screen, row for row,
for the static tree, the update and the scroll, and for the stress frame the same chart
panels (their words, numbers and curves; rules and border glyphs are taken out) and the
same table rows (see `AGENTS.md` for what differs on purpose). `first-frame` is the
exception: its heading is checked, not its screen. The same check is the suite's test,
so `pnpm test` runs it.

`first-frame` needs a real terminal for both sides and uses `@ttylabs/pty`, which is
`link:../packages/pty` here and needs `pnpm build` at the root. Its children are run with
truecolor and without `CI` set, whatever the shell has: Ink does not draw until it ends
when it thinks it is in CI.

## Files

- [`AGENTS.md`](AGENTS.md): the decisions, and the measurements behind them.
- [`../docs/history/a-full-screen-performance-budget.md`](../docs/history/a-full-screen-performance-budget.md):
  what the Ink and OpenTUI comparison that `suites/tui/` came from ran, and found.
