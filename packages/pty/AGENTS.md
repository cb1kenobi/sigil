# `packages/pty` — deliberate decisions

These are the decisions about this directory. Claude Code loads this file when it
works with files here; other agents should read it before changing anything in
this area. The root [`AGENTS.md`](../../AGENTS.md) holds the rules that apply
everywhere and still applies in full.

## Deliberate decisions — do not "fix" these

### A pty package, outside the zero-dependency core (SIG-336)

SIG-288 settled how a child gets a pseudo-terminal and deferred building it until
the terminal element (SIG-287) could say what it needs; the measurements are in
[`docs/history/a-pty-package-outside-the-zero-dependency-core.md`](../../docs/history/a-pty-package-outside-the-zero-dependency-core.md),
and what the element needs is under "What a child sees, and what a pty has to match"
in `packages/sigil/src/vt/AGENTS.md`. This is the build. `src/spawn.ts` is `spawn()`
and everything both runtimes share, `src/node.ts` and `src/bun.ts` are the two
backends, and `src/emulator.ts` is `spawnInEmulator()`.

- **A package of its own, because node-pty is native code.** The config stores'
  reasoning, for the same constraint: an app that never runs a child under a
  terminal pays nothing, and `@ttylabs/sigil` stays at zero dependencies. It
  takes `@ttylabs/sigil` as a peer for `whichSync()`, for the emulator's types and for
  `writeFromChild()` and `deliverFromChild()` (SIG-1518, SIG-1526), and
  on `@lydell/node-pty`, pinned exactly.
- **`@ttylabs/sigil` is a peer dependency (SIG-1104).** Recorded in full under "A sigil
  app as an MCP server" in `packages/mcp/AGENTS.md`: `peerDependencies` is
  `workspace:^`, `devDependencies` keeps the `workspace:*` link, and an app has one
  runtime rather than one nested under this package.
- **`@lydell/node-pty` under Node, `Bun.spawn({ terminal })` under Bun, and no
  addon of our own.** Each is the history file's finding: `node-pty` 1.1.0 cannot
  spawn on macOS and has no Linux prebuild, its beta fails every pnpm install
  until its build script is approved, `@lydell/node-pty` has no install script and
  passed on all nine CI jobs, node-pty never worked under Bun, and an addon of our
  own would be 1,800 lines of C++ and a release pipeline. The backend is chosen by
  `process.versions.bun`, per spawn.
- **node-pty is loaded through `createRequire()`, on the first spawn, and never
  under Bun.** Synchronously, so that `spawn()` is synchronous as
  `node:child_process`'s is and `spawnInEmulator()` can take the place of the pipes
  version. Not at import, so that a Bun program never reaches for it. And not as an
  `import` a bundler can follow, which is the half that matters for a single
  binary: `bun build --compile`, and rolldown under `sigil build`, both leave a
  `createRequire()` call alone, so a Bun binary carries no native module and needs
  nothing installed. Measured: a binary compiled from a script importing `dist/`
  ran a child under a pty from another directory, and `lydell` appears in it only
  as the string in that call. A load that fails says what to do about it, and the
  advice depends on `node:sea`'s `isSea()`, asked through `require` because Bun has
  no such module.
- **Each `onData` listener is called on its own, and nothing is thrown into the backend
  (SIG-1526).** One that threw used to end the loop, so the listeners after it got
  nothing, and the error went into node-pty's or Bun's data callback.
  `deliverFromChild()` takes it, as it does for the emulator under the pipe spawn: the
  `onError` option, or a throw from a microtask. The listener stays subscribed.
  `spawnInEmulator()` hands `onError` to `spawn()` as well, and one error is still
  reported once, since its own listener is `writeFromChild()`, which throws nothing on.
- **Data is bytes, always.** `onData` hands over a `Uint8Array` on both runtimes and
  every platform: Bun's callback has one, node-pty on POSIX gives a `Buffer` with
  `encoding: null`, and node-pty on Windows gives strings only and warns if asked
  otherwise, so those are encoded. A union would push the question onto every
  caller, and a decoded string would need a streaming decoder here as well as the
  emulator's -- the emulator decodes bytes itself, so `spawnInEmulator()` hands each
  chunk over as it came, which is what the vt entry asks of this package.
- **`kill()` sends `SIGHUP`, explicitly, to both backends.** node-pty's default is
  `SIGHUP` and Bun's is `SIGTERM`; `SIGHUP` is what closing a terminal sends. It goes
  to the child alone, not to its group as the pipes version does: the child leads
  its session, and when it ends the kernel hangs up the session's foreground group,
  which is the behaviour a terminal closing has. Windows has no signals: node-pty
  there throws if given one, so `kill()` passes none, and the exit is
  `0xC000013A`, `STATUS_CONTROL_C_EXIT`. node-pty reports that signed
  (-1073741510), and it is turned unsigned, because a Windows exit code is a
  `DWORD` and Node's own `ChildProcess` reports it that way. Bun on Windows reports
  the same kill as `{ code: null, signal: 'SIGTERM' }` (measured on CI), which is
  libuv's account of how it ended the child rather than a signal the child received.
  The two are left as each runtime reports them rather than one being made to look
  like the other, since neither knows the other's number.
- **`exited` follows the output.** Measured on both runtimes with a child that
  writes 300,003 bytes and exits at once: every byte had been delivered when the
  exit was reported, by node-pty and by Bun. node-pty on Windows reports the exit
  once ConPTY's output has been quiet for a second, which is why `exited` is late
  there -- and every chunk restarts that second, so a caller that keeps resizing, which
  makes ConPTY redraw, puts the exit off for as long as it keeps doing it. Bun
  leaves the terminal open after the child exits, so it is closed then, which is
  also what hangs up anything the child left running on it. That was measured on macOS
  and with Node 24 and 26, for a host that was reading; **Node 22 on Linux lost the end of the output** (SIG-1203), **macOS lost all of a small
  output to a host that was not reading** (SIG-1243), and **macOS lost it again to a host that was not running
  when the hold was taken** (SIG-1309). Those are the next three entries.
