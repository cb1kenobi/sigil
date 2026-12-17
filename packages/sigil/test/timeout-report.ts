import { AsyncLocalStorage } from 'node:async_hooks';
import { ChildProcess } from 'node:child_process';
import { writeFileSync, writeSync } from 'node:fs';
import { basename, join } from 'node:path';
import { threadId } from 'node:worker_threads';
import { afterAll, afterEach, aroundEach, beforeEach } from 'vitest';
import type { RunnerTask as Task, RunnerTestSuite as Suite } from 'vitest';

/**
 * A setup file that says how long a test really ran once vitest has given up on
 * it. Vitest reports a test that times out as having taken its limit and then
 * stops waiting while the work goes on, so "timed out in 10000ms" is all a log
 * says about a stall that may have been 12 seconds or 3 minutes. Each line this
 * writes starts with `[timed-out test]`.
 *
 * Nothing here prints on a run where nothing times out, and nothing changes
 * what a test returns or throws. See "A test that timed out says how long it
 * really took" in `packages/sigil/src/testing/AGENTS.md` for what it can and
 * cannot see.
 */

/** What every line starts with, so that a CI log can be searched for it. */
const PREFIX = '[timed-out test]';

/**
 * How long, in milliseconds, a file that has a stopped test or hook is held open
 * after its last test, so that the work vitest stopped waiting for can finish
 * and say how long it took. A worker is torn down when its file ends, which is
 * before a stall of any length is over. The environment variable is how the
 * test of this file gives its own fixtures a short one.
 */
const WAIT = Number(process.env.SIGIL_TIMEOUT_REPORT_WAIT ?? 60_000);

/**
 * How long the hold lasts after the last child of a stopped test or hook has
 * exited, when nothing the file stopped waiting for has finished: a body that
 * is only waiting on a promise has nothing this file can see end, so it is not
 * held for the whole of `WAIT`. Long enough for a chain of spawns to start its
 * next one. Another test's child does not keep the hold going.
 */
const GRACE = Math.min(3000, WAIT);

/** A child process a test started: when, and until when, and which attempt. */
interface Child {
  command: string;
  end?: number;
  /**
   * The attempt that was current when it started, when one was and it was still
   * that attempt's to record.
   */
  owner?: Attempt;
  pid: number | undefined;
  /**
   * Set when this child was started after its test had been stopped and the
   * record had already named as many of those as a line may. Its exit is counted
   * rather than printed on its own.
   */
  quiet?: boolean;
  start: number;
}

/** A test body or a hook vitest stopped waiting for, which this file goes on watching. */
interface Stopped {
  /** Whether there is a body to see end, or only the children a hook started. */
  body: boolean;
  /**
   * The child processes charged to it: those still running when vitest stopped
   * waiting, and any it starts afterwards.
   */
  children: Set<Child>;
  /** When it was seen to be over, once it has been. */
  finished?: number;
  /**
   * How many children started after the stop have been given their own exit
   * line. The rest are `laterQuiet`.
   */
  laterNamed: number;
  /** Children started after the stop whose exits are one summary, not a line each. */
  laterQuiet: Child[];
  limit: number;
  /**
   * How many synchronous children were already named, on the stopped line.
   * Ones the body runs afterwards are named when it is seen to finish.
   */
  syncNamed: number;
  name: string;
  start: number;
}

/** The test now running, whose body this file is waiting to see finish. */
interface Running {
  /**
   * Whether the test made an assertion vitest tracks, which also reads `task.promises`.
   * From then on a read is not taken for the end of the body, because it cannot be told apart.
   */
  asserted?: boolean;
  /** How many errors this task had before this attempt, because retries keep them. */
  errors: number;
  /**
   * When vitest first read `task.promises` as a body returned. It is set a microtask after
   * the read, once nothing has said the read was an assertion's.
   */
  read?: number;
  /**
   * Set once `afterEach` has returned, so a callback that outlives the test is
   * not charged to it.
   */
  settled?: boolean;
  start: number;
  stopped?: Stopped;
}

/**
 * One attempt of a test. A retry reuses the task, so the store holds this and
 * not the task: the abandoned attempt's continuation keeps the one it was
 * entered with.
 */
interface Attempt {
  running: Running;
  /** Synchronous children of this attempt, oldest first. They have already exited. */
  sync: Child[];
  task: Task;
}

/** `Test timed out in 10000ms` or `Hook timed out in 30000ms`, as vitest words it. */
const TIMED_OUT = /^(Test|Hook) timed out in (\d+)ms/;

