/**
 * `@ttylabs/sigil/config`: one merged view over an ordered stack of layers.
 *
 * Almost every CLI with settings needs a config file, and every one of them
 * writes the same boilerplate: find the path, read it, merge a user file over a
 * system file, coerce the values, write it back without truncating it.
 * `paths.ts` gives the directories and reads nothing.
 *
 * `set()` mutates a layer in memory and `save()` persists, which is forced
 * rather than chosen: every accessor is synchronous and a store's `write()` may
 * not be, so a synchronous `set()` could not report an asynchronous write
 * failure. The hazard that introduces is named rather than guarded -- an app
 * that sets and exits without saving loses the write, and `config.layers`
 * reports `dirty` so one that wants to warn can.
 *
 * A write **edits spans rather than reprinting**, so a comment, a trailing
 * comma, the user's indentation and their line endings survive a `set()` -- not
 * because each is handled but because the bytes holding them are never
 * rewritten. What a store cannot carry it reports as `wouldLose`, and a write
 * that would lose something refuses unless somebody said `lossy`.
 *
 * ## This is not oclif parity
 *
 * `this.config` in oclif is CLI *metadata* -- `configDir`, `cacheDir`,
 * `platform`, `plugins`. Its own documentation says oclif "does not provide
 * built-in mechanisms for loading, merging, or saving user configuration
 * files", and the feature request asking for precisely the layered merge below
 * is closed as not planned. The ecosystem answer is cosmiconfig, which is a
 * dependency. So this is a differentiator rather than a gap, and a better one
 * than the component runtime in one respect: every CLI with settings wants it,
 * where only some want a TUI.
 *
 * ## Core does not load config, and does not accept one either
 *
 * Nothing in `main()` or `parse()` calls any of this or takes one. **Options
 * and config settings are separate, and the app decides how to mix them** --
 * which reverses an earlier design in which config was a third source inside
 * the parser's own fallback chain.
 *
 * They are not the same kind of thing. An option is something a user types for
 * one run; a config setting is something that persists. Coupling them means
 * every option wants a config key and every config key wants an option, and
 * neither is true. The mixing an app actually wants is one line, in either of
 * two spellings, neither of which needs anything from core:
 *
 * ```js
 * // in run(), the explicit version
 * const port = argv.port ?? config.get('server.port');
 *
 * // or at schema-build time, which gives argv -> env -> config through the
 * // chain that already exists
 * options: { '--port [n]': { type: 'int', default: config.get('server.port') } }
 * ```
 *
 * The second works because core does not load config, so the app has one before
 * it builds its schema.
 *
 * What that deletes, none of it missed: discovering a config file, a `--config`
 * in every app's namespace, a naming convention nobody agrees on -- `--config`
 * in eslint, prettier, webpack, rollup and vite, `--config-file` in babel, a
 * *directory* in docker, a path **or** a JSON blob in jest -- deciding what a
 * `--config` does to the layer stack, and answering what happens when somebody
 * passes both a file and a blob, which once the app owns it is not a conflict at
 * all but two layers. This is the opposite call from `--help`, `--version` and
 * `completion`, and the distinction is sharp: those three the framework can
 * answer identically for every app, and this it cannot.
 *
 * What is given up, stated plainly: there is no automatic "this option falls
 * back to this config key."
 *
 * ## The one place the two systems must agree
 *
 * A setting may declare `env`, which means two things in this library read
 * environment variables. They have to agree, or `PORT=` means one thing to an
 * option and another to a setting. `envValue()` is that rule, in one module,
 * read by both.
 *
 * ## The store kit, and why it is published
 *
 * `writeAtomic()`, `isMissing()`, `overlay()`, `segments()` and
 * `isPlainObject()` are exported because `ConfigStore` is public API and a
 * store nobody in this repository wrote has to be able to be *correct*. Each of
 * the five was deliberately unpublished until something outside asked, which is
 * the rule `which` waited eighteen months on -- and
 * `@ttylabs/config-xml` is that caller. What they share is that a sibling
 * reimplementing one would not merely duplicate it, it would **disagree**:
 *
 * - `writeAtomic()` is the temp-plus-rename, the mode and owner it preserves,
 *   the symlink chain it resolves and the five flush failures it swallows. Every
 *   one of those is a recorded review finding, and a second copy inherits none
 *   of them.
 * - `isMissing()` is which errors mean "the file is not there", which is
 *   `ENOENT` alone -- reading every error that way was a real defect, found by
 *   review, that handed a `0o600` config back world-readable.
 * - `overlay()` is the whole of `WriteOptions.paths`: the null exemption, the
 *   non-object refusal and the claimed-delete no-op, all three of them review
 *   findings. A store that honours `paths` and gets those wrong reverts another
 *   process's keys, which is the defect that option exists for.
 * - `segments()` carries the prototype-pollution guard, which is the sharpest
 *   thing in this module. A sibling splitting on `.` reopens it.
 * - `isPlainObject()` is where the boundary between structure and a leaf is, and
 *   a store walking a value has to draw it in the same place the merge does.
 *
 * And the text half beside them -- `readText()`, `readTextSync()`, `claim()`,
 * `rewrite()` and `rewriteSync()` -- because `json()` and both sibling stores
 * had each written all five out byte for byte around a parse and a render that
 * really are theirs. They are made of the five above: `readText()` is
 * `isMissing()` asked of a read -- and the one place a file that is not UTF-8
 * is refused, so a store that reads through it cannot write one back with its
 * bytes replaced (SIG-413) -- `claim()` is `overlay()` asked of a write, and
 * `rewrite()` is `writeAtomic()` asked only where the bytes changed -- so a
 * fourth store writing them out again is a fourth copy of three decisions.
 *
 * It is one decision rather than five -- six exports, because `writeAtomicSync`
 * rides with its twin -- and it costs **102 bytes**, measured: the
 * entry's graph goes from 32,523 B to 32,625 B over the same seven modules,
 * because `json()` already uses four of the six and what is added is the export
 * statements. Which is the figure rather than "nothing", a claim this said for
 * a commit -- review round 2 caught it against the measurement in AGENTS.md,
 * and two comments disagreeing about one number leave a later reader with no
 * way to tell which was measured.
 *
 * `renameWithRetry()` and `renameWithRetrySync()` are the rename `writeAtomic()`
 * ends in, published for a caller that moves a file into place without
 * writing it -- `sigil package` installing a verified runtime (SIG-723) -- since
 * a second copy of which codes Windows answers busy with, and for how long, is
 * two answers to one question.
 *
 * `physicalPath()` joined them later, and not for a store: `sigil build` asks
 * where a write to a path lands -- through every symlink on the way, with a
 * `..` read the way the kernel reads it, for a path that need not exist yet --
 * before it empties or writes an output directory, and a second climb in the
 * toolchain was a second answer to the question `writeAtomic()` already asks
 * of its own target (SIG-350). `realPathOf()` is the other half of that
 * question -- where the chain of links at a path **ends**, for a path whose
 * target is not there yet -- and `sigil build` asks it of each output file for
 * the same reason, rather than following the first link and copying the bound
 * the rest needs (SIG-573).
 */
import { v as DataType } from "./types-72169566.mjs";
import { t as CLIError } from "./cli-error-30545554.mjs";
import { t as isPlainObject } from "./same-value-7c4b487a.mjs";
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
export declare function physicalPath(raw: string): string;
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
export declare function isMissing(e: unknown): boolean;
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
export declare function realPathOf(path: string): string;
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
export declare function renameWithRetry(from: string, to: string): Promise<void>;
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
export declare function renameWithRetrySync(from: string, to: string, check?: () => void): void;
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
export declare function writeAtomic(path: string, text: string): Promise<void>;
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
export declare function writeAtomicSync(path: string, text: string, check?: () => void): void;
/**
 * Trivia a document holds that **this store** could not carry through a write.
 *
 * **Absent** for a span store even over a comment-rich file, because it edits
 * rather than reprints; populated by a store that reprints what it parsed. The
 * field is optional, so nothing lost is no field rather than `[]` -- which makes
 * `layer.wouldLose?.length` the way to read it, and `layer.wouldLose.length` a
 * `TypeError`. What to do about it is the config's, which is the lossless rule.
 *
 * Said as "empty" here for one commit, which is the fourth copy of that wording
 * this field has had and the one a store author reads: a store aligned with it
 * would answer `[]`, and then the optional-chain reading every caller is told to
 * use is a lie the other way. Found by review.
 */
