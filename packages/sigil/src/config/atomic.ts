import { escapeControls, inertError } from '../util/escape-controls.js';
import { isUnmoved, mkdirOwnerSync } from '../util/mkdir-owner-sync.js';
import { sleepSync } from '../util/sleep-sync.js';
import {
  closeSync,
  constants,
  fchmodSync,
  fchownSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import { open, rename, unlink, type FileHandle } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';

/**
 * Writing a file without the window in which it is half written.
 *
 * A crash mid-write truncates a user's config, which for a file they
 * hand-edited is the worst thing this module can do to them. So: write a temp
 * file, flush it, and `rename()` it over the target, which is atomic -- a
 * reader sees the old file or the new one and never half of either.
 *
 * There is no temp-plus-rename precedent in this repository, so every decision
 * in here is new machinery and is written down.
 *
 * ## The temp file goes in the target's own directory
 *
 * `rename()` is only atomic **within one filesystem**, so a temp file in
 * `tmp()` is a copy and a delete rather than a rename -- which has the window
 * back, plus a cross-device failure on the platforms that refuse `EXDEV`. The
 * cost is a stray `.tmp` beside the config when a process is killed between the
 * write and the rename, which is litter rather than damage.
 *
 * ## The target's mode is preserved and its setuid bits are not
 *
 * A `600` config has to come back `600`, or writing a setting hands its
 * contents to every user on the machine. The permission bits are copied
 * exactly; the setuid, setgid and sticky bits are **not**, because re-creating
 * one on a file this just wrote is a privilege decision a config writer has no
 * business making. A file that did not exist gets whatever the umask says,
 * which is what every other new file on the system gets.
 *
 * ## And its owner, under sudo
 *
 * `sudo mycli config set` must not leave a root-owned config in somebody's home
 * directory, after which they cannot edit their own settings without sudo
 * again. So when the process is root the temp file is chowned before the
 * rename: to the target's own owner where there is one, and to the containing
 * directory's where the file is new. That is `mkdirOwnerSync()`'s rule -- apply
 * the parent directory's owner under sudo -- read one level down, which is what
 * makes the directory and the file it holds agree.
 *
 * ## Both are set on the open file, never on its path
 *
 * The temp file is in a directory that may be somebody else's, which is the sudo
 * case itself, and they can put a symlink at its name at any moment. So the
 * owner and the mode go through the descriptor the exclusive open returned,
 * before it is closed: `chown` and `chmod` of the path followed such a link to
 * whatever file it named (SIG-1414).
 *
 * ## And only in the directory the owner was read from
 *
 * Node has no `openat()`, so the directory is looked up by path each time, and
 * whoever owns one on the way can swap it for a symlink between the read of the
 * owner and the open of the temp file. So before the temp file is written or
 * given away, the directory has to be the one it was, by device and inode, and
 * the temp name in it has to be the file that was opened. A save where either
 * is not fails, rather than keeping the file root's and renaming it into
 * wherever the path now leads (SIG-1435).
 *
 * ## On Linux the directory is held open
 *
 * `rename()` looks up its two paths one after the other, so no check before it
 * holds for both. As root on Linux the directory is opened once, and the
 * target, the temp file and both sides of the rename are named through that
 * descriptor, as `/proc/self/fd/<n>/<name>` (SIG-1453). See `holdDirectory()`.
 *
 * ## It flushes, and it does not flush the directory
 *
 * Without an `fsync()` the rename can be visible after a power loss while the
 * data behind it is not, which is the truncated file this exists to prevent
 * arriving by the other road. The temp file is flushed before the rename;
 * the *directory* is not, which is where `write-file-atomic` -- the package npm
 * itself writes with -- draws the same line. What that gives up is durability
 * of the rename itself across a power loss, where what it buys is one fewer
 * disk round trip per save on every filesystem.
 *
 * A flush the filesystem **declined** is swallowed, because one that refuses the
 * operation refuses it always: `FLUSH_DECLINED` is the five codes that mean
 * that, and failing a save over a durability hint the kernel declined is
 * refusing to write a file that would have written perfectly. A flush that
 * **failed** is raised, which is the whole point of flushing -- see
 * `declinesFlush()` for which is which, and read the set there rather than a
 * list here: this comment named two of the five for a commit, and aligning the
 * catch with it would start failing saves on the other three.
 */

/** What the target has that the replacement should keep. */
interface Keep {
  gid?: number;
  mode?: number;
  uid?: number;
}

/** Where a save does its work. */
interface Place {
  /** The target, as everything from the read of its owner on names it. */
  name: string;
  /** The directory written into, as it was before the owner was read. As root only. */
  directory?: Stats;
  /** The descriptor `name` goes through, where the directory is held open. */
  fd?: number;
}

/**
 * How many fresh temp names an open tries before it reports the last refusal.
 *
 * A name is 64 random bits, so a second attempt is a coincidence nobody will
 * see and a fourth is a directory answering `EEXIST` for everything -- which is
 * worth raising rather than looping on.
 */
const TEMP_ATTEMPTS = 4;

/**
 * The errors that mean "this filesystem does not do flushes", rather than
 * "flushing this file failed".
 *
 * A bare `catch` here was wider than the documented set, which a review round
 * caught -- and the difference is the whole point of flushing: an `EIO` or an
 * `ENOSPC` out of `fsync()` says the bytes may not be on disk, which is the
 * truncated file this module exists to prevent arriving by the one road it was
 * meant to close. So those are raised and the five below are swallowed, each of
 * which is a filesystem declining the operation itself and declining it always.
 */
const FLUSH_DECLINED = new Set(['EINVAL', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM']);

/**
 * Whether a failed flush is a filesystem that does not flush.
 *
 * @param e - What `fsync()` threw.
 * @returns Whether to carry on with the rename.
 */
function declinesFlush(e: unknown): boolean {
  return FLUSH_DECLINED.has((e as { code?: string }).code ?? '');
}

/**
 * How far a chain of links is followed, which the file system itself bounds.
 *
 * The walk in `realPathOf()` only runs once `realpathSync()` has answered
 * `ENOENT`, and a chain of **31 or more** dangling links answers `ELOOP`
 * instead -- measured, which is `MAXSYMLINKS` being 32 on the kernels this runs
 * on. So the walk's input is a chain of at most thirty hops and no state the
 * file system can be in reaches this bound: what it bounds is a link that
 * changed between the two calls, which is a race rather than a shape, and a
 * config in a dotfiles repo something else is re-linking is where one comes
 * from. Kept rather than left to the file system because a loop with no bound
 * in a save is a hang, which is the rule `mkdirOwnerSync()`'s own climb already
 * follows: a loop that relies on finding something is one that can run off the
 * top of the file system.
 */
const MAX_LINKS = 32;

/**
 * The errors that mean "there is no link at this path to follow".
 *
 * `ENOENT` is nothing there, which is the end of a dangling chain and the
 * ordinary new-file case. `EINVAL` is something there that is **not** a link,
 * which `realpathSync()` would have resolved rather than refusing -- so it is
 * the same race the bound above is for, and the end of the walk either way.
 *
 * Everything else is raised, for the reason `realPathOf()` raises one: an
 * `ENOTDIR`, an `EACCES` or an `ELOOP` means the write cannot land, and saying
 * so beats writing somewhere else.
 */
const NO_LINK = new Set(['EINVAL', 'ENOENT']);

/**
 * Whether a failed `readlink()` is the end of the chain rather than a failure.
 *
 * @param e - What `readlinkSync()` threw.
 * @returns Whether the path it was asked about is where the write lands.
 */
function endsChain(e: unknown): boolean {
  return NO_LINK.has((e as { code?: string }).code ?? '');
}

/**
 * Two path pieces joined with **nothing normalized**, which is the whole point.
 *
 * `join()` and `resolve()` collapse a `..` lexically, and the kernel resolves one
 * against the directory that **physically** holds it -- so handing either of them
 * a link target is how the answer comes to differ from where the write lands.
 * This hands the un-collapsed path to `physicalPath()`, which asks the kernel.
 *
 * @param dir - The directory the second piece is relative to.
 * @param rest - The relative piece, exactly as it was stored.
 * @returns The two with one separator between them and no `..` resolved.
 */
function rawJoin(dir: string, rest: string): string {
  return dir.endsWith(sep) ? dir + rest : `${dir}${sep}${rest}`;
}

/**
 * The physical path a file names, which it does not have to exist to have.
 *
 * `realpath` needs the whole path to exist and answers `ENOENT` otherwise, and
 * what this is asked about is a link target that by definition does not. So the
 * deepest ancestor that **does** exist is resolved by the kernel and the rest is
 * joined back on -- which is exact rather than a best effort, because the part
 * that does not exist cannot hold a symlink, and a lexical `..` over a path that
 * is already physical is the physical one.
 *
 * It is `realpathSync.native` rather than `realpathSync`, and that is not a
 * preference: node's own `realpathSync` begins with `path.resolve()`, so it
 * collapses `..` **lexically** and disagrees with the kernel for a path whose
 * `..` follows a symlinked directory. Measured, over a link whose target walks
 * through a symlinked directory and back up: the kernel opens `far/other`, which
 * `.native` and `realpath(3)` both answer, while `realpathSync` answers
 * `real/other` -- a different file, which is the silent wrong write this whole
 * function exists to prevent. Every error code the walk above reads is the same
 * from both, checked rather than assumed: `ENOENT` for a dangling link and for
 * nothing there, `ELOOP` for a cycle and for a chain of 31 or more, `ENOTDIR`
 * under a file, and the same spelling for an ordinary file.
 *
 * @param raw - A path, which may hold a `..` and need not exist.
 * @returns What the kernel would resolve it to.
 * @throws If a resolution failed for any reason but something not being there.
 */
export function physicalPath(raw: string): string {
  let rest = '';
  let at = raw;

  for (;;) {
    try {
      const real = realpathSync.native(at);
      return rest === '' ? real : join(real, rest);
    } catch (e: unknown) {
      if (!isMissing(e)) {
        throw inertError(e);
      }
    }

    const up = dirname(at);
    if (up === at) {
      // the file system root, which always exists -- so the return above has
      // already answered and nothing reaches this. It is here because a loop
      // that relies on finding something is one that can run off the top of
      // the file system, which is the rule `mkdirOwnerSync()`'s own climb
      // already follows
      return raw;
    }

    rest = rest === '' ? basename(at) : join(basename(at), rest);
    at = up;
  }
}

/** Whether this process can hand a file to somebody else. */
function isRoot(): boolean {
  return process.getuid !== undefined && process.getuid() === 0;
}

/**
 * The temp file, beside the target so that the rename is a rename.
 *
 * **Unpredictable, and opened exclusively, and it takes both.** The name used to
 * be `<path>.<pid>-<seq>.tmp` with `seq` from 0, opened with `'w'` -- so a
 * symlink planted at that name in a directory somebody else can write to
 * redirected the bytes to whatever it pointed at, and the `rename()` then moved
 * **the link** over the config, after which every later save wrote through it
 * too. `'wx'` is `O_CREAT | O_EXCL`, which refuses an existing name and never
 * follows a symlink sitting at it, dangling or not; the random name is what
 * makes that refusal a coincidence rather than a denial of service anybody can
 * stage by guessing the next pid. Either alone leaves half of it open.
 *
 * `node:crypto` is asked for here rather than imported, because this is the
 * only thing in the module that needs it and `@ttylabs/sigil/config` is what
 * an app with a config file loads on every run, writing or not: it was about
 * 2 ms of a fresh node's import, the costliest builtin in the entry. SIG-328.
 */
function tempFor(path: string): string {
  const { randomBytes } = process.getBuiltinModule('node:crypto');
  return `${path}.${randomBytes(8).toString('hex')}.tmp`;
}

/** Whether a failed exclusive open means the name was already taken. */
function isTaken(e: unknown): boolean {
  return (e as { code?: string }).code === 'EEXIST';
}

/**
 * Opens a fresh temp file beside a target, exclusively.
 *
 * A name that is taken is **left alone** and another is drawn: whatever is at
 * it is not this process's, so unlinking it would be deleting somebody else's
 * file on the way past -- which is why the open is outside the bracket that
 * cleans up after a failed write.
 *
 * @param path - The target the temp file is beside.
 * @param mode - The mode to create it with.
 * @returns The open handle and the name it was opened at.
 * @throws The last refusal, where every attempt found its name taken, or the
 * first refusal that is not `EEXIST`.
 */
async function openTemp(path: string, mode: number): Promise<{ handle: FileHandle; temp: string }> {
  for (let attempt = 1; ; attempt++) {
    const temp = tempFor(path);
    try {
      return { handle: await open(temp, 'wx', mode), temp };
    } catch (e: unknown) {
      if (!isTaken(e) || attempt === TEMP_ATTEMPTS) {
        throw e;
      }
    }
  }
}

/**
 * Opens a fresh temp file beside a target, exclusively, without awaiting.
 *
 * `openTemp()`'s twin, for the reason `writeAtomicSync()` is `writeAtomic()`'s.
 *
 * @param path - The target the temp file is beside.
 * @param mode - The mode to create it with.
 * @returns The open descriptor and the name it was opened at.
 * @throws For the reasons `openTemp()` does.
 */
function openTempSync(path: string, mode: number): { fd: number; temp: string } {
  for (let attempt = 1; ; attempt++) {
    const temp = tempFor(path);
    try {
      return { fd: openSync(temp, 'wx', mode), temp };
    } catch (e: unknown) {
      if (!isTaken(e) || attempt === TEMP_ATTEMPTS) {
        throw e;
      }
    }
  }
}

/**
 * Whether a failed read or stat means the path is simply not there.
 *
 * One predicate because there are two callers and they ask the same question:
 * a config file that does not exist yet is the ordinary state of one, and every
 * *other* reason a read can fail is something to report. `EISDIR` is
 * deliberately not in here -- a path that names a directory is an app pointing
 * at the wrong thing, and answering "there is nothing there" for it is the
 * silence that costs an afternoon.
 *
 * @param e - What the call threw.
 * @returns Whether to read it as nothing being there.
 */
export function isMissing(e: unknown): boolean {
  return (e as { code?: string }).code === 'ENOENT';
}

/**
 * The path a write should land on, with a symlink followed to what it points at.
 *
 * `rename()` replaces whatever is **at** the path, so a config that is a symlink
 * -- which is what every dotfile manager makes of one, `stow` and `chezmoi`
 * among them -- is replaced by a plain file on the first `save()` that changes
 * anything. Measured before it was fixed: the link stopped being a link, the
 * link's location held the new contents, and the real file in the dotfiles repo
 * kept the old ones, so every later edit went to a local copy nobody was
 * tracking. Nothing reported it, because `keepOf()` and the lossless check both
 * read the path **through** the link and see a file that is perfectly fine.
 * That is the damage-to-somebody's-setup this module exists to prevent, arriving
 * by the one road it was not watching. Found by review.
 *
 * So the write resolves first and the temp file is a sibling of the **real**
 * file, which also keeps the rename on one filesystem -- `write-file-atomic`
 * does the same. A symlinked parent needs nothing, since the temp file then
 * lands in the directory the link points at and the rename creates the file
 * there. Anything other than missing is raised, because a loop or a permission
 * failure means the write cannot land and saying so beats writing somewhere
 * else.
 *
 * ## A link whose target is not there yet is followed by hand
 *
 * `realpathSync()` refuses a chain that ends at nothing **whole** rather than
 * resolving as far as it can: a link pointing at a file that does not exist
 * answers `ENOENT`, exactly as a path with nothing at it does. So resolving and
 * then reading `ENOENT` as "this is a new file" wrote the plain file at the
 * link's own location after all -- the same defect as above, for the one state a
 * dotfile manager leaves behind before its target has been created, and
 * invisible to the test for the resolved case. Measured: the link stopped being
 * a link, its location held the new contents, and the target was **never
 * created**. Found by a second review round, on the fix for the first.
 *
 * Hence the walk. Two things about it are not what a reader guesses, and each is
 * the commoner half of its pair:
 *
 * - A target is resolved against the **link's own directory** rather than the
 *   working directory, because `readlinkSync()` hands back whatever was stored
 *   and `ln -s ../dotfiles/sigil.json config.json` is the ordinary spelling. A
 *   cwd-relative resolve is wrong for every relative link there is.
 * - A **chain** of dangling links is followed to its end, because `a -> b -> c`
 *   with nothing at `c` is one `ENOENT` for the whole of it, and `c` is the file
 *   to create.
 *
 * ## And a relative target is resolved by the kernel rather than by string work
 *
 * The first version of the walk joined the target with `resolve()`, which is
 * **lexical**: it collapses a `..` against the path as written, where the kernel
 * resolves one against the directory that physically holds it. So a link in a
 * directory reached through a symlink -- a `~/.config` pointing at a synced
 * folder, which is the ordinary setup, with a `stow`-style relative link inside
 * it -- resolved to a sibling of the **named** directory rather than of the real
 * one. Measured: the correct target was never written, a `home/dots/` the kernel
 * would never resolve to was **created**, the link stayed dangling and the
 * settings were lost. Found by review, and invisible to the test above because
 * that one puts its link in a plain directory.
 *
 * So the pieces are joined with `rawJoin()`, which collapses nothing, and
 * `physicalPath()` asks the kernel -- which also settles the same mistake one
 * level in, a `..` inside the target that follows a symlinked directory of its
 * own. Both are the one defect rather than two: a lexical `..` where the kernel's
 * is physical.
 *
 * What it does not do is normalize the answer when the walk stops at a path that
 * is not a link, because `keepOf()`, `tempFor()`, `mkdirOwnerSync()` and the
 * `rename` are each resolved by the kernel when they run -- so what the answer
 * has to do is name the right file, which it does, rather than spell it
 * physically. And a parent component that is itself a dangling link fails at
 * `mkdirOwnerSync()` naming that path, which is the right answer rather than
 * creating a directory where somebody put a link.
 *
 * ## It has a second reader, which is the watcher
 *
 * `fsSource()` watches the **directory** a file's entry changes in, and for a
 * symlinked config that is the directory of the real file rather than of the
 * link -- which is this function's answer, so it asks rather than resolving a
 * second time. Two readers of "which file does this path name" is how a watcher
 * comes to watch a directory the writer never writes in.
 *
 * @param path - The file, as the caller named it.
 * @returns What it resolves to, or where the chain of links ends, or itself
 *   where there is nothing there at all.
 * @throws If a resolution failed for any reason but the file not being there.
 */
export function realPathOf(path: string): string {
  try {
    return realpathSync.native(path);
  } catch (e: unknown) {
    if (!isMissing(e)) {
      throw e;
    }
  }

  let at = path;
  for (let hops = 0; hops < MAX_LINKS; hops++) {
    let target: string;
    try {
      target = readlinkSync(at);
    } catch (e: unknown) {
      if (endsChain(e)) {
        // where the write lands -- which for a parent component that is not
        // there is the error `mkdirOwnerSync()` is about to name
        return at;
      }
      throw e;
    }

    // the base is resolved **first**, because a relative target is read from the
    // directory that physically holds the link -- and then the pieces are joined
    // un-collapsed, so that each platform's own `..` rule is the one applied.
    // Both halves are load bearing and on different platforms: see below
    at = physicalPath(
      isAbsolute(target) ? target : rawJoin(realpathSync.native(dirname(at)), target)
    );
  }

  // unreachable through any state the file system can be in, for the reason
  // `MAX_LINKS` gives, so this is a tripwire rather than a case anybody has --
  // and it is English rather than a catalog key for the same reason: what it
  // stands in for is the `ELOOP` the file system itself would have raised, and
  // node's own errors on this path are not translated either
  throw new Error(`Too many levels of symbolic links: ${escapeControls(path)}`);
}

/**
 * The target's mode and owner, or nothing where there is no target yet.
 *
 * Only `ENOENT` is nothing: a new file has no mode to carry over, which is the
 * whole reason this may answer with nothing at all. Anything else is **raised**,
 * which took a review round -- a bare `catch` read an `EPERM` or an `EIO` as a
 * file that is not there, so the mode of a file that *is* there was silently not
 * carried and a `0o600` config came back world-readable. The open that follows
 * would very likely have failed anyway; what matters is that it fails saying
 * what went wrong rather than quietly writing the wrong permissions.
 *
 * @param path - The file.
 * @returns Its mode and owner, or nothing.
 * @throws If the stat failed for any reason but the file not being there.
 */
function statOf(path: string): { gid: number; mode: number; uid: number } | undefined {
  try {
    const it = statSync(path);
    return { gid: it.gid, mode: it.mode, uid: it.uid };
  } catch (e: unknown) {
    if (isMissing(e)) {
      return undefined;
    }
    throw e;
  }
}

/**
 * Holds a directory open, so that names in it can be reached through the
 * descriptor. Linux only, and only where `/proc` leads back to what was opened.
 *
 * A name under `/proc/self/fd/<n>` is looked up in the open directory, whatever
 * its path leads to by then, which is as near as Node gets to `openat()`.
 *
 * A directory that cannot be opened is an error rather than a reason to fall
 * back: somebody who can take the directory away for a moment would otherwise
 * choose which of the two ways the save is made.
 *
 * @param directory - The directory, as the path to it.
 * @returns The descriptor, what it is open on and the path through it, or
 * nothing where names have to be looked up by path.
 * @throws What `open()` raised.
 */
export function holdDirectory(
  directory: string
): { at: string; fd: number; stats: Stats } | undefined {
  // read per call, as `isBusy()` does, so that both ways can be tested anywhere
  if (process.platform !== 'linux') {
    return undefined;
  }
  const fd = openSync(directory, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    const stats = fstatSync(fd);
    const at = `/proc/self/fd/${fd}`;
    // no `/proc`, or one that is something else: asked, not assumed
    const there = statSync(at);
    if (there.dev === stats.dev && there.ino === stats.ino) {
      return { at, fd, stats };
    }
  } catch {
    // by path, below
  }
  closeSync(fd);
  return undefined;
}

/**
 * The directory a save is made in, and the name the target has in it.
 *
 * @param real - The target.
 * @returns The name to use and, as root, what the directory was.
 * @throws What the open or the stat of the directory raised.
 */
function placeOf(real: string): Place {
  if (!isRoot()) {
    return { name: real };
  }
  const held = holdDirectory(dirname(real));
  return held === undefined
    ? { name: real, directory: statSync(dirname(real)) }
    : { name: `${held.at}/${basename(real)}`, directory: held.stats, fd: held.fd };
}

/**
 * Puts the target's own path back into an error raised over a name under
 * `/proc`, which means nothing to whoever reads it. The temp file's name starts
 * with the target's, so it comes out as it would by path.
 *
 * @param e - What the save raised.
 * @param name - The name the target was reached by.
 * @param real - The target.
 * @returns The same error.
 */
function withOwnPath(e: unknown, name: string, real: string): unknown {
  if (name !== real && typeof e === 'object' && e !== null) {
    const error = e as Record<string, unknown>;
    try {
      for (const key of ['message', 'stack', 'path', 'dest']) {
        const value = error[key];
        if (typeof value === 'string') {
          // a function, so that a `$` in the path is not read as a pattern
          error[key] = value.replaceAll(name, () => real);
        }
      }
    } catch {
      // a frozen error keeps what it said, and is still thrown
    }
  }
  return e;
}

/**
 * What to carry over from the file being replaced.
 *
 * @param place - Where the save is made. Its directory was read first, so that
 * the target's owner is read from none older than that.
 * @returns The mode and, under sudo, the owner.
 */
function keepOf({ name, directory }: Place): Keep {
  const keep: Keep = {};
  const target = statOf(name);

  if (target !== undefined) {
    // the permission bits and not the setuid ones, for the reason above
    keep.mode = target.mode & 0o777;
  }

  if (directory !== undefined) {
    // the target's own owner, or the directory's for a file that is new --
    // which is the only thing there is to go on, and is what the directory this
    // is writing into was itself given
    const owner = target ?? directory;
    keep.gid = owner.gid;
    keep.uid = owner.uid;
  }

  return keep;
}

/**
 * Refuses a temp file that may not be in the directory its owner was read from,
 * before anything is written to it or it is given away.
 *
 * Both are asked: a directory swapped for a link before the open and back again
 * is the one it was, and only the temp name is missing from it.
 *
 * @param path - The file being saved, for the message.
 * @param parent - The path to the directory written into.
 * @param temp - The temp file's name.
 * @param opened - What the open returned a descriptor to.
 * @param directory - The directory, as it was before the owner was read.
 * @throws An `ESTALE` error, if either is not what it was.
 */
function assertStayed(
  path: string,
  parent: string,
  temp: string,
  opened: Stats,
  directory: Stats
): void {
  let stayed: boolean;
  try {
    // the directory first: asked after the name, one swap back between the two
    // would pass both
    stayed = isUnmoved({ path: parent, stats: directory });
    const at = lstatSync(temp);
    // one name, so that what is here is not a link to a file made elsewhere
    stayed &&= at.dev === opened.dev && at.ino === opened.ino && at.nlink === 1;
  } catch {
    stayed = false;
  }
  if (!stayed) {
    // shaped as a system error is, which the error handler prints as a report
    // rather than a crash, and which costs this module no import
    const message = `ESTALE: the directory changed while the file was being written, open '${path}'`;
    throw Object.assign(new Error(message), { code: 'ESTALE', path, syscall: 'open' });
  }
}

/**
 * What Windows answers a rename over a file somebody else has open (SIG-415).
 *
 * `rename()` over a destination another process holds open without
 * `FILE_SHARE_DELETE` -- an antivirus scanner, an indexer, an editor -- fails
 * with one of these three, and the hold is usually gone in milliseconds.
 * `graceful-fs`, which npm writes through, retries the same set -- but only
 * while the destination is *absent*, so it is the precedent for the codes and
 * not for this scenario. **Not reproduced** on Windows before it was added,
 * which is Chris's decision on SIG-415 and is recorded in
 * `src/config/AGENTS.md`; the tests stage it with a mocked `rename`.
 */
const BUSY_CODES: ReadonlySet<unknown> = new Set(['EACCES', 'EBUSY', 'EPERM']);

/**
 * How long to wait before each retry of a busy rename, in milliseconds.
 *
 * Its length is the number of retries and its sum, 1,000, is the bound: after
 * the last wait the next failure is the answer. Short first because the usual
 * hold is a scanner's and is over almost at once. A destination that really is
 * read-only or denied answers one of the three too -- most likely `EPERM` -- and
 * costs the whole second before it says so, which is the price of not being
 * able to tell the two apart from the code.
 */
const BUSY_BACKOFF_MS: readonly number[] = [10, 20, 40, 80, 160, 320, 370];

/**
 * Whether a failed rename is worth another try.
 *
 * Read per call rather than bound at load, for the reason `which()` reads it:
 * that is what lets the Windows half be tested on the machine it is written on.
 */
function isBusy(error: unknown): boolean {
  return (
    process.platform === 'win32' &&
    typeof error === 'object' &&
    error !== null &&
    BUSY_CODES.has((error as { code?: unknown }).code)
  );
}

/**
 * `rename()` over the target, retried while Windows says the target is busy
 * (SIG-415, SIG-723).
 *
 * On `win32` an `EPERM`, `EBUSY` or `EACCES` is tried again after 10, 20, 40,
 * 80, 160, 320 and 370 ms, so a scanner or indexer that holds the destination
 * for a moment costs the caller a moment rather than the whole operation. Every
 * other errno, and every other platform, fails on the first refusal. A hold that
 * is permanent -- a read-only destination, an executable another process is
 * running -- answers with the same codes and costs the whole second before it
 * fails.
 *
 * What it throws is the **last** attempt's own error, code and all, rather than
 * one made here, so the caller's cleanup and `inertError()` see what Node said.
 * `writeAtomic()` renames through it, and so does the toolchain's runtime
 * install, which is the reason it is published: a second copy of the code set
 * and the schedule is two answers to one question. Not reproduced on Windows.
 *
 * @param from - The file to move.
 * @param to - Where it goes, replacing what is there.
 * @throws What `rename()` raised on the last attempt.
 */
export async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (e: unknown) {
      const wait = BUSY_BACKOFF_MS[attempt];
      if (wait === undefined || !isBusy(e)) {
        throw e;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, wait));
    }
  }
}

