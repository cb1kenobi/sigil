import { spawnSync } from 'node:child_process';
import { chmodSync, constants, copyFileSync, writeFileSync } from 'node:fs';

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
 * go through `/bin/sh -c 'cat > "$1"'`, so the only process that opens the file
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
 */
export function writeExecutable(path: string, contents: string | Uint8Array, mode = 0o755): void {
  if (process.platform === 'win32') {
    writeFileSync(path, contents);
    return;
  }

  const wrote = spawnSync('/bin/sh', ['-c', 'cat > "$1"', 'sh', path], {
    encoding: 'utf-8',
    input: contents,
  });

  // `sh` that cannot open the file exits without reading its stdin, and a
  // stub still being written then fails to go in with `EPIPE` -- which of the
  // two a caller heard used to depend on how far the write got first (SIG-531).
  // `status` and `stderr` are filled in either way, and they say what went wrong
  const refused =
    (wrote.error as NodeJS.ErrnoException | undefined)?.code === 'EPIPE' && wrote.status !== 0;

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
 * `cp`, so it copies in place and the mode is not applied (a mode there only toggles
 * the read-only flag).
 *
 * @param from - The file to copy. It is only read.
 * @param to - Where the copy goes. Its directory must exist.
 * @param mode - The permission bits the copy ends with on POSIX.
 * @param timeout - How long `cp` may take, in ms, before it is killed and the copy fails
 *   (SIG-1149). Unset, it is waited for. Windows copies in process, which nothing can end, so
 *   there it is not applied.
 */
export function copyExecutable(from: string, to: string, mode = 0o755, timeout?: number): void {
  if (process.platform === 'win32') {
    copyFileSync(from, to, constants.COPYFILE_FICLONE);
    return;
  }

  const copied = spawnSync('/bin/cp', ['--', from, to], {
    encoding: 'utf-8',
    timeout,
  });

  if (copied.error) {
    throw copied.error;
  }

  if (copied.status !== 0) {
    // a signal leaves `status` null and usually nothing on stderr, so it is
    // named or the message would end in a colon
    const why =
      copied.stderr.trim() ||
      (copied.signal ? `cp was killed by ${copied.signal}` : `cp exited ${copied.status}`);
    throw new Error(`Could not copy ${from} to ${to}: ${why}`);
  }

  chmodSync(to, mode);
}