interface Loss {
  /**
   * What kind of thing would go.
   *
   * Open rather than a closed union, because a format this package has never
   * heard of has trivia this package cannot enumerate -- an XML processing
   * instruction, a YAML anchor, a TOML table header. The four named here are
   * the ones a reader can be expected to recognise.
   */
  kind: "comment" | "anchor" | "formatting" | "declaration" | (string & {});
  /** Where it is, for a message that can point at it. */
  line?: number;
  /** What it is, for a message that can show it. */
  detail?: string;
}
/** What a store hands back, and what a layer is built from. */
interface ConfigDocument {
  /**
   * The parsed value.
   *
   * Already typed -- a JSON or YAML store resolves scalars, so this holds
   * `true` and `8080` rather than `"true"` and `"8080"`. A format with no
   * scalar kind but a string hands strings back and `checkValue()` coerces
   * them, which is why there is no flag here saying which kind of store this
   * came from.
   */
  value: unknown;
  /** What this store could not carry through a write, if anything. */
  wouldLose?: readonly Loss[];
}
/**
 * A layer's backing store: a codec plus I/O, holding nothing but whatever
 * source text it needs in order to edit.
 *
 * **Public API** rather than an internal seam -- it is what a sibling package
 * implements and what an app writing its own store implements. Which is what
 * makes it worth drawing whole rather than letting it fall out of whichever
 * store was written first, for a reason about *variance* rather than about
 * version numbers: adding an optional parameter to a function **callers** use
 * is backwards-compatible, while adding a required method to an interface
 * **implementors** write is breaking for every one of them and cannot be
 * softened by a default. So the cost of being wrong is paid by somebody else's
 * package.
 *
 * ## Both halves are required
 *
 * `read()` and `readSync()` are **two real implementations** over one shared
 * parser rather than one wrapping the other:
 *
 * ```ts
 * async read() { return this.#parse(await readText(this.#path)); }
 * readSync()   { return this.#parse(readTextSync(this.#path)); }
 * ```
 *
 * `readText()` and `readTextSync()` rather than `readFile(path, 'utf8')`, for a
 * file store: that decoding reads every byte that is not UTF-8 as U+FFFD, so a
 * store that writes what it read back destroys them. The two refuse such a file
 * instead, and read a missing one as `undefined`.
 *
 * Two earlier shapes of this were wrong in opposite directions. Making `read()`
 * required and having a synchronous store write
 * `async read() { return this.readSync(); }` is a store lying about itself to
 * satisfy a signature. Making both optional, with the presence of `readSync()`
 * as the capability, moves the lie into a ternary at **every call site** --
 * `store.readSync ? store.readSync() : await store.read()` -- which is honest
 * and leaks into every caller that ever grows one. Both existed to accommodate
 * exactly one store kind, a `.js` layer, where `import()` leaves no choice; that
 * layer is gone and an object layer took its place, so every store can do both
 * and there is no optionality, no union, no ternary and no wrapper.
 *
 * A third-party store that genuinely cannot do sync -- a remote one -- throws
 * from `readSync()` with its own message saying so. That is strictly better than
 * the optional shape: the failure is localized to the store that has it and
 * worded by the author who knows why, and no caller branches.
 */
interface ConfigStore {
  /**
   * Whether a value this format cannot represent is refused where it was
   * written rather than discovered at `save()`.
   *
   * **Synchronous on purpose**, because `set()` is: a format that cannot hold
   * what it was handed should say so at the call that wrote it, naming the
   * layer and the format. TOML is the case this exists for -- it has no `null`
   * at all, in 1.0 or in 1.1, with the question deferred to 1.2 or later -- and
   * it is what makes "I am read-only" and "I cannot hold that" two answers
   * rather than one. An interface with only the first makes the second surface
   * as a corrupt file.
   *
   * @param value - The value about to be written.
   * @param path - The dotted path it is being written to, for the message.
   * @returns `true`, or a sentence saying why not.
   */
  canRepresent?(value: unknown, path: string): true | string;
  /** For diagnostics: `'json'`, `'jsonc'`, `'object'`, `'xml'`, `'yaml'`. */
  readonly format: string;
  /** Reads the document. */
  read(): Promise<ConfigDocument>;
  /** Reads the document without awaiting anything. */
  readSync(): ConfigDocument;
  /**
   * Where this store reads from, for diagnostics: a path, a URL, or nothing
   * where there is no such place.
   *
   * Here rather than left to the layer's name because the message a read-only
   * `delete()` has to print names two paths -- the one to write instead and the
   * one to edit by hand -- and a layer name is what the app chose to call it,
   * which is not a file a user can open.
   *
   * `Config.watch()` reads it as a **file path**, which is the one place the
   * three answers are not interchangeable: a store with no source is not
   * watched and `apply()` is how it participates in the diff, and one whose
   * source opens with a **scheme** is not watched either and says so through
   * `WatchOptions.onError` -- because read as a path a URL would climb to the
   * working directory and watch that, which is a watcher that is dead and says
   * nothing.
   */
  readonly source?: string;
}
/**
 * A store that will write.
 *
 * The first of a store's two refusals is **a separate interface** rather than a
 * method that throws: a read-only store is not one, so read-only is something
 * TypeScript enforces and a type guard narrows.
 *
 * Both halves again, for the reason `read()` and `readSync()` are both
 * required: `Config.save()` is async because a remote store's write is, and
 * `Config.saveSync()` exists because an exit or signal handler cannot await --
 * which is "read the config on the way in and write it on the way out", the
 * shape `Terminal.syncRestore()` is already written for.
 *
 * A `write()` is handed the **whole** value the layer should hold rather than a
 * list of changes, which is what lets a store choose how to get there: the JSON
 * stores diff it against the bytes they already hold and splice, where a store
 * with no editing model reprints and says so through `wouldLose`.
 */
interface WritableConfigStore extends ConfigStore {
  /**
   * Persists a value.
   *
   * The **whole** value the layer should hold rather than a list of changes,
   * which is what lets a store choose how to get there -- and `opts.paths` is
   * what says which of it is the caller's. A store may ignore that and be
   * total, which is a coarser answer rather than a wrong one; a store that
   * honours it is what makes `save()`'s re-read mean something, so read
   * `WriteOptions.paths` before deciding this takes a whole document and
   * nothing else.
   */
  write(value: unknown, opts?: WriteOptions): Promise<void>;
  /** Persists a value without awaiting anything, with `write()`'s contract. */
  writeSync(value: unknown, opts?: WriteOptions): void;
}
/**
 * How to write.
 *
 * `Config.save()` takes the same shape, because what it does with `lossy` is
 * decide whether to call `write()` at all and then hand it straight on -- so a
 * second type would be the same field under a second name.
 */