- **Under Node 22 on Linux the terminal is held open until the output has been read, and
  the exit is reported 200 ms after the child's (SIG-1203).** `flood.mjs` failed on CI,
  node 22 on `ubuntu-latest`, with 298,981 of 300,003 bytes delivered when `exited`
  resolved. Probed on CI with node-pty directly and through `spawn()`, over 150 floods
  at a time idle and under six busy loops: Node 22.23.5 lost 1 to 6 in 150 and the
  missing part was 1 to 7 KB, while Node 24.22.3 and 26.13.1 lost none in 300 each. The
  socket was already destroyed, and `exited` reported within 3 ms of the last byte, so
  the data had never been read: nothing late, and nothing a drain after the exit could
  have found. The cause is libuv. Node 22 ships 1.51.0, whose `uv__stream_io()` answers
  a `POLLHUP` that arrives after a partial read by ending the stream at once, and every
  read from a pty is partial -- the line discipline hands over at most 4,095 bytes at a
  time -- so a child that wrote more than that and exited before it had all been read
  lost the rest. libuv 1.52.0, which Node 24 ships, makes that answer only when there is
  no `POLLIN` with it, and says why in the comment: PTYs produce partial reads while
  more data is there. The loss is therefore a race the host loses by being busy for a
  moment, which is why it was seen in a full suite. `should hand over what the child
  wrote while the host was too busy to read it` makes it certain: a pty holds about
  12 KB (a flip buffer limited to 8 KB, and the line discipline's 4 KB), so the child
  writes 6,000 bytes, which fit, and the host waits synchronously until the child is
  gone (`/proc/<pid>/stat`: node-pty waits for a child in a thread of its own and
  reports only on the event loop, so the child is a zombie or already reaped while the
  host has been told nothing) before it reads anything. With the hold taken
  out, Node 22.23.5 on `ubuntu-latest` delivered **4,095 of 6,003 bytes** -- exactly
  one read -- and Node 24.22.3 and 26.13.1 delivered all of them. A flood of 20,000
  does not do it, because the child is then still waiting for a reader when the host
  starts reading, and the hangup comes only once the backlog is small.

  What stops it is not letting the kernel send the hangup, since the hangup is the whole
  problem. `spawnNode()` opens the terminal's slave in this process (`ptsName`, which
  node-pty has and does not type, with `O_NOCTTY`) right after the spawn, which is
  before anything has been polled and so before a child that has already ended could be
  seen to have; the kernel hangs a terminal up only when its last slave closes, so the
  master reads on to the end of what the child wrote and then waits. The exit is then
  node-pty's own timer, which destroys the socket 200 ms after the child ended because
  it is written for the macOS that never closes one, and the descriptor is closed when
  that is reported. That is the cost: **`exited` is 200 ms late under Node 22 on Linux**
  where it was immediate, and it is paid on every exit rather than only the ones that
  would have lost something, since nothing can tell those apart beforehand. It is gated
  by `endsReadAtHangup()` on the platform and the libuv version, so a Node with libuv
  1.52 or later (24.22 and 26 on CI) keeps the immediate exit, and an earlier 24.x does
  not. A name from node-pty that is not a string, or a device that will not open, leaves
  things as they were.

  The terminal that is held also stays a terminal for those 200 ms: the line discipline
  of a child that left it cooked echoes what is written to it, so a key typed after the
  child ended came back through `onData` as the child's own output
  (`xxxxxxxxxxENDzz\r\nzz\r\n...`, on Node 22 on `ubuntu-latest`, found by review and
  confirmed on CI by `should not give back as output what is written to a child that has
  just ended`). `write()` therefore asks `kill(pid, 0)` first and drops the write for a
  child that has gone -- only where the terminal is held at first, and on every Node since
  SIG-1245 (the entry that begins "A write to a child that has ended"); a write in the
  moment between the child's end and that question is still echoed, as it would be to a terminal whose child is alive. The
  question is `processIsGone()` from `@ttylabs/sigil/which`, the one definition the
  extension installer's lock also asks. It began in that lock and was copied here as
  `gone()` at first, because it was exported from no published entry; it moved to
  `./which`, an existing subpath that is already about programs, rather than being
  written twice or given a subpath of its own.

  The alternatives were a poll of the pid to hand the descriptor back sooner, which is a
  timer per child for a latency nobody has asked for and which brings the hangup back the
  moment the descriptor is closed, so the backlog would have to be read first, and
  writing the limit down and asserting less, which leaves `exited`'s promise
  false for a child that writes a screenful and exits. Whether it holds is measured
  where it can be: the test above on a Node 22 runner, which failed there with the hold
  taken out and passes with it. The size of the loss without the hold is measured above;
  what the hold costs is the 200 ms, which is node-pty's `DESTROY_SOCKET_TIMEOUT_MS`
  and was seen on CI as `spawn.test.ts` taking 5,965 ms on Node 22 against 1,079 and
  1,066 ms on Node 24 and 26, over the same twenty-odd exits.

