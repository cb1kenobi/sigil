import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from 'node:child_process';

/*
 * Starting a real bash in a test, and starting it again when Git Bash did not start (SIG-1212).
 *
 * On Windows CI, Git Bash sometimes dies before it runs anything:
 *
 *   0 [main] bash (8784) C:\Program Files\Git\bin\..\usr\bin\bash.exe: *** fatal error - add_item
 *   ("\??\C:\Program Files\Git", "/", ...) failed, errno 1
 *
 * with exit status 3221225477 (0xC0000005), nothing on stdout, and after about 15 s. The failure
 * is in Git for Windows' mount table setup, not in anything a test did, and bash never read the
 * script. It failed Windows jobs on 2026-12-13 and 2026-12-14 (runs 49090787722, 49219751930 and
 * 49249973608), four to seven tests in each of two files, and a rerun passed every time.
 *
 * So a spawn of bash is asked again when, and only when, it exited non-zero **and** its stderr
 * holds that line (`ADD_ITEM`). Anything else is the test's answer at the first try: a script that
 * fails, a bash that is not there, a spawn that timed out, an exit of zero that wrote the line to
 * stderr, the line on stdout.
 *
 * One definition for every test that starts a real bash -- `bash.test.ts` holds that to the
 * source -- in `packages/sigil/test/` because both packages' tests import it, the way
 * `executable.ts` is shared, which is why `packages/cli/turbo.json` names it in that package's
 * `build` and `type-check` inputs.
 *
 * It is bounded: `BASH_ATTEMPTS` spawns at most, and a bash that crashes on every one still fails,
 * with the stderr of **every** attempt in the message (`bashError()`) and not only the last.
 * `timeout` is for the whole call: a retry is given what is left of it, and none is made once it
 * is spent, so a caller's bound on its spawn is a bound on the retries too and a case sized to
 * that bound is still inside it. A crashed attempt is itself about 15 s long, so there is no wait
 * of its own between two attempts.
 *
 * Nine starts, not three (SIG-1234). Run 49436891170 (PR #1134, node 26) logged three crashes in
 * each failed case, 15.1 s to 15.3 s, and the next completion-live case took 15,981 ms, which is
 * one crash and an answer. The three starts SIG-1212 allowed all died inside that window, and five
 * would cover it only when the fifth begins as the fourth crash ends, which is no margin. The
 * three jobs SIG-1212 recorded made a file 75 s to 107 s longer than its median, and a call needs
 * `ceil(L / 15.1) + 1` starts to ride out L seconds. 107 s is 9. The bound is 152 s so eight
 * crashes at 16 s and the slowest stalled answer on record (23.2 s) still fit.
 *
 * A bash that never starts would make every call that wants one cost nine crashes, 144 s. So a
 * call that ends with no start of it having run marks an outage, and each call after it is given
 * one start until a process runs (SIG-1234). That is every start crashing, or the bound ending the
 * last one partway through a crash, which is how a call ends when nine crashes do not fit in it:
 * over 16.9 s a crash, against 15.1 s to 15.3 s logged. A later case then fails in one crash,
 * about 16 s, and the first process that runs, whatever it answers, puts the nine back for the
 * next outage. A program that is not there, or one start that hung, leaves the mark alone, since
 * neither says whether Git Bash starts. The mark is this module's, and
 * vitest evaluates a module once for each test file, so it is one file's and is never carried into
 * another. A call that was given one start for it says so, in `outage` and in `bashError()`.
 */

