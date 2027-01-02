import { t as MountOptions } from "./mount-072c793e.mjs";
import { d as SpinnerOptions } from "./spinner-2393a27f.mjs";
declare const SKIPPED: unique symbol;
/** What a task returns to say it chose not to run. See `skip()`. */
interface Skip {
  readonly [SKIPPED]: true;
  /** Why, if the task said. */
  readonly reason?: string;
}
/**
 * Marks a task as skipped, for a task that finds at run time that it has nothing
 * to do.
 *
 * A value rather than a thrown error: a skip is an ordinary outcome of the
 * work, and a task that threw to say so would be indistinguishable from one
 * that failed to the first `catch` that did not know the difference.
 *
 * @param reason - Why, shown beside the title.
 * @returns The marker to return.
 */
declare function skip(reason?: string): Skip;
interface TaskLogOptions extends MountOptions {
  /**
   * How many lines are kept for a failure to show. Defaults to 1000.
   *
   * Bounded because the thing feeding this is a subprocess, and a build that
   * prints a million lines is not a reason for the one writing it down to run
   * out of memory. The newest are kept, since the end of a log is where the
   * failure is.
   */
  retain?: number;
  /** How many lines of output are shown at once. Defaults to 6. */
  limit?: number;
  /** What the work is, shown above the output. */
  title: string;
}
interface TaskLog {
  /** Writes a line of the work's output into the window. Several lines are several. */
  message(line: string): void;
  /** Whether it has been settled with `success()` or `error()`. */
  readonly settled: boolean;
  /**
   * Feeds the window from a stream, a line at a time, and resolves when it ends.
   *
   * A chunk is not a line, so what arrives is split on its breaks and a line
   * that straddles two chunks is joined back up.
   */
  stream(source: AsyncIterable<string | Uint8Array>): Promise<void>;
  /** Ends the work as done, and takes the output with it. */
  success(text?: string): void;
  /** Ends the work as failed, and leaves everything it printed on screen. */
  error(text?: string): void;
}
/**
 * A window of a subprocess's output under a title: the most recent lines while
 * it runs, gone when it succeeds and all of it kept when it fails.
 *
 * Where there is no terminal there is nothing to repaint, so the window is not
 * drawn: the title is written once, each line as it arrives, and a settled line
 * at the end -- which is what a spinner leaves in a log, and what a CI log wants
 * from a build. A quiet run writes nothing at all.
 *
 * @param opts - The title, and how tall the window is.
 * @returns The log, drawn.
 */
declare function taskLog(opts: TaskLogOptions): TaskLog;
/** What a task is handed. */
interface TaskContext {
  /**
   * Opens a window of output for this task, under its line.
   *
   * Settled for the task if it is not settled by the time the task ends: a
   * resolved task collapses it and a thrown one leaves what it printed. Asking
   * twice hands back the same window.
   */
  log(opts?: Pick<TaskLogOptions, "limit" | "retain">): TaskLog;
  /** Changes what the task's line says while it runs. */
  message(text: string): void;
  /**
   * Aborted when the list this task belongs to stops early -- a sibling failed
   * under `failFast` -- so that work already running can be told to stop.
   *
   * A task that rejects with the abort settles as cancelled rather than failed:
   * it did what it was asked.
   */
  readonly signal: AbortSignal;
  /**
   * Runs a list of subtasks under this task's line, one level further in.
   *
   * The same function as `tasks()` with its own `concurrency` and `failFast`,
   * drawing into the same frame. A subtask that fails rejects this promise, so
   * the parent fails with it unless it catches -- which is the whole of how a
   * parent's outcome follows its children's.
   */
  tasks(list: readonly Task[], opts?: TaskListOptions): Promise<TaskOutcome[]>;
}
/**
 * What a task may return: nothing, the text to settle on, a `skip()`, or what
 * its subtasks came to -- so that a task which is only a group of subtasks can
 * be `({ tasks }) => tasks([...])`. The last settles on the title, as nothing
 * does.
 */
type TaskResultValue = string | Skip | void | readonly TaskOutcome[];
/** How a failed task is tried again. */
interface TaskRetry {
  /** How long to wait before each new attempt, in milliseconds. Defaults to 0. */
  delay?: number;
  /** How many more attempts after the first. */
  tries: number;
}
interface Task {
  /** Whether it runs at all. A disabled task leaves no line. Defaults to true. */
  enabled?: boolean;
  /**
   * How many more times to run it if it throws: a number of tries, or the tries
   * and a delay between them. Defaults to none.
   *
   * Its line says which retry it is on while it runs. A task that returns
   * `skip()` is not retried, and nor is one cancelled by a sibling's failure.
   */
  retry?: number | TaskRetry;
  /** The work. */
  task(context: TaskContext): TaskResultValue | Promise<TaskResultValue>;
  /** What it is, shown while it runs. */
  title: string;
}
/** How one task ended. */
interface TaskOutcome {
  /** Why it was skipped, if it said. */
  reason?: string;
  /** `skip` for a task that chose not to run, `success` for one that did. */
  outcome: "skip" | "success";
  /** What its line settled on. */
  title: string;
}
/** How one list runs: on its own, or as a task's subtasks. */
interface TaskListOptions {
  /**
   * How many tasks run at once. Defaults to 1, which is one after another.
   * `Infinity` runs them all. Each running task has a row of its own.
   */
  concurrency?: number;
  /**
   * Whether the first failure stops the list. Defaults to true.
   *
   * Stopping means nothing new starts and the tasks already running are told
   * through their `signal`, waited for, and left on screen as they end; the
   * first error is then rethrown. `false` runs every task whatever fails and
   * then rejects with an `AggregateError` holding each failure, in list order.
   */
  failFast?: boolean;
}
interface TasksOptions extends Omit<SpinnerOptions, "text">, TaskListOptions {}
/**
 * Runs a list of tasks, each with a line of its own: one after another by
 * default, or `concurrency` at a time.
 *
 * A task settles its line as done, with the string it returns if it returned
 * one in place of the title; as skipped, if it returned `skip()`; or as failed,
 * if it threw and had no retries left. A failure stops the list unless
 * `failFast` is `false`, and is rethrown to the caller, who owns what a failure
 * means. A task's `context.tasks()` runs subtasks under its line.
 *
 * @param list - The tasks.
 * @param opts - How many at once, what a failure does, and how the lines look.
 * @returns How each task that ran ended, in list order.
 */
declare function tasks(list: readonly Task[], opts?: TasksOptions): Promise<TaskOutcome[]>;
export { TaskLog as a, TaskResultValue as c, skip as d, taskLog as f, TaskListOptions as i, TaskRetry as l, Task as n, TaskLogOptions as o, tasks as p, TaskContext as r, TaskOutcome as s, Skip as t, TasksOptions as u };