- **On macOS the terminal is held open too, because the kernel throws away what nobody has read
  (SIG-1243).** A child that writes 1 KB or less and exits while the host's event loop is
  blocked for about a second delivered **none** of it to `onData`, and `exited` resolved:
  `n=10 block=1000ms bytes=0 of 13`, found by the review of SIG-1203. Measured on macOS with
  node-pty directly, on Node 22.23.5 (libuv 1.51.0), 24.18.0 and 26.14.0 (libuv 1.52.1), which
  gave the same answer on every row: a block of 0, 300 and 600 ms delivered everything and one
  of 700 ms or more delivered nothing, at 10, 500 and 1,000 bytes; 1,100 bytes and up were all
  delivered at 1,500 ms. It is **not libuv's**, which is what SIG-1203 was and the reason this
  is a different entry: with the host blocked and then reading the master with `fs.readSync()`,
  before the event loop or libuv had been asked for anything, the answer was end of file with
  nothing read. The loss is in the kernel. It happens about **650 ms after the
  child calls `exit`** and not after the host started waiting: a child that wrote `hello` and stayed alive for 1,000
  ms was read whole by a host blocked until 1,600 ms and read as empty by one blocked until
  1,650 ms, and a child that exited at once was read whole at 600 ms and empty at 650. Until
  then the master answers `EAGAIN` after the bytes, so the terminal is still open, and after
  it, end of file; what the child wrote went with it. Why 1,100 bytes survives is the
  terminal's size and not a second rule: a macOS pty holds about 1 KB, so a child that wrote
  more is still blocked in its `write()` when the host looks, and the child ends only once the
  host has been reading. That is also why SIG-1203's busy-host test, whose child writes 6,000
  bytes, could not see this on macOS.

  What stops it is the hold SIG-1203 took for Linux: `holdSlave()` opens the slave in this
  process right after the spawn, so the terminal's last slave never closes while the host is
  waiting, and the kernel has nothing to discard. With it, the same probe read all 13 bytes
  at a block of 0, 1,000, 2,000 and 5,000 ms, and read directly, 5 of 5 after 1,500 ms
  where without it there were none. `discardsUnreadOutput()` is the gate, and it is the
  platform alone: unlike `endsReadAtHangup()` there is no version of anything to ask, since
  nothing here is a library's. What differs from Linux is that the exit is not
  late: `exited` was reported at 29 ms with and without the hold, where Linux waits out
  node-pty's 200 ms.

  What the hold does cost is a longer window for an echo, found by review. A child whose
  output is unread is not gone: it sits in the kernel's exit path (`ps` shows `E`, "trying to
  exit") for as long as the hold is taken, and is reaped once the host reads, which is why
  `exited` is prompt. `kill(pid, 0)` succeeds in that state, so `write()`'s
  `processIsGone()` guard does not drop a write to it, and its line discipline is still
  there: after a host blocked for one to three seconds, `write('zz\r')` came back through
  `onData` as `xxxxxxxxxxENDzz\r\n`, as though the child had written it. A host that was
  reading echoed nothing in 30 runs of the Linux echo test's loop (write only once `kill(pid,
  0)` fails), with or without the hold. Without the hold the window was the same 650 ms and
  then the output was lost altogether, so the hold turns a short window into one as long as
  the block, in exchange for the output. It is recorded and not closed: `kill()` cannot tell
  "exiting" from "running", and a key typed while the host was blocked for seconds is not
  the case a terminal program meets. A child that is `bash` (3.2) or `sh -c 'printf ...; exit'`
  did not lose its output without the hold in the probe, while `node`, `perl`, `cat`, `echo`
  and `dash -c` did, so a probe with a shell proves nothing about the loss.

  What is not promised: a hold that could not be taken (a `ptsName` that is not a string,
  or a device that will not open) leaves the loss as it was, which is the same
  best-effort as on Linux. `should hand over a small output the host was too busy to read for a
  second (SIG-1243)` is the test: the child writes 500 bytes and the host waits 1.5 s
  synchronously before it reads. With the hold taken out, it delivered **0 of 503 bytes** on
  Node 22.23.5, 24.18.0 and 26.14.0 on macOS; with it, all of them. It runs on every platform
  but Windows, where it is a 1.5 s wait that nothing was at risk from; `discardsUnreadOutput()`
  has its own table. Windows and Bun were not measured here: Bun does not go through
  `holdSlave()`, and its own behavior on macOS under a blocked host was not asked about.

- **On macOS the hold is taken after the output has been read, because a hold taken late
  throws it away (SIG-1309).** `packages/cli/test/drive-limits.test.ts` (SIG-1288, on `main`
  since #1253) failed once on the macOS runner, on Node 24: `app_wait` on a program that prints one line, `where.mjs`, and
  ends answered `cursor row 0 col 0 | exited with code 0 | waited 205 ms: the program ended`
  over a screen with nothing on it. The emulator is not where it was lost:
  `spawnInEmulator()` detaches at the exit, and node-pty reports that only once the terminal
  has closed. The cause is the hold, or the discard it exists for, and the failing run's own number is
  consistent with both: **205 ms is about node-pty's 200 ms timer**, which is how it reports an
  exit when the terminal never closes by itself, and that is what a flushed terminal does.
  Which of the two it was cannot be told from the log; see what the drain does not reach.

  `holdSlave()` opens the slave by name after `spawn()` returns, and the child is running
  from inside `spawn()`. Opened after the child has ended, that open **flushes what the
  child wrote and nobody has read**, synchronously and whatever flags it uses: a host that
  did not run between the spawn and the open for as long as the child took lost the whole
  output, and the terminal then did not report its end, so `exited` came late (200 ms after
  the open where the host had been blocked in it, about 800 ms after the spawn in the table
  below) with nothing delivered. Measured on this Mac (Darwin 27.2.0, Node 24.18.0) with
  node-pty directly, the host blocked synchronously between the spawn and the open and then
  reading as usual:

  | child                                 | block before the open                     | runs delivered |
  | ------------------------------------- | ----------------------------------------- | -------------- |
  | `/bin/echo hi`                        | 0 ms                                      | 8 of 8         |
  | `/bin/echo hi`                        | 3 ms, 6 ms                                | 7 of 8, 5 of 8 |
  | `/bin/echo hi`                        | 10 ms, 15 ms, 20 ms, 30 ms, 50 ms, 100 ms | 0 of 8 each    |
  | `node where.mjs` (about 30 ms to end) | 20 ms                                     | 1 of 1         |
  | `node where.mjs`                      | 40 ms, 60 ms, 100 ms, and up to 2 s       | 0 of 1 each    |

  The same child with **no** hold and a block of 100, 300 and 500 ms was read whole, and lost
  at 650 and 800 ms, which is SIG-1243's discard; so it is the open, and not the child's end,
  that took it. The flags make no difference (`O_RDWR`, `O_RDONLY`, `O_WRONLY`, each with and
  without `O_NONBLOCK`: 0 of 6 delivered). Opening first and reading the master after it
  recovered **0 of 8** at 10, 50 and 200 ms, so the flush is the open and not something
  that happens later.

  That is a host that was descheduled, which an idle machine never is and the CI runner
  is: a quick child needs the host to be away for the 5 to 10 ms it takes to end, and
  `spawn()` itself was measured under load taking up to 150 ms while the child ran. It
  was reproduced without any injected block, with the host at `nice -n 20` under 110
  busy loops on an 18-core machine (load average about 25 as it started, 70 to 115 as it
  ended): **8 of 240** `/bin/echo` runs lost their output, with `exited` at 810 to 820 ms
  where the others were at 8 ms; `node where.mjs` was not lost in 450 runs there, because it
  takes longer to end than the host was away. It was not reproduced at all with the host at
  normal priority: about 10,000 runs of `where.mjs`, through `spawnInEmulator()`, through
  `Session` and through node-pty directly, under 30 to 40 busy loops with up to eight hosts
  and eight children at a time.

  What closes it is reading before opening. `drainMaster()` reads the master's descriptor
  (node-pty's `fd`, untyped like `ptsName`, and non-blocking: an empty read is `EAGAIN`,
  measured) synchronously until it would wait or is hung up, and `spawnNode()` holds what it
  got and hands it to `deliver` in front of the first thing the event loop reports, a chunk
  or the exit, or at the end of the loop's first turn (`setImmediate`) if that comes first.
  Never before the loop turns, which is when output was always first delivered, so a listener
  added at any point before then sees all of it in order; a `nextTick` was tried and narrowed
  that to a listener added in the same turn, which an `await` before `onData()` misses. The
  turn is not optional, and the first version of this went without it: a child that writes
  once and then waits to be spoken to gives node-pty nothing more to report, so what the
  drain took was held for an event that never came. `drive.test.ts`'s `should take a second
  signal as an order to go now` waited 30 s on a macOS runner (node 26) for the `pids` line
  its program had printed, with the screen empty and the program running. `should hand over
  what a child wrote before the host held its terminal, though it then waits (SIG-1309)`
  blocks the host in `afterSpawn` until the child says it has written and then asserts the
  line arrives; without the `setImmediate` it fails, every run. The same blocks as in the table, with the drain, delivered 8 of 8 at 10, 50 and 200
  ms; and the stress above lost **2 of 240** (3 of 240 on a rerun after the review) against 8 of 240. `exited` is still late on that path, by about 210 ms after the hold, because the open has already kept the terminal from closing and node-pty gives up on it by its timer; the output is complete when it arrives. It is macOS only, with
  `discardsUnreadOutput()`: Linux keeps what was written until it is read, which SIG-1323
  measured rather than assumed, in the paragraph below.

  **Linux does not need it, and was measured not to (SIG-1323).** Two questions were left
  open by the above: whether node-pty's master descriptor is non-blocking on Linux, which
  decides whether a synchronous read there could wait for ever, and whether a hold taken
  late loses output on Node 22, whose libuv ends a read at a hangup (SIG-1203). One run on
  `ubuntu-latest`, Node 22.24.0 (libuv 1.51.0), 24.24.0 and 26.15.0 (libuv 1.52.1), with a
  probe test in a commit that was reverted in the next:
  - **The descriptor is non-blocking.** `/proc/self/fdinfo/<fd>` says `flags: 0104002`, which
    has `O_NONBLOCK` (`04000`); an empty read threw `EAGAIN`; and after a child ended, one
    read returned its output and the next threw `EIO`, which `drainMaster()` already treats
    as the end. So the drain would not block there. It is not applied, because nothing
    needs it.
  - **A hold taken late loses nothing.** The host was blocked in `afterSpawn` until
    `/proc/<pid>/stat` said the child was a zombie or gone, as SIG-1309's test does, and
    then went on as `spawnNode()` does. For a child that wrote 13, 3,000, 4,095, 4,097,
    6,000, 8,000 and 10,000 bytes, 25 runs each (175 per Node), **no run was
    short**: 175 of 175 complete on each Node, including Node 22, where the hold is taken
    after the child has ended. The probe does not say why; the likely reason is the one SIG-1203 gives for taking it
    straight after the spawn: the kernel hangs a terminal up when its last slave closes,
    but libuv sees the hangup only when it polls, and the poll comes after the hold has
    reopened the slave.
  - **What the hold is worth is the same measurement without it.** Node-pty directly, the
    same block and nothing held: Node 22 delivered **4,095 bytes in 25 of 25 runs** at 4,097
    bytes and up (exactly one read, SIG-1203's number), and Node 24 and 26 delivered all of
    them. So the Node 22 hold is what saves a late host, and it does.
  - **A drain adds nothing, and the hold that goes with it on macOS costs 200 ms.** Read
    first and not held, every run was complete on all three Nodes, with `exited` at a
    median of 5 to 8 ms, as it was with the hold alone. Read first and held, which is what
    macOS does, was complete too, and `exited` came at a median of 205 to 208 ms on every
    Node (at most 231), 24 and 26 included, where those Nodes' own exit is at a median of 5
    to 12 ms: node-pty gives up on a terminal that was held by its 200 ms timer. The drain
    itself is not what costs, but `discardsUnreadOutput()` gates the hold as well as the
    drain, so turning it on for Linux would put 200 ms on every exit under Node 24 and 26
    for output nothing there loses.

  So the gate stays: the drain is macOS only, and Linux keeps `endsReadAtHangup()`'s hold
  for Node 22 alone. This is a measurement on one runner image for a child that wrote what
  fits in a pty (about 12 KB); a host so late that the child is still blocked writing is
  not a late hold, because the child then ends only once something reads.

  **What it does not close is written down rather than hidden.** A host away for about 600 ms
  after the child ended loses the output before there is a hold to take, which is SIG-1243's
  discard, and a read finds nothing: with the host blocked between the spawn and the open,
  `/bin/echo` was recovered at 500, 560 and 590 ms and not at 610 ms and up. And a child
  that writes after the read and ends before the open still loses that part. The window is two adjacent calls,
  so it takes a host that is descheduled in exactly there and a child quick enough to end
  while it is, which is the 2 of 240 above and not a thing the unloaded runs ever showed. The
  hold cannot be taken any earlier, because node-pty gives no terminal until it has started
  the child, and it cannot be taken without the flush. What would close it is the child not
  being able to end before the host is ready, which means starting it through something
  that waits (a shell that reads a line and then `exec`s) and so changes what every child
  sees: its parent, its environment (`SHLVL`, `_`) and its first milliseconds. That was
  refused for a window this narrow. Dropping the hold on macOS was measured and is not the
  answer either: without it the same stress lost 5 of 360, all at 610 to 630 ms, which is
  the discard, and SIG-1243's test fails by construction. What is left is
  said on the exit, so that a caller can tell a program that printed nothing from one whose
  output this lost: see the next entry.

  `should hand over what a child wrote and ended before the host held its terminal
  (SIG-1309)` is the test, and it holds the window open instead of waiting to fall into it:
  `spawnNode()` takes an `afterSpawn` callback, called with the pid between the spawn and the
  hold, and the test blocks the host in it until the child has ended (`/proc` on Linux, a quarter
  of a second elsewhere) and then asserts all 13 bytes and the exit code arrive. With the
  drain taken out it delivered **0 of 13** on 3 of 3 runs on Node 26.15.1 on that Mac; with
  it, all of them. It runs everywhere but Windows, where nothing is held, and on Linux it
  also writes 6,000 bytes and `END`, which is more than the 4,095 a read takes, so Node 22's late hold is
  pinned as well (SIG-1323). On Linux it passes without the drain, which is the point of
  keeping the drain off there: the test is the guarantee that a late hold is enough.
  The seam is a parameter of the module's own function and nothing public: `spawn()` never
  passes one.

  **Re-measured with the test on `main` (SIG-1324): the empty screen still occurs, under
  load, and the note stays.** `pnpm vitest run packages/cli/test/drive-limits.test.ts`
  alone, on this Mac (Darwin 27.2.0, 18 cores, Node 26.15.1) at `83e238b6a`, which has
  #1253 and #1278, looped 100 times idle and 200 times (two loops of 100) under load, a run
  about 3 s:
  - **Idle: 0 of 100.** "Idle" is relative: other builders shared the machine, and the load
    average was 14 to 18 throughout.
  - **Under 54 `node -e 'for(;;);'` busy loops** (three per core, started with
    `timeout 900` and killed by pid after) **and the host at normal priority: 5 of 200**, 1 of 100 and 4 of 100 in
    two loops, with the load average at 100 to 130 by then. Every one failed the same test, `sigil mcp
    --cwd` > `should run a program in the directory, and in one inside it`, on the same
    assertion, the first `app_wait` on `where.mjs` in that test: it answered a blank
    screen over `cursor row 0 col 0 | exited with code 0`. All five carried SIG-1321's
    `output may be incomplete`, so the remaining loss is the window this entry says is left
    open, now reported as such rather than silent. Nothing in the loop was a timeout or
    anything but that.
  - **CI since #1253 merged (2026-12-19 22:37 UTC): 0 failures.** `scripts/test-durations.mjs`
    over the 40 runs of `test.yml` that were not cancelled (38 with artifacts; 20 of them
    after #1278 merged at 05:56 UTC on the 20th) shows `drive-limits.test.ts` with 0 failures in
    every `fail` column: 2,539 samples of its cases on macOS over about 110 jobs, 2,517 on Linux and 2,124
    on Windows. Two of the 40 are the pushes to `main` that merged #1253, which failed
    `@ttylabs/cli#type-check` before any test ran, and one macOS job on node 24 failed
    `example-editor`'s UTF-8 test by a 5 s timeout, nothing to do with this file. Job logs
    were not searched for the output note: a passing test does not print it.

  So the loss is not seen on a runner that is not oversubscribed, and is seen about once in
  forty runs of this file with the host competing three to one for the cores. It is the
  same residual window as above, not a new one, and it was **not** fixed here: the test could
  read `outputMayBeIncomplete` and run the program again, which is a decision about what
  the file promises, and a ticket of its own.

