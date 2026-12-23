# `benchmarks` — deliberate decisions

These are the decisions about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing anything in
this area. The root [`AGENTS.md`](../AGENTS.md) holds the rules that apply
everywhere and still applies in full. How to use the directory is in
[`README.md`](README.md); this file is why it is shaped the way it is.

## Deliberate decisions — do not "fix" these

### A benchmarks directory that is a pnpm root of its own (SIG-1276)

SIG-1275 is the epic: sigil measured against the Node.js packages it replaces.
Commander, Ink, React and the rest have to be installed somewhere, and the
constraint is that the repository's own manifest never names them -- not a
devDependency, and not by way of the workspace either.

- **`benchmarks/` has its own `package.json`, `pnpm-workspace.yaml` (with an empty
  `packages` list), `pnpm-lock.yaml` and `.npmrc`, and the root
  `pnpm-workspace.yaml` does not glob it.** pnpm looks upwards for a workspace file
  and stops at the first one, so the empty list is what makes this a root and not a
  directory the repository's workspace would claim. Proved with a real
  `pnpm install` inside it: `git status` shows only `benchmarks/`, the root lockfile
  does not move, and `pnpm install --frozen-lockfile` at the root afterwards installs
  nothing here. `benchmarks/node_modules` is ignored by the root `.gitignore`'s
  unanchored `node_modules`, which is what oxlint, oxfmt and `git ls-files` (so
  `sources.test.ts`) honour: a file with `debugger;` and bad formatting planted in
  it was reported by neither tool. Turbo lists 23 packages and none of them is this one, the
  root vitest's `projects` globs never reach it, and `scripts/temp-leaks.mjs` reads
  `packages/` only. **Dependabot is deliberately not told about it.** The versions
  here are the identity of a result -- a report that says "commander 14.0.0" has to
  stay true -- so they move when someone decides to re-run the suite, not on a
  schedule.
- **It is not copied out the way `docs/ink-opentui/` was.** That directory was
  installed by copy with `npm ci` so that no `node_modules` ever appeared in the
  tree, for reasons recorded in
  [`docs/history/a-full-screen-performance-budget.md`](../docs/history/a-full-screen-performance-budget.md).
  An in-place install was tried first, as the ticket asked, and nothing above
  failed, so the copy-out is not needed. SIG-1280 moved the Ink half in, as `suites/tui/`.
- **`@ttylabs/sigil` is `link:../packages/sigil`.** A benchmark imports the built
  package by name through its `exports` map, as an app does, so `pnpm build` at
  the root has to come first and the README says so. `link:` and not `workspace:`
  because this is not a workspace. `@ttylabs/cli` joins the same way when a suite
  needs the toolchain (SIG-1278), and not before. `permissions` in the workspace
  file answers pnpm's "skills awaiting approval" prompt for the link with no, since
  a benchmark directory has no agent to teach.
- **Guards live in `packages/cli/test/cli.test.ts`, under `the benchmarks
  directory`,** beside `pinned dependencies`, which now reads
  `benchmarks/package.json` too (a `link:../packages/` is the one spec it lets
  through, and only there). They read files and run no install, since an install
  would write the lockfile they assert about. They fail if the root workspace globs
  `benchmarks` in, if the root lockfile has an importer for it, if the root manifest
  names anything the benchmarks install (`vitest` excepted, which must be the same
  version in both) or any of a listed set of competitors.
- **The benchmarks' own tests are not in the root `pnpm test`,** because they need
  an install the root install does not do. They run from here with `pnpm test`,
  after `pnpm build` at the root. CI runs them anyway, in the `benchmarks` job of
  `.github/workflows/test.yml` (SIG-1330), which builds what they read, installs
  this directory with `--frozen-lockfile` and runs `pnpm test` here. Until then
  nothing did, and that cost a red `main` nobody saw: SIG-1287 made
  `@ttylabs/screenshot` a dependency of `@ttylabs/cli`, the footprint suite's
  toolchain stack failed `npm install` with `ETARGET` and its drift guard failed
  with it, two of 27 tests, with every other job green, and it was found only
  when the suite was run by hand (SIG-1329).

  The job is one job on one GitHub-hosted `ubuntu-latest`, with node 26 and no
  matrix. The tests check that the harness is right, and none of that depends on
  the OS the way a cleanup or a path does, so a matrix would be the same answer
  nine times. It is not the self-hosted machine, because the footprint suite runs
  `npm install` into scratch apps and a self-hosted job shares its home directory
  with the jobs beside it (SIG-1139); the suite keeps npm's cache and config in
  its own scratch directory anyway. It needs the network, which a hosted runner
  has, and that is what `SIGIL_BENCH_OFFLINE` is for on a machine that has none.

  **The build is a list of exact `--filter` names, and the list is the guard.**
  It names the five packages `suites/footprint/stacks.mjs` packs (`cli`, `mcp`,
  `pty`, `screenshot`, `sigil`), which are also what the startup suite builds an
  app with and the tui suite imports. A package a suite starts to read and the list
  lacks fails the job, which is the check; there is no test that compares the two.
  A glob would match nothing quietly (root `AGENTS.md`, "Commands").

  The job gates on correctness and not on speed. It runs `vitest run` and nothing
  else -- no `pnpm bench`, no numbers kept, no schedule -- so "Benchmarks are not a
  CI gate" below is still true of every timing. The harness tests are the ones
  worth having there -- the spawn harness is the code a Windows runner would find a
  bug in -- and they run on Linux only, which is a decision to revisit if one turns
  out to be platform-specific.

  **A test is within half of its timeout, or it is given more, and a wall-clock assertion
  is a ratio or a floor and not a number of milliseconds (SIG-1331).** The job runs on
  every pull request that touches a package and has no retry, so a flaky test in it costs
  every open pull request a rerun. Measured from the logs of the 44 finished runs of the
  job between #1293 merging (2026-12-20 21:29Z) and 2026-12-21 07:30Z, read through the
  API with nothing pushed for it (cancelled runs have no test output and were left out):
  the test step was 152 s to 289 s, median 209 s, against a job timeout of 15 minutes.
  Vitest prints the duration of every test over 300 ms, so each figure below is the
  slowest of 44:

  | test                                                                  | timeout          | median  | slowest | slowest / timeout |
  | --------------------------------------------------------------------- | ---------------- | ------- | ------- | ----------------- |
  | tui, a valid result for every scenario                                | 180 s, now 450 s | 107.0 s | 150.7 s | 84%, now 33%      |
  | startup, a valid result for each scenario                             | 240 s, now 400 s | 93.9 s  | 130.4 s | 54%, now 33%      |
  | startup, all sixty commands in every app                              | 180 s            | 52.0 s  | 76.7 s  | 43%               |
  | components, eighteen valid results                                    | 300 s            | 74.7 s  | 96.7 s  | 32%               |
  | footprint, every stack installed                                      | 600 s            | 56.9 s  | 81.3 s  | 14%               |
  | the rest with a timeout of their own (startup, parse, tui, footprint) | 120 s            |         | 18.0 s  | 15%               |
  | every test with the default 60 s                                      | 60 s             |         | 11.3 s  | 19%               |

  Not in the table, and bounded rather than read: a tui test with 30 s took under a second
  in every run; the 120 s `beforeAll` of the startup suite and every default 10 s hook print
  no duration, and the file totals leave at most 2.8 s for the first and 5.1 s for all the
  hooks of the largest file. The medians are of 44 runs, so the mean of the two middle ones.

  The ticket's own figure for the tui test was 116 s, and a later run of it took 150.7 s.
  Two tests were past half of their timeout and are the two that were raised, to **three
  times the slowest** and not to a round number: a timeout is what ends a hung run, so
  it is the longest wait a failure costs, and 450 s plus the rest of the step is still
  inside the job's 900. **The tui test was not made smaller**, which the ticket offered
  as the other option. It runs the whole suite at `quick`, which is 2 rounds of 40
  frames per child process, so what it costs is the processes it starts and not the
  frames: timed by section on a laptop (a separate run at a load average of 28 to 63, which
  summed to 80.9 s against the 60 s the whole test took in the runs below, so the sections
  are proportions and not durations): 8.3 s of `verify()`, 7.5 s of the static render, 38.4 s of the stress frame, 12.6 s of the update, 6.9 s of the scroll and 7.2 s of the
  first frame, and fewer frames in a child that has already started saves almost
  nothing. Taking a scenario or a round out would stop it saying that every scenario
  produces a valid result. The workflow is unchanged.

  The four assertions, each decided on what it needs to say:

  - **`stress frame's timer`, "outside the timer" (`tui.test.mjs`): was `median < 4`
    ms, is a ratio.** It says the effects a write runs are not in the frame's timer when
    `timeWrites` is off, and a number of milliseconds says it only while a frame is
    cheap. The effect is 25 ms now and not 5, and the test takes the median of the same
    workload with the effect inside the timer, a moment later and under the same load,
    and asks for less than half of it. The test above it, which says the effect is
    inside, asks for `>= 0.8 * 25` and is a floor: a loaded machine can only raise it, so
    it needed no more room and was only moved with the constant. Measured on this
    machine, outside over inside was 0.006 to 0.016 in 20 runs, against the limit of
    0.5. Sabotaged both ways -- `timeWrites` forced on fails the ratio at 25.2 ms
    against a limit of 12.6, and forced off fails the floor at 0.22 ms against 20.
  - **`lib/spawn.test.mjs`, a grandchild that holds the pipes: was `elapsed < 3000`
    ms, is no clock.** What it asks is whether `runOnce()` came back while the
    grandchild was still holding the pipes, and 3000 against a grandchild that lives 4000
    was a gap of one second on a loaded runner. The grandchild lives for as long as a
    file exists, which the test removes when it ends, and the call is raced against a
    20 s deadline whose only job is to turn the old behaviour, which hangs, into a failure
    that says "still waiting for the pipes". A pass takes 0.3 s: the child's own 300 ms
    timeout, measured at 302 to 305 ms in 20 runs under load. Sabotaged by taking
    the two `destroy()` calls out of `runOnce()`: it fails after the 20 s with the symbol
    and nothing is left running.
  - **`lib/bench.test.mjs`, `slow.median > fast.median * 5`: kept, and no more room was
    needed.** It says the harness tells a function that takes 50 us from one that takes
    nothing. The slow one spins until 50 us have passed, so its median is at least 0.05
    ms whatever the load, and the fast one's was 0.000041 ms with a 95th percentile of
    0.000042 in 20 runs under load, a ratio of about 1,200 against 5. The threshold would
    break only if the empty function's median reached 10 us, which a median over a round's
    samples does not do on a busy machine, since a descheduled sample is one sample.
  - **`lib/bench.test.mjs`, `slow.timing.n < 20`: kept, and a load cannot break it.**
    It says a function slower than the budget is given the budget's time and not 64
    iterations (the defect it names). The function spins for at least 10 ms and the
    budget is 100 ms, so the count is at most 10 and a slow machine only lowers it: it
    was 10 in all 20 runs. An upper bound on a count of something that takes at least a
    fixed time is not a wall-clock assertion that load can move.

  **Run under load, as the ticket asked.** Six node busy loops started for the purpose
  (`timeout 900 node -e 'while(true){}'`, killed by pid afterwards) on an 18-core machine
  that other jobs were also using, `uptime` load averages of 13.6 to 22.8 over the runs:
  `lib/spawn.test.mjs` and `lib/bench.test.mjs` together 20 times, 20 passes (89 s);
  `suites/tui/tui.test.mjs -t "stress frame's timer"` 20 times, 20 passes (35 s). The
  tui test over the whole suite twice, at load averages of 18 and then 52 to 66 as the
  other work on the machine rose: 60.1 s and 59.1 s, which is 13% of the new timeout and
  below the 107.0 s median of a four-core hosted runner, so a laptop is no evidence of the
  runner's duration and the CI figures above are the evidence.