interface WriteOptions {
  /**
   * Whether to write even where this store reported it would lose something.
   *
   * The opt-in half of the lossless rule, which is
   * `clipboardSequence()`'s one subsystem along: over the cap that refuses by
   * default and truncates only when asked, because sending and hoping is the
   * one answer that cannot be observed. A config file quietly stripped of its
   * comments is the same failure with a slower fuse -- the user finds out next
   * time they open the file -- so the refusal is visible and this is the
   * deliberate other half, exactly as `truncate: true` is there.
   *
   * Read by `save()`, which asks it of the **document** rather than of the
   * store: a store that reprints and a file with no trivia in it lose nothing
   * between them, and refusing that write would be a guard firing on correct
   * code.
   */
  lossy?: boolean;
  /**
   * The dotted paths of `value` this write is claiming, or nothing for all of
   * it.
   *
   * What it is for is the one thing re-reading buys: a store handed a whole
   * document and nothing else can only diff the whole of it against what it
   * finds, so a key **another process** changed between the read and the write
   * is reverted -- even one this process never touched. That is the opposite of
   * what the re-read is there for, and it is not a narrow window: it is every
   * key of the file for as long as the save takes. Found by review.
   *
   * So a caller that knows which paths are its own says so, and the store
   * leaves every other key exactly as the file has it. `save()` passes what
   * `set()`, `delete()` and the array methods recorded, which is **exact**
   * rather than a reconstruction -- a diff of the value against the document it
   * came from would guess at the same answer and get a no-op `set()` wrong.
   *
   * Omitted means the whole document, which is what a caller writing a value
   * straight to a store means and is the only thing `write(value)` can mean on
   * its own. `apply()` passes nothing for that reason: it is replace rather
   * than merge, so the layer it replaced is written wholesale.
   *
   * A store may ignore it, in which case its write is total -- which is a
   * coarser answer rather than a wrong one, and is why this is additive rather
   * than a second method.
   */
  paths?: readonly string[];
}
/**
 * How a key's values combine across layers.
 *
 * `replace` is the default and is the less surprising of the two: a user
 * writing `exclude: [...]` in their own file means "this is my list", not
 * "append mine to whatever shipped". `concat` has no ordering or
 * de-duplication story without further decisions, so defaulting to it would
 * import those decisions silently -- it is opt-in per key, and it concatenates
 * in stack order, bottom first, without de-duplicating.
 */
type ConfigMerge = "concat" | "replace";
/** One setting, declared by dotted path. */
interface ConfigSetting {
  /**
   * The values this setting accepts, if it is not open. Each has to be one the
   * `type` can produce (`[1, 2]` on an `int`, not `['1']`), or the schema is
   * refused; `auto` and `json` are not judged, and a `default` that is not a
   * string keeps the choice it equals.
   */
  choices?: readonly unknown[];
  /**
   * What `get()` answers when no layer and no environment variable did.
   *
   * Materialized into the bottom of the merged view rather than consulted on a
   * miss, so that `get('server')` holds a defaulted `server.port` and there is
   * one merged object rather than a merge plus a fallback chain beside it.
   */
  default?: unknown;
  /** A one-line description, for an app that lists its own settings. */
  desc?: string;
  /**
   * Environment variables that fill this setting, tried in order.
   *
   * Read by `envValue()`, which is the parser's own rule from the parser's own
   * module: `PORT=` is unset, while `PORT=0` and `PORT=' '` are values. Two
   * readers of one question, which is why there is one function.
   */
  env?: readonly string[] | string;
  /** How this key's values combine across layers. */
  merge?: ConfigMerge;
  /** Whether this setting holds a list. */
  multiple?: boolean;
  /** The data type, in the parser's own vocabulary. `string` when omitted. */
  type?: DataType;
}
/**
 * A config schema: settings keyed by dotted path.
 *
 * Config's own schema rather than the CLI schema -- the parser declares options
 * and arguments, config declares settings, and both mean the same thing by
 * `int`, by `bool` and by a `choices` list because both go through
 * `transformValue()` and `assertChoices()`.
 *
 * What it does not give is nested object shapes, whole-subtree requiredness or
 * `oneOf`. For CLI config that is probably not missed, and saying so is better
 * than a half-built JSON Schema.
 */
type ConfigSchema = Record<string, ConfigSetting>;
/** One layer of the stack. */
interface ConfigLayer {
  /** What to call it, in messages and in `set(path, value, layer)`. */
  name: string;
  /**
   * Whether this layer may be written even though its store could be.
   *
   * The second of the two read-only statements, and a different one from the
   * store's: a store that is not a `WritableConfigStore` says "this format
   * cannot be written", and this says "this one is not mine to write" -- an
   * `/etc` file an app reads and must not touch. Both are real, so both are
   * expressible.
   */
  readOnly?: boolean;
  /**
   * Whether a write to this layer may lose what its store cannot carry.
   *
   * The per-**layer** half of the lossless rule, for the legitimate case: this
   * file is generated, so clobber it freely. Per **call** is
   * `save(name, { lossy: true })`, which is the escape hatch and is where
   * `truncate` already sits on the clipboard rather than on a config object.
   *
   * There is deliberately no global setting, because a global "allow
   * clobbering" is set once in a scaffold and never thought about again, which
   * defeats it.
   */
  lossy?: boolean;
  /** The backing store. */
  store: ConfigStore;
}
/** What a layer looks like from outside, for diagnostics. */
interface ConfigLayerInfo {
  /**
   * Whether this layer has changes `save()` has not written.
   *
   * The set-then-exit hazard made observable rather than only documented: a
   * `set()` mutates its layer in memory and `save()` persists, so an app that
   * sets and exits loses the write -- and an app that wants to warn about one,
   * or to ask before discarding, needs this to ask. It is also what makes the
   * tracking testable without reaching into a private field, which is the
   * decider: a mechanism with no observable is one a test cannot pin.
   */
  readonly dirty: boolean;
  /** The store's format. */
  readonly format: string;
  /** The layer's name. */
  readonly name: string;
  /** Whether `set()` may target it. */
  readonly readOnly: boolean;
  /** Where the store reads from, if anywhere. */
  readonly source?: string;
  /** What the store said it could not carry through a write. */
  readonly wouldLose?: readonly Loss[];
}
/** What `createConfig()` takes. */
interface ConfigOptions {
  /**
   * The environment to read a setting's `env` from.
   *
   * `process.env` when omitted. An option rather than a constant for the reason
   * `ParseState.env` is one: it is the only way a test can ask what a variable
   * does without setting one on the process every other test in the worker
   * shares.
   */
  env?: Record<string, string | undefined>;
  /**
   * The layers, bottom first.
   *
   * Later layers win, which is array order read the way document order is paint
   * order everywhere else here: the last entry is on top.
   */
  layers?: readonly ConfigLayer[];
  /** The settings, by dotted path. */
  schema?: ConfigSchema;
  /**
   * How to watch, for a config something calls `watch()` on.
   *
   * Here rather than on `watch()` itself because the debounce, the source and
   * where a failure goes are properties of **the watching** rather than of one
   * handler: several `watch()` calls share one set of file watchers, so they
   * share one answer to each. A config nothing watches reads none of this and
   * costs nothing for it.
   */
  watch?: WatchOptions;
}
/**
 * One dotted path whose merged value moved.
 *
 * The same shape for both forms of `watch()`, which is what makes it the one
 * type: the path form is handed one of these and the whole-view form is handed
 * a list, rather than two payloads to learn.
 *
 * **`config.get(change.path)` equals `change.value`**, always -- which is the
 * invariant the inexpressible-key rule under `diffMerged()` exists for, and is
 * what makes `change.path` a path an app can hand straight back.
 */