- **The exit says when the output may be incomplete, on macOS under Node, and only then
  (SIG-1321).** SIG-1309 narrowed the window and left it open, and `sigil mcp` could not tell
  a program that printed nothing from one whose output was thrown away in it: both are an exit
  and an empty screen. `PtyExit` has an optional `outputMayBeIncomplete: true`, present or
  absent and never `false`, so that an exit that says nothing is still `{ code, signal }` and
  every `toStrictEqual` over one stays what it was.

  **The signal is the terminal not closing by itself.** node-pty reports an exit once the
  terminal has closed, and gives it 200 ms after the child ends before it destroys the stream
  and reports the exit anyway. A terminal that closes reaches its own end first -- measured on
  this Mac (Darwin 27.2.0, Node 26.15.1) as an `end` on node-pty's `_socket` four or five
  milliseconds after a quick child's exit, for `/bin/echo`, for `true` (which writes nothing), for
  a child killed with `SIGHUP`, and for `sh -c 'echo hi; sleep 1'` under a host blocked for
  150 ms -- and a terminal that never does gets a `close` from the destroy alone, with no
  `end` and no `error`. That was the case in every run that lost its output: the host blocked
  for 150 ms to 2 s with the hold taken afterwards gave `close` at 360 to 810 ms and nothing
  before it. `watchHangup()` listens for the two and `spawnNode()` marks an exit that had
  neither, only where `discardsUnreadOutput()`: Linux's Node 22 hold also ends in node-pty's
  timer, by design, and loses nothing there. It reads `_socket`, which is not in node-pty's types,
  as `fd` and `ptsName` already are, and a node-pty whose stream it cannot find marks nothing,
  because a flag that cannot be told is not set.

  **It is honest in one direction and allowed to be wrong in the other, and the doc on
  `PtyExit` says so.** It is never set on a run whose terminal closed by itself, which is every
  ordinary one and a program that wrote nothing among them: a flag keyed to "nothing was
  delivered" would have been wrong for `true` and every other quiet program. Measured at a load
  average of 37 to 70 on 18 cores, 400 runs of `node -e` and of a shell that wrote and then
  waited 300 ms were flagged 0 times, and 300 runs of `/bin/echo` 14 times, 9 of which delivered
  nothing. It **is** set on runs where nothing was lost, and cannot tell them from the ones
  that lost something: 300 runs of `/usr/bin/true` were flagged 20 times, since a child that ended
  before the hold leaves a terminal that cannot close whatever it wrote, and a run whose output
  the read before the hold did recover is flagged for the same reason. A host starved for the
  200 ms between node-pty learning that the child had ended and reading the end of the terminal
  is flagged too, which is also the slowness that loses output; a host that was merely blocked
  after the spawn is not, and was measured not to be (0 of 60 runs blocked for 300 ms, 1 s and
  2.5 s, in review). A grandchild holding the terminal was expected to be flagged and is not:
  on macOS the session leader's exit ends the terminal whatever a descendant holds (0 of 40
  runs of five shell shapes, in review). The alternatives were an exit with zero bytes delivered, which flags every quiet program and
  misses a program that wrote and lost its tail, and a time threshold, which has nothing to be
  measured from. Bun has no such signal: it reads the output itself and hands over the last of it
  before `exited` resolves, so it is never set there, and neither on Windows, where nothing is
  held and ConPTY drains first.

  `should say the output may be incomplete where the terminal never closed by itself, on macOS
  only (SIG-1321)` holds the recovered case through the `afterSpawn` seam, where the flag is
  expected on macOS and absent on Linux; `should say the output may be incomplete when macOS threw
  it away` blocks the host for 1.5 s, so that there is nothing to recover, and `should not say the
  output may be incomplete for a run whose terminal closed by itself` runs a child that writes
  and one that does not. Sabotaged: `watchHangup()` always answering false fails the first two,
  always true fails the third alone (and, since SIG-1372, two of the unit tests of
  `watchHangup()`). The third was the one that could fail on a host stalled for 200 ms around an
  exit, which is what the flag is for; it now holds such a run to `settled()` instead.

  **A test of the code or the signal does not compare the flag (SIG-1365).** Every other exact
  comparison of a `PtyExit` in `spawn.test.ts` and `emulator.test.ts` goes through `settled()` (in
  `test/helpers.ts`), which takes
  `outputMayBeIncomplete` off where `discardsUnreadOutput()` says it can appear and returns the
  exit as it was elsewhere, so a flag on Linux or Windows still fails. The first version of the
  flag made every `toStrictEqual({ code, signal: null })` hold only for a host that read in time,
  which a starved one does not: `should let the process exit once a child it ran has ended` failed
  on a macOS runner with the flag added, and `done.mjs` run 150 times under 60 busy loops
  printed it 7 times. The same test run 80 times under that load failed 14 times before and 0
  after. What `settled()` leaves alone is the tests whose subject is the flag: the three above,
  `toMatchObject` where it was already used, and the `wrote` and `silent` runs of the third, which
  assert absence -- until SIG-1372, the next paragraph.

  **The absence is asserted where the test can know the terminal closed by itself, and
  `watchHangup()` is pinned without a host (SIG-1372).** The `wrote` and `silent` checks were
  strict because their subject is the flag, and a starved host makes the flag true of an
  ordinary run, so they were the same flake SIG-1365 fixed, one level down. Measured on this
  Mac (Darwin 27.2.0, 18 cores, Node 26.15.1) at a load average of 190, the exact pair of runs
  the test makes, 1,000 times in each of eight hosts at `nice -n 20`: **6 of 8,000 failed on the
  strict check, and 0 of 8,000 on the new one.** Every flagged run in 6,400 more was one that
  node-pty had reported after its 200 ms wait: **0 of 6,400** runs that exited sooner than that
  were flagged, and 5 of the others. A loop-lag threshold was measured first and refused: a run
  flagged with the host's longest stall under 100 ms was seen once in 1,200 pairs, so a host that
  looks to have kept up can still have missed the end of its terminal.

  What the test can read is the clock. node-pty reports an exit at the terminal's own end or
  200 ms after the child ended, whichever is first, and a child cannot end before it is
  spawned, so an exit that was reported **less than 200 ms after the spawn** cannot have gone
  through the timer, which is exactly a terminal that closed by itself: the flag must be absent,
  and the assertion is the strict one it was. A slower run goes through `settled()`, as every
  other exit comparison does, since it is the run a starved host makes and the flag is allowed
  on it. The threshold is conservative in the direction that matters: the time is read when the
  test hears of the exit, which is never earlier than the exit, so a run is only ever taken for
  slower than it was. What it gives up is the strict check on a runner so slow that node alone
  takes 200 ms to start and end, where it falls back to what `settled()` asserts and nothing says
  it did (on this Mac at a load average near 190 the pair took 45 to 157 ms, so the strict
  check ran; how often it runs on the CI runners is not measured), and the
  alternatives were a retry, which the repository refuses, and `settled()` everywhere, which
  stops the tests asserting the thing their subject is.

  The decision itself, that a stream's `end` or a real error is a terminal that closed and
  `EAGAIN` or nothing at all is not, is `watchHangup()`, which is exported for the purpose and
  tested against a stand-in stream: an `end`, an `EAGAIN`, an `EIO`, and a node-pty whose stream
  is not there. That is the deterministic half of the flag's subject, on every platform, with no
  race in it. A fixture that holds the terminal open pins the other half already -- the two
  tests above it, through `afterSpawn` -- and there is no fixture that makes a terminal close
  by itself on demand, which is why the real runs stay and are read by the clock. Sabotaged:
  `watchHangup()` answering true always fails the real-run test and two of the four unit tests,
  and one that does not listen for `end` fails the real-run test and one unit test.
  `sigil mcp` says it in the footer and in `app_stop`: see "A program whose output may be
  incomplete" in `packages/cli/AGENTS.md`.

