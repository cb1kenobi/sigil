/**
 * The function a generated script asks the app through, and how long it waits (SIG-783).
 *
 * Both shells run the same lines of it -- a background job writing to a temporary
 * file, a watchdog that kills it, `wait` -- because the syntax is the common subset of the two, and two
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
 * - **The answer goes to a temporary file, not down the pipe `$(...)` waits on
 *   (SIG-864).** `$(...)` returns when every holder of its pipe has closed it, so
 *   the app's stdout being that pipe let a descendant the kill does not reach -- a
 *   wrapper script that does not `exec`, under a program that is a shell function --
 *   hold the tab for as long as it ran (measured: 12 seconds in both shells). With
 *   the file, nothing but the subshell holds the pipe, and the tab is over when the
 *   subshell is. It is also what lets an interrupt end the tab at once: zsh would not
 *   notice a Ctrl-C until the pipe closed. `mktemp` is on macOS and every Linux, and a
 *   file that cannot be made is a failure like any other. The redirect is `>|` because
 *   the file exists already, which `noclobber` refuses, and `command` is on `mktemp`,
 *   `cat` and `rm` because an alias of the user's -- `cat -n` -- is expanded where the
 *   function is defined and would put numbers in front of the marker. The kill still reaches the
 *   started process and its direct children only, so a deeper descendant is no longer
 *   waited for rather than ended, and runs on to its own end.
 * - **A trap on `INT`, `TERM` and `HUP` kills the app and removes the file.** A job
 *   started with `&` by a shell with no job control ignores `SIGINT`, so a Ctrl-C
 *   during a tab ended the subshell and left the app running until the watchdog's
 *   three seconds were up, in bash, and held the whole tab for them in zsh.
 * - **A signal before both pids are saved is held, not acted on (SIG-1542).** One that
 *   landed between starting the app and `__app=$!` found nothing to kill, and left the
 *   app running with no watchdog. The first trap only notes it, and the line after the
 *   second trap acts on the note.
 * - **No `timeout`.** It is GNU coreutils, which macOS does not have, and macOS
 *   ships bash 3.2.
 *
 * @param pre - The script's generated prefix.
 * @param quoted - The program's name, already quoted for the shell.
 * @param setup - Lines run in the subshell before the app is started.
 * @returns The function, ending in a newline.
 */
export function liveQuery(pre: string, quoted: string, setup = ''): string {
  const stop =
    'pkill -9 -P $__app 2>/dev/null; kill -9 $__app 2>/dev/null; kill $__dog 2>/dev/null; command rm -f "$__f"; exit 130';
  return `# runs the app for a tab and prints what it wrote. The app is waited for at most
# ${LIVE_TIMEOUT_SECONDS} seconds, and is killed after that: its startup or a source that blocks the
# thread would otherwise hold the prompt for as long as it takes. $1 is the line
${pre}_query() {
  (
    exec 2>/dev/null
${setup}    __stop=
    trap '__stop=1' INT TERM HUP
    __f=$(command mktemp "\${TMPDIR:-/tmp}/sigil-live.XXXXXX") || exit 1
    ${quoted} completion "--live=$1" </dev/null >|"$__f" &
    __app=$!
    ( trap 'kill $__spid 2>/dev/null; exit 0' TERM; sleep ${LIVE_TIMEOUT_SECONDS} & __spid=$!; wait $__spid; pkill -9 -P $__app 2>/dev/null; kill -9 $__app 2>/dev/null ) >/dev/null 2>&1 &
    __dog=$!
    trap '${stop}' INT TERM HUP
    if [ -n "$__stop" ]; then ${stop}; fi
    wait $__app
    __rc=$?
    kill $__dog 2>/dev/null
    command cat "$__f"
    command rm -f "$__f"
    exit $__rc
  )
}

`;
}