// bound now, because a test that fakes timers replaces `performance.now` for the rest of the file
const now: () => number = performance.now.bind(performance);
const { queueMicrotask: defer, setTimeout: later } = globalThis;

/** What a list held when it was read, to see whether anything was pushed or spliced after. */
interface Snapshot {
  last: unknown;
  size: number;
}

function changed(list: readonly unknown[], before: Snapshot): boolean {
  return list.length !== before.size || list.at(-1) !== before.last;
}

/** Seconds to a tenth: a stall is measured in seconds, and a limit in milliseconds. */
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** How many of the slowest children one line names. The rest are a count. */
const SLOWEST_NAMED = 3;

/** Every child that has not exited, and the slowest few that have. */
const live = new Set<Child>();
const slowest: Child[] = [];
const watching: Stopped[] = [];
/** When a child process last exited, which is what `GRACE` is counted from. */
let lastExit = 0;

/**
 * One line to the real stderr. It goes through `writeSync()` rather than
 * `console`, which a worker thread hands to the main thread to print: a line
 * that is written while the worker is about to be torn down would never arrive.
 */
function say(line: string): void {
  const text = `${PREFIX} ${line}\n`;
  // a pipe that is full and not blocking answers EAGAIN, which is a reason to try
  // again a moment later and not to lose the line
  for (let tries = 0; tries < 50; tries++) {
    try {
      writeSync(2, text);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') {
        // a closed stderr is no reason to fail a test
        return;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

/**
 * Text that is safe to put in a log line. A command line or a test name can hold
 * a control or format character, which would end the line or move the cursor,
 * and a line that does not start with the prefix cannot be searched for.
 */
function plain(text: string): string {
  // U+2028 and U+2029 are not format characters, and end a line to a reader that splits on them
  return text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (char) => {
    const code = char.codePointAt(0)!;
    return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, '0')}`;
  });
}

/** A command line cut at 120 characters, then made safe for one log line. */
function commandLine(parts: readonly string[]): string {
  return plain([...parts.join(' ')].slice(0, 120).join(''));
}

function listChildren(children: Iterable<Child>, at: number): string {
  return [...children]
    .map(
      (child) =>
        `\`${child.command}\` (pid ${child.pid ?? '?'}, ${seconds((child.end ?? at) - child.start)})`
    )
    .join('; ');
}

/** ` Child processes running: ...`, or nothing when there are none. */
function running(children: Iterable<Child>, at: number): string {
  const listed = listChildren(children, at);
  return listed ? ` Child processes running: ${listed}.` : '';
}

/**
 * ` Child processes: ...`, for ones that have already exited, or nothing.
 * The slowest few are named and the rest are a count, the same bound as the
 * children this file keeps after they exit.
 */
function finished(children: readonly Child[], at: number): string {
  const ranked = [...children].sort((a, b) => (b.end ?? at) - b.start - ((a.end ?? at) - a.start));
  const shown = ranked.slice(0, SLOWEST_NAMED);
  const listed = listChildren(shown, at);
  if (!listed) {
    return '';
  }
  const rest = ranked.length - shown.length;
  return ` Child processes: ${listed}${rest > 0 ? ` and ${rest} more` : ''}.`;
}

/**
 * One line for the children a stopped body started after the ones whose exits
 * were printed. Written once, when the hold ends, so a poll cannot fill the log.
 * It follows "the body finished" and can sit far from those exit lines, so it
 * says what it is counting rather than reading as the next clause of one.
 */
function laterLine(children: readonly Child[], at: number): string {
  if (children.length === 0) {
    return '';
  }
  const ranked = [...children].sort((a, b) => (b.end ?? at) - b.start - ((a.end ?? at) - a.start));
  const shown = ranked.slice(0, SLOWEST_NAMED);
  return `${children.length} more child processes exited after the stop, the slowest: ${listChildren(shown, at)}.`;
}

/** `file > describe > test`, as vitest names it in its own report. */
function nameOf(task: Task): string {
  const names: string[] = [];
  for (
    let at: Task | undefined = task;
    at;
    at = at.suite ?? (at.file === at ? undefined : at.file)
  ) {
    names.unshift(at.name);
  }
  return plain(names.join(' > '));
}

/** The timeout vitest recorded against a task, if it did, from its `from`th error on. */
function timeoutOf(task: Task, from = 0): { hook: boolean; limit: number } | undefined {
  for (const error of task.result?.errors?.slice(from) ?? []) {
    const match = TIMED_OUT.exec(error.message);
    if (match) {
      return { hook: match[1] === 'Hook', limit: Number(match[2]) };
    }
  }
  return undefined;
}

/** Whether a stopped test or hook that is not over still has a child process running. */
function stillRunning(): boolean {
  for (const watched of watching) {
    // a test whose body was seen to finish is over, and a server it left running
    // is not what another stopped test is waiting on
    if (isOver(watched)) {
      continue;
    }
    for (const child of watched.children) {
      if (child.end === undefined) {
        return true;
      }
    }
  }
  return false;
}

/** Whether what a watcher is waiting for has happened. */
function isOver(watched: Stopped): boolean {
  if (watched.finished !== undefined) {
    return true;
  }
  // a hook has no body to see end, and has nothing more to say once its children
  // have gone. A body is over only when it is seen to finish: the children it
  // was waiting on are not the end of a chain of spawns
  return !watched.body && [...watched.children].every((child) => child.end !== undefined);
}

/**
 * The attempt whose body is on the stack. `aroundEach` enters it for `beforeEach`,
 * the body and `afterEach`, and a continuation of that body keeps it after the
 * hook has returned, which is when a timeout has already stopped waiting. A retry
 * enters a new one; the abandoned attempt's continuation keeps the old one.
 */
const owners = new AsyncLocalStorage<Attempt>();

/**
 * Whether a spawn in this attempt's context is still that attempt's. A callback
 * created while the test was running keeps the store after the test has finished,
 * and a shared resource would otherwise stay charged to the test that created it.
 */
function chargeable(attempt: Attempt): boolean {
  const entry = attempt.running;
  // the body was seen to finish, including one this file had stopped waiting for
  if (entry.stopped?.finished !== undefined) {
    return false;
  }
  // afterEach has run and the attempt was not stopped: it passed, or failed for
  // some other reason, and a later spawn is not its work
  if (entry.settled && entry.stopped === undefined) {
    return false;
  }
  // the body has returned and no stopped record was opened. This is the window
  // before afterEach, and a body vitest found overdue only as it returned
  if (entry.read !== undefined && entry.stopped === undefined) {
    return false;
  }
  return true;
}

/**
 * Charge `child` to the attempt that is current, when that attempt is still
 * running. A child started after a stop joins that record, and past the first
 * few of those its exit is not its own line.
 */
function claim(child: Child): void {
  const attempt = owners.getStore();
  if (!attempt || !chargeable(attempt)) {
    return;
  }
  child.owner = attempt;
  const watched = attempt.running.stopped;
  if (!watched) {
    return;
  }
  watched.children.add(child);
  if (watched.laterNamed < SLOWEST_NAMED) {
    watched.laterNamed++;
    return;
  }
  child.quiet = true;
}

const GUARD = Symbol.for('sigil.timeout-report');
const proto = ChildProcess.prototype as unknown as Record<symbol, unknown> & {
  spawn: (this: ChildProcess, ...args: unknown[]) => unknown;
};

// Every spawn, exec, execFile and fork goes through this one method, and
// listening for an exit changes nothing about the child. An `error` listener
// would, since it stops node throwing for an unhandled one, so there is none:
// `close` follows an `error` for a child that never started
if (!proto[GUARD]) {
  proto[GUARD] = true;
  const spawn = proto.spawn;
  proto.spawn = function (this: ChildProcess, ...args: unknown[]): unknown {
    const result = spawn.apply(this, args);
    const child: Child = {
      // the program by its name, because the path to node is most of 120 characters
      command: commandLine([basename(this.spawnargs[0] ?? ''), ...this.spawnargs.slice(1)]),
      pid: this.pid,
      start: now(),
    };
    claim(child);
    live.add(child);
    const done = (): void => {
      if (child.end !== undefined) {
        return;
      }
      child.end = now();
      live.delete(child);
      slowest.push(child);
      slowest.sort((a, b) => b.end! - b.start - (a.end! - a.start));
      slowest.length = Math.min(slowest.length, SLOWEST_NAMED);
      let watchedExit = false;
      for (const watched of watching) {
        if (!watched.children.has(child)) {
          continue;
        }
        // only a watcher still being waited on counts towards the grace
        if (!isOver(watched)) {
          watchedExit = true;
        }
        // a child running at the stop, and the first few started afterwards, each
        // get a line. The rest would be one line per spawn for the whole of the
        // hold: a poll writes hundreds, so they are counted and named once at the end
        if (child.quiet) {
          watched.laterQuiet.push(child);
          continue;
        }
        say(
          `${watched.name}: \`${child.command}\` exited after running ${seconds(child.end - child.start)} (limit ${watched.limit} ms)`
        );
      }
      // grace is counted from a child the hold is actually waiting on
      if (watchedExit) {
        lastExit = child.end;
      }
    };
    this.once('exit', done);
    this.once('close', done);
    return result;
  };
}

// spawnSync, execFileSync and execSync do not go through the prototype. Replacing
// the exported functions does not reach an `import` of them, and execFileSync
// does not call the exported spawnSync: the one function all three call is this
// binding. It is a deprecated internal, so a missing or refused one is skipped
// and those children go unnamed rather than failing the file. A synchronous
// spawn blocks the worker, so the time is the wrapper's own clock. A passing
// test records them and prints nothing
interface SyncOptions {
  args?: readonly string[];
  file?: string;
}
interface SyncBinding {
  spawn: (this: unknown, options: SyncOptions) => unknown;
}
const SYNC = Symbol.for('sigil.timeout-report.sync');

let syncBinding: SyncBinding | undefined;
try {
  const bind = (process as unknown as { binding?(name: string): unknown }).binding;
  const found = typeof bind === 'function' ? bind.call(process, 'spawn_sync') : undefined;
  if (
    typeof found === 'object' &&
    found !== null &&
    typeof (found as SyncBinding).spawn === 'function'
  ) {
    syncBinding = found as SyncBinding;
  }
} catch {
  // removed, or refused (ERR_ACCESS_DENIED under --permission)
  syncBinding = undefined;
}

function pidOf(result: unknown): number | undefined {
  if (typeof result === 'object' && result !== null && 'pid' in result) {
    const pid = (result as { pid?: unknown }).pid;
    if (typeof pid === 'number') {
      return pid;
    }
  }
  return undefined;
}

/** `args[0]` repeats `file`, so the command is the program's name and the rest. */
function commandFromSync(options: SyncOptions): string {
  const args = options.args ?? [];
  const file = options.file ?? args[0] ?? '';
  const rest = args[0] === file ? args.slice(1) : args;
  return commandLine([basename(file), ...rest]);
}

/** Wraps the binding's `spawn`, or leaves it alone if the binding refuses. */
function wrapSync(binding: SyncBinding): void {
  const spawn = binding.spawn;
  const wrapped = function (this: unknown, options: SyncOptions): unknown {
    const start = now();
    let result: unknown;
    try {
      result = spawn.call(this, options);
      return result;
    } finally {
      const attempt = owners.getStore();
      if (attempt && chargeable(attempt)) {
        const child: Child = {
          command: commandFromSync(options),
          end: now(),
          owner: attempt,
          pid: pidOf(result),
          start,
        };
        attempt.sync.push(child);
      }
    }
  };
  // a binding a Node release made frozen, read-only or a proxy throws here, in a
  // strict module, at import: that would fail every test file the setup file is
  // given, where it should only leave synchronous children unnamed
  try {
    binding.spawn = wrapped;
    Reflect.set(binding, SYNC, true);
  } catch {
    // refused: left as it was, the way a missing binding is
  }
}

if (syncBinding && !Reflect.get(syncBinding, SYNC)) {
  wrapSync(syncBinding);
}

// the first hook a setup file registers is the outermost, so this store is the
// one a nested aroundEach and the test body run inside
aroundEach(async (runTest, { task }) => {
  const attempt: Attempt = { running: { errors: 0, start: 0 }, sync: [], task };
  await owners.run(attempt, () => runTest());
});

/** Whatever `task.promises` held, which an accessor on it has to go on answering with. */
const held = new WeakMap<Task, unknown>();

beforeEach(({ task }) => {
  const attempt = owners.getStore();
  // `aroundEach` always enters one. Without it there is nothing to time, and
  // the test's result is unchanged
  if (attempt === undefined) {
    return;
  }
  // this setup file's `beforeEach` runs before the test file's own, so a body is
  // timed from before its file's hooks: a test with a slow one reads longer than
  // vitest's limit, which counts the body alone. The attempt was created in
  // `aroundEach`, so a retry's previous attempt keeps its own list
  const entry = attempt.running;
  entry.errors = task.result?.errors?.length ?? 0;
  entry.start = now();
  if (!held.has(task)) {
    held.set(task, task.promises);
  }
  // vitest reads `task.promises` once, right after a body returns, to wait for
  // an assertion nobody awaited, and that read is the one place the end of a
  // body can be seen once the timeout has already failed it. A body that throws
  // is never seen to end. A body that makes an assertion vitest tracks
  // (`.resolves`, `.rejects`, `expect.poll`) reads it as well, and then writes the list
  // if there was none or pushes onto it if there was, in the same synchronous run.
  // Neither can be seen from the read alone, so a read is judged a microtask later: a
  // write or a change to the list means it was an assertion's, and such a body
  // cannot be told apart from its own end, so its reads are not taken for it
  // what is held belongs to the task and not to the attempt: a retry defines the
  // accessor again, and an assertion nobody awaited in the attempt before it is
  // still what vitest has to wait for. The read itself belongs to whichever
  // attempt is on the stack. That is the store, because the abandoned attempt's
  // body ends inside its own continuation, and the accessor it finds is the
  // later attempt's. Landing the read on the closure would mark the later
  // attempt finished and drop every child it starts afterwards. Only an attempt
  // of this task, since under `it.concurrent` the stack can be another test's
  const stored = (): Attempt => {
    const store = owners.getStore();
    return store?.task === task ? store : attempt;
  };
  Object.defineProperty(task, 'promises', {
    configurable: true,
    get() {
      const current = stored();
      const record = current.running;
      if (record.asserted) {
        return held.get(task);
      }
      const at = now();
      const list = held.get(task);
      // a read is not taken for the end of the body until the microtask after it:
      // an assertion reads the list and then either writes it or pushes onto it, in
      // the same synchronous run, and neither can be seen from the read alone
      const before = Array.isArray(list) ? { last: list.at(-1), size: list.length } : undefined;
      defer(() => {
        if (record.asserted) {
          return;
        }
        const after = held.get(task);
        if (Array.isArray(after) && before && changed(after, before)) {
          // a write is caught by the setter. A push onto a list that was already there
          // is only seen here, and a splice by an assertion that settled looks the same:
          // the read is not known to be the end of the body, so it is not taken for one
          record.asserted = true;
          return;
        }
        // a body is read once as it returns, and a file's own `afterEach` that asserts
        // comes after that, so what was read first is the end
        record.read ??= at;
        const watched = record.stopped;
        if (watched && watched.finished === undefined) {
          watched.finished = record.read;
          // synchronous children the body ran after it was stopped. The ones from
          // before that were named on the stopped line
          const since = finished(current.sync.slice(watched.syncNamed), record.read);
          say(
            `${watched.name}: the body finished ${seconds(record.read - watched.start)} after the test started (limit ${watched.limit} ms)${since ? `.${since}` : ''}`
          );
        }
      });
      return list;
    },
    set(value: unknown) {
      // the read that came just before this write was the assertion looking for the list
      stored().running.asserted = true;
      held.set(task, value);
    },
  });
});

afterEach(({ task }) => {
  const attempt = owners.getStore();
  if (attempt === undefined) {
    return;
  }
  const entry = attempt.running;
  try {
    // a test that is meant to fail passes by timing out, and a retry that passes
    // keeps the errors of the attempt before it: neither is a stall to explain
    const timeout = task.fails ? undefined : timeoutOf(task, entry.errors);
    if (timeout === undefined) {
      return;
    }
    const { limit } = timeout;
    const at = now();
    if (!timeout.hook && entry.read !== undefined) {
      // the body had already returned when vitest found it overdue: one that never
      // yields cannot be stopped, since the timer waits for it, and one that was
      // ended by its own `afterEach` returns before this runs
      const named = finished(attempt.sync, at);
      say(
        `${nameOf(task)}: the body returned ${seconds(entry.read - entry.start)} after the test started, past its limit of ${limit} ms${named ? `.${named}` : ''}`
      );
      return;
    }
    const sync = attempt.sync;
    const watched: Stopped = {
      body: !timeout.hook,
      // a child started later is added by claim(), including one the body starts
      // after this test was stopped. Past the first few, its exit is not its own line
      children: new Set([...live].filter((child) => child.owner === attempt)),
      laterNamed: 0,
      laterQuiet: [],
      limit,
      name: nameOf(task),
      start: entry.start,
      // these have already exited; ones the body runs after this are named when it finishes
      syncNamed: sync.length,
    };
    watching.push(watched);
    entry.stopped = watched;
    say(
      `${watched.name}: ${timeout.hook ? 'a hook timed out' : 'stopped'} at its limit of ${limit} ms${timeout.hook ? '.' : ', and its body is still running.'}${running(watched.children, at)}${finished(sync, at)}`
    );
  } finally {
    entry.settled = true;
  }
});

/** Every suite under `suite`, itself included, whose own hook timed out. */
function suitesWithHookTimeouts(suite: Suite): Suite[] {
  const found = timeoutOf(suite) ? [suite] : [];
  for (const task of suite.tasks) {
    if (task.type === 'suite') {
      found.push(...suitesWithHookTimeouts(task));
    }
  }
  return found;
}

// vitest reads the first parameter of a suite hook for the fixtures it names, and refuses
// anything but a destructuring pattern, a rest element and every name nothing defines: the
// empty pattern is the only one that is accepted, and the suite itself is the second
// oxlint-disable-next-line no-empty-pattern
afterAll(async ({}, suite) => {
  const ended = now();
  // a suite hook runs outside the per-test store, so a child it started has no
  // attempt. Keep every live child that is not a stopped test's: one with no
  // attempt, and one whose test passed, which an afterAll is waiting on. A
  // child of a test this file already stopped for stays with that test
  for (const hooked of suitesWithHookTimeouts(suite)) {
    const watched: Stopped = {
      body: false,
      children: new Set(
        [...live].filter(
          (child) => child.owner === undefined || child.owner.running.stopped === undefined
        )
      ),
      laterNamed: 0,
      laterQuiet: [],
      limit: timeoutOf(hooked)!.limit,
      name: nameOf(hooked),
      start: ended,
      syncNamed: 0,
    };
    watching.push(watched);
    const slow = listChildren(slowest, ended);
    say(
      `${watched.name}: a hook timed out at its limit of ${watched.limit} ms.${running(watched.children, ended)}${slow ? ` The slowest to exit in this file: ${slow}.` : ''}`
    );
  }
  // a worker is torn down when its file ends, which is before a stall is over:
  // holding it is what lets the work that outlived its limit say how long it ran.
  // Only a child charged to something this file stopped waiting for keeps it
  // open, and `GRACE` after the last of those exits is long enough for a chain
  // to start its next. A body that is only waiting on a promise has nothing
  // here to see end
  while (
    watching.some((watched) => !isOver(watched)) &&
    now() - ended < WAIT &&
    (stillRunning() || now() - Math.max(ended, lastExit) < GRACE)
  ) {
    await new Promise((resolve) => later(resolve, 50));
  }
  const at = now();
  for (const watched of watching) {
    const quiet = laterLine(watched.laterQuiet, at);
    if (quiet) {
      say(`${watched.name}: ${quiet}`);
    }
    if (!isOver(watched)) {
      const still = running(
        [...watched.children].filter((child) => child.end === undefined),
        at
      );
      say(
        watched.body
          ? `${watched.name}: not seen to finish in the ${seconds(at - watched.start)} after it started, ${seconds(at - ended)} of them after its file ended.${still}`
          : `${watched.name}: a hook's child processes were still running ${seconds(at - ended)} after its file ended.${still}`
      );
    }
  }
}, WAIT + 10_000);

/**
 * Which test this worker is in, written where `scripts/test-stall-reporter.mjs`
 * can read it when the run goes silent (SIG-1254).
 *
 * A worker that blocks in a synchronous call cannot say what it was doing: vitest
 * reports a test to the main process in batches, and the batch holding "this test
 * started" is still in the worker when the worker stops. So the worker writes the
 * name itself, to a file of its own, before the test runs and empties it after. It
 * is a plain synchronous write, which is the one thing that gets out of a thread
 * about to block. Only when the reporter has made a directory for it and named it
 * in `SIGIL_TEST_STALL_DIR`, which is CI's run and nobody's local one. A worker has one
 * note, so concurrent tests (`it.concurrent`) overwrite and empty one another's: a block in
 * one of those is named for a sibling or for none, and the file is still named.
 */
const stallNote = process.env.SIGIL_TEST_STALL_DIR
  ? join(process.env.SIGIL_TEST_STALL_DIR, `${process.pid}-${threadId}`)
  : undefined;

if (stallNote) {
  beforeEach(({ task }) => {
    try {
      // `file > describe > test`, which is how the report above names it too
      writeFileSync(stallNote, `${task.file.projectName ?? ''} ${nameOf(task)}`.trim());
    } catch {
      // a note that cannot be written is a stall that is named by its file only
    }
  });

  afterEach(() => {
    try {
      writeFileSync(stallNote, '');
    } catch {
      // as above
    }
  });
}