interface ConfigChange {
  /** The dotted path. `''` is the whole merged view. */
  path: string;
  /** What `get(path)` answered before. */
  previous: unknown;
  /** What it answers now. */
  value: unknown;
}
/** What `watch(handler)` is handed: every path that moved, in walk order. */
type ConfigChangeHandler = (changes: readonly ConfigChange[]) => void;
/** What `watch(path, handler)` is handed: that path's own change. */
type ConfigPathHandler = (change: ConfigChange) => void;
/**
 * Where a change comes from: something told us a file may have moved.
 *
 * A function rather than an interface, because that is the whole of what a
 * source is -- and it is **a file path** rather than a directory, which is the
 * one decision that lets the two built-in sources be different shapes. The
 * climb, the directory and the re-target are all `fs.watch`'s problem;
 * `fs.watchFile` polls the path and is immune to every one of them, measured.
 * Hiding both behind "watch this file" is what keeps the caller from having to
 * know which.
 *
 * Injectable for the reason `now` and `frameMs` are: the debounce, the compare,
 * the retry, the diff and the dispatch are then all testable against something
 * that fires on demand, with no sleeps and no filesystem. A filesystem watcher
 * is the easiest thing in the world to test flakily, and this repository has an
 * entry about a fourteen-second test being a flaky test one busy machine later.
 *
 * @param path - The file to watch.
 * @param onEvent - Called when it may have changed. Any call means re-read.
 * Its argument is `unknown` so that a source may hand it straight to `fs.watch`
 * or an emitter's `change` listener, as one written against the earlier
 * `() => void` did: their `('change', name)` is an ordinary event, because
 * only an argument that is exactly `true` is the next sentence. Called with `true` it says
 * **nothing was seen to happen**: the source is asking
 * for a re-read in case it dropped an event, which a layer holding an unsaved
 * `set()` or `delete()` does not take, because there is no change to be
 * overwritten by and a read that finds none would only discard the edit.
 * @returns A disposer, which must be safe to call more than once.
 *
 * ## `recheck`, which an app calls for a watch the source cannot see
 *
 * The function may carry a `recheck()` property, and `Config.recheck()` calls it
 * while the config is being watched. It means: **the app has just opened or
 * closed a watcher of its own** -- which can drop an event in flight under this
 * one, on macOS -- so do what you do after changing what you watch: ask every
 * listener to re-read once, a moment from now, with `onEvent(true)`. Optional, so
 * a source written without it keeps working and `Config.recheck()` is a no-op
 * over it; the built-in `fs.watch` source has one and the `poll` source does not,
 * because a poll stats the file on a timer and loses nothing to a restart.
 * Trailing, like the source's own: calls close together cost one re-read.
 */
type WatchSource = ((path: string, onEvent: (recheck?: unknown) => void) => () => void) & {
  recheck?: () => void;
};
/** How to watch. */
interface WatchOptions {
  /**
   * How long to wait for a write to settle, in milliseconds. 50 by default.
   *
   * The precedent for picking one is explicit: `ESCAPE_TIMEOUT` is 50ms
   * because bytes from a terminal arrive at machine speed, and
   * `SEQUENCE_TIMEOUT` is 500ms because a finger does not. A filesystem write
   * settling is a machine-speed event, so 50ms -- and the content compare is
   * what makes a too-short value safe rather than the number being right,
   * which is the right way round: a timer whose correctness rests on the
   * number is a timer that is wrong on a slow machine.
   *
   * A network filesystem is what `poll` is for rather than what a longer
   * debounce is for.
   */
  debounce?: number;
  /**
   * How often to ask the filesystem directly, in milliseconds. 1000 by default.
   *
   * Node's own `watchFile` default is 5007ms, which is too slow to notice a
   * config change during a run, and chokidar's polling default is 100ms, which
   * is ten stats a second forever -- on the network filesystem polling exists
   * for, that is real traffic. A second is the cost of the feature working at
   * all where events do not arrive, and this is how a caller who has measured
   * their own filesystem picks another.
   *
   * Read in **two** places, which is one number because it is one idea. Under
   * `poll` it is how often the file is stat'd. Under `fs.watch` it is how often
   * the climb re-checks **while it is watching an ancestor rather than the
   * directory it wants** -- because an event can be dropped, measured, and the
   * one that would ever move the watch down is the one most likely to go. It
   * costs nothing in the ordinary case, where there is no ancestor to climb
   * from and no timer at all.
   */
  interval?: number;
  /**
   * Where a failure goes.
   *
   * Two kinds through one channel, because an app's answer to both is the same
   * -- write it down somewhere a human will see it -- and two options would be
   * two things to pass. A **handler** that threw, which is the app's own bug
   * and carries its own stack; and a **read** that kept failing past the
   * window, which is the store's own error, already translated and already
   * naming the file.
   *
   * There is no default that can be right. `console.error` from a library
   * corrupts a full-screen app's screen, and throwing from a timer callback is
   * an uncaught exception. So the floor is the `sigil:config` debug log, which
   * is silent unless somebody asked -- and an app that watches config should
   * pass this, because a config file the user broke is exactly the thing they
   * need telling about.
   */
  onError?: (error: unknown) => void;
  /**
   * Whether to poll with `fs.watchFile` instead of using `fs.watch`.
   *
   * The answer for a network filesystem or a container bind mount, where
   * inotify does not propagate and **`fs.watch` silently never fires** -- which
   * is the worst failure mode there is: works in dev, dead in Docker, nothing
   * to point at. Opt-in rather than guessed at, because nothing in a process
   * can tell a filesystem that will deliver events from one that will not.
   */
  poll?: boolean;
  /**
   * The event source, in place of the built-in ones.
   *
   * For a test, and for an app that already has a file watcher it would rather
   * not have a second of.
   */
  source?: WatchSource;
}
/**
 * Whether a store will write.
 *
 * The type guard the two-interface split exists for: read-only is a *type* here
 * rather than a method that throws, so this is the one place the question is
 * asked and the answer narrows.
 *
 * @param store - The store.
 * @returns Whether it is writable.
 */
export declare function isWritableStore(store: ConfigStore): store is WritableConfigStore;
/**
 * One merged view over an ordered stack of layers.
 *
 * `get()` reads the merged view; `set()` and `delete()` mutate **one** layer,
 * because a merged value has no single home to write to. That is also why the
 * array methods exist at all: `get('x')` hands back a merged array, so mutating
 * it in place would be writing to a computed value rather than to a store --
 * and the merged view is frozen, so the attempt is loud rather than silent.
 *
 * ## The one precedence chain
 *
 * Written out as a single chain, which is the form this repository keeps for
 * every precedence rule it has: **a setting's environment variable, then the
 * layers from last to first, then the setting's `default`.**
 *
 * The environment is on top because a variable is a statement about one run and
 * a file is a persistent one, which is the same reading argv gets against the
 * environment one layer up. The default is underneath everything because it is
 * what the app ships rather than what anybody configured. Both are materialized
 * into the merge rather than consulted on a miss, so that `get('server')` holds
 * a defaulted `server.port` and there is one object to read.
 */
