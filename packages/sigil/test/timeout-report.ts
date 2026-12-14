import { ChildProcess } from 'node:child_process';
import { writeSync } from 'node:fs';
import { basename } from 'node:path';
import { afterAll, afterEach, beforeEach } from 'vitest';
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
 * How long the hold lasts after the last child process has exited, when nothing
 * the file stopped waiting for has finished: a body that is only waiting on a
 * promise has nothing this file can see end, so it is not held for the whole of
 * `WAIT`. Long enough for a chain of spawns to start its next one.
 */
const GRACE = Math.min(3000, WAIT);

/** A child process a test started: when, and until when. */
interface Child {
  command: string;
  end?: number;
  pid: number | undefined;
  start: number;
}

/** A test body or a hook vitest stopped waiting for, which this file goes on watching. */
interface Stopped {
  /** Whether there is a body to see end, or only the children a hook started. */
  body: boolean;
  /** The child processes that were running for it when vitest stopped waiting. */
  children: Set<Child>;
  /** When it was seen to be over, once it has been. */
  finished?: number;
  limit: number;
  name: string;
  start: number;
}

/** The test now running, whose body this file is waiting to see finish. */
interface Running {
  /** Whether the test made an assertion vitest tracks, which also reads `task.promises`. */
  asserted?: boolean;
  /** How many errors this task had before this attempt, because retries keep them. */
  errors: number;
  /** When vitest read `task.promises`, which it does once, as a body returns. */
  read?: number;
  start: number;
  stopped?: Stopped;
}

/** `Test timed out in 10000ms` or `Hook timed out in 30000ms`, as vitest words it. */
const TIMED_OUT = /^(Test|Hook) timed out in (\d+)ms/;

// bound now, because a test that fakes timers replaces `performance.now` for the rest of the file
const now: () => number = performance.now.bind(performance);
const { setTimeout: later } = globalThis;

/** Seconds to a tenth: a stall is measured in seconds, and a limit in milliseconds. */
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/** Every child that has not exited, and the three slowest that have. */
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

const GUARD = Symbol.for('sigil.timeout-report');
const proto = ChildProcess.prototype as unknown as Record<symbol, unknown> & {
  spawn: (this: ChildProcess, ...args: unknown[]) => unknown;
};

// Every spawn, exec, execFile and fork goes through this one method, and
// listening for an exit changes nothing about the child. An `error` listener
// would, since it stops node throwing for an unhandled one, so there is none:
// `close` follows an `error` for a child that never started. A `spawnSync()`
// is not seen, and does not need to be: it blocks the thread until it returns,
// so vitest finds the test overdue only when it is over and reports how long
// it really took
if (!proto[GUARD]) {
  proto[GUARD] = true;
  const spawn = proto.spawn;
  proto.spawn = function (this: ChildProcess, ...args: unknown[]): unknown {
    const result = spawn.apply(this, args);
    const child: Child = {
      // the program by its name, because the path to node is most of 120 characters
      command: plain(
        [...[basename(this.spawnargs[0] ?? ''), ...this.spawnargs.slice(1)].join(' ')]
          .slice(0, 120)
          .join('')
      ),
      pid: this.pid,
      start: now(),
    };
    live.add(child);
    const done = (): void => {
      if (child.end !== undefined) {
        return;
      }
      child.end = now();
      lastExit = child.end;
      live.delete(child);
      slowest.push(child);
      slowest.sort((a, b) => b.end! - b.start - (a.end! - a.start));
      slowest.length = Math.min(slowest.length, 3);
      for (const watched of watching) {
        if (watched.children.has(child)) {
          say(
            `${watched.name}: \`${child.command}\` exited after running ${seconds(child.end - child.start)} (limit ${watched.limit} ms)`
          );
        }
      }
    };
    this.once('exit', done);
    this.once('close', done);
    return result;
  };
}

/** What each test now running is waiting on, by task: tests may run concurrently. */
const entries = new WeakMap<Task, Running>();

/** Whatever `task.promises` held, which an accessor on it has to go on answering with. */
const held = new WeakMap<Task, unknown>();

