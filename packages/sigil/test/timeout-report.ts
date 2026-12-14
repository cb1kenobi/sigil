import { ChildProcess } from 'node:child_process';
import { writeSync } from 'node:fs';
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
  /** The last time vitest read `task.promises`, which it does when a body returns. */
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

/**
 * One line to the real stderr. It goes through `writeSync()` rather than
 * `console`, which a worker thread hands to the main thread to print: a line
 * that is written while the worker is about to be torn down would never arrive.
 */
function say(line: string): void {
  try {
    writeSync(2, `${PREFIX} ${line}\n`);
  } catch {
    // a closed stderr is no reason to fail a test
  }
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
  return names.join(' > ');
}

/** The timeout vitest recorded against a task, if it did. */
function timeoutOf(task: Task): { hook: boolean; limit: number } | undefined {
  for (const error of task.result?.errors ?? []) {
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
  // a body that throws is never seen to end, but the children it was waiting on
  // are, and it has no more to say once they have gone
  return (
    (!watched.body || watched.children.size > 0) &&
    [...watched.children].every((child) => child.end !== undefined)
  );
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
      command: this.spawnargs.join(' ').slice(0, 120),
      pid: this.pid,
      start: now(),
    };
    live.add(child);
    const done = (): void => {
      if (child.end !== undefined) {
        return;
      }
      child.end = now();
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

beforeEach(({ task }) => {
  const entry: Running = { start: now() };
  entries.set(task, entry);
  // vitest reads `task.promises` right after a body returns, to wait for an
  // assertion nobody awaited, and that read is the one place the end of a body
  // can be seen once the timeout has already failed it. A body that throws is
  // never seen to end. The property is read when an assertion is made as well,
  // so a read after the limit is "returned, or asserted again", which is close
  // enough to say how long a stall was
  let promises: unknown;
  Object.defineProperty(task, 'promises', {
    configurable: true,
    get() {
      entry.read = now();
      const watched = entry.stopped;
      if (watched && watched.finished === undefined) {
        watched.finished = entry.read;
        say(
          `${watched.name}: the body finished ${seconds(entry.read - watched.start)} after the test started (limit ${watched.limit} ms)`
        );
      }
      return promises;
    },
    set(value: unknown) {
      promises = value;
    },
  });
});

afterEach(({ task }) => {
  const timeout = timeoutOf(task);
  const entry = entries.get(task);
  if (timeout === undefined || entry === undefined) {
    return;
  }
  const { limit } = timeout;
  const at = now();
  if (!timeout.hook && entry.read !== undefined && entry.read - entry.start >= limit) {
    // a body that never yields cannot be stopped: the timer waits until it
    // returns, and vitest then fails it for being late
    say(
      `${nameOf(task)}: the body ran ${seconds(entry.read - entry.start)} against a limit of ${limit} ms, and returned late`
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
  while (watching.some((watched) => !isOver(watched)) && now() - ended < WAIT) {
    await new Promise((resolve) => later(resolve, 50));
  }
  const at = now();
  for (const watched of watching) {
    if (!isOver(watched)) {
      say(
        `${watched.name}: not seen to finish in the ${seconds(at - watched.start)} after it started, ${seconds(at - ended)} of them after its file ended.${running(
          [...watched.children].filter((child) => child.end === undefined),
          at
        )}`
      );
    }
  }
}, WAIT + 10_000);