export declare class Config {
  #private;
  /**
   * Builds a config from declarations and the documents their stores read.
   *
   * Every parameter is a **public** type, which is the whole reason the reading
   * happens outside and the building happens here rather than the other way
   * round. The first version took the built `Layer[]` and the read
   * `Setting[]` -- both of them this module's own, neither exported -- so the
   * published declaration held a constructor nobody could call, over two
   * interfaces nobody could name. Found by reading the emitted `.d.mts` rather
   * than the source, which is the only place it is visible.
   *
   * What that costs is that `readSchema()` and `assertLayers()` run twice: once
   * in the entry point, so that a declaration which cannot mean anything is
   * refused **before** any store is read -- which for a remote store is a
   * network call -- and once here, because this has to be correct when called
   * directly. Both are pure.
   *
   * @param opts - The schema, the layers, and the environment to read.
   * @param docs - What each layer's store read, in the layers' own order.
   */
  constructor(opts: ConfigOptions, docs: readonly (ConfigDocument | undefined)[]);
  /** What each layer is, for diagnostics. */
  get layers(): readonly ConfigLayerInfo[];
  /**
   * Replaces a layer's content, and tells whoever is watching what moved.
   *
   * The same mechanism as construction, after construction -- which is what a
   * reload is. An app that re-reads its own config, or that was handed a blob
   * on the command line, hands the new object in.
   *
   * **Replace, not merge**, and that is the decision rather than a default. A
   * merge *inside* a layer would be a second merge semantics sitting beside the
   * cross-layer one, and the two would then have to agree about depth and about
   * arrays -- where the cross-layer merge already has an answer. And it is
   * unnecessary, which is the better half of the argument: **two objects that
   * should merge are two layers.** The stack *is* the merge, it already works,
   * and it already has the array rule.
   *
   * @param name - The layer.
   * @param value - Its new content.
   * @throws If there is no such layer, or the value is not an object, or a
   * setting in it is not one the schema can hold.
   */
  apply(name: string, value: unknown): void;
  /**
   * Removes a path from one layer.
   *
   * One layer, like every mutator, so `false` means *this* layer had nothing at
   * that path -- and `get()` may still answer, from a layer underneath. Where
   * that layer is **read-only** this throws instead, because there is nothing
   * the caller can do about it from here; where it is writable they can name it,
   * so the `false` is the signal rather than an error.
   *
   * @param path - The dotted path.
   * @param name - The layer, or the topmost writable one.
   * @returns Whether anything was removed from that layer.
   * @throws If the path is not one a layer can hold, if there is no writable
   * layer, or if the value lives in a read-only layer instead.
   */
  delete(path: string, name?: string): boolean;
  /**
   * Reads the merged view.
   *
   * The result is **deeply frozen**, because it is a computed value an app
   * holds a live reference to: mutating it would change what a later `get()`
   * answers while changing no layer, which is a value with no writer. An app
   * that wants a mutable copy takes one with `structuredClone()`.
   *
   * @param path - The dotted path, or nothing for the whole view.
   * @returns What is there, or `undefined`.
   */
  get(path?: string): unknown;
  /**
   * Whether anything answers at a path.
   *
   * Exactly `get(path) !== undefined`, which is the one definition nobody has
   * to remember two versions of -- and it is what makes the configured rule
   * observable: a key absent and a key written `null` are both *not*
   * configured, while a key written `""` is an empty string somebody chose, so
   * this is `false`, `false` and `true`.
   *
   * It answers `true` for a key whose only source is a `default`, because
   * `get()` does: what the app ships is configured as far as anything reading
   * it is concerned.
   *
   * @param path - The dotted path.
   * @returns Whether `get()` would answer.
   */
  has(path: string): boolean;
  /**
   * Removes the last value of an array in one layer.
   *
   * @param path - The dotted path.
   * @param name - The layer, or the topmost writable one.
   * @returns The value removed, or `undefined`.
   */
  pop(path: string, name?: string): unknown;
  /**
   * Appends to an array in one layer.
   *
   * It appends to **that layer's** array rather than to the merged one, and
   * that is the array rule said once rather than twice: with
   * `merge: 'concat'` the result reads as appending to the merged list, and
   * with the default `replace` it appends to this layer's own list, which then
   * replaces what is underneath. Seeding from the merged value instead would
   * copy a lower layer's values into this one -- after which a change to the
   * defaults never reaches the user again.
   *
   * One value per call rather than a variadic list, so that every mutator has
   * one shape: a path, maybe a value, maybe a layer. A trailing layer name and
   * a trailing string value cannot be told apart.
   *
   * @param path - The dotted path.
   * @param value - The value to append.
   * @param name - The layer, or the topmost writable one.
   * @returns The new length of that layer's array.
   */
  push(path: string, value: unknown, name?: string): number;
  /**
   * Persists what `set()` changed, re-reading each layer first.
   *
   * ## Why `set()` does not write and this does
   *
   * Every accessor is synchronous and a store's `write()` may not be -- a
   * remote store is async by nature -- so a synchronous `set()` cannot report
   * an asynchronous write failure, and one that tried would be the silent-loss
   * class every other decision in this module refuses. That is better anyway:
   * a run that sets five keys writes once rather than five times, and the
   * temp-plus-rename and the re-read are one operation rather than five.
   *
   * The hazard it introduces is named rather than guarded: **an app that
   * `set()`s and exits without `save()` loses the write.** `config.layers`
   * reports `dirty` so that an app which wants to warn can. There is
   * deliberately no `autoSave`, because a `set()` that schedules a write is a
   * `set()` that cannot say the write failed.
   *
   * ## It re-reads, and what that buys
   *
   * Each layer's store is read again and **this process's own changes are
   * applied over what it finds**, which makes the common cross-process case
   * work: two invocations setting two *different* keys both survive, where a
   * blind write loses one of them. That is what `touched` is for -- a path this
   * process wrote is a path that wins, and every other key in the file is left
   * exactly as the file has it.
   *
   * The claimed paths are handed to the store, which is what makes that last
   * sentence true rather than nearly true. A store given a whole document and
   * nothing else can only diff the whole of it against what it reads, so a key
   * **another process** changed between this read and the store's own was
   * reverted -- any key, including every one this process never touched, for as
   * long as the save took. Found by review, and closed by `WriteOptions.paths`
   * rather than by narrowing the claim.
   *
   * The residual race is then **last-writer-wins on the same key**, documented
   * rather than guarded: a lock is the only real fix, nothing has asked for
   * one, and a half-guard here would read as safety and not be.
   *
   * What follows from that is worth knowing: a layer the save re-read may come
   * back holding keys it did not hold before, so `get()` can answer differently
   * after a `save()` than before it. That is the file being right about itself.
   *
   * And the layer is what **this** process read plus what it changed, which is
   * not quite the bytes: the file is what the *store* read plus the same
   * changes, so the two differ for exactly the keys another process wrote in the
   * window -- `get('b')` can answer 1 over a file that says 99. The sentence
   * here used to claim the opposite, that a view disagreeing with the bytes just
   * written is the worse of the two answers, and the claimed paths made it false
   * while leaving it in place. Measured, which is how it was found.
   *
   * It is the better trade rather than a regression: the agreement it gives up
   * was bought by **reverting** that other process's key, which is the defect
   * the claim exists to fix. Closing it needs a third read to re-stage from, and
   * a third read only moves the window -- so the honest statement is that a
   * `save()` leaves the layer as stale about somebody else's keys as the read it
   * started from, and the next run is where the file is read again.
   *
   * ## What it skips, and what it refuses
   *
   * A layer with nothing touched is not written, so a `save()` nobody needed
   * costs one read per dirty layer and no writes at all -- and a write whose
   * text comes out identical touches no file, which keeps the mtime a watcher
   * is reading. A read-only layer is skipped where no name was given and
   * **refused** where one was, because naming it is the app asking for
   * something it cannot have.
   *
   * ## It is not atomic across layers
   *
   * Each layer's write is atomic in itself -- temp file plus rename -- and a
   * `save()` over two dirty layers that fails on the second leaves the first
   * written, with what it returns naming nothing. That is documented rather
   * than guarded, for the reason the same-key race is: making it one
   * transaction means a rollback over somebody else's filesystem, and the
   * layers are separate files that separate processes may be reading. A
   * `save(name)` per layer is how an app that needs to know takes it one at a
   * time.
   *
   * @param name - The layer, or nothing for every dirty one. May be the options
   * instead, which is the spelling `save({ lossy: true })` wants.
   * @param opts - Whether to write where a store said it would lose something.
   * @returns The layers that were written, in stack order.
   * @throws If a named layer cannot be written, if a store would lose something
   * and nothing said `lossy`, or if the store's own write fails.
   */
  save(opts?: WriteOptions): Promise<readonly string[]>;
  save(name: string, opts?: WriteOptions): Promise<readonly string[]>;
  /**
   * The same, without awaiting anything.
   *
   * Beside the async one rather than instead of it, for the reason
   * `createConfigSync()` is: an exit or signal handler cannot await, and "read
   * the config on the way in and write it on the way out" is that shape
   * exactly. Two real implementations of one loop, because a synchronous entry
   * point that awaited an already-settled promise would not be synchronous --
   * which is why everything between them is a shared method rather than one
   * calling the other.
   *
   * @param name - The layer, or nothing for every dirty one. May be the options
   * instead.
   * @param opts - Whether to write where a store said it would lose something.
   * @returns The layers that were written, in stack order.
   * @throws For the reasons `save()` throws.
   */
  saveSync(opts?: WriteOptions): readonly string[];
  saveSync(name: string, opts?: WriteOptions): readonly string[];
  /**
   * Writes a value into one layer.
   *
   * `null` and `undefined` remove the path from that layer where it holds
   * something, and do nothing where it does not -- so unlike `delete()`, this
   * never throws over a value that lives in a read-only layer.
   *
   * @param path - The dotted path.
   * @param value - The value.
   * @param name - The layer, or the topmost writable one.
   * @throws If the path is not one a layer can hold, if there is no writable
   * layer, if the store cannot represent the value, or if the schema cannot.
   */
  set(path: string, value: unknown, name?: string): void;
  /**
   * Removes the first value of an array in one layer.
   *
   * @param path - The dotted path.
   * @param name - The layer, or the topmost writable one.
   * @returns The value removed, or `undefined`.
   */
  shift(path: string, name?: string): unknown;
  /**
   * Prepends to an array in one layer.
   *
   * @param path - The dotted path.
   * @param value - The value to prepend.
   * @param name - The layer, or the topmost writable one.
   * @returns The new length of that layer's array.
   */
  unshift(path: string, value: unknown, name?: string): number;
  /** Refuses a value the layer's store says its format cannot hold. */
  /**
   * Tells you when the merged value at a path moves, or when any of it does.
   *
   * ```js
   * const stop = config.watch('server.port', ({ value }) => restart(value));
   * const stopAll = config.watch((changes) => log(changes));
   * ```
   *
   * What a handler is handed is **a diff rather than the fact of a change**,
   * which is the signals layer's own shape one subsystem along and is the half
   * that makes this worth having over `fs.watch` plus a re-read. The one thing
   * it can say that a per-file watcher never can: a change in a
   * lower-precedence layer that a higher one **shadows publishes nothing**,
   * because what is compared is the merged view rather than the file.
   *
   * ## What is watched, and what is not
   *
   * Every layer whose store reports a `source` **the watcher can read as a file
   * path**. A layer with no source -- an object layer -- is not watched, and
   * `apply()` is how it participates in the diff: so a config of nothing but
   * object layers is a legitimate thing to call this on, and it fires on
   * `apply()` and on nothing else. One whose source is a URL is not watched
   * either and says so through `onError`, which is the debug floor unless the
   * app named somewhere.
   *
   * A **symlinked** config is watched through the link, because that is where
   * the writer writes: `realPathOf()` is what says which file a path names, so
   * the directory watched is the real file's. What that gives up is the link
   * itself being re-pointed while the app runs.
   *
   * The file watchers start when the **first** handler registers and stop when
   * the last one goes, so a config nobody watches opens no file descriptor.
   * Under `fs.watch` it is one watcher **per directory**, so two layers in one
   * directory share it; under `poll` it is one `watchFile` per **file**, which
   * is the whole of what that mode has to do -- the directory, the climb and
   * the refcount are `fs.watch`'s problems and polling has none of them. Two
   * `Config` instances share nothing either way.
   *
   * ## What a reload does to an unsaved `set()`
   *
   * Overwrites it, and the argument is a symmetry rather than a trade: **a
   * reload is a reload.** An unsaved `delete()` is restored by one, so an
   * unsaved `set()` is overwritten by one -- two rules there would mean a
   * reloaded layer is neither what the file says nor what you set, which is a
   * third state nobody can reason about and the one a bug report cannot
   * describe. The same rule for a watcher reload as for `apply()`, because "a
   * watcher reload keeps your writes and an explicit one does not" is one
   * operation with two behaviours chosen by how it was reached.
   *
   * Two things make that affordable. The content compare means a reload that
   * would discard nothing publishes nothing, so the ordinary case never arises.
   * And when it does arise the app is **told**, because the change set is
   * dispatched -- so an app holding unsaved values learns the file moved under
   * it rather than finding out later. What it costs is named rather than
   * guarded: an app that wants its writes to survive a reload calls `save()`
   * first, which is a decision the app can take and the framework cannot.
   *
   * @param a - The dotted path, or the handler for every change.
   * @param b - The handler, with a path.
   * @returns A disposer, safe to call more than once.
   * @throws If there is no handler, or the path cannot mean anything.
   */
  watch(handler: ConfigChangeHandler): () => void;
  watch(path: string, handler: ConfigPathHandler): () => void;
  /**
   * Says the app opened or closed a file watcher of its own, so the files this
   * config watches are re-read once, a moment from now, in case that cost them
   * an event.
   *
   * On macOS libuv serves every `fs.watch` in an event loop from one stream and
   * restarts it whenever one is added or closed, dropping any event in flight
   * under **every** other watcher -- within about -5 to 10 ms of the change,
   * measured. The built-in watcher already re-reads after the watches it opens
   * and closes itself; one the app opens (a file-tree pane, a log tail, a dev
   * reload) is invisible to it, and this is how to tell it. Call it after the
   * `fs.watch()` or the `close()`.
   *
   * It schedules exactly what the watcher's own restarts do and through the same
   * timer: one trailing re-read per layer, so calls close together -- and one
   * close to the watcher's own -- are one read. The read is the quiet kind: a
   * layer holding an unsaved `set()` or `delete()` keeps it, a read already
   * waiting for a real event is not replaced, and a read that fails is neither
   * retried nor reported, because nothing is known to have moved.
   *
   * **What it is not.** It narrows the window for a watcher the app tells it
   * about and does nothing for one it does not. It does nothing while nothing
   * is watching (the first `watch()` re-reads on its own), over `poll: true`
   * (which stats the file on a timer and loses nothing to a restart), and over a
   * custom `source` that has no `recheck()` -- the app wrote that source and
   * knows when it might have dropped something. It does not close a loss that
   * lands outside the re-read's own wait: see "A watcher added or closed in the
   * same event loop drops an event in flight" in `AGENTS.md`.
   *
   * Never throws: a source whose `recheck()` throws is reported through
   * `onError`, as one that refuses to start is.
   */
  recheck(): void;
}
/**
 * Builds a config from an ordered stack of layers.
 *
 * Async at load, synchronous at every accessor. What could force an async
 * accessor was enumerated rather than assumed, and the answer is a store's own
 * `read()` -- for a remote store somebody else writes -- which happens **once,
 * here**, rather than per `get()`: an async `get()` would be a promise per read
 * of data already in memory.
 *
 * Lazy layer creation is the one thing an async `set()` would buy and it is
 * refused: a `set()` targets a layer that is already registered, and
 * registration is this function's. The *file* need not exist -- `save()` creates
 * it -- so the reason config-kit forces async does not arise here.
 *
 * @param opts - The schema, the layers, and the environment to read.
 * @returns The config.
 */
