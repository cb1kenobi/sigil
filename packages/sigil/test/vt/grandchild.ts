/**
 * The `child_process.spawn()` option a test's parent gives the grandchild it means to leave
 * holding the host's pipes (SIG-833).
 *
 * On Windows a grandchild that a **node** parent starts and does not `detach` is ended with its
 * parent, which is all that was measured -- a parent that is not a libuv program (`cmd.exe`, which
 * `shell: true` runs, or a native one) has no such job and was not tried: measured on
 * GitHub's runners, its heartbeat had stopped before the parent's `exit` event and it was not
 * running 1.5 s after, so the pipes closed with the child and nothing was left to hold them,
 * which is what SIG-287's CI run saw and skipped these tests for. That is libuv's doing as
 * far as it can be read from outside: `uv_spawn()` puts a child that is not
 * `UV_PROCESS_DETACHED` into a job object of the spawning process, set to end what is in it
 * when it closes. A `detached` grandchild is outside that job and holds the pipes as it does
 * on POSIX. POSIX is left as it was, because `detached` there is `setsid()`, which moves the
 * grandchild out of the child's process group, and that group is how `kill()` takes it down.
 *
 * It is the text of one property, for a script that is itself a string.
 */
export const HOLDS_PIPES: string = process.platform === 'win32' ? `detached: true, ` : '';