/**
 * `renameWithRetry()` for a caller that cannot await, which waits by blocking.
 *
 * `sleepSync()` blocks the thread without spinning and without a dependency, which is
 * how `renderer/app.ts` waits in its own synchronous exit path too. Blocking is the
 * point: the save an exit handler makes
 * has nowhere to yield to, and the toolchain's runtime install is synchronous
 * all the way down.
 *
 * @param from - The file to move.
 * @param to - Where it goes, replacing what is there.
 * @param check - Called right before every attempt, the retries included, and what it
 * throws stops the rename. For a caller whose right to replace the file can end while it
 * waits, as one holding a lock that others may take over (SIG-1545).
 * @throws What `renameSync()` raised on the last attempt, or what `check` threw.
 */
export function renameWithRetrySync(from: string, to: string, check?: () => void): void {
  for (let attempt = 0; ; attempt++) {
    // outside the `try`, so that what it throws is never taken for a busy file
    check?.();
    try {
      renameSync(from, to);
      return;
    } catch (e: unknown) {
      const wait = BUSY_BACKOFF_MS[attempt];
      if (wait === undefined || !isBusy(e)) {
        throw e;
      }
      sleepSync(wait);
    }
  }
}

/**
 * Writes a file atomically.
 *
 * What a failed write throws is Node's own error, with its message escaped and
 * nothing else about it touched: it quotes the path it failed on, and the path
 * is the app's, as the file system holds it. `inertError()` has why the error
 * itself is edited rather than wrapped, and the wrap is out here rather than at
 * each `throw` because the failures that matter are not all this file's --
 * `mkdirOwnerSync()` raises its own -- and one place cannot miss a site added
 * later (SIG-571).
 *
 * @param path - The file.
 * @param text - What it should hold.
 * @throws What the file system raised, with a message that holds no control
 * character; `code`, `errno` and `syscall` are as it set them, and `path` is
 * the file's own however it was named. As root, an `ESTALE` where the
 * directory changed during the write.
 */