export declare function createConfig(opts?: ConfigOptions): Promise<Config>;
/**
 * Builds a config without awaiting anything.
 *
 * Beside the async one rather than instead of it, and it has the stronger case
 * of the two: an exit or signal handler **cannot await**, which is the same
 * reason `Terminal.syncRestore()` exists, and "read the config on the way in
 * and write it on the way out" is that shape exactly. Every core store
 * implements both halves, so both entry points work and nothing branches.
 *
 * The two are two real implementations of one loop rather than this one
 * wrapping the other, for the reason the store interface gives for its own two
 * halves: a synchronous entry point that awaited an already-resolved promise
 * would not be synchronous -- `then()` runs on a later microtask whatever the
 * promise holds -- so there is no shape where one of these can be written in
 * terms of the other.
 *
 * @param opts - The schema, the layers, and the environment to read.
 * @returns The config.
 */
export declare function createConfigSync(opts?: ConfigOptions): Config;
/**
 * Splits a dotted path into its segments, refusing one that names an unsafe
 * key or that has an empty segment in it.
 *
 * An empty or absent path is no segments, which is the whole merged view --
 * `get()` with nothing answers with everything. An *inner* empty segment is a
 * different thing: `a..b` is a path somebody got wrong rather than a key called
 * `''`, so it is refused where it was written.
 *
 * @param path - The dotted path.
 * @returns The segments.
 * @throws If a segment is unsafe or empty.
 */
