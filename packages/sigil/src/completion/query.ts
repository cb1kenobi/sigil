/**
 * The function a generated script asks the app through, and how long it waits (SIG-783).
 *
 * Both shells run the same eleven lines of it -- a background job, a watchdog that
 * kills it, `wait` -- because the syntax is the common subset of the two, and two
 * spellings of one timeout is how one of them comes to bound something the other
 * does not. It is emitted by each script rather than shared at run time: a script
 * is one file with nothing else to source.
 */

/**
 * How long a tab waits for the app, in seconds, from the script starting it to
 * its answer.
 *
 * The app's own `COMPLETE_TIMEOUT_MS` bounds an *async* source, and this bounds
 * everything else: the app's startup, a command module's import, and a source that
 * blocks the thread, none of which a `Promise.race()` can interrupt. It is longer
 * than that one on purpose, so the app's one second stays the bound on a source
 * that is merely slow and this is only ever what a hung process runs into. A whole
 * number because `sleep` takes one on every platform.
 */
export const LIVE_TIMEOUT_SECONDS = 3;

/**
 * The shell function that runs `<program> completion --live=<$1>` and prints what
 * it wrote, giving up on it after {@link LIVE_TIMEOUT_SECONDS}.
 *
 * The status is the app's, and `143` where the watchdog ended it, so the caller's
 * `|| return 1` offers what was baked in for a timeout as for any other failure.
 *
 * Why it is shaped like this, since each line is there for a reason somebody would
 * otherwise remove:
 *
 * - **A subshell with its stderr closed.** A background job killed by a signal is
 *   reported by the shell that waited for it, on *its* stderr, which is the
 *   user's terminal; the app's own stderr was already `/dev/null`.
 * - **The watchdog's output is `/dev/null`.** `$(...)` returns when every holder of
 *   its pipe has closed it, and the watchdog's `sleep` would hold it for the whole
 *   timeout after the app had answered.
 * - **The watchdog traps `TERM` and takes its `sleep` with it.** The caller kills
 *   it once the app has answered, and without the trap the `sleep` it started is
 *   left running to the end of its time.
 * - **`pkill -P` before `kill`, and both `-9`.** A program that is a shell function or
 *   an alias runs in a subshell of its own and the real process is that subshell's
 *   child; killing the subshell leaves it. `pkill` is `procps` and BSD both. `KILL`
 *   because an app that handles `TERM` and then blocks the thread would otherwise
 *   outlive it, and a completion query holds nothing worth a clean exit.
 * - **The bound is on the process the script started and its children, and no
 *   deeper.** The app's stdout is the pipe `$(...)` waits on, so a descendant that is
 *   not a direct child -- a wrapper script that does not `exec` -- keeps the tab until
 *   it lets go, and so does any program where `pkill` is missing and the program is a
 *   function. Narrowed rather than fixed: the fix is a temporary file for the output,
 *   which costs every tab a file to bound a case no app this framework builds is in.
 * - **No `timeout`.** It is GNU coreutils, which macOS does not have, and macOS
 *   ships bash 3.2.
 *
 * @param pre - The script's generated prefix.
 * @param quoted - The program's name, already quoted for the shell.
 * @param setup - Lines run in the subshell before the app is started.
 * @returns The function, ending in a newline.
 */
export function liveQuery(pre: string, quoted: string, setup = ''): string {
  return `# runs the app for a tab and prints what it wrote. The app is waited for at most
# ${LIVE_TIMEOUT_SECONDS} seconds, and is killed after that: its startup or a source that blocks the
# thread would otherwise hold the prompt for as long as it takes. $1 is the line
${pre}_query() {
  (
    exec 2>/dev/null
${setup}    ${quoted} completion "--live=$1" </dev/null &
    __app=$!
    ( trap 'kill $__spid 2>/dev/null; exit 0' TERM; sleep ${LIVE_TIMEOUT_SECONDS} & __spid=$!; wait $__spid; pkill -9 -P $__app 2>/dev/null; kill -9 $__app 2>/dev/null ) >/dev/null 2>&1 &
    __dog=$!
    wait $__app
    __rc=$?
    kill $__dog 2>/dev/null
    exit $__rc
  )
}

`;
}