export async function writeAtomic(path: string, text: string): Promise<void> {
  try {
    await save(path, text);
  } catch (e: unknown) {
    throw inertError(e);
  }
}

/** `writeAtomic()` before its errors are made inert. */
async function save(path: string, text: string): Promise<void> {
  // resolved first, so a symlinked config is written **through** rather than
  // replaced -- `realPathOf()` has the measurement. Synchronous for the reason
  // `mkdirOwnerSync()` is: there is no async twin of that one, so the pair is
  // two syscalls on the way in either way
  const real = realPathOf(path);

  // synchronous because there is no async twin of it, which is how `updates/`
  // already uses it. One directory creation per save is one `mkdir` syscall
  mkdirOwnerSync(dirname(real));

  const place = placeOf(real);
  try {
    await replace(path, real, place, text);
  } catch (e: unknown) {
    throw withOwnPath(e, place.name, real);
  } finally {
    if (place.fd !== undefined) {
      closeSync(place.fd);
    }
  }
}

/** Writes a temp file in the place a save is made and renames it over the target. */
async function replace(path: string, real: string, place: Place, text: string): Promise<void> {
  const keep = keepOf(place);
  const { handle, temp } = await openTemp(place.name, keep.mode ?? 0o666);

  // one bracket around everything the temp file exists for, so that whatever
  // fails there is no temp file left behind -- which is the rule
  // `bundleApp()`'s own `finally` keeps about a handle it opened
  try {
    try {
      if (place.directory !== undefined) {
        assertStayed(path, dirname(real), temp, await handle.stat(), place.directory);
      }
      // `writeFile` rather than one `write`, because a `write` may be short
      // and a config half written into the temp file is the thing this is for
      await handle.writeFile(text, 'utf8');
      // on the handle and not on `temp`, which whoever owns the directory can
      // swap for a symlink. The mode the open asked for went through the umask
      // and this one does not. It follows the `chown`, which can clear setuid
      // and setgid bits: `keep.mode` holds neither, so the order is a precaution
      if (keep.uid !== undefined && keep.gid !== undefined) {
        await handle.chown(keep.uid, keep.gid);
      }
      if (keep.mode !== undefined) {
        await handle.chmod(keep.mode);
      }
      try {
        await handle.sync();
      } catch (e: unknown) {
        if (!declinesFlush(e)) {
          throw e;
        }
      }
    } finally {
      await handle.close();
    }

    await renameWithRetry(temp, place.name);
  } catch (e: unknown) {
    await unlink(temp).catch(() => undefined);
    throw e;
  }
}