- **A command that cannot start is refused before anything starts.** node-pty
  reports a command that is not there as an exit of `1` with nothing written, and
  Bun throws an `ENOENT` of its own shape, so `spawn()` asks `whichSync()` first,
  against the `PATH` the child is given, and checks that `cwd` is a directory. The
  error is the one Node's `spawn()` raises: a string `code` and a `syscall`, which
  sigil's error handler reads as a report. The lookup passes `excludeCwd` (SIG-1407):
  a bare name is never found in the child's `cwd`, which may be a cloned repository,
  through Windows' first look or through an empty or relative `PATH` entry. `./name`
  still names a file there. Off Windows the command is passed on as given rather than
  as the path found, so a program's `argv[0]` is what was typed and `execvp()` looks
  it up on the same `PATH` again -- unless that second lookup, which does read
  relative entries, would find another file, and then the path found is passed. On Windows the path
  found is what is started: node-pty there resolves a bare name itself, and handing it
  an absolute one is what keeps that from being a second lookup on another `PATH` or
  without `PATHEXT`. A child given no `PATH` is looked up on `/usr/bin:/bin`, the
  default `execvp()` and `posix_spawnp()` fall back to, rather than on nothing -- and
  never on the parent's, which is the one a test of this has to rule out, since that is
  where `whichSync()` looks when it is given none. On Windows it is looked up on the
  parent's, because the absolute path is what runs and there is no default to match.