beforeEach(({ task }) => {
  // this setup file's `beforeEach` runs before the test file's own, so a body is
  // timed from before its file's hooks: a test with a slow one reads longer than
  // vitest's limit, which counts the body alone
  const entry: Running = { errors: task.result?.errors?.length ?? 0, start: now() };
  entries.set(task, entry);
  if (!held.has(task)) {
    held.set(task, task.promises);
  }
  // vitest reads `task.promises` once, right after a body returns, to wait for
  // an assertion nobody awaited, and that read is the one place the end of a
  // body can be seen once the timeout has already failed it. A body that throws
  // is never seen to end. A body that makes an assertion vitest tracks
  // (`.resolves`, `.rejects`, `expect.poll`) reads and writes it as well, and
  // the setter is how that is known: such a body cannot be told apart from its
  // own end, so its reads are not taken for it
  // what is held belongs to the task and not to the attempt: a retry defines the
  // accessor again, and an assertion nobody awaited in the attempt before it is
  // still what vitest has to wait for
  Object.defineProperty(task, 'promises', {
    configurable: true,
    get() {
      if (entry.asserted) {
        return held.get(task);
      }
      entry.read = now();
      const watched = entry.stopped;
      if (watched && watched.finished === undefined) {
        watched.finished = entry.read;
        say(
          `${watched.name}: the body finished ${seconds(entry.read - watched.start)} after the test started (limit ${watched.limit} ms)`
        );
      }
      return held.get(task);
    },
    set(value: unknown) {
      // the read that came just before this write was the assertion looking for the list
      entry.asserted = true;
      entry.read = undefined;
      held.set(task, value);
    },
  });
});

afterEach(({ task }) => {
  const entry = entries.get(task);
  // a test that is meant to fail passes by timing out, and a retry that passes
  // keeps the errors of the attempt before it: neither is a stall to explain
  const timeout = entry === undefined || task.fails ? undefined : timeoutOf(task, entry.errors);
  if (timeout === undefined || entry === undefined) {
    return;
  }
  const { limit } = timeout;
  const at = now();
  if (!timeout.hook && entry.read !== undefined) {
    // the body had already returned when vitest found it overdue: one that never
    // yields cannot be stopped, since the timer waits for it, and one that was
    // ended by its own `afterEach` returns before this runs
    say(
      `${nameOf(task)}: the body returned ${seconds(entry.read - entry.start)} after the test started, past its limit of ${limit} ms`
    );
    return;
  }
  const watched: Stopped = {
    body: !timeout.hook,
    children: new Set([...live].filter((child) => child.start >= entry.start)),
    limit,
    name: nameOf(task),
    start: entry.start,
  };
  watching.push(watched);
  entry.stopped = watched;
  say(
    `${watched.name}: ${timeout.hook ? 'a hook timed out' : 'stopped'} at its limit of ${limit} ms${timeout.hook ? '.' : ', and its body is still running.'}${running(watched.children, at)}`
  );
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
  // a suite's hook has no test to hang its children on: they are every child still
  // running now, which is the hook's own once its tests have all been skipped
  for (const hooked of suitesWithHookTimeouts(suite)) {
    const watched: Stopped = {
      body: false,
      children: new Set(live),
      limit: timeoutOf(hooked)!.limit,
      name: nameOf(hooked),
      start: ended,
    };
    watching.push(watched);
    const slow = listChildren(slowest, ended);
    say(
      `${watched.name}: a hook timed out at its limit of ${watched.limit} ms.${running(watched.children, ended)}${slow ? ` The slowest to exit in this file: ${slow}.` : ''}`
    );
  }
  // a worker is torn down when its file ends, which is before a stall is over:
  // holding it is what lets the work that outlived its limit say how long it ran
  // for as long as a child process is running, and for `GRACE` after the last
  // one: a body that is only waiting on a promise has nothing here to see end
  while (
    watching.some((watched) => !isOver(watched)) &&
    now() - ended < WAIT &&
    (live.size > 0 || now() - Math.max(ended, lastExit) < GRACE)
  ) {
    await new Promise((resolve) => later(resolve, 50));
  }
  const at = now();
  for (const watched of watching) {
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