/**
 * Writes a file atomically without awaiting anything.
 *
 * Beside the async one rather than instead of it, for the reason
 * `createConfigSync()` is: an exit or signal handler cannot await, and "read
 * the config on the way in and write it on the way out" is that shape exactly.
 * What it throws is what `writeAtomic()` throws.
 *
 * @param path - The file.
 * @param text - What it should hold.
 * @param check - Called right before the file is replaced, and before every retry of it.
 * What it throws stops the write, with the file as it was and nothing left beside it.
 * @throws For the reasons `writeAtomic()` does, or what `check` threw.
 */
export function writeAtomicSync(path: string, text: string, check?: () => void): void {
  try {
    saveSync(path, text, check);
  } catch (e: unknown) {
    throw inertError(e);
  }
}

/** `writeAtomicSync()` before its errors are made inert. */
function saveSync(path: string, text: string, check?: () => void): void {
  const real = realPathOf(path);

  mkdirOwnerSync(dirname(real));

  const place = placeOf(real);
  try {
    replaceSync(path, real, place, text, check);
  } catch (e: unknown) {
    throw withOwnPath(e, place.name, real);
  } finally {
    if (place.fd !== undefined) {
      closeSync(place.fd);
    }
  }
}

/** `replace()` without awaiting. */
function replaceSync(
  path: string,
  real: string,
  place: Place,
  text: string,
  check?: () => void
): void {
  const keep = keepOf(place);
  const { fd, temp } = openTempSync(place.name, keep.mode ?? 0o666);

  try {
    try {
      if (place.directory !== undefined) {
        assertStayed(path, dirname(real), temp, fstatSync(fd), place.directory);
      }
      writeFileSync(fd, text);
      // on the descriptor, for the reason `save()` gives
      if (keep.uid !== undefined && keep.gid !== undefined) {
        fchownSync(fd, keep.uid, keep.gid);
      }
      if (keep.mode !== undefined) {
        fchmodSync(fd, keep.mode);
      }
      try {
        fsyncSync(fd);
      } catch (e: unknown) {
        if (!declinesFlush(e)) {
          throw e;
        }
      }
    } finally {
      closeSync(fd);
    }

    renameWithRetrySync(temp, place.name, check);
  } catch (e: unknown) {
    try {
      unlinkSync(temp);
    } catch {
      // nothing to clean up, which is the ordinary reason this fails
    }
    throw e;
  }
}