### The runner is tinybench driven by hand, and not `vitest bench`

The epic proposed `vitest bench` and said to measure first. Measured on the smoke
scenario, `util.parseArgs` and sigil's `main()` on one three-flag argv, the same
file under vitest 5.1.2's `bench` and under tinybench 6.2.4 (the version vitest
itself pins) in plain node, eight pairs back to back, operations per second, on a
shared machine (`uptime` load 1-minute average beside each pair, descending as other
builders finished):

| load  | parseArgs vitest | parseArgs tinybench | sigil vitest | sigil tinybench |
| ----- | ---------------: | ------------------: | -----------: | --------------: |
| 13.03 |          349,476 |             446,164 |        8,004 |           9,823 |
| 12.39 |          362,748 |             453,599 |       11,048 |          11,635 |
| 11.56 |          309,358 |             442,767 |        7,670 |           9,784 |
| 10.54 |          374,357 |             520,455 |        8,324 |          15,508 |
| 9.76  |          438,127 |             444,286 |       10,925 |          10,950 |
| 9.25  |          435,580 |             463,773 |       12,243 |          10,996 |
| 8.22  |          398,523 |             413,052 |       11,073 |          11,326 |
| 7.64  |          333,583 |             385,693 |        7,611 |           9,851 |

vitest read `parseArgs` lower in eight of eight pairs and sigil in seven of eight;
the median ratio is 0.83 and 0.88. Noise between pairs is large at that load, but
the direction is not noise. The cause is the module runner: it rewrites every
`import` into a property read on a module object, so a hot call to an imported
function is a lookup first, and the scenario file is transformed. Marking
`packages/sigil/dist` external moved nothing consistently (`server.deps.external`,
two of five pairs better, three worse), because the scenario file and its
`node:util` import are still transformed.

- **So the numbers come from `lib/bench.mjs`, which drives tinybench itself,** and
  vitest runs the correctness tests and nothing timed. tinybench is pinned beside
  vitest in `devDependencies`. A second reason is vitest 5's own `bench`: it is a
  test-context API (`test('x', async ({ bench }) => ...)`) with no per-run result
  file, so the result shape below would have been assembled out of a reporter
  anyway.
- **Every contender runs for the same time, whatever its speed.** tinybench's default
  is to run until the time budget and 64 iterations are both met, so a function slower
  than `timeMs / 64` (4.7 ms at the default 300) got a longer window than a fast one
  and `timeMs` did not describe the run (found in review round 1: a 10 ms function
  at `timeMs: 20` ran 64 times per round, about 640 ms). `iterations` and
  `warmupIterations` are set to one, so the budget is the time and only the time; a
  function slower than `timeMs` gets one sample per round, and a suite of such
  functions raises `timeMs`. `throws: true` is set so that a contender that throws
  fails the run with what it threw.
- **Each call is timed by itself** and the figures are a distribution. The timer's
  own cost (a p50 of 0.04 microseconds on the machine above, measured on an empty
  function) is in every sample of every competitor, which is about 1.5 percent of
  `parseArgs` and nothing on anything slower. A suite whose functions are faster
  than a microsecond has to batch calls itself and say so in its result `notes`.
- **mitata was not measured.** tinybench was enough to answer the question and is
  already in the tree through vitest. A suite that finds tinybench's per-call timer
  too coarse can bring it up.

### Interleaved, checked first, and noise reported

The fairness rules are SIG-1275's and are in the README; these are how the harness
holds them.

- **Rounds interleave and the order rotates.** A round runs every competitor, so a
  machine that slows down halfway slows all of them; the first position changes
  each round, so no one competitor is always the one that runs after a pause.
  Warmup is discarded.
- **`verify()` runs before anything is timed.** `measureInProcess()` takes it, and a
  suite's correctness test calls the same function, so the check the benchmark makes
  and the check the test makes cannot mean different things. The spawn harness has
  no `verify` because what a spawned command prints is the suite's to check, but
  a command that exits with a code it did not expect fails the run, since a command
  that dies at once is the fastest one.
- **The load average is recorded before and after,** and each competitor carries
  its per-round medians next to the pooled figures, so a result that drifted shows
  it. `os.loadavg()` is a five-second sample and answers zeros on Windows; a run
  shorter than that reads the same load twice, which is true and not a bug.
- **Benchmarks are not a CI gate.** SIG-1275's rule. Regressions stay guarded by the
  ceilings in the suite. The rule is about timings: the correctness tests are gated,
  by the `benchmarks` job (SIG-1330), and no number a benchmark measures is.
- **A mean is held inside `[min, max]`, and the validator already said it must be
  (SIG-1332).** `summarize()` added the samples in order and divided, and a sum
  rounds: ten samples of `0.1` are `0.9999999999999999` before the division, so the
  mean was `0.09999999999999999` -- below the minimum -- and three of them
  `0.10000000000000002`, above the maximum. A figure that is the same every round
  (a byte count, a memory reading) is exactly this case. The mean is clamped to the
  range of the sorted samples, which is exact when every sample is equal because
  `min === max` is the sample, and which costs one comparison each way. It also hides a sum that overflowed to
  `Infinity`, which only samples near `1e308 / n` reach and no time or byte count does. Neumaier
  summation was the other answer and was not taken: it narrows the error but does
  not guarantee the range, so the clamp would still be needed, and then it is the
  whole of the fix. `validateResult()` already refused a mean outside that range
  (in `results.mjs`); that was untested and has a test now, so
  the two halves are pinned separately. The recorded baseline holds 587 summaries
  and none has a mean outside its range, so it does not need re-recording on this
  account.

### The spawn harness reads memory from runs that are not timed

`lib/spawn.mjs` times commands from just before `spawn()` to `close`, with stdio
ignored so that no command pays to fill a pipe, and takes memory from separate runs.

- **Memory comes from the child, at its own exit,** through `--import` of
  `lib/rss-preload.mjs`, which writes `process.resourceUsage().maxRSS` (the kernel's
  `ru_maxrss`, a high-water mark, so memory the process freed again still counts) to
  a file. The alternatives were `/usr/bin/time -l`, which differs on macOS and Linux
  and is absent on Windows, and sampling `ps` from outside, which misses a peak
  between two samples. Verified on macOS that the value is in KiB as libuv reports
  it, against `process.memoryUsage().rss` (249.7 MiB against 249.7 MiB after a
  200 MiB allocation).
