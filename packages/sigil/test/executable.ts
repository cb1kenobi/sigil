import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { chmodSync, constants, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * How long `writeExecutable()` lets its `sh` run, in ms. It is a `cat` of a few hundred bytes
 * and takes milliseconds, so this is for a machine that has stopped answering and not for one
 * that is slow: twenty seconds is past anything a loaded runner was seen to take and under the
 * minutes a file's own limits are counted in.
 */
const WRITE_TIMEOUT = 20_000;

/**
 * Writes an executable a test is about to run, without this process ever
 * holding the file open for writing (SIG-482).
 *
 * `writeFileSync(path, script, { mode: 0o755 })` followed by a spawn of `path`
 * fails now and then on Linux with `ETXTBSY`, and the cause is not the test
 * that wrote it. Both packages run their tests in vitest's `threads` pool, so
 * several test files share one process, and a `fork()` copies every descriptor
 * the process holds -- including one another thread opened a microsecond ago
 * to write a stub. The copy is close-on-exec, so it lasts only until the forked
 * child calls `execve()`; but until then the file has a writer, and Linux
 * refuses to execute a file that has one. So a stub written in one thread and
 * spawned at once can meet a fork from a sibling thread that happened to land
 * inside `writeFileSync()`'s open-to-close window.
 *
 * Writing to a temporary name and renaming it into place does **not** help,
 * though it is the usual advice: the inherited descriptor holds the inode, not
 * the name, and a rename keeps the inode. Nor can the tests coordinate their
 * forks with one another, since the forks are in code under test and in other
 * files. What does work is never having the descriptor here at all: the bytes
 * go through `/bin/sh -c 'exec cat > "$1"'`, so the only process that opens the file
 * for writing is that child's, and it has exited -- and with it every writer
 * the file will ever have -- before this returns. The mode is applied
 * afterwards with `chmod`, which opens nothing, and is exact rather than
 * filtered by the umask the way `writeFileSync()`'s `mode` is.
 *
 * The cost is one short-lived `sh` per stub. Every POSIX platform takes this
 * path, macOS included, though only Linux refuses the exec: the path CI's Linux
 * jobs take is then the one a local run takes too. Windows has no such rule
 * and no `/bin/sh`, so it writes the file in place, and a mode there only
 * toggles the read-only flag.
 *
 * @param path - Where the executable goes. Its directory must exist.
 * @param contents - The script or binary, written byte for byte.
 * @param mode - The permission bits it ends with on POSIX.
 * @param timeout - How long the `sh` may take, in ms, before it is killed and the write fails
 *   (SIG-1254). A synchronous call is the one kind a test's own timeout cannot end, and this was
 *   the only unbounded one in `runtimes-picker.test.ts`, the file a macOS job stalled in for four
 *   hours with nothing printed. A `sh` that never exits is therefore the suspected cause, which
 *   was not reproduced.
 */
export function writeExecutable(
  path: string,
  contents: string | Uint8Array,
  mode = 0o755,
  timeout: number = WRITE_TIMEOUT
): void {
  if (process.platform === 'win32') {
    writeFileSync(path, contents);
    return;
  }

  // `exec`, so that the process opening the file is the one the timeout kills. Without it macOS's
  // `sh` forks and the child opens the file: `SIGKILL` ends the `sh` alone, and the child stays
  // blocked in `open()` for ever (SIG-1540)
  const wrote = spawnSync('/bin/sh', ['-c', 'exec cat > "$1"', 'sh', path], {
    encoding: 'utf-8',
    input: contents,
    killSignal: 'SIGKILL',
    timeout,
  });

  if ((wrote.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT') {
    throw new Error(`Could not write ${path}: sh did not finish in ${timeout} ms`);
  }

  // `sh` that cannot open the file exits without reading its stdin, and a
  // stub still being written then fails to go in. libuv gives the child a
  // `SOCK_STREAM` socket pair (`uv_socketpair` in `uv__process_init_stdio`,
  // for `UV_CREATE_PIPE`), read in libuv 1.51.0 (Node 22.19.0 and 22.23.5) and
  // 1.52.1 (Node 24.18.0 and 26.14.0). The write comes back `EPIPE`, or
  // `ENOTCONN` when the peer has gone on macOS. Node ignores `ENOTCONN` only
  // from `shutdown()` (`spawn_sync.cc` in those versions) and reports it from
  // the write, which is what a macOS runner threw (`spawnSync /bin/sh
  // ENOTCONN`, SIG-1201). Either code beside a non-zero exit means the shell
  // has left. `status` and `stderr` are filled in either way, and they say
  // what went wrong (SIG-531).
  const code = (wrote.error as NodeJS.ErrnoException | undefined)?.code;
  const refused = (code === 'EPIPE' || code === 'ENOTCONN') && wrote.status !== 0;

  if (wrote.error && !refused) {
    throw wrote.error;
  }

  if (wrote.status !== 0) {
    // a signal leaves `status` null and usually nothing on stderr, so it is
    // named or the message would end in a colon
    const why =
      wrote.stderr.trim() ||
      (wrote.signal ? `sh was killed by ${wrote.signal}` : `sh exited ${wrote.status}`);
    throw new Error(`Could not write ${path}: ${why}`);
  }

  chmodSync(path, mode);
}

/**
 * Copies an executable a test is about to run, without this process ever
 * holding the copy open for writing (SIG-1089).
 *
 * The same race as `writeExecutable()`, whose docblock has the reasoning
 * (SIG-482), with the same answer. `copyFileSync()` opens the target for
 * writing in this process, so a `fork()` from another thread of the pool that
 * lands in that window carries the descriptor into its child, and Linux
 * refuses to run the copy (`spawn ETXTBSY`) until that child has called
 * `execve()`. It was `node` copied under a package manager's name, and it
 * failed on Linux CI twice. A `cp` in a child process opens the target there,
 * and has exited -- and with it every writer the file will ever have -- before
 * this returns.
 *
 * `cp` rather than `cat`, since what is copied may be a runtime of a hundred
 * megabytes and `cp` clones it where the filesystem can. The mode is applied
 * afterwards with `chmod`, as `writeExecutable()` does, so it is exact rather
 * than the source's mode filtered by the umask. Windows has no such rule and no
 * `cp`, so it copies in place (in a child `node` when it is given a timeout) and the mode is not applied (a mode there only toggles
 * the read-only flag).
 *
 * @param from - The file to copy. It is only read.
 * @param to - Where the copy goes. Its directory must exist.
 * @param mode - The permission bits the copy ends with on POSIX.
 * @param timeout - How long the copy may take, in ms, before it is killed and the copy fails
 *   (SIG-1149, SIG-1165). Unset, it is waited for. On Windows a limit puts the copy in a child
 *   process (`copyInChild()`), which is what makes it one that can be ended; with none, Windows
 *   copies in this process.
 */
export function copyExecutable(from: string, to: string, mode = 0o755, timeout?: number): void {
  if (process.platform === 'win32') {
    if (timeout === undefined) {
      copyFileSync(from, to, constants.COPYFILE_FICLONE);
    } else {
      copyInChild(from, to, timeout);
    }

    return;
  }

  const copied = spawnSync('/bin/cp', ['--', from, to], {
    encoding: 'utf-8',
    timeout,
  });

  copyFailed(copied, 'cp', from, to);
  chmodSync(to, mode);
}

/**
 * What a child copying `from` to `to` runs: `copyFileSync()`, which is a single blocking call that
 * the process making it can do nothing about once it has hung (a Windows file that an antivirus
 * scan holds open, SIG-1165).
 */
const COPY_CODE =
  "const fs = require('node:fs'); try { fs.copyFileSync(process.argv[1], process.argv[2], fs.constants.COPYFILE_FICLONE) } catch (error) { process.stderr.write(error.message); process.exit(1) }";

/**
 * Copies a file with `copyFileSync()` in a child process that is killed when it has not finished in
 * `timeout` ms (SIG-1165), which is how a copy that can hang is made one that cannot hang this
 * process: a synchronous call cannot be interrupted in the thread that made it, so the bound has to
 * be a process, or a worker, that can be ended from outside. `copyExecutable()` uses it on Windows,
 * where there is no `cp` and a limit was asked for. It runs the same on every platform, which is
 * what lets a test end one on a machine that is not Windows.
 *
 * It is a `node` of this process's own (`process.execPath`), so it costs one start of node, and the
 * killed child leaves what it had written of the copy where it was.
 *
 * @param from - The file to copy. It is only read.
 * @param to - Where the copy goes. Its directory must exist.
 * @param timeout - How long the child may take, in ms. A child that is still running then is killed
 *   (`SIGKILL`, which Windows maps to ending the process) and the copy fails as `ETIMEDOUT`.
 */
export function copyInChild(from: string, to: string, timeout: number): void {
  // `--` so that a relative name that starts with a dash is read by the child as a path and not as
  // an option of node's own (no test passes one, since this takes no `cwd`)
  const copied = spawnSync(process.execPath, ['-e', COPY_CODE, '--', from, to], {
    encoding: 'utf-8',
    killSignal: 'SIGKILL',
    timeout,
    windowsHide: true,
  });

  copyFailed(copied, 'the copy', from, to);
}

/** Throws what a finished copy's `spawnSync()` result says went wrong, and nothing if it did not. */
function copyFailed(copied: SpawnSyncReturns<string>, by: string, from: string, to: string): void {
  if (copied.error) {
    throw copied.error;
  }

  if (copied.status !== 0) {
    // a signal leaves `status` null and usually nothing on stderr, so it is
    // named or the message would end in a colon
    const why =
      copied.stderr.trim() ||
      (copied.signal ? `${by} was killed by ${copied.signal}` : `${by} exited ${copied.status}`);
    throw new Error(`Could not copy ${from} to ${to}: ${why}`);
  }
}

/**
 * A program that does nothing until it is ended, which is what a test starts to hold a directory
 * as its working directory (SIG-1131): `node -e` it, detached and with no stdio of its own.
 *
 * It ends by itself after ten minutes, so a test run that was killed leaves nothing for long. It
 * writes the file `HOLD_READY` names, if it is set, before it waits. A process has its working
 * directory only once it has started, and Windows opens that handle in the child after the spawn
 * has returned, so a removal asked for at once is not yet refused (it was not, on node 26). Whoever
 * starts it waits for that file, and then the directory is held.
 */
export const HOLD =
  "if (process.env.HOLD_READY) require('node:fs').writeFileSync(process.env.HOLD_READY, '1'); setTimeout(() => {}, 600000)";

/**
 * Ends every process whose id is a line of `log`, and waits until each is gone.
 *
 * What holds a directory on Windows holds it until it is ended, and the removal of the directory
 * after the test is refused with the very error the test provoked if it is not. A process that is
 * already gone is not an error, and one that will not go within `within` milliseconds is, because
 * it would only be found out as a directory the file cannot remove.
 *
 * @param log - A file with one process id on each line. A missing file is no processes.
 * @param within - How long to wait for them all to be gone.
 */
export async function releaseHolders(log: string, within = 10_000): Promise<void> {
  let text = '';

  try {
    text = readFileSync(log, 'utf-8');
  } catch {
    return;
  }

  const pids = text
    .split('\n')
    .map(Number)
    .filter((pid) => Number.isInteger(pid) && pid > 0);

  for (const pid of pids) {
    if (process.platform === 'win32') {
      // the tree, since a holder can have started one of its own and a process that is ended
      // leaves its children where they were
      spawnSync(
        join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
        ['/pid', String(pid), '/T', '/F'],
        { stdio: 'ignore', windowsHide: true }
      );
    }

    try {
      process.kill(pid);
    } catch (error) {
      // already gone is the answer of a process that ended on its own, and anything else is
      // a process that was not ended, which is said rather than waited for in silence
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
        console.info(`could not end ${pid}: ${(error as Error).message}`);
      }
    }
  }

  const until = Date.now() + within;
  const running = (pid: number): boolean => {
    try {
      process.kill(pid, 0);

      return true;
    } catch {
      return false;
    }
  };

  while (pids.some(running)) {
    if (Date.now() > until) {
      throw new Error(`${pids.filter(running).join(', ')} would not end`);
    }

    await new Promise((done) => setTimeout(done, 50));
  }
}