export declare function segments(path: string | undefined): string[];
/**
 * Writes the values at a set of dotted paths from one document into another.
 *
 * The three-way merge, said as the only thing it needs to be: the paths are
 * what this process claimed, `from` is what it holds at them, and `into` is
 * whatever the file turned out to hold -- so every key neither names is left
 * exactly as the file has it. A path that is absent in `from` is a deletion,
 * which is what `delete()` recorded and what `undefined` means everywhere else
 * in this module.
 *
 * One implementation because there are two callers and they are the two halves
 * of one save: `Config` overlays this process's changes onto what it read, and
 * the store overlays them again onto what it reads at write time. Two copies of
 * this loop is how the two come to disagree about what a claimed path means.
 *
 * An empty path is skipped because `segments('')` is no segments, which is the
 * whole document and not a path into it -- `Config.#staged` really does hand
 * `''` over, since `apply()` puts it in `touched`, and what stops that reaching
 * a write is `#staged` claiming **no** paths rather than anything here. The
 * consequence for a caller is that `write(value, { paths: [''] })` claims
 * nothing at all; `save()` never passes it.
 *
 * A claimed path whose ancestor in `into` is there and is **not** an object is
 * refused, which is `Config.#assertWritable`'s rule at the second door **with
 * one exemption it does not have**. One
 * direct call -- `write({ items: { 0: 9 } }, { paths: ['items.0'] })` over
 * `{ "items": [1, 2, 3] }` -- replaced the array with `{ "0": 9 }` and lost three
 * elements, which is the input `set()` already refuses, reaching a file through a
 * door that answered differently for no reason. Found by review.
 *
 * Refusing rather than replacing, even where the ancestor is a scalar **another
 * process** wrote in the save window: the save throws before anything is written,
 * the user is told which path changed shape, and a re-run reads the new shape and
 * refuses at `set()` with the same message. The two alternatives both lose
 * something -- replacing destroys a structure nobody claimed, and dropping the
 * claim loses this process's write in silence.
 *
 * An ancestor that is **absent** is created, which is what makes a claim on a key
 * the file says nothing about work at all. And a **`null`** one is created too,
 * which is the exemption and is where this parts from `set()`:
 * `#assertWritable()` asks `at !== undefined && !isPlainObject(at)` and has no
 * null case, so the two conditions really are different and saying they are the
 * same was wrong. What makes that right rather than inconsistent is **which
 * document each one walks**. A layer's own value went through `copyValue()`,
 * which drops a key holding `null`, so `set()` can never meet one; a *document*
 * goes through `copyDocument()`, which **keeps** them, so the overlay can and
 * does -- and `null` means "not configured", so a claim on `a.b` over a file
 * that says `"a": null` has to create rather than refuse.
 *
 * Which is also the one way the replace in `writePath()` is reachable at all:
 * the exemption lets a present `null` through and that function then puts `{}`
 * in its place. Every other caller either refuses first or cannot produce one.
 *
 * Both halves of this were written down backwards for a commit, and a review
 * round caught them: that `copyDocument()` had "its nulls already dropped",
 * which is `copyValue()`, and that the condition is the one `set()` asks, which
 * it is not.
 *
 * @param into - The document to write into, which is modified.
 * @param from - The document to read the claimed values out of.
 * @param paths - The dotted paths that are the caller's.
 * @param where - The layer or file, for a message.
 * @throws If a path cannot mean anything, or a value cannot be copied.
 */
export declare function overlay(into: Record<string, unknown>, from: unknown, paths: Iterable<string>, where: string): void;
/**
 * A refusal, with the path it was found at when that is not the value itself.
 *
 * One spelling for every store's `canRepresent()`: each walks its own format's
 * rules and each says where the trouble is, and three copies of the sentence
 * shape is how a JSON layer and an XML one come to say it differently in one
 * app.
 *
 * @param answer - Why the value cannot be held.
 * @param where - The dotted path it was found at, or `''` for the value itself.
 * @returns The refusal.
 */
export declare function atPath(answer: string, where: string): string;
/** Whether an error is the runtime running out of stack, on V8 or JavaScriptCore. */
export declare function isStackOverflow(e: unknown): boolean;
/**
 * The refusal of a file whose nesting runs the stack out on the way in.
 *
 * @param what - What to call the file, already escaped.
 * @returns The error.
 */
export declare function readTooDeeply(what: string): CLIError;
/**
 * A store's `canRepresent()` answer, with a stack overflow read as a refusal of
 * the value (SIG-1520): every check walks by recursion.
 */
export declare function answerWithinStack(ask: () => true | string): true | string;
/** A value with every `toJSON` in it already asked, or why it cannot be. */
type Resolved = {
  value: unknown;
  refusal?: undefined;
} | {
  refusal: string;
};
/** How `resolveToJson()` calls a `toJSON`, and how far it follows one. */
interface ResolveOptions {
  /**
   * As `JSON.stringify` does it: `toJSON` is handed its key, every object is
   * walked by its own keys, and a `toJSON` method left on an answer is dropped.
   * Otherwise as `yaml` does it: no argument, plain objects and arrays only,
   * and the method stays for the store to refuse.
   */
  json?: boolean;
  /** How many `toJSON` answers may be nested, where the format sets a limit. */
  maxDepth?: number;
}
/**
 * A value with each `toJSON` in it asked **once** and replaced by its answer, so
 * that what a store checks is what it writes (SIG-1523) and an answer that leads
 * back to its own object is refused rather than recursed into (SIG-1503,
 * SIG-1519). The value itself where nothing in it has a `toJSON`, and never
 * modified. An invalid `Date` is left as it is, for the store to answer for.
 *
 * @param value - The value.
 * @param path - What to call it, which is a dotted path from the caller's own.
 * @param opts - Which serializer's calls to make.
 * @returns The resolved value, or why it cannot be resolved.
 * @throws A stack overflow, for a value nested deeper than the runtime reaches.
 */
export declare function resolveToJson(value: unknown, path: string, opts?: ResolveOptions): Resolved;
/**
 * Whether a key is an **array index** rather than merely a canonical number: the
 * only kind of key `JSON.stringify` writes when it writes an array, and the only
 * kind a YAML sequence holds.
 *
 * `String(Number(key)) === key` alone is the second of those, which is what the
 * YAML store first tested: `-1`, `1.5`, `Infinity`, `NaN`, `4294967295` (one
 * past the last index there is) and `9007199254740991` all satisfy it, none of
 * them extends `length` or makes a hole for a hole check to catch, and each is
 * an own enumerable property a serializer drops in silence.
 *
 * One function for the output formats and the config stores, which each had a
 * spelling of their own -- a pattern here, a round trip there -- that agreed
 * about every key only because both were right. Published from
 * `@ttylabs/sigil/config` for the stores, and imported from here by
 * `format.ts`, which may not put the config chunk on its graph.
 *
 * @param key - The own enumerable key.
 * @returns Whether an array writes it as an element.
 */
