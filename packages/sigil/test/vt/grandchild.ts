/**
 * The `child_process.spawn()` option a test's parent gives the grandchild it means to leave
 * holding the host's pipes (SIG-833).
 *
 * On Windows a grandchild that is not `detached` is killed when its parent exits: libuv puts every
 * child it starts without `UV_PROCESS_DETACHED` into a job object of its own process's, set to kill
 * what is in it when it closes. So the grandchild is gone, and the pipes closed, the moment the
 * parent leaves, which is the CI observation SIG-287 skipped these tests for. A `detached`
 * grandchild is outside that job and holds the pipes as it does on POSIX. POSIX is left as it was,
 * because `detached` there is `setsid()` and moves the grandchild out of the child's process
 * group, which is how `kill()` takes it down.
 *
 * It is the text of one property, for a script that is itself a string.
 */
export const HOLDS_PIPES: string = process.platform === 'win32' ? `detached: true, ` : '';