- **A batch file is refused on Windows, as Node refuses one.** The lookup honours
  `PATHEXT`, so `spawn('npm', [arg])` finds `npm.cmd`, and ConPTY's
  `CreateProcess` starts a batch file through `cmd.exe`, which parses the command
  line. node-pty's `argsToCommandLine` quotes an argument only for a space or for
  being empty, so `x&calc` would run `calc`: CVE-2024-27980, "BatBadBut", which is
  why Node's own `spawn()` throws `EINVAL` for a `.bat` or `.cmd` without `shell`.
  This package has no `shell` option, so an argument array silently going through a
  shell is exactly what a caller is told cannot happen. `spawn()` throws the same
  `EINVAL`, naming the file as `path`, by name and by path alike, and under Bun as well,
  since the check is made before a backend is chosen. Quoting for `cmd.exe` instead was
  refused: its rules (`^`, `%` that no escape stops inside quotes, delayed expansion)
  are the ones Node and Rust both declined to get right on a caller's behalf, and
  `cmd.exe /d /s /c` with a line the caller quoted is the explicit way to ask for a
  shell. Off Windows a `.cmd` is a file like any other and is not looked at.
- **Trailing dots and spaces are part of the batch-file check, as a second guard.**
  `CreateProcess` drops them from the last part of a path, so `run.cmd.` would start
  `run.cmd` -- the way round Node's first fix, CVE-2024-36138. Here the lookup refuses
  such a name before the check is reached, measured on CI as `ENOENT`: Node's `fs` asks
  Windows with a `\\?\` path, which is not normalized, and `.` is no extension
  `PATHEXT` names, so `whichSync()` finds nothing. The pattern allows for them anyway,
  as Node's check does, because that is the lookup's behaviour rather than a promise of
  it; the test asserts only that such a name never starts.
- **`windowsVerbatimArguments` is what makes the advice above work.** Both backends
  build a Windows command line by the C runtime's rules -- node-pty's
  `argsToCommandLine`, and libuv's quoting under Bun -- which put a backslash before
  every `"`. `cmd.exe` does not read that escape, so a line quoted for it, `npm install
  "C:\My Dir\pkg"`, reached it with stray backslashes and quotes that no longer pair.
  The option has Node's name and Node's meaning: on Windows the arguments are joined with
  spaces and handed over as they are -- node-pty takes a string as a command line, Bun
  has the same option -- and elsewhere it is ignored. It is opt-in rather than inferred
  from the command being `cmd.exe`, as it is in Node, where only `shell` turns it on:
  a caller passing ordinary arguments to `cmd.exe` keeps ordinary quoting.
- **The environment: `TERM`, and no stale size.** `TERM` is `xterm-256color` unless
  the caller names one, and cannot be removed or emptied: node-pty puts one back
  whatever it is given, so `TERM: undefined` or `TERM: ''` leaves the default on both
  runtimes rather than letting them disagree -- Bun alone left `''` as `''`, while
  node-pty made it `xterm`. Only the Bun half of that is this package's code, so it is
  the Bun test that asserts it. A caller's variable replaces the inherited one under any
  spelling the platform reads as the same name, so a `PATH` passed on Windows replaces
  the parent's `Path` rather than sitting beside it, and the lookup reads the one the
  child gets. The caller's removals go before its values, so `{ PATH: dir, Path:
  undefined }` on Windows is `PATH` set rather than an order-dependent delete. An inherited `COLUMNS` or `LINES` is dropped, because a
  program that reads them first would ignore the terminal's size and never hear a
  resize; one the caller passes is kept, since that was asked for.
  `spawnInEmulator()` adds `COLORTERM=truecolor`, because the emulator draws 24-bit
  colour and `TERM` does not say so. `FORCE_COLOR` is not set, as the pipes version
  has to: the child has a terminal to ask. It is added only where the caller's `env`
  names no `COLORTERM` under any spelling the platform reads as that name, by the same
  `same()` `spawn()` uses: on Windows a default sitting beside `colorterm: undefined` was
  removed with the caller's removals and then set again with the values.
- **After the child has ended, `write()`, `resize()` and `kill()` do nothing.**
  node-pty throws `EBADF` from a resize after the exit and Bun throws `Terminal is
  closed` from both, and a view that resizes as the child exits is the ordinary
  case rather than an error. There are two guards for it, and both are needed. One is
  `spawn()`'s, once `exited` has resolved: node-pty's `kill()` is `process.kill(pid)`
  whether the child is alive or not, so without it a late `kill()` signals whatever
  process has the pid by then. The other is each backend's, for the window between the
  child going and `exited` resolving: Bun can close the terminal itself in that window,
  and `write()` threw `Terminal is closed` in 7 of 15 runs of a write loop over a child
  exiting at once. A size below one cell is one cell, for the same reason, and a size
  above 65,535 is 65,535, which is what the kernel's `winsize` holds: node-pty wrapped
  70,000 columns round to 4,464 and Bun ignored the size whole. On Windows it is 32,767,
  because ConPTY's `COORD` is signed.
- **A write to a child that has ended is dropped on every Node on Linux, because the
  terminal outlives the child until the host has read the hangup (SIG-1245).** The test
  `should not give back as output what is written to a child that has just ended`
  failed three times on 2026-12-16, on Node 24 and `ubuntu-latest`, with
  `xxxxxxxxxxENDzz\r\n` for `xxxxxxxxxxEND`. SIG-1203's guard in `write()` was written
  for the held terminal and gated on it (`release !== undefined`), which on Linux is
  Node 22 alone, so Node 24 and 26 there had none -- and they needed it as much. What
  was measured is that the slave side keeps its line discipline for as long as the
  **master** is open, not only until the child's last descriptor to it closes, and the
  host closes the master only when it has read the hangup, which is a turn of the event
  loop after node-pty has reaped the child on its thread and `kill(pid, 0)` has begun to
  say `ESRCH`. A child that left the terminal cooked still has echo in that window, and
  what is written to the master comes back out of it as output. Measured on
  `ubuntu-latest` with node-pty directly: with the loop blocked from the reap until after
  a write, **98 to 100 of 100** writes were echoed, at 0 to 10 ms after the pid went and
  74 at 50 ms; with one loop turn between the reap and the write, **0 to 2 of 100**,
  idle -- and 9 to 31 of 100 at either under eight busy loops, which is the window being
  wide enough to hit when the host is slow. A user typing as a program ends is the
  ordinary way into it: their key was given back to them as the program's last words.

  The package was the gap and the assertion was right, so the guard is not gated any
  more: `write()` asks `processIsGone()` first on every platform but Windows, where
  there is no line discipline to echo and node-pty's own failure is already dropped. It
  is what the test's own check had always been, so a write the test makes when its
  `alive()` says no is now one `write()` has already refused. What is still echoed is
  the write that lands between the child's end and the question, as before -- on macOS
  for as long as the host did not read (SIG-1243) -- and the child's zombie, which
  `kill(pid, 0)` still answers for and a `/proc` read would not, is not asked about:
  that is the microseconds between the kernel closing the child's descriptors and
  `waitpid` returning in node-pty's thread, nothing a typing user reaches, and a second
  mechanism per write for it was refused.

  What pins it is `should drop a write to a child that has ended before this process was
  told, on every Node`, which holds the window open instead of waiting to fall into it:
  the loop is blocked synchronously until `kill(pid, 0)` fails, the write is made, and
  the loop stays blocked for 100 ms more so that node-pty's thread-pool write has landed
  before the hangup is read. On a runner too busy to run the write in that time it
  passes having asked nothing, which is the one way it can be quiet and wrong. Without
  the fix it failed **30 of 30** on Node 24.22.3 and on 26.13.1 and passed on 22.23.5,
  where the held terminal had the guard already; with it, **30 of 30** passed on each of
  22, 24 and 26. The race the polling test has always run was measured on a probe
  workflow (removed before review) at 600 runs, with eight busy loops and eight vitest
  processes at a time: without the fix **1 in 200** on 26, and **2 in 600** on 24 and
  **4 in 600** on 26 with the load raised; with it, **0 in 600** on each of 22, 24 and
  26, and 0 in 1,200 more on 24 and 26 before the test was changed.

- **A write as the child exits can print `Unhandled pty write error` under Node, and
  that is node-pty's.** Its writer is `fs.write()` on the terminal's descriptor, and an
  error other than `EAGAIN` is `console.error()`ed from inside it, where nothing outside
  can catch it: `EIO` once the child has gone, `EBADF` once node-pty has closed the
  descriptor, both before node-pty reports the exit. Measured in most of 15 runs of a
  write loop, and once in 10 runs of an emulator answering a child that queried the
  terminal and exited. The public interface has no descriptor and no earlier signal of
  the exit, so the alternative is writing around node-pty through its private members,
  which an exact pin would make stable and an upgrade would break silently. It stays
  as node-pty's, and the test for that window quietens the console rather than
  asserting on it. What was missing was the end of that quiet (SIG-1203): the write is
  in the pool when the exit is reported, so its failure came back to the event loop
  after the test had put the console back and was printed outside any test, once on
  every Linux job. The test now stays quiet for a quarter of a second after the last
  exit and asserts what was printed was this message and nothing else, with `EBADF` or
  `EIO` as the code.
- **`spawnInEmulator()` is the pipes version's four methods with nothing faked.** No line
  feed mapping, since the line discipline does it; one byte stream, so stdout and
  stderr arrive in the order they were written; and no hooks on the host's `exit`
  and signals, because a host that ends closes the terminal and the kernel hangs up
  the session. Measured on both runtimes: a host that started a child under a pty
  and exited without ending it left nothing running. It returns the pty where the
  pipes version returns the `ChildProcess`, and its `write()` takes bytes as well. Two
  more differences are deliberate. There is no `shell` option, because a pty runs a
  program and a shell is one: `spawnInEmulator(vt, 'sh', ['-c', line])`. And a command
  that cannot start throws, where the pipes version writes the error to the emulator
  and resolves `exited`: the pipes version cannot know until `spawn()` reports it
  asynchronously, and this one knows before anything has started.

### Building and packaging an app that uses it (SIG-336)

SIG-336 asked whether the build should report this package, and left the toolchain
unchanged. Measured then, on an app scaffolded by `sigil new` whose command runs a
shell line under `spawn()`:

| How it was built                        | What happened                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| `sigil build`, `@ttylabs/pty` inlined   | Built cleanly; the first `spawn()` failed, as the generic crash line            |
| `sigil build --external @ttylabs/pty`   | The build reported the external; the app ran the child under a pty              |
| `sigil package --runtime bun`, inlined  | An 85 MB binary that ran the child under a pty, from outside the app            |
| `sigil package --runtime node`, inlined | A 140 MB binary whose first `spawn()` failed, with the single-executable advice |

The first and fourth rows are the build-reported-success-and-the-binary-dies shape
the root `AGENTS.md` refuses everywhere. SIG-336 left them open, because closing them
changes what `sigil build` promises every app, and SIG-1090 closed them:

- **The package says so itself.** `"sigil": { "external": ["node"] }` in this
  manifest names the runtime under which it cannot be inlined. The toolchain reads it
  off every inlined package's manifest, so it recognises no name and guesses nothing
  from the code -- a `createRequire()` of a literal name is also how a package reaches
  an optional dependency it can do without, and warning about that would be a false
  alarm. Only `node`, because under Bun this package loads nothing.
- **`sigil build` warns, naming `--external @ttylabs/pty`.** A warning rather than a
  refusal, because the same bundle run by Bun works, and because an npm install that
  hoisted node-pty beside the app happens to resolve it.
- **`sigil package --runtime node` refuses**, after the bundle and before the compile,
  and names `--runtime bun`. `--runtime bun` takes the package inlined, as before.

What that answers in `packages/cli` is recorded there, under "A dependency can say it
cannot be inlined under a runtime".

### The tests (SIG-336)

- **A process per file.** `pool: 'forks'`, unlike the siblings' threads: a pty is a
  native module and a forked child, and an app holds one on its main thread, which
  is what SIG-288's probe ran in too.
- **The children are fixtures, not `-e` lines.** node-pty on Windows builds a
  command line out of the arguments, so a script is a file under `test/fixtures/`
  and the argument is its path.
- **Bun is measured from a host of its own.** `bun.test.ts` runs
  `fixtures/bun-host.mjs` under a real `bun`, which spawns node children through the
  built package and prints what it saw, so the only thing under Bun is the host --
  which is what picks the backend. It also reads the require cache for anything
  named node-pty, which is how "never loaded under Bun" is asserted rather than
  assumed. It is not gated by `bunPty()` from `packages/sigil/test/bun-pty.ts`,
  which skips Windows outright: whether Bun gives a child a terminal there is one
  of the things it measures, on CI, which installs Bun on all nine jobs. A missing
  `bun` skips everywhere but CI.
- **ConPTY redraws.** On Windows a child's bytes are not passed through: ConPTY
  renders them to its own screen and writes that out, with cursor sequences of its
  own between lines. So the helpers strip escape sequences before reading a child's
  reports, and the byte count of a flood is asserted exactly only off Windows, under
  both runtimes.
- **Bun gives a child a terminal on Windows.** Measured on CI: the report, the resize,
  the bytes and the hang-up all pass there under Bun, so `bun.test.ts` runs on all
  nine jobs and differs on Windows only where Node does, plus the kill above.
- **A key typed as the child exits cannot crash the app on Windows.** node-pty writes
  to ConPTY's input pipe through a socket with no `error` listener, and once the child
  has gone a write there fails with `EAGAIN`, which is an uncaught exception. It was
  first seen with the exit-window loop going flat out and read as a pipe filling up;
  slowed to one write every 20 ms, the pace of typing, it still happened once in a run
  of nine jobs, so it is the ordinary case rather than a flood. The Node backend puts a
  listener on that socket on Windows and drops the failure, since a key for a child
  that has gone has nowhere to go. The socket is reached through node-pty's private
  `_agent.inSocket`, which is the one place this package touches node-pty's insides;
  it is pinned exactly, and the exit-window test fails on Windows, as an unhandled error,
  if a release moves it.
- **The exit-window loops stop on Windows rather than at the exit.** Resizing on every
  turn kept ConPTY's output from ever going quiet, so the exit they were waiting for
  never came. The test that runs them is the last in its file, so that a child one
  leaves behind cannot be blamed on another test.
- **A Node child under ConPTY hears a resize only while it reads its input raw.**
  `report.mjs`, in raw mode, hears one on Windows; the demo's child, reading lines,
  does not, so the demo shows the narrowed box on Windows without waiting for the
  child to say so. That is libuv's, which reads a resize out of the console input it
  only reads that way in raw mode.
- **A process that ran a child exits once it has nothing else to do, which node-pty on
  Windows did not allow.** A child that ended by itself left the pseudoconsole open and
  the worker thread that reads it running, since node-pty closes those only in `kill()`
  -- so a demo that ran its child to the end never exited, and `demos.test.ts` killed
  it after 30 seconds. The Node backend calls `kill()` once the exit is reported, on
  Windows only, which closes both and ends anything the child left on its console, as
  closing the terminal does elsewhere. `done.mjs` is the test of it, on every platform:
  a host that runs a child to its end and must then exit by itself. `bun-host.mjs` is
  the same test under Bun, since it too ends by running out of things to do.
  What that `kill()` costs is node-pty's own way of finding what was left on the
  console: it forks a node process that attaches to the console of the child's pid and
  lists what else is on it, then signals each. The child has exited by then, so the
  attach fails and the list is empty -- but if that process has not answered within
  five seconds, node-pty signals the child's pid regardless, which is the stale-pid
  signal the after-exit guard exists to prevent elsewhere. It takes a machine too
  loaded to start a node process in five seconds and a pid reused inside them, and
  the alternative is reaching further into node-pty's private fields to close the two
  handles by hand, so it is recorded rather than worked around.
- **`pid` is never `0`, and `started` is the wait for it (SIG-1296).** node-pty on Windows
  learns the child's pid once ConPTY's output pipe has connected, after `spawn()` has
  returned, so a `pid` copied at spawn was `0` for the life of the child -- which is what
  the hang-up test printed there -- and one read straight after `spawn()` is `0` still.
  `0` is not a harmless placeholder: `process.kill(0, ...)` signals the caller's own
  process group, and one of SIG-1289's probes ended its own test runner that way. `sigil
  mcp` had worked round it with a poll of its own in `Session.start()` (SIG-1268), which
  was a decision about a pty made in the toolchain, so it moved here and that poll is gone.

  Two members say it. `pid` is `number | undefined` and `undefined` is what node-pty's
  `0` becomes, in `spawn()`, so that a caller reading it early gets something its types
  make it check rather than a number it can signal; it is read when asked for, as it always
  was. `started` is a `Promise<number | undefined>` beside `exited`: the pid once it is
  known, `undefined` if the child ended first or five seconds passed. It resolves at once
  everywhere the pid is the spawn's -- Bun on every platform, and Node off Windows -- so a
  caller awaits it unconditionally rather than asking the platform. A second getter
  (`pidKnown()`) and a `ready` promise were the other shapes considered; one promise and
  one nullable property say the same with a member fewer, and `undefined` as the answer of
  both means a caller handles one case.

  **It is a bounded poll of the public `pid`, and node-pty offers nothing public to wait on
  instead.** Read from `windowsTerminal.js` and `windowsPtyAgent.js` in
  `@lydell/node-pty-win32-x64` 1.2.0-beta.19: `WindowsPtyAgent` takes the pid from
  `conptyNative.connect()` in `_completePtyConnection()`, once the conout worker is ready,
  and the terminal copies it to `_pid` in a `ready_datapipe` handler on its private
  `_socket` when that socket connects. The event is private, and the only public signals
  are the first `onData` and the exit. Measured on `windows-latest`
  (run 50414544288), three runs each of a child that writes nothing, one that writes a line,
  and one that exits at once, on Node 26.15.1 (job 155549664305) and Node 22.24.0 (job
  155549664231): `pid` is `0` at `spawn()` (3 to 12 ms in), is named by `ready_datapipe`
  at **22 to 48 ms** on Node 26 and 47 to 64 ms on Node 22, and a 1 ms poll sees it in the
  same millisecond as the event. The first `onData` follows it by 8 to 12 ms in all
  eighteen runs, the silent child's included, because ConPTY writes a preamble of its own -- so waiting for
  the first chunk would work, and would be wrong the day that preamble goes: it is a
  property of ConPTY, not a promise of node-pty, and a child that wrote nothing would then
  have no signal at all. A poll reads the one thing that is public and needs no ordering
  between events; every 5 ms is about six reads on the measured path, and it ends at the exit
  and at the bound, which reads the pid once more so that a late one is still given.
  Reaching for `_agent.outSocket` would be a second private field on top of the input
  socket's, which an exact pin makes stable and an upgrade breaks silently, to save a few
  milliseconds on a once-per-child wait.

  What it does not claim: the five seconds is node-pty's own `CONNECTION_TIMEOUT` for the
  conout worker, not a figure measured here, and past it node-pty reports an exit of its own
  (`_failPtyConnection()`), so `started` is `undefined` by that route first in practice.
  `pidOf()` has its own tests on every platform, with a fake child and fake timers --
  already named, named late, the exit first, the bound, and no timer left -- and
  `should never answer a pid of 0` asks the real child on all nine jobs, against the pid the
  child prints itself.

- **`report.mjs` goes raw before it reports.** A test types once it has seen the report,
  and a key that arrived before raw mode was echoed by the line discipline into the
  middle of the next report line, which then did not parse: once on Linux, on CI.
- **A host fixture exits in its write's callback.** A pipe is written asynchronously
  on Windows, so `process.exit()` straight after a write threw the pid away.