- **On Linux it is `VmHWM` from `/proc/self/status`, because `ru_maxrss` there is not
  the child's (SIG-1351).** The kernel carries it across `exec`, and the address space
  a child had before `exec` was a copy of the harness's. So the first baseline from
  the x64 Linux machine had one `rss` per suite, the same for every row and rising
  from suite to suite -- 300,597,248 bytes for `node -e ''`, every sigil app and
  oclif alike -- which was the harness's resident size, not any child's. `VmHWM` is the
  high-water mark of the address space the process has now, which `exec` replaced.
  Where it cannot be read the preload writes nothing and the result has no `rss`,
  since no figure is better than the harness's under the child's name. macOS and
  Windows keep `maxRSS`, which is the child's own there. `should not count what the
  harness held when it spawned the child` in `lib/spawn.test.mjs` holds 300 MiB in the
  test process while it measures `node -e 0`, and runs on Linux in CI. The test
  that was already there could not see it, because a test process is small.
- **A timed run never has the preload,** which a test pins from inside the child by
  logging `NODE_OPTIONS` and the memory file's variable on every run. What it
  measures is **the peak of that process**: a command that spawns grandchildren does
  not have theirs counted, and a command that is not node, or is node behind a
  launcher that is not, reports no `rss` (and a launcher that is itself node reports its own). The preload writes only when its parent is the harness
  (`SIGIL_BENCH_RSS_PARENT`): the environment is inherited, so without that a node
  the command started in turn wrote the same file, and the figure was a
  grandchild's under the launcher's name (review round 1). Both are said in the README.
- **No shell.** `command` and `args` go to the operating system as written. A suite
  runs `process.execPath` with a script, which is the only form that is the same on
  Windows, where a `.cmd` shim needs `cmd.exe` and that is a different program to
  time.
- **A command's `NODE_OPTIONS` is kept** and the preload is appended on memory runs.
  Setting `env: { NODE_ENV: undefined }` takes a variable away, which is how a suite
  clears `NODE_ENV` for React's development build.

### One result shape, and its validator is the specification

`lib/results.mjs`. The ticket allowed a JSON Schema or a typed validator; it is the
validator, because a schema needs a validator library to be enforced and a second
spelling of the same shape is how the two come to disagree. `writeResult()` and
`createResult()` refuse what `validateResult()` refuses, so a suite that drifts fails
where it is written. Later suites add scenarios and competitors, never fields; a
change to a field's meaning moves `SCHEMA_VERSION`.

- **A competitor's version is never typed.** A suite passes `package: 'commander'`
  and `createResult()` reads the installed `package.json` (`lib/versions.mjs`, which
  walks up from where the package's entry resolves, because most packages do not
  export `./package.json`). A `node:` builtin is the node that ran it.
- **`writeResult()` writes `<suite>_<scenario>_<yyyymmddThhmmss.mmmZ>.json`,** which
  `pnpm bench` no longer uses -- it writes one run file, see "One command runs every suite"
  below -- and a suite's own test may. The file is in `results/`, which is
  ignored: a result is a claim about one machine on one day. The stamp has no colon,
  which Windows refuses in a name, and carries milliseconds so that two runs in one
  second do not share a file; the separator is an underscore because a suite or
  scenario name cannot hold one, so `a-b` with `c` is not `a` with `b-c`. `SIGIL_BENCH_RESULTS` or `--out` moves it, which is
  also how a test writes into a temp directory.
- **At least two competitors, unique names, and `rss` only on a spawn result.** A
  benchmark compares, and a result with one side is a measurement of something else.
  A field the validator does not name is refused, so "later suites add no fields" is
  enforced and not only written.
- **A result names the checkout it measured.** sigil is reached by a link, so its
  version is the unreleased `0.0.1` of whatever is checked out; `revision` is the
  commit and whether the tree was dirty, because `dist/` is built from the tree. The
  commit is `null` outside a git checkout. It is read when the result is created,
  which is after the run, so a suite that checks out another commit mid-run is
  wrong.

### The smoke scenario calls `main()`, because `parse()` is not exported

The ticket names sigil's `parse()`. It is not in `@ttylabs/sigil`'s `exports`: the
entry an app calls is `main()`, and a benchmark that imports `src/` is not
measuring what ships. So the scenario times `main({ argv, schema })`, which also
builds the schema, dispatches a command and resolves with a result, where
`util.parseArgs` only parses. That is sigil doing **more** work, and the result's
`notes` for that competitor says so, which is what the fairness rules ask. Both
sides read every value as a string, `parseArgs`'s `string` and sigil's default
data type, so neither is asked to coerce what the other leaves alone, and
`normalize()` absorbs the one difference (sigil reports a flag that was not given
as `false`). `completion`, `schema` and `updates` are off in the schema because no
benchmark is about the commands and the check `main()` would otherwise add.

### The primitives suite times two packages only where they do the same work (SIG-1279)

`suites/primitives/` is styling, stripping, display width, wrapping and truncating,
in process, against chalk, picocolors, ansis, kleur and colorette; strip-ansi and
`util.stripVTControlCharacters`; string-width, fast-string-width and
get-east-asian-width; wrap-ansi; cli-truncate and slice-ansi. It adds no field to the
result and no function to the harness.

- **Equal means two things, and a scenario says which.** Strip and width compare
  exactly: the same string, the same number. Styling, wrapping and truncating compare
  **what a terminal would draw**, by `sgr-model.mjs`: one entry per character with
  the attributes and the hyperlink in effect when it is drawn. Bytes would call
  `kleur` closing bold and underline in the other order a difference, and nothing
  would call a lost color the same. The model is written in the suite and does not
  borrow `createSgrState` from `@ttylabs/sigil/wrap`: that is one of the things under
  test, and judging sigil by sigil's reading of a sequence is agreeing with itself.
  A newline is a character with a style, so a color left open across one -- which is
  how picocolors, kleur and colorette write a two-line text -- is a difference, which
  is what bleeding into the margin is.
- **`agree` is committed and checked in both directions.** A scenario marked
  `agree: true` throws in `verify()` if any competitor differs, and one marked
  `agree: false` throws if they all agree, so a footnote cannot outlive the
  disagreement it describes. A disagreement is timed anyway, with a footnote in the
  result's `notes` naming who differs, and it must name a row in `probes.mjs` that
  really differs. Six scenarios are disagreements today: `style-basic-nested`
  (sigil opens the color again after a close it finds inside the text, including a
  combined `22;39` and a reset; the others replace their own close code only),
  `style-basic-multiline` (the three that write one color around the whole text),
  `width-emoji` (get-east-asian-width, which is per code point), `wrap-hyperlinks`
  (sigil leaves a link open across a newline where wrap-ansi closes and opens it
  again), and `truncate-start-nested` and `-middle-nested` (sigil's marker takes the
  style of what it replaced, cli-truncate's is plain).
- **`DISAGREEMENTS.md` is generated** by `suites/primitives/disagreements.mjs` from
  `probes.mjs` and the installed packages, and `primitives.test.mjs` fails when the
  committed file is not what the generator prints. So a package upgrade that moves an
  answer is a diff somebody reads. It is in `.oxfmtrc.json`'s `ignorePatterns`, as
  `packages/cli/command-surface.json` is, because the formatter pads a table's columns
  and a generated file has to be byte-for-byte what the generator prints. It says what differs and not which side is right:
  the reasons for sigil's answers are in `packages/sigil/src/width/AGENTS.md`,
  `packages/sigil/src/wrap/AGENTS.md` and the root `AGENTS.md`. Every invisible
  character in it is written as an escape (the emoji and CJK stay), because
  `sources.test.ts` refuses a literal ZWJ or variation selector in a tracked file.
  That comparison is the generator against itself, so it cannot tell a table that
  ran the wrong call. One did: rows that share their packages share a table, and
  every row was run with the first row's adapters, so the start and middle truncate
  rows ran at the end and said `same`. `should run each row with its own adapters`
  works out each row's answers on its own and looks for them in the table.
- **Every styler is forced to truecolor, with its own switch.** sigil
  `createAnsi({ level: 3 })`, chalk `new Chalk({ level: 3 })`, ansis `new Ansis(3)`,
  and `createColors(true)`, `kleur.enabled = true` and `createColors({ useColor: true })`
  for the three that only know on or off. A test runs them in a child with
  `NO_COLOR=1`, `TERM=dumb` and `FORCE_COLOR=0` and still expects red, because the
  point is that detecting the level is not timed. picocolors, kleur and colorette write
  the 16 basic colors and nothing else, so the truecolor scenario has three
  competitors. A chain is built inside the timed function for every package, as its
  README writes it (`chalk.bold.underline.red(t)`, `kleur.bold().underline().red(t)`,
  nested calls for picocolors and colorette, which have no chain).
- **A sample is a batch of calls for short input, and the result says so.** The
  harness's per-call timer costs about 40 ns, which is as much as a 60-column
  `stringWidth()`. The batch is a rule of the input's size -- about 5,000 characters of
  input per sample, between 1 and 200 calls, one call for the log -- and is the same
  for every competitor of a scenario. Each figure is divided back to one call, so
  `min`, `p95` and `max` are over batches, and `n` counts batches; `settings.batch` and a
  `notes` line say it. Each answer is stored in a variable that outlives the call, so no
  call is one the engine can drop.
- **The log scenarios call once per line and collect.** `width-log` and
  `truncate-end-log` run every competitor once per line of the 10,000 and add the
  widths or join the text, so the loop and the collecting are identical on both sides.
  `strip-log` and `wrap-log` pass the whole log as one 950 KB string, which is how a
  stripper or a wrapper is used on a file.
- **`wrap-ansi` is given `hard: true`**, which is what sigil does unconditionally
  (a word longer than the line is broken); without it the two would differ on every
  scenario with a word longer than the line, as `wrap-cjk` does. Everything else is the
  package's default, so `trim` is left on and indentation differs (see the table).
- **`slice-ansi` is only run from column 0.** sigil has no slice from an offset, so
  that is not a scenario: it would be sigil emulated by hand, or n/a. `clip` is its
  equivalent, with `cli-truncate` given an empty truncation character. `cutAt()` is
  arithmetic with no text in it and has no competitor.
- **The corpus is committed code, pinned by hash.** The log is a seeded generator, so
  a megabyte of lines is not in the repository, and `primitives.test.mjs` pins its
  sha256 so a change is a decision. Styled inputs are written from escapes here and
  not made with sigil's styler, which would be timing sigil on its own output.
- **Versions.** `strip-ansi` is 7.2.0 and `cli-truncate` 6.2.0 and not the newest
  (8.0.0 and 6.2.1, released one day before the install): pnpm's release-age policy
  refused them, and the policy is not loosened to take a package on the day it is
  published. Each package is measured with the dependencies it ships, so slice-ansi
  and cli-truncate use `string-width` 8.3.0 and the top-level one is 9.0.0. `fast-string-width`
  last published on 2025-09-30; it is in because it is the fast one people name, and
  its age is said here and not a reason to leave it out. `fast-wrap-ansi` is not.
- **Not done: dotenv, `which` and `debug`.** They are not cheap: each needs its own
  correctness story (dotenv's expansion rules, which's PATHEXT) and `which`
  touches the file system. A follow-up, as the ticket allows.

### The parse suite: build + parse for everyone, and what each framework is n/a for (SIG-1277)

`suites/parse/`. Seven scenarios (flags, typed, subcommands, inherited, wide-tree,
variadic, errors) over Commander, sigil, yargs, cac, citty, Clipanion and
`util.parseArgs`, with the raw tokenizers (minimist, mri, yargs-parser) as a floor in
results of their own.

- **Every sigil row is "build + parse", because there is no entry that parses
  against a schema built once.** `parse()` is not exported (the README says so), and
  `main()` initializes the schema it is given on every call: an object literal built
  outside the timed function saves the literal and not the initialization, so a
  "prebuilt" sigil row would be a build + parse row under another name. The suite
  therefore writes two results per scenario. `<scenario>` times the build and the
  parse together, on every call, for everyone: each competitor builds its program
  inside the timed function, so the comparison is like for like. `<scenario>-prebuilt`
  builds once and times the parse, for every framework that allows it, and says in
  its notes that sigil is n/a. `construction` times the build of the wide tree alone,
  for the same frameworks. **A public parse against a prebuilt schema is the
  follow-up that would fill the gap**; nothing under `packages/` was changed to make
  one, because a benchmark measures sigil as it ships.
- **"The same work" is `expected` in `scenarios.mjs`, written once per scenario,
  and each framework's `shape()` turns its own result into it.** `shape()` runs in
  `verify()` and never in a timed function, so the mapping costs nobody anything. A
  boolean that was not given is `false` (sigil reports it, Commander does not), a
  value not given is `null`, and the sigil differences that make "equal" mean
  something per scenario are the ones in the `AGENTS.md` root: the default data type
  is `string` (so a coerced scenario declares `int`/`number`), an option takes one
  value per use (so `--tag a --tag b` is how a repeated option is spelled, and every
  framework is given exactly that), and `<value>` makes the option required (so
  sigil's valued options are `[value]`). The ported cases under
  `packages/sigil/test/parser/commander/` and `yargs/` were read for what each
  framework is expected to do and **are not fixtures**: they assert against sigil's
  internal parse state (`state._`, `cmd.name`), which is not what a competitor
  returns, so the scenarios were written for this suite.
- **Valued options hold words and not numbers.** The first version of `flags` read
  `--port 8080`, and cac cannot be told to keep it a string (`mri` makes it a number,
  and a `type: [String]` makes it an array): the choice was to mark cac n/a for a
  scenario it can plainly do, or to give the scenario a value that is a string for
  everyone. `--name widget` and `--env staging` is the second, and coercion is the
  `typed` scenario's business alone.
- **A framework that cannot express a scenario is n/a, with the reason in its
  `na` map, and nothing is emulated.** A test fails on a missing
  scenario without a reason and on a reason for a scenario it does take. The calls: `util.parseArgs` has no commands, no
  coercion and no `choices`; cac has no nesting, no `choices` and no error for an
  unknown command (it dispatches a `command:*` event); citty has no number type, no
  repeated option and no variadic positional, and does not inherit options (a root
  option after a sub command is the sub command's own, and declaring it again is not
  the same option); Clipanion has no inherited options (a base class declares them
  again on each command). `typed` is only for frameworks that **refuse** a value
  outside `choices`, which `verifyRefusals()` asserts, so a framework that accepts
  `--mode bogus` is n/a and is not timed doing less.
- **What is timed is the call that parses and matches, and where a framework can
  only say what matched by calling a handler, the handler only records.** Commander
  (`program.parse(argv, { from: 'user' })`), citty (`runCommand`) and sigil
  (`main()`) call the matched command's handler, which stores what it was given.
  cac (`parse()` with a no-op action: `{ run: false }` skips cac's validation of
  unknown options and missing values, which would time it doing less) validates and
  calls an action that does nothing. Clipanion (`cli.process()`) and yargs
  (`parseSync()`, where a builder records the match) run no handler. A yargs check
  that read `argv._` alone passed with every `.command()` deleted, since that is only
  the positionals; recording in the builder is what makes the match checked. The result says
  which in each competitor's `notes`. `main()` also resolves a `RunResult`, calls
  hooks and awaits, so it is always async, as citty's `runCommand` is; the rest are synchronous and are
  not charged a promise.
- **An error is timed to the point where the object exists, and nothing renders
  it.** Commander is given `exitOverride()` and a no-op `outputError`, which is how
  its README says to throw and write nothing; sigil is given `settings.errorHandler:
  false`, which rethrows what `main()` would have rendered; yargs is given
  `strictCommands()` and `fail(false)`, which throws; citty and Clipanion throw out of
  the call as they are. Each error's message must name the token, and a framework that
  says something else fails the check.
- **A reused program must be clean, and "prebuilt" is checked for it.** `verify()`
  in `prebuilt` mode parses the scenario's argv, then `other` (a second argv whose
  values share nothing with the first), then the first again, against one program:
  a tag array that kept growing, or an option that stuck, fails. Commander's
  repeatable default array is the case that would, and the test sabotaged it.
- **yargs declares a command's options in a builder that runs when the command is
  reached,** so even a "prebuilt" yargs instance declares them during the parse. That
  is how yargs is written and is not emulated away; it is said in its `notes`.
- **Clipanion is `4.0.0-rc.4` because that is npm's `latest` tag,** and it needs
  `typanion` (a peer) for the `isNumber()`/`isEnum()` validators its README shows,
  which is why `typanion` is a dependency here and not the root's. Its classes are
  generated by a function, because fifty commands with ten options cannot be written
  as fifty class bodies; a field initializer is a constructor assignment, so the
  declarations are the same ones.
- **The floor is a separate result and not a row.** minimist, mri and yargs-parser
  tokenize and validate nothing, so a table that put them beside Commander would
  tell the reader that they are faster at a smaller job. They are given the same
  argv, with the hints each README shows, and are checked to produce the same values
  (they guess a number from a numeric string, which the `typed` values rely on); only
  `flags`, `typed` and `variadic` are things a tokenizer can be given.
- **Unknown options are each framework's default, and the notes say so.** Commander,
  cac, Clipanion and `parseArgs` refuse an undeclared option; sigil
  (`allowUnknownOptions` is on), yargs and citty accept it. No scenario passes one, so
  it is a difference in what the frameworks check and not in what is timed, and it is
  in every scenario result's notes.

### The startup suite: sixty commands written for eleven apps at bench time, and every one checked first (SIG-1278)

`suites/startup/` is the cold-start suite: a CLI with 60 commands in three levels,
spawned, for what a user feels between Enter and the first output. The decisions
that look arbitrary:

- **The apps are generated when the suite runs, into a directory git ignores.** One
  description of the tree (`tree.mjs`) and one renderer per framework
  (`generate.mjs`) write `suites/startup/apps/run-XXXX/<variant>/`, which is
  removed when the run ends (`setupRun().cleanup()`; a run that was killed leaves
  its directory, which is ignored and safe to delete). Committing them was refused:
  eleven apps are about 1,700 files (and 27 MB, 3.8 MB of it sourcemaps from `sigil build`) that nobody reviews, that drift
  from the description the day it changes, and the generator is the thing a review
  can read. They have to sit **inside** `benchmarks/`, and not in a temp
  directory, because a generated file's `import 'commander'` is resolved by walking
  up to `benchmarks/node_modules`, which is the pinned install.
- **"60 commands" is sixty that run.** 4 groups, 5 groups in each, 3 leaves in
  each of those: the 60 leaves are what a user types last, and the 24 groups on the
  way to them hold others and run nothing. The ticket's phrase "across three levels"
  does not say which it meant, and counting leaves is the one that makes "a framework
  that loads every command pays for sixty modules" true.
- **Every leaf imports a stand-in of its own** (`standin.mjs`): 24 KiB of plain
  functions and a table built at load, seeded by the leaf's id so that no two are
  alike (a shared one would be loaded once and the eager apps would pay for one). The
  size is a constant a test holds, and it is a choice, not a measurement of what a
  real command imports: a result says `standinBytes` in its `settings`. Each has a
  `'standin-NN'` string literal, which survives a bundler and is how the module trace
  below counts them.
- **A variant is a framework and a way of writing it, and the way is in its name.**
  sigil three ways (a routed `commands/` from source, the same with a
  `commands.json` per level, and `sigil build` output), Commander, yargs and citty
  each eager and lazy, oclif without and with its manifest. "Lazy" is the deferral each
  framework offers: `subCommands` as functions for citty and the manifest for oclif
  are documented by them; a dynamic `import()` in an action or a handler, for
  Commander and yargs, is the common hand-written pattern and is not in their READMEs
  (Commander documents only stand-alone executables, which are not measured).
  The lazy Commander and yargs apps declare the tree in the entry and put only the
  body in a module, which is how a lazy app is written and means the tree exists
  twice; the eager ones put everything in the module.
- **cac is not measured, and the suite says so in every result and tests the claim.**
  cac matches the first word of the command line against a command name, so
  `db migrate create` is not declarable (`cli.command('db migrate create')` is never
  matched: `db` is). Emulating three levels with flat names would be measuring
  something else. "Where a framework cannot express a scenario, mark it n/a" is the
  epic's rule, and a result competitor needs numbers, so the n/a is a result `notes`
  entry plus a test that fails the day cac learns to match. Commander's
  `executableDir` (a process per level) is likewise not measured; it is a different
  shape from the others.
- **Equivalence is "printed what it is for", not "printed the same text".** Help
  differs by design. `scenarios.mjs` checks: the version; every top-level group's
  name and, where the framework can say it, its description (`describesGroups`; a
  routed sigil app lists names only until a module loads, which is what the suite
  is about); the leaf's description and both its options; exactly the one line a leaf
  prints; and for an unknown command a failure that names the word. The exit code of
  that last one differs and is per variant (`unknownExit`: sigil and oclif 2,
  Commander, yargs and citty 1), because a code is part of what a framework
  promises. `check()` runs every variant through every scenario with output kept
  before anything is timed, and the same function is the test. yargs is given
  `.version()` explicitly: in ESM it looks for a `package.json` from the directory
  holding the `node_modules` it was installed in, which here is `benchmarks/` and
  printed `0.0.0` -- the check found it, which is what it is for.
  The scenarios time one leaf, so `checkEveryLeaf()` also runs all 60 in every app
  before anything is timed (about 700 spawns, 8 at a time). It exists because review
  round 1 found the three sigil apps had 57: the tree had a group called `index`,
  which a routed directory reads as the directory itself and never as a command, so
  `db index *` was silently not there and `sigil check` said "80 commands" with no
  warning. Since SIG-1284 a routed directory called `index` is refused rather than
  dropped, so that tree would now fail to start instead of losing three commands. No
  node in the tree is called `index` now, and a test says so. The built
  app's schema carries no `version`, because `sigil build` reads `package.json`
  and adds the flag itself.
- **Every spawned app sees a home of its own,** under `os.tmpdir()`: `HOME`,
  `USERPROFILE` and the four XDG directories, and the working directory is there too.
  `sigil build` and `oclif manifest` run in it as well. Nothing here can write to
  `~/Library/Caches/sigil` or `~/.cache`, and an app that kept state between runs would be
  measured against its own run's and not whatever the last user left (none of the
  eleven writes anything today; the oclif CLI that writes the manifest did, an
  update check that asked the npm registry, which `OCLIF_SKIP_NEW_VERSION_CHECK`
  now turns off). `NO_COLOR=1` is set because citty writes SGR codes to a pipe and
  the others do not.
- **The module trace is what says whether "lazy" is true.** On a run that is not
  timed, `trace-modules.mjs` is loaded with `--import` and a sync `load` hook counts
  the distinct stand-ins whose source node read (`registerHooks`, node 22.15 and up,
  covers `import` and `require`). It is the same question for an unbundled app and
  a `sigil build` one, which a file count is not (a bundle names a chunk after its
  leaf and nothing else). Each competitor's `notes` carries the count for that
  scenario, and `startup.test.mjs` holds each variant to its `loads`: an eager app
  reads 60 on every scenario including `--version`, a lazy one reads 0 on
  `--version`, the root `--help` and an unknown command, at most 1 on a leaf's
  `--help`, and exactly 1 on a run. Measured: oclif without a manifest is eager (it
  loads every command to learn its flags), with one it is lazy; citty's lazy form
  reads the leaf for `--help` where Commander's does not, because citty resolves a
  command to describe it.
- **sigil's competitor package is `@ttylabs/sigil`, not `@ttylabs/cli`.** The
  toolchain is a devDependency (`link:../packages/cli`, same as the runtime) and is
  what writes the `sigil build` app; its `exports` has no `.`, so `versionOf()`
  could not read a version from it, and the app that runs is the runtime's. Both are
  `0.0.1` and both are this checkout.
- **A run takes about three minutes at full settings** (12 rounds of 3 runs, 36
  samples a command after 2 warmup rounds, and 3 memory runs, for 12 commands and 5
  scenarios), and `--quick` about 25 seconds (both measured on a loaded machine, load 7 to 12). `sigil build` and `oclif manifest`
  are part of the setup and are not timed.

### The footprint stacks are installed with npm, from a lockfile each, and sigil from the tarball a publish ships (SIG-1282)

`suites/footprint/` weighs what a user has after installing sigil and after installing
what it replaces. Every one of these was a choice the ticket left open.

- **npm, not pnpm.** npm is what most users of these packages run, and a flat
  `node_modules` is the tree a user of Commander sees; pnpm's symlinked store would
  have made "files" and "unpacked size" depend on what the store already held. The
  installer is `npm ci` for what is locked, so a version cannot move, and it runs with
  `--ignore-scripts`: none of the stacks has an install script, which is what the
  `installScripts` count says, and running one would time its installer. A stack that
  grows one is a number in the result and a reason to decide again.
- **One directory under `stacks/` per registry stack, with `package.json` and
  `package-lock.json`,** and `suites/footprint/footprint.test.mjs` plus `should pin
  what every footprint stack installs` in `packages/cli/test/cli.test.ts` hold them to
  exact versions and a lockfile whose root says what the manifest says. Nothing is
  generated into the repository: an install happens in a fresh directory under
  `os.tmpdir()` with npm's cache, its user and global config and its registry all set
  inside or to npmjs.org, so `~/.npm` and the machine's `~/.npmrc` are not involved. The
  one `npm ci` cache is shared by the stacks of a run, so a package is fetched once.
- **sigil and the toolchain are packed with `pnpm pack`, not `npm pack`,** because that
  is what `pnpm -r publish` ships: it adds the root `LICENSE` and writes the version
  where `workspace:*` was, and an `npm pack` of `@ttylabs/cli` leaves a dependency npm
  cannot resolve. sigil has no dependency, so it has nothing to lock and its stack is the
  tarball alone. The toolchain is the registry lockfile for `rolldown`, `oxc-parser` and
  `@lydell/node-pty` (`stacks/toolchain`) with four tarballs installed on top with
  `--no-save`, which lands flat: `@ttylabs/cli` and the three workspace packages it
  depends on, `@ttylabs/mcp`, `@ttylabs/pty` and `@ttylabs/sigil`. `the committed
  stacks` asks for the registry versions those manifests ask for and for a tarball per
  workspace dependency, so a bump or a new dependency there fails a test instead of
  installing a second copy, or an unlocked one, or failing the install.
- **The toolchain is reported on its own.** Its rows are labelled a devDependency, it is
  not set against a runtime stack, and its native bindings (25.8 MB of the 35.1 MB unpacked
  on the machine this was written on) are on the platform that ran it: a result is a claim
  about one OS.
- **sigil's size is reported two ways, and the split is in the result.** `packedBytes` and
  `unpackedBytes` are the whole tarball; `codeBytes` is its `.js`, `.mjs` and `.cjs`,
  which for sigil is the runtime in `dist/`. The note on every sigil row lists the tarball
  by part -- `dist/` `.mjs` files, `dist/` declarations, `registry/`, `docs/`, `skills/`,
  and the files at the root -- from `sizeByPart()`, since the ticket asked for the runtime
  `dist/` separately from the whole.
- **sigil's per-subpath cost is `staticGraph()` over the installed copy.**
  `packages/sigil/test/static-graph.ts` is the one definition the ceilings in `dist.test.ts`
  and `scripts/entry-cost.mjs` already share, and it imports only `node:` builtins, so a
  `.mjs` here imports it by relative path and node strips the types. It is given the installed
  `dist/` as its second argument, so what is counted is what was packed and not whatever the
  checkout holds. Nothing under `packages/` changed. The per-component subpaths
  (`./components/<name>`, ninety-nine) and `./internal/*` are not rows: an app imports a
  component one at a time and `./components` is all of them.

### A footprint is a field of a competitor, and the time beside it is an import

The result shape has `timing` required on every competitor, and a footprint is not a time.
Two ways were open: make `timing` optional when something else is there, or put the
weight beside a time that means something. It is the second, and the smallest change to
the shared format: a competitor may carry `footprint`, an object of non-negative integers
with a closed list of keys (`FOOTPRINT_KEYS` in `lib/results.mjs`), and every competitor
in this suite also has the time a fresh node takes to import its entry points. That is
the ticket's "import time", and it is a spawn result, so it has `rss` too. `createResult()`
also takes `from`, a directory with its own `node_modules`, for the version: the stacks are
installed into scratch directories that `import.meta.resolve()` from `lib/` cannot see, and
a version typed beside the code is what `versions.mjs` exists to prevent.

- **`node -e ''` is in every table, and so is `node` running the fixture with nothing to
  import.** The first is the ticket's floor. The second is the same shape as every
  other row (a script file, through the module loader), so the difference between a row and
  it is the import and not also a file read; the two differ by about a millisecond.
  Neither is subtracted: a result is raw, and a report subtracts.
- **The floor and the contenders run with `NODE_ENV=production`,** which React and Ink
  recommend and which the others ignore, and the setting is in the result.
- **What sigil's import time is, and is not.** `main()` loads the parser and the help
  screen through `import()`, so importing `@ttylabs/sigil` and calling nothing is less
  work than importing Commander, which has done its work by the time `import` returns. The
  `import` is the ticket's measure and it is what every `notes` says it is; the
  cold-start suite is where a command is run through `main()`.
- **A scenario's check is that every package a stack installs is imported.** A stack that
  installed seven packages and imported one would be weighed as seven and timed as
  one: `should import every package a competing stack installs, and nothing it does not`
  fails on that. A contender also runs once, with its output kept, before anything is
  timed, so a command that fails at once is not the fastest. And the walk of
  `node_modules` is checked against the hidden lockfile npm writes (`readInstalled()`):
  a package one of them has and the other does not is a footprint that is wrong, and
  `run()` throws.

### What a footprint counts, and what it leaves out

- **`packedBytes` is the tarballs, from the registry's own `content-length`.** A
  `HEAD` of registry.npmjs.org answers without one, so `remoteSize()` is a `GET` that reads
  the header and drops the body. It is the sum over the hidden lockfile, a package at a
  time, so a package that is in the tree twice counts twice, like its files. A local
  tarball is its file's size. A package with no `resolved` is refused and not counted as
  nothing. The first version of the sum was `total += await size(url)` from eight
  workers, which reads `total` before it waits: yargs, fifteen packages, weighed 14,982
  bytes, which is one of them. It is `should not lose a size to the packages being read at
  the same time`, sabotaged back to that line.
- **`unpackedBytes` is apparent size, not disk blocks.** Blocks depend on the filesystem
  and its cluster size, which is a fact about the machine and not about the package, and
  `files` is there for a reader who wants to multiply. Symlinks are skipped (`.bin`'s
  shims are not the package's own bytes), and so are `.bin` and `.package-lock.json`.
- **`packages` counts a nested copy again.** The count of packages is `node_modules` entries
  with a manifest, wherever they are, which is the number npm reports as "added N packages".
  It is a count of what is on disk and not of distinct names, which is the figure a
  reviewer of a dependency tree is afraid of.
- **`installScripts` is `preinstall`, `install`, `postinstall` or a `binding.gyp`,** which
  is the rule npm uses for `hasInstallScript`. The ticket asked "yes or no"; a count says
  that and which stack it was.
- **The registry is asked at bench time,** which is the only part of this suite that is
  not repeatable offline, and it is the part that cannot move: a tarball at an exact version
  does not change. A run without a network fails at `npm ci` and says so; the suite's
  end-to-end test is skipped with `SIGIL_BENCH_OFFLINE=1`.

### The components suite: one fake terminal for everyone, and the differences are reported (SIG-1281)

`suites/components/`. The epic's rule is that each package is used the way its README
shows and the work is checked before it is timed; what a component suite adds is that
the libraries draw on a terminal, so there has to be one, and they do not do the same
work, so what differs has to be said.

- **The terminal is a counting sink that claims to be a TTY, and it is the same one for
  every library.** `fake-tty.mjs`: an output stream that counts bytes and writes and
  keeps nothing unless a check asks (`retain`), and an input a script types into, one
  read per key. sigil is given a `Terminal` built over the same two streams with
  `createTerminal()` from `@ttylabs/sigil/terminal`, with a stub `proc` for the reason
  `createTestTerminal()` records. `createTestTerminal()` itself is not used for the
  timed runs: it writes into a `Screen`, and the cost of the model would be in sigil's
  number and in nobody else's. No competitor needed a real pty -- ora, cli-progress,
  Inquirer, Clack, Enquirer and prompts all ran against the fake through the option their
  docs name -- so `@ttylabs/pty` and Bun's terminal are not used here.
- **`@ttylabs/sigil/testing`'s `Screen` cannot read what the competitors write, so the
  checks replay with `replay.mjs`.** `Screen` throws `unmodelled sequence` for `CSI G`
  (ora, Inquirer), `CSI D` (Clack) and `ESC 7`/`ESC 8` (cli-progress). `replay.mjs` is the
  smaller thing a check needs, cursor moves and erases over rows of text, and it skips
  what it does not know rather than throwing. It is not a second `Screen`: it has no
  graphemes, no wrapping model and every cell is one column, which is true of what the
  scenarios print. `KEYS` from the testing subpath is used for the key bytes and
  `strip()` from `@ttylabs/sigil/ansi` for reading colour off.
- **Colour is truecolor and is held while anything draws** (`competitors.mjs`).
  `FORCE_COLOR=3` has to be in the environment for the imports, because most stylers
  decide there, **and** for the drawing, because cli-table3 decides when it draws -- found
  by putting the environment back after the imports and seeing its table come out plain.
  `withTruecolor()` puts it back afterwards, so the suites that run after this one in
  `scripts/run.mjs`'s one process, and the spawn scenarios here, are not given it. A
  library another suite imported first keeps what it decided then, which is why every
  check that depends on colour reads the output (`assertColoured()`) and fails rather
  than measuring something else. cli-progress and `console.table()` draw no colour by
  default and are not asked to; sigil's bar is coloured, and the note says so. The table
  check asks it of both cli-table3 rows and of sigil's, since cells are compared without
  colour and a plain table would otherwise pass. `TERM=dumb` is lifted while colour is
  held, because kleur, which `prompts` draws with, is off under it whatever `FORCE_COLOR`
  says.

  **chalk is the exception to "fails rather than measuring something else", found by
  SIG-1351.** ora draws its frame with chalk's default instance, whose level is decided
  when chalk is first imported, and the primitives suite imports chalk too, without
  forcing colour, since it builds instances of its own. So in a run of both from a pipe --
  the 2026-12-20 baseline, and the first run of the Benchmarks workflow -- chalk had
  settled on no colour before ora was loaded, and ora drew its spinner plain while sigil
  drew it cyan: 35,979 bytes on a terminal where a run of this suite alone wrote 45,989,
  ten bytes a frame. The spinner check passed, because the mark ora settles on is
  log-symbols' and was coloured, so the output as a whole had colour. Both halves are
  fixed: `forceTruecolor()` sets the level of the chalk ora resolves while it is held, and
  the spinner check reads the first frame for colour as well as the whole. A run of only
  this suite and a run of every suite now agree on every byte in it, checked by
  comparing the two run files.

- **A thousand updates are a thousand paints where the library can paint them.** ora's
  `text` setter only stores a string and paints from a timer, so the scenario calls
  `render()`, which its README documents as "manually render a new frame", after each
  assignment; sigil paints from its setter. cli-progress has no such call: it paints from
  a timer, and nothing in its options paints on every update, so it writes the first frame
  and the last and the result says so in each side's `notes`. That is a difference in
  work, reported with the bytes and writes of each side, and not a reason to emulate a
  paint per update by calling its internal `render()`. `discardStdin: false` is set on
  ora because its default attaches to the real `process.stdin` of whoever runs the
  benchmark when it is a terminal; ora also hooks `process.stdout` and `process.stderr`
  while it spins, which is part of what it costs and is left in. `isEnabled` is the fake
  stream's `isTTY`, because ora otherwise asks `is-interactive`, which says no under `CI`
  or `TERM=dumb` whatever the stream claims: `spinner-tty` then failed its check in CI,
  and without the check would have timed ora's pipe mode.
- **The pipe scenarios assert the documented rules, so a change in either library is
  noticed.** sigil writes a line per spinner change and a line per ten percent of a bar;
  ora writes the start and the end, and cli-progress writes nothing unless
  `noTTYOutput` is on. `verify()` takes `isTTY` and the pipe scenarios are checked
  against those rules before they are timed, as the terminal ones are against the screen
  they leave, so a library that stopped writing them fails the run rather than being
  timed doing less. The opposite of normalizing them away.
- **The table has no bordered row for sigil, and says so.** `table()` is written for a
  build tool's log and has no `border` option, so a bordered table is not-applicable and
  is not emulated. The like-for-like row is cli-table3 with the borderless recipe from its
  own README; cli-table3 with its default borders is in the result as a second row, and
  `console.table()` is the floor. Each side gets the same rows in the shape it takes:
  arrays for sigil and cli-table3, objects for `console.table()`, which needs keys to
  print headings, built before the timed call. The check reads the cells back out of
  each output -- escape sequences stripped, box drawing read as a gap, split on
  whitespace -- and compares them, in order, with the data: content and not bytes. Cells
  hold no spaces and no box-drawing character so that a cell is one token;
  `console.table()` quotes strings and adds an index column, and its row says to take
  both off.
- **A prompt's figure is the one the contender reports, through tinybench's own
  `overriddenDuration`, so the harness needed no change.** A prompt call is setup, the
  thing being measured and a teardown, and only the middle is the figure. tinybench takes
  `{ overriddenDuration, overriddenIterationCost }` from a task: the first is recorded
  as the sample and the second is what the time budget is spent on, which is the whole
  call. Without the second, a prompt that takes 5 ms and reports 0.05 would be run two
  hundred times to fill the budget. The terminal is built before the clock starts: a
  terminal is the app's and not a prompt's, and building sigil's costs sigil alone.
- **"First frame" is the first write that holds the question, not the first write.**
  A prompt writes a cursor escape before it draws, and that is not a frame; the question's
  text is the thing the user has to see, so `waitForText()` resolves on the write that
  holds it. It has to arrive inside one write, which a word on a line does. The prompt is
  then answered with its defaults rather than cancelled, and that is not timed.
  Cancelling is a different thing in each library -- and Enquirer's Ctrl-C throws
  `ERR_USE_AFTER_CLOSE` on node 26, because its keypress handler pauses a readline
  interface the same keypress closed, as an unhandled rejection; its Escape takes
  half a second to resolve.
- **"Answer" is the first key until the value.** Keys are one read each with two turns of
  the event loop after, for every library, so what differs is how long each takes to act.
  The same typed keys have to give every library the same value (`select` moves down 25
  and takes the 26th of 200; `multiselect` toggles the 4th, 12th and 33rd; `confirm`
  types `n`), which `verify()` asserts before anything is timed. Enquirer answers with
  a choice's `name`, so the name is the index and its answer is mapped back; Clack
  refuses an empty `multiselect`, so the teardown picks one before Enter. Each
  library draws different things and the figures include that: they are the cost of the
  prompt, not of an agreed picture, and the first-frame bytes are not compared.
- **A note is a claim about how sigil works, and it was read against `main` after SIG-1338
  and SIG-1339 (SIG-1343).** Those two builders were told not to edit `benchmarks/`, so the
  notes were left as they were. Read one by one: the progress note said sigil `paints a frame
  on every update`, and since SIG-1338 an update that would draw what is drawn is not a frame
  (`appearance()` in `progress.ts`), so it, `progress.mjs`'s header and the README's "what the
  suite has found" bullet say what is true now -- a frame when what it would draw (the label, the cells, the percentage, the
  rate and time left, which this scenario does not show) differs, 120 updates of a thousand wrote anything for a forty-cell bar, measured
  by counting writes after each `current` assignment (121 frames with the one the constructor
  draws, which is fewer than the "about a hundred and forty" `progress.ts` and the runtime's
  SIG-1338 entry said -- not touched here, outside `benchmarks/`, and corrected by SIG-1351). The bytes and the writes the notes
  quote (1,833 in 126) are the same on both sides of that change, which SIG-1338 checked, so no
  figure moved. The spinner notes stay: a spinner still draws every update, and the ticket's
  paint-only `setText` is about layout, which no note mentions. No note in this suite says a
  `select()` draws hidden rows -- the prompt notes describe the keys and the choices, and the
  only sentence near it, `past a page of any library's list`, is still right -- so SIG-1339
  changed nothing a note says. The baseline holds the old progress note, and `bench:report` prints it; it is not
  re-recorded in this ticket, because a note is a claim and not a measurement and the
  README's table quotes figures and not notes. The table's timings for the spinner, the bar and
  `select` are from before SIG-1338 and SIG-1339 and are stale until the next recording;
  the bytes and the writes it quotes are not.
- **Import cost is the entry a README names, from an ES module.** sigil is imported by
  the component's subpath, which is how `sigil add` copies and how an app imports one,
  and not through the root. `@inquirer/prompts` is the umbrella package its README leads
  with (its individual packages are cheaper and are not what is measured).
  cli-progress, Enquirer and prompts are CommonJS and pay node's interop. An empty file
  is the floor of every group. A fixture checks that what it imports is a function, so a
  package that failed to load fails the run and is not the fastest.
- **A competitor too new for pnpm's release-age policy is pinned to an older version, and no
  exclusion is ever added.** `@inquirer/prompts` 10.0.1 (and the packages under it) was
  published the day before and pnpm refused it, so it is pinned to 9.0.0, the newest
  version that passes; `minimumReleaseAgeExclude` switches off a supply-chain safeguard
  and stays out of `pnpm-workspace.yaml`. Move the pin when a newer version is old enough.
- **Not covered, and why.** sigil's `tasks()`, `log`, `data-table` and the other
  components have no counterpart among these libraries. `dotenv`, `debug` and string
  utilities are the primitives suite's. Bytes written is in a note and not in
  the `bytes` field the TUI suite added (SIG-1280): that field is a summary of one sample
  per timed iteration, while this is one count from one untimed run, with the number of
  writes beside it. A prompt's frame bytes are not measured.

### The TUI suite: one process per contender, and the frames both sides are asked for (SIG-1280)

`suites/tui/` is sigil's renderer against Ink 8 and React 19. What was decided, in the
order a reader meets it.

- **Every contender of every scenario runs in a process of its own, once per round,
  and tells its samples to the parent** (`child.mjs`, `rounds.mjs`). React reads
  `NODE_ENV` when it loads, so its production and development builds cannot both be
  measured in one process, and Ink's heap, JIT and timers stay out of sigil's. The
  parent pools every round's frames for the summary and keeps each round's median in
  `rounds`. That is why the suite does not use `lib/bench.mjs`, which times calls in
  the process it runs in, or `measureSpawn()`, which times a process and not what is
  in it; `runOnce()` from `lib/spawn.mjs`, which builds the environment with `childEnv()`, is
  what it spawns with, and `first-frame` uses neither: it spawns on a pty. A
  child prints one `TUI_BENCH ` line and exits itself, because Ink leaves handles
  behind a frame loop. `should load the %s build of React` pins that `NODE_ENV`
  reaches React: the build is told by `React.act`, which only the development build
  exports, and not by the module cache, because node loads both files of
  `react/index.js` to read the names it exports.
- **Ink is four contenders: production and development, incremental on and off.**
  Production is what `NODE_ENV=production` gives a deployed app and is the
  headline; development is `NODE_ENV=development`, the build an unset `NODE_ENV` gives, which was every figure quoted
  from SIG-290 to SIG-933, and costs Ink about a third of its frame. The static render
  has two, since `renderToString()` has no incremental mode. sigil is told
  `NODE_ENV=production` and does not read it.
- **The harness gained two optional fields, `bytes` and `allocated`**, because the
  ticket makes bytes written a first-class column and the format had nowhere to put it.
  They are summaries like `timing`, on any result. Nothing else about the format moved,
  so `schema` is still 1: a result written before this has neither and validates.
- **Every contender is asked for the same colour: truecolor.** `FORCE_COLOR=3` for
  every child, where `docs/ink-opentui/run.sh` ran Ink piped and so uncoloured apart
  from the strings it was handed. Ink's own bold now paints, as sigil's does. The
  stress frame still hands Ink chart strings that carry their colour and sigil the
  uncoloured set (SIG-933, kept as it was): a `text` paints no escape sequence, so
  sigil's bytes differ from Ink's by that colour and nothing else. Measured with
  the chart colour level made a parameter, Ink's frame is 15,973 bytes coloured and
  15,661 uncoloured (2%, incremental 11,248 and 10,948) and 3.3 against 3.2 ms (3%), so
  the two sides' bytes and times can be read as comparable to that much, and the
  result's note says so.
- **The frames are proven alike before they are timed, and that is a test**
  (`verify.mjs`, SIG-933's check made a function). sigil's screen is read from the
  test terminal in this process and Ink's from a child in the configuration that will
  be timed, replayed through `createEmulator()` from `@ttylabs/sigil/vt` with a line
  feed mapped to a carriage return as a terminal's output processing does. `Screen`
  from `@ttylabs/sigil/testing` throws on the `CSI G` Ink writes. The static tree,
  the update and the scroll are compared **row for row, exactly**. The stress frame
  cannot be: its panels put a title on the border in sigil and a row inside it in Ink,
  the `DataTable` has a sort indicator, a pointer and a scrollbar, and it fits one
  row more than Ink's panel, so the chart panels are compared as their words and
  numbers (spaces and rules taken out, which is what SIG-933 compared) and the table
  row by row after what the `DataTable` adds is taken off, for at least 40 rows. That is
  looser than "the same screen" in two ways worth knowing: the rules and border glyphs
  are taken out even where they are the chart's axis, so a missing axis is not seen, and
  whitespace is collapsed, so the columns' alignment is not compared (the two tables
  align their headings differently today). The curves, the bars, the numbers and the
  row order are compared, and swapped chart rows were caught. `first-frame` is the
  exception to the whole paragraph: it checks that its heading arrived, and not the
  screen. sigil's frames are read in this process through a test terminal and are timed
  through `countingTerminal` and `view.frame()` after a `settle()`, which is not the same
  path; `should draw something in every timed %s frame` pins that the timed path draws,
  which a `settle()` that was too short would not.
  Sabotaged four ways, each caught: Ink given 41 rows (SIG-933's own defect), the
  update on the wrong row, sigil scrolling two rows, and the gutter missing from
  Ink's scroll rows.
- **`allocated` has a floor.** Reading `getHeapStatistics()` allocates (two reads with
  nothing between them differ by 0.2 to 0.35 MiB), and each frame sample is one read
  pair, so it is in every frame's figure on both sides, and Ink's window also spans the
  2 ms wait that gets past its throttle, which allocates a timer. The static render
  batches 50 calls and is clear of it. The column compares contenders and does not
  measure an allocation smaller than its floor. Reading it that way is recorded in the
  README and the notes, and was not engineered away: subtracting a floor would be a
  second thing to defend.
- **The timer is the change and the frame it causes, and it begins before the
  change.** For the update and the scroll sigil times `change()`, the microtasks it
  schedules and `view.frame()`; Ink times from the state update to `onRender`, which
  it calls after writing. Both are the whole of what an update costs, and neither side's
  timer begins after the work started. The stress frame is `measureFrames()` from
  `examples/system-monitor/stress/`, imported and not copied, with its opt-in
  `timeWrites`: the machine's reading is taken outside both timers (the feed is
  nobody's cost), and the timer starts at the write of it, so sigil's signal writes, the
  effects they run and the frame are inside, as Ink's state update, React's reconcile
  and the frame are inside its. That was not so at first: `measureFrames()` is SIG-290's
  budget instrument and times the frame alone, which left sigil's effects outside a timer
  that had React's reconcile inside, in sigil's favour. The cost of it measured at
  nothing the noise would not hide (2.3 to 2.5 ms either way), and it is what the
  fairness rule says whatever it costs. The default is unchanged, so the budget's numbers
  are, and the option needs a workload that splits `step()` into `produce()` and
  `apply()`, which `createStress()` now does. `should time the effects a reading runs, and
  not only the frame it causes` pins it with an effect that takes 25 ms (5 until SIG-1331), and fails if
  `t0` is taken after the write.
- **`incremental-update`: sigil holds a `State` per row, Ink memoizes the rows.** One
  counter changes in one row in view, at the 21st of 500, in a box that clips. React
  re-renders only the row whose props changed, the standard answer to a long list, and
  Ink is not handicapped by a row re-render of 500. Ink's clipping box needed a
  `flexShrink: 0` column inside a box with a fixed height: Ink gives every child a
  `flexShrink` of 1, so five hundred rows in a box forty tall were squeezed into it, most
  of them to no height (it drew every thirteenth row), and the header went with them.
  That is a fact about Ink's defaults and the reason the scenario's equality test
  compares the whole screen.
- **`list-scroll`: each side uses its idiomatic virtualization.** sigil's `ListView`
  builds only the rows in view and is scrolled by its scroll box (`scrollBy()` on the
  control's viewport), with no scrollbar. Ink has no list component, and the windowing
  pattern is the offset in state and the slice in view. Ink's rows carry the two-cell
  gutter a `ListView`'s pointer column occupies, so that the screens are the same.
  sigil's first runs were slower than Ink's slice on this scenario, and so was the
  2026-12-20 baseline: 542 µs a frame against 447 (SIG-1341). SIG-1344 is what moved it --
  a canvas that follows its content is laid out from what the last frame kept, so a
  one-row scroll no longer places every row of the window again -- and the baseline
  recorded after it, on another machine, has sigil ahead of Ink (the README's table
  says by how much). Nothing here was tuned to it.
- **`first-frame` runs on a pty, through `@ttylabs/pty`, with the environment pinned** (`link:../packages/pty`),
  because `runApp()` refuses a pipe and Ink's alternate screen wants a terminal, and
  Bun's `terminal` is not available under node. The clock starts before `spawn()` and
  stops at the first chunk whose visible text holds the frame's heading. Both sides
  call their framework as its README does (`runApp(App)` with its defaults, which
  also asks the terminal what it is, and `render(<App />, { alternateScreen: true })`),
  and end themselves 150 ms after, so a memory run reads a process that exited. Peak
  RSS is read by `lib/rss-preload.mjs` on separate runs, which works under a pty
  because node-pty starts the child as ours. `bytes` is everything the process wrote. The
  pty lays the child's environment over the shell's, and Ink reads `CI` and
  `CONTINUOUS_INTEGRATION` to decide it is not interactive, which on a CI runner made
  its first frame wait for the unmount (281 ms against 126 to 143, with nothing
  failing): the children are given truecolor and no `CI`, as the frame scenarios'
  are, and `should run a contender the same whether or not the shell is in CI` pins it.
- **Not here: OpenTUI, `charts-only.mjs` and blessed.** OpenTUI's renderer is native
  Zig behind FFI, so it left the formal set (SIG-1275) and went with the directory;
  what it measured is in `docs/history/a-full-screen-performance-budget.md`. The
  chart-drawing-alone script measured sigil's chart functions and not Ink, and
  `examples/system-monitor/stress/benchmark.js` still measures sigil's live-chart
  frame. blessed 0.1.81 and neo-blessed 0.2.0 **run on node 26.15.1 unpatched**
  (a box on a fake stream writes 217 bytes), so nothing excludes them; they are
  not in this PR, and what a fair row for each would be is a `list` for the update and
  the scroll and nothing for the static render and the stress frame, which they have
  no string renderer or table for. It is a follow-up and not a gap in what ships.
- **The stress frame depends on `examples/system-monitor/stress/`** for the machine,
  the workload and `measureFrames()`, imported by path from the repository root and not
  copied (one definition per function). A change to that directory moves this
  scenario, and `examples/system-monitor/test/stress.test.js` is the budget on the same
  frame.

### One command runs every suite, and one file says where it ran (SIG-1283)

`pnpm bench` is `scripts/run.mjs`, extended and not replaced. It runs the suites in
`SUITE_ORDER` (`lib/run.mjs`), writes **one** file, `results/<yyyy-mm-dd>-<host-hash>.json`, and
`pnpm bench:report` and `pnpm bench:summary` read it. Why each part is shaped as it is:

- **A run is a file of results, not a new kind of result.** `validateRun()` holds each entry
  to `validateResult()` and adds only what a run is: one host hash, one pair of dates, which
  suites, whether it was `--quick`, and that every result ran on one machine at one commit. It
  does not copy the machine block up, so a run has no second spelling of the hardware to
  disagree with the first. The report reads the machine from the first result and the load
  from all of them, as a range, because a run is minutes long and a load average read once
  would be a claim about the first second.
- **The order is written down and a suite that is not in it is refused.** The directory listing
  is alphabetical, which put the five-minute `tui` suite in the middle and `smoke` last. The
  order is cheap suites first and `tui` last, so a run that is stopped early has lost the least.
  A new suite directory fails `orderSuites()` until somebody places it, and a test holds
  `SUITE_ORDER` to the directories there are.
- **A run is saved after every suite, so a run stopped early keeps what finished.** The first
  version held every result in memory and wrote once, after the last suite, so a failure or a
  Ctrl-C in `tui` lost every suite before it, `footprint`'s npm installs included -- the opposite
  of what the order above is for, and a step back from the file per scenario it replaced (review
  of #1291). `runSuites()` writes the suites finished so far to `<name>.partial.json` after each
  one and the whole run to `<name>.json` after the last, then removes the partial file. A partial
  file is a valid run whose `suites` lists what finished, so `bench:report` reads it as it reads
  any run; `bench:summary` refuses it, as it refuses a `--quick` run, because an interrupted
  `bench:baseline` leaves one in `baseline/` and the README must not quote it. `pnpm bench`
  refuses to start when either name is taken, for the reason it refuses the first. The
  `.partial` name and not the name of a run of just those suites, because that name can be a
  separate run somebody kept, and removing it at the end would delete their file.
  The partial file is git-ignored, because `bench:baseline` writes it into `baseline/`, which is
  tracked: as an untracked file there it made `git status` non-empty, so `describeRevision()`
  recorded `dirty: true` on every result after the first suite. The first baseline (#1294) said
  so for 89 of its 90 results and was recorded again. Ignoring it rather than teaching the dirty
  check to skip the run's own file keeps that check one `git status`, and keeps an interrupted
  run's partial file from being committed by accident.
- **A run is written as the formatter leaves it, so recording a baseline and committing it is
  one step (SIG-1342).** `writeRun()` wrote `JSON.stringify(run, null, 2)`, and oxfmt puts a
  short array on one line (an object stays as laid out, `objectWrap: preserve`), so a fresh `baseline/*.json` failed `pnpm check`'s format
  step and #1294 needed a second commit that only ran the formatter. `writeRun()` now passes the
  text through the repository's own oxfmt (`lib/format.mjs`), by standard input with
  `--stdin-filepath` and the root `.oxfmtrc.json` named explicitly -- no file is written twice,
  nothing depends on the working directory, and an `--out` outside the repository is formatted by
  the same rules as one inside it. The other option, putting `baseline/` on the formatter's ignore
  list, was refused: it leaves a 430 kB committed file that the rules every other JSON file is held
  to do not cover, and its diffs would be whatever `JSON.stringify` makes of the next run.
  oxfmt is a devDependency of the root and `benchmarks/` is a pnpm root of its own, but it cannot
  run without the repository around it (it times the repository's `dist/`), so the formatter is
  resolved from the repository root and `scripts/run.mjs` calls it once before the first suite:
  a run is minutes of work and a missing formatter is found out then and not at the end. A
  formatter that fails after that point (a `pnpm install` in the checkout mid-run) does not
  throw away the suites: `writeRun()` writes the `JSON.stringify` text with a warning, because an
  unformatted file costs one `pnpm fmt` and a lost run costs the run. The
  partial files are formatted too, which costs about 40 ms each and keeps one writer. Pinned
  two ways in `run.test.mjs`: a written run passes `oxfmt --check`, and every file in
  `baseline/` read and written back is byte-identical, which is the committed baseline
  agreeing with `writeRun()` and not only with itself. `writeResult()`'s per-scenario files
  are still `JSON.stringify`, because `results/` is git-ignored and nothing checks them.
- **The file name is the date and a hardware hash, and a part of a run does not take the whole
  run's name.** `hostHash()` is the first eight hex digits of a SHA-256 over the OS, the
  architecture, the CPU, the cores and the memory, which are the fields the file prints anyway. The
  host name was in it at first and is out: a hash of a short, guessable string is a way to confirm a
  guess, host names carry their owner's, and the baseline is committed. The cost is that two identical
  machines share a hash, which is right for numbers that are about the hardware and wrong only for
  a second run on one day, which is refused by name. No host name or user name is written to
  the file or the report. `findHomeDirectory()` asks each result as it arrives, and `writeRun()`
  asks the run, whether the home directory is in any string, with slashes and case folded, because
  a Windows path is `C:\\Users\\x` in JSON text and `C:/Users/x` in half the tools that print one.
  A home of one segment (`/root`, `/app`) is not asked either, since it names nobody and as a substring
  it matched `/app` in a footprint note and `/sigil` inside `@ttylabs/sigil`; the match starts and stops at a
  path boundary, so `/home/ci` is not `/home/circleci`. What it does not catch: a Windows 8.3 short path
  (`C:\Users\RUNNER~1`), a symlinked home spelled by its target, and a result whose strings the call in
  `scripts/run.mjs` never reaches (the call itself is three lines of glue with no test of its own; the
  function it calls is tested). A run is also checked whole by `writeRun()`, and `validateRun()` holds
  `host` to `hostHash()` of the first result's machine and every result to one OS, architecture,
  CPU, core count, memory and node.
  The host name is deliberately not asked: nothing writes it, and a name as short as `linux`
  or `node` matched the machine block of an ordinary run and refused it after twenty minutes of
  work. A `--quick` run is `-quick` and a run of some suites names them
  (`-smoke+tui`), so that a ten-second check does not stand in the way of the long run
  that follows it. A name that is taken is refused **before the first suite**, not after the
  last, and `--force` replaces it. `pnpm bench:report` with no file reads the run whose
  `startedAt` is last (`newestRun()`), and skips a file that is not a run: `results/` is ignored and
  persists, so it may hold the per-scenario files an older `pnpm bench` wrote, which sort after every digit.
- **The stale-build guard compares modification times, and it has limits that are written down.** For each
  package `package.json` links (`cli`, `pty`, `sigil`; a test holds the list to the manifest)
  the newest file under `src/` must not be newer than the newest file under `dist/`, and `dist/` must
  exist. It runs after the suite names are checked and before anything is timed. Chosen over a content
  hash because it needs no stamp that the build does not write, and over asking turbo
  (`turbo run build --dry=json`) because that is a second tool with its own cache
  semantics inside a directory that is a pnpm root of its own. What it catches is the case that
  matters: a branch switch rewrites the `src/` files that differ, and `dist/` is ignored by git
  and stays as the other branch built it; an edit after the last build is the same. What turbo does
  with a cache hit was measured both ways, because the first measurement was only half of it. With
  `dist/` **deleted**, `turbo run build` answering `FULL TURBO` restores the files stamped with the
  time of the restore. With `dist/` **present** and a `src/` file only `touch`ed, it answers
  `FULL TURBO` and leaves the `dist/` files with their old times, so the refusal comes back. That is also
  what a branch A, then B, then A without a build does: the content is A's again, `dist/` is A's,
  and the `src/` times are newer. So the message says to run `pnpm build` and, when that changes
  nothing, to delete the named `dist/` and build again, which was run through and works. Its
  limits: it looks at `src/` and not at `package.json`, `tsdown.config.ts`, a generator or a
  `sigil.json`, which also decide what a build is; a branch switch that only deletes `src/` files moves no time
  and passes; a file in `dist/` that is newer than the build (a `.DS_Store`) makes a stale
  build look current; and a stray newer file under `src/` is a false refusal. The `revision`
  recorded in the run (the commit and `dirty`) is what says which tree it was, and nothing here
  checks it against `dist/`. `dist/` of a package nothing links is not looked at. The
  spawned `run.mjs` tests in `scripts/` go through the guard too, so `pnpm test` in `benchmarks/` fails with
  its message after a `src/` edit until the build is current, which is the guard working.
- **The report puts sigil first and states what the ratios are to.** A row is sigil's when its
  package is under `@ttylabs/`, and the first such row in a scenario is the reference, so
  `startup`, which has three sigil rows, is compared to the first of them and the table says so
  under it. A scenario with none (the footprint of competitors, say) is compared to its first row
  and says that no row is sigil's. The ratios are of the median and the p95 times only; a ratio above `1.00x` is slower and below is
  faster, and no size has one. Sigil's own other rows are not "competitors" in the summary, which
  names the fastest and slowest row that is not sigil's, and a scenario with no sigil row
  gives no ratio at all rather than `(-)`. A column appears only when a row has
  the field (`rss`, `bytes`, `allocated`, each `footprint` key), so a scenario with none of
  them has no empty columns.
- **The README's table is written, never typed, between two markers.** `pnpm bench:summary`
  replaces what is between `<!-- bench:summary:start -->` and `<!-- bench:summary:end -->`
  from the one run in `baseline/`, and `--check` is how a reader or a test finds it out of date.
  It refuses a `--quick` run, and it prints the machine, the date, the commit and the suites
  above the table, so a quoted number says where it is from. The baseline directory is committed
  and `results/` is not, and what is in the README is the one baseline the project quotes.
- **No baseline is committed by the ticket that added the command.** A baseline is recorded on a
  quiet machine with the command in the README, which was not available while other work was
  running on the one that wrote the code; a number from a loaded machine is worse than none,
  and the README says so where the table will be. The unit test uses
  `lib/fixtures/run.json`, whose hardware is `Fixture CPU 9000` and whose numbers are made up.
- **There is no benchmarks page on the website, and no scheduled CI job records numbers.** A
  public comparison is outward-facing and its wording needs the maintainer, so a page waits for the
  numbers to be reviewed; a shared runner's noise is larger than the differences being measured,
  and a number a scheduled job wrote would be quoted without anybody having looked at it. Both are
  decisions and not omissions. The correctness tests (`pnpm test` in `benchmarks/`) have run in
  normal CI since, as the `benchmarks` job in `test.yml`, which gates on the harness and records
  no number. A run that records numbers can be started on a machine of the project's own, by hand,
  which is the entry below.

### A benchmark run is started by hand, on a machine that is only running it (SIG-1351)

`.github/workflows/benchmarks.yml` runs `scripts/run.mjs` on the self-hosted x64 Linux machine
and hands over the run file and its report. It is the entry above's refusal of a scheduled job kept
rather than reversed: what that refusal is about is a number nobody chose to record, from a machine
whose load nobody knows, and this is neither. How it is shaped, and why:

- **`workflow_dispatch` and nothing else.** A push, a pull request or a schedule would record a
  number nobody asked for, and this file must not be a way for a fork's pull request to reach a
  self-hosted machine, which runs a job on the machine itself rather than in a fresh VM. The trigger
  keeps this workflow off a fork and does not keep a fork off the machine: a fork's pull request can
  carry a workflow of its own that names the labels, so approving a fork's run means running it here
  unless its diff leaves `.github/` alone. What refuses it is the job-started hook on each runner
  (SIG-1401), in `packages/sigil/src/testing/AGENTS.md`. GitHub offers the button only for
  a workflow on the default branch, so a change to the file is tried after it merges. Two inputs: the
  suites, separated by spaces (empty runs every one, in `SUITE_ORDER`), and `--quick`, for seeing
  that the machine can run them before the long run.
- **`[self-hosted, Linux, X64, bench]`, and the run refuses a machine that is doing something else.**
  The machine has three runners registered, like the Mac mini, and `test.yml`'s Linux self-hosted
  entry is switched off, so today nothing else lands there -- but a run timed beside another job is the
  loaded-machine number the README warns about. Each job runs in a `Runner.Worker` process of its own,
  so the first step counts them and fails when there is more than its own. It is checked once, before
  the checkout; a job that starts beside it later is not seen, which is what the load average each
  result records before and after its suite is for. `concurrency: benchmarks` keeps two dispatches
  from overlapping each other.
- **Node 26, which the 2026-12-20 baseline was recorded on**, so a new baseline differs from it by the
  machine and the code and not by the runtime as well.
- **The build is the five packages the `benchmarks` job in `test.yml` builds, and a test holds the
  two lists equal.** That job is the one that fails when a suite starts to read a package the list
  lacks, so it is the list's guard, and a second copy that could drift from it would be the one that
  silently ran against a stale `dist/`. `should run the benchmarks by hand, on the x64 Linux machine,
  over what the tests build` in `packages/cli/test/cli.test.ts` also holds the trigger, the runner
  labels and the job limit, and the existing workflow guards apply to the new file as to the others:
  every action pinned, pnpm installed into `runner.temp` (SIG-1139), no expression inside a run
  block, no secret.
- **The run is written to `$RUNNER_TEMP/bench`, uploaded, and committed by nobody.** Not to
  `baseline/` or `results/`: the artifact is exactly the run file and its report, and a job that
  wrote into the checkout would be a job whose output is a dirty tree. Committing from a job is a push
  with a token that can write, which nothing here has needed, and a baseline is a file somebody reads
  before it is quoted. So recording one is three steps on a checkout: the run file into `baseline/` in
  place of the old one, `pnpm bench:summary`, and a commit of both. The report is also written to the
  job summary. The upload is `if: always()`, so a run that failed in its last suite still hands over
  the `.partial.json` of the ones that finished.
- **The free-space report of `test.yml`'s self-hosted jobs runs at the end** (SIG-1313), since the
  footprint suite installs into scratch directories and the machine's disk is shared with its other
  runners.
- **120 minutes.** The 2026-12-20 run took 15 minutes on an 18-core laptop, `tui` most of it; 120 is
  room for a slower machine, and a hang frees the runner in two hours rather than GitHub's six
  (SIG-1254).