export declare function isArrayIndex(key: string): boolean;
/**
 * A store over a plain value the app already has.
 *
 * ## This is what replaces a `.js` layer
 *
 * A `.js` config is the popular shape -- `vite.config.js`, `eslint.config.js`
 * -- and reading one is the only thing in this design that **cannot** be done
 * synchronously, because `import()` is async and there is no synchronous ESM
 * loader. One store kind was forcing the whole interface to carry optional
 * methods and every caller to branch on which half a store spoke, so it is
 * dropped and this takes its place:
 *
 * ```js
 * const mod = await import('./app.config.js');
 *
 * const config = await createConfig({
 *   schema,
 *   layers: [
 *     { name: 'defaults', store: object(mod.default) },
 *     { name: 'user',     store: jsonc(paths.configHome('myapp', 'config.jsonc')) },
 *   ],
 * });
 * ```
 *
 * **Nothing is lost in capability**, only in convenience -- and what the app
 * gains in exchange is control over *how* its module is loaded: TypeScript,
 * with arguments, conditionally, or not at all. It also moves the ESM
 * module-cache problem to the app, which is the only party that knows whether
 * it cares: a `.js` layer could never be reloaded, because the loader caches a
 * module for the life of the process and a cache-busting query string leaks one
 * per reload. An app that wants to re-import with a buster may; that is its leak
 * and its decision.
 *
 * ## It is also the in-memory layer
 *
 * With nothing handed in it holds `{}`, which is the runtime override layer: a
 * run that overrides a setting for its own duration and persists nothing. One
 * store rather than an `object()` and a `memory()` that are the same thing
 * under two names.
 *
 * ## Writable, and what that means here
 *
 * It is a `WritableConfigStore` because it can be one -- `write()` replaces the
 * value it holds -- and that value is in memory, so **nothing persists**. A
 * `save()` of a layer over one therefore succeeds and writes no file, which is
 * what the runtime override layer means: the file stores beside it are the ones
 * that reach a disk.
 *
 * It reports no `wouldLose`, and that is not an omission either: it holds the
 * value rather than a serialization of it, so there is no trivia for a write to
 * drop.
 *
 * @param value - The value, or nothing for an empty override layer.
 * @returns The store.
 */
export declare function object(value?: unknown): WritableConfigStore;
/**
 * A JSON config file, read as JSONC whatever it is called.
 *
 * Comments and trailing commas are accepted in a `.json` as readily as in a
 * `.jsonc`, which is **one** reader rather than one per extension. The argument
 * for two was that an extension should mean what it says, and the counterexample
 * is the one this file already cited for the other direction: `tsconfig.json` is
 * JSONC under a `.json` name, and so are VS Code's own settings. An extension is
 * not a declaration about the bytes -- it is a file name, and a config file is
 * the file people most want to annotate. So a comment in a `.json` is read
 * rather than reported, and nobody has to rename a file to write one.
 *
 * What that gives up is the `Comments are not allowed in ...` message, which
 * named the line where `JSON.parse`'s `Unexpected token /` does not. It bought
 * strictness nobody asked for: this store never *writes* a comment, so reading
 * one strictly could only refuse a file every other tool in the ecosystem
 * accepts. An app that needs a file to stay strict JSON has a tool that says so
 * -- its own validator, or whatever consumes it -- and that tool is not this.
 *
 * It writes by **editing spans** rather than reprinting, so a comment, a
 * trailing comma, the user's indentation, their key order, their line endings
 * and a missing final newline all survive a `set()` -- not because each is
 * handled but because the bytes holding them are never rewritten.
 *
 * @param path - The file.
 * @returns The store.
 */
export declare function json(path: string): WritableConfigStore;
/**
 * What a file holds, or nothing where it is not there.
 *
 * Only absence is nothing, which is `isMissing()`'s rule: a file that is there
 * and cannot be read is an error naming it, rather than a config that silently
 * reads as empty and is then written back over.
 *
 * And only UTF-8 is text. A file holding anything else is refused naming it,
 * rather than decoded lossily and then written back with every byte that was
 * not UTF-8 replaced -- see `UTF8` above. That is why the bytes are read and
 * decoded here rather than by `readFile()`: every store reads through this
 * pair, the watcher's reload and a `rewrite()` included, so this is the one
 * place the refusal has to be.
 *
 * @param source - The file.
 * @returns Its text, or `undefined` where it does not exist.
 * @throws If it exists and cannot be read, or is not UTF-8.
 */
export declare function readText(source: string): Promise<string | undefined>;
/**
 * `readText()`, without awaiting.
 *
 * A second function rather than one wrapping the other, because a `catch`
 * cannot be shared between an `await` and a synchronous call.
 *
 * @param source - The file.
 * @returns Its text, or `undefined` where it does not exist.
 * @throws If it exists and cannot be read, or is not UTF-8.
 */
export declare function readTextSync(source: string): string | undefined;
/**
 * What a file should hold: whatever it holds now, with the claimed paths of
 * `value` written over it.
 *
 * A write with no claim is total, which is the only thing `write(value)` can
 * mean on its own and is what a caller reaching a store directly means. A
 * write **with** one is the three-way merge `save()` exists to perform: the
 * read it staged against may be stale by the time this runs, so the paths are
 * applied to what is there now and every other key is left alone. Without it
 * a key another process changed in that window is reverted -- any key, not
 * only one this process touched -- which is the defect `WriteOptions.paths`
 * is written for.
 *
 * A `value` that is not a plain object is refused, with or without a claim: a
 * config file's root is an object, so there is nothing else a store can write,
 * and to `overlay()` a value with no keys is one that lacks every claimed one,
 * which is a delete. A `toJSON` method is refused at the root for the same
 * reason: JSON would write what it answers, which need not be an object and
 * has none of the keys `overlay()` reads.
 *
 * @param theirs - What the file holds, which is modified.
 * @param value - What the caller is writing.
 * @param paths - The caller's own paths, or nothing for all of them.
 * @param source - The file, for a message.
 * @returns The document to write.
 * @throws If `value` is not a plain object.
 */
export declare function claim(theirs: Record<string, unknown>, value: unknown, paths: readonly string[] | undefined, source: string): unknown;
/**
 * The text a file should hold, given what it holds now. A store's own
 * serializer, which is the part of a write that is about the format.
 */
type RenderText = (now: string | undefined, value: unknown, paths: readonly string[] | undefined) => string;
/**
 * Writes a store's file, reading what is there first.
 *
 * The current bytes are read here rather than kept from the last `read()`. A
 * cache would be the faster shape and this is the correct one, and the first
 * reason written down for it was wrong: a stale cache does not splice at the
 * wrong offsets, because the edits are computed against the same text they are
 * applied to and the result is written whole. What it does is overwrite
 * blindly. Reading here is what makes this **the** read the merge is against --
 * `claim()` applies the caller's paths to what is there now, so the read and
 * the merge cannot come apart -- and it is what makes a `write()` reached
 * directly work standalone, which is what public API should do.
 *
 * A write that changes nothing touches no file, which is not tidiness: **no
 * event fires at all**, so a watcher is not woken to read back a document it
 * would have found identical anyway -- and it is what makes `apply()` of a
 * freshly read value a no-op rather than a rewrite of the same bytes. Said as
 * "it keeps the mtime, which is what the watcher reads" for a while, which names
 * a mechanism `fs.watch` does not have: only `watchFile` under `poll` reads one.
 * Found by review.
 *
 * @param source - The file.
 * @param render - The store's serializer.
 * @param value - What the caller is writing.
 * @param opts - The caller's claim, if any.
 */
export declare function rewrite(source: string, render: RenderText, value: unknown, opts?: WriteOptions): Promise<void>;
/**
 * `rewrite()`, without awaiting.
 *
 * @param source - The file.
 * @param render - The store's serializer.
 * @param value - What the caller is writing.
 * @param opts - The caller's claim, if any.
 */
export declare function rewriteSync(source: string, render: RenderText, value: unknown, opts?: WriteOptions): void;
export { type ConfigChange, type ConfigChangeHandler, type ConfigDocument, type ConfigLayer, type ConfigLayerInfo, type ConfigMerge, type ConfigOptions, type ConfigPathHandler, type ConfigSchema, type ConfigSetting, type ConfigStore, type Loss, type RenderText, type ResolveOptions, type Resolved, type WatchOptions, type WatchSource, type WritableConfigStore, type WriteOptions, isPlainObject };