/** The line a Git Bash that did not start writes to stderr. */
export const ADD_ITEM: RegExp = /fatal error - add_item \(/u;

/**
 * How many times a bash is started for one call: the first, and eight more. Eight of them dying is
 * the longest outage on record (107 s, SIG-1212); the ninth is the one that can run after it.
 */
export const BASH_ATTEMPTS = 9;

/**
 * The `timeout` for a call, retries included, where the test has no figure of its own: what
 * `completion-live.test.ts` gives its `tab()` (SIG-1208, widened by SIG-1234). Eight crashed
 * starts at 16 s are 128 s, and the slowest stalled answer on record is 23.2 s. SIG-1212's 60 s
 * ended inside the longest outage.
 */
export const BASH_BOUND = 152_000;

/**
 * The limit of a test case that makes one call under `BASH_BOUND` and some spawns of node besides.
 * It has to be over what a retry costs, or a crash that is started again still fails the case:
 * vitest cannot end a synchronous spawn, it fails the case once the spawn returns, as "Test timed
 * out" with none of the stderr. A crashed start is 15 s and the default limit is 10 s. The 30 s
 * past `BASH_BOUND` is that other work: a `sigil reference` is a second or two, and a stalled
 * Windows spawn of node is 10 s to 23 s.
 */
export const BASH_TEST = 182_000;

/**
 * Whether a call ended with no start of it having run -- every start crashed, or the bound ended
 * the last one partway through a crash -- and no process has run since: while it is, a call is
 * given one start.
 */
let outage = false;

/** Forgets an outage, so that the next call is given every start again. For the helper's tests. */
export function forgetOutage(): void {
  outage = false;
}

/** One start of the program. */
export interface BashAttempt {
  /** How long the spawn took, so that a bound on the answer can leave out the crashes before it. */
  ms: number;
  /** The exit status, or `null` where the process was ended by a signal or never ran. */
  status: number | null;
  /** What the attempt wrote to stderr. */
  stderr: string;
  /** What the spawn was given of the caller's `timeout`, in ms; unset where the caller set none. */
  timeout: number | undefined;
}

/** What `spawnBashSync()` hands back: the last attempt's result, every attempt, and the outage. */
export interface BashResult extends SpawnSyncReturns<string> {
  attempts: BashAttempt[];
  /** Whether the call was given one start, because an earlier one ended with no start having run. */
  outage: boolean;
}

/**
 * The options of `spawnSync()`, which this reads as strings. `timeout` is for all the attempts
 * together. `stderr` has to be piped, which it is unless `stdio` says otherwise, because the line
 * the retry is for is read from it.
 */
export type BashOptions = Omit<SpawnSyncOptions, 'encoding'>;

/** Whether a finished spawn is a Git Bash that did not start. */
function crashed(result: SpawnSyncReturns<string>): boolean {
  return (
    result.error === undefined &&
    typeof result.status === 'number' &&
    result.status !== 0 &&
    ADD_ITEM.test(result.stderr ?? '')
  );
}

/** Whether a spawn was ended by its `timeout`. */
function timedOut(result: SpawnSyncReturns<string>): boolean {
  return (result.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT';
}

/**
 * Starts a program, and starts it again if it was a Git Bash that crashed at startup.
 *
 * `spawnSync()` for a bash: the answer is the result and nothing is thrown, so a caller that wants
 * a failure to throw asks `execBashSync()` or throws `bashError()` itself. The program is whatever
 * the caller would hand `spawnSync()`, which is also how a test of this starts a stand-in
 * (`process.execPath` and a script) on every platform.
 *
 * @param command - The program: a bash, a zsh, or what stands in for one.
 * @param args - Its arguments.
 * @param options - As `spawnSync()`, with `timeout` for the whole call.
 * @returns The result of the last attempt, with every attempt in `attempts`.
 */
export function spawnBashSync(
  command: string,
  args: readonly string[],
  options: BashOptions = {}
): BashResult {
  // `0` is no limit to `spawnSync()`, and so it is here
  const bound = options.timeout || undefined;
  const started = performance.now();
  const attempts: BashAttempt[] = [];
  // read once, so that what this call was given is what it reports
  const given = outage;
  const limit = given ? 1 : BASH_ATTEMPTS;
  let last: SpawnSyncReturns<string> | undefined;

  /** The answer, and what it says about the outage for the calls after this one. */
  const settle = (result: SpawnSyncReturns<string>): BashResult => {
    if (result.error === undefined && !crashed(result)) {
      // a process ran and answered, whatever it answered: bash is not down
      outage = false;
    } else if (crashed(result) || (attempts.length > 1 && timedOut(result))) {
      // taken as no start of this call having run. Every start but the last crashed, since
      // nothing else is started again, and the last crashed too or was ended by what the crashes
      // left of the bound -- which is where nine crashes over 16.9 s each end under 152 s. A last
      // start the bound ended may have been a bash that started and was slow; the next call's
      // one start is what finds that out
      outage = true;
    }
    // a spawn that never ran (a program that is not there), one start that hung, and a process
    // that ran past `maxBuffer` (`ENOBUFS`, which no caller sets) leave the mark as it was: the
    // first two say nothing about whether Git Bash starts, and the third is read as an error

    return { ...result, attempts, outage: given };
  };

  for (;;) {
    // the first attempt has all of it, and one after has what the ones before left
    const timeout =
      bound === undefined || last === undefined
        ? bound
        : Math.floor(bound - (performance.now() - started));

    if (last !== undefined && timeout !== undefined && timeout <= 0) {
      // spent: the answer stands as the last attempt gave it
      return settle(last);
    }

    const at = performance.now();

    last = spawnSync(command, args, { ...options, encoding: 'utf8', timeout });
    attempts.push({
      ms: performance.now() - at,
      status: last.status,
      stderr: last.stderr ?? '',
      timeout,
    });

    if (!crashed(last) || attempts.length >= limit) {
      return settle(last);
    }
  }
}

/**
 * The failure of a spawn, in words: the command, why it ended, and the stderr of every attempt
 * that was made when there was more than one.
 *
 * @param command - What was started.
 * @param args - Its arguments.
 * @param result - What `spawnBashSync()` answered.
 * @returns The error to throw.
 */
export function bashError(
  command: string,
  args: readonly string[],
  result: BashResult
): Error & { status: number | null; stderr: string } {
  const { attempts } = result;
  const lines = [
    result.error === undefined
      ? `Command failed: ${command} ${args.join(' ')}`
      : result.error.message,
  ];

  // only where the one start was the crash: a start that ran and failed was never going to be
  // started again, so the outage had nothing to do with it
  if (result.outage && crashed(result)) {
    lines.push(
      `Started once and not ${BASH_ATTEMPTS} times: an earlier call in this test file ended ` +
        'with no start having run (add_item at startup), and no process has run since.'
    );
  }

  if (attempts.length > 1) {
    const crashes = attempts.filter((attempt) => ADD_ITEM.test(attempt.stderr)).length;

    lines.push(
      `The program was started ${attempts.length} times and crashed at startup (add_item) in ${crashes} of ` +
        'them; the stderr of each:'
    );
    attempts.forEach((attempt, at) => {
      lines.push(
        `--- attempt ${at + 1}, exit ${attempt.status ?? 'none'}, ${Math.round(attempt.ms)} ms ---`,
        attempt.stderr.trimEnd()
      );
    });
  } else if (result.stderr) {
    lines.push(result.stderr.trimEnd());
  }

  return Object.assign(new Error(lines.join('\n'), { cause: result.error }), {
    status: result.status,
    stderr: result.stderr ?? '',
  });
}

/**
 * `execFileSync()` for a bash: what the program wrote to stdout, or a thrown `bashError()` when it
 * did not start, was ended, or exited non-zero.
 *
 * @param command - The program.
 * @param args - Its arguments.
 * @param options - As `spawnBashSync()`.
 * @returns Its stdout.
 */
export function execBashSync(
  command: string,
  args: readonly string[],
  options: BashOptions = {}
): string {
  const result = spawnBashSync(command, args, options);

  if (result.error !== undefined || result.status !== 0) {
    throw bashError(command, args, result);
  }

  return result.stdout;
}
