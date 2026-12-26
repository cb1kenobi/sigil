import { __ } from '../i18n/index.js';
import { CLIError } from '../util/cli-error.js';
import { escapeControls } from '../util/escape-controls.js';
import { isPlainObject } from '../util/same-value.js';
import { deletePath, readPath, segments, writePath } from './dotted.js';
import {
  copyDocument,
  copyValue,
  deepFreeze,
  mergeLayers,
  overlay,
  shapesAlong,
  type MergeSource,
} from './merge.js';
import { isStackOverflow, readTooDeeply } from './represent.js';
import { coerceLayer, concatPaths, defaultsOf, envOf, readSchema, type Setting } from './schema.js';
import type {
  ConfigChangeHandler,
  ConfigDocument,
  ConfigLayer,
  ConfigLayerInfo,
  ConfigOptions,
  ConfigPathHandler,
  ConfigStore,
  Loss,
  WatchOptions,
  WatchSource,
  WritableConfigStore,
  WriteOptions,
} from './types.js';
import {
  allWatcher,
  createSource,
  DEFAULT_DEBOUNCE,
  delay,
  diffMerged,
  dispatch,
  pathWatcher,
  reporter,
  sameValue,
  type Watcher,
} from './watch.js';

/**
 * What the schema's defaults and the environment are called in a message.
 *
 * They are merged like a layer and are not one, so they need a name for the
 * one message the merge can produce -- the unsafe-key tripwire. Angle brackets
 * because an app names its own layers and these are not its to name.
 */
const DEFAULTS = '<schema defaults>';
const ENVIRONMENT = '<environment>';

/**
 * A store source the watcher cannot read as a file path.
 *
 * A **scheme of two or more** and a colon, which is RFC 3986's own production
 * minus the one-character case -- because that is exactly a Windows drive
 * letter. `C:\\x`, `c:/x` and `C:foo` are one character before the colon and
 * every scheme worth reporting is longer, so one rule separates them with
 * nothing about slashes in it.
 *
 * The slashes are what the first version matched on, and they cannot be: a
 * source reaches here through `expand()`, which ends in `normalize()`, so
 * `json('https://host/cfg.json')` reports `https:/host/cfg.json` -- **one
 * slash** -- and the guard never fired for any source this repository's own
 * store factories produce. Measured, the watcher was then handed that path,
 * climbed to the working directory and watched it, with nothing reported: the
 * precise failure the guard exists to prevent, for every real store. A scheme
 * with no slashes at all -- `s3:bucket/key`, which the interface's doc invites
 * as readily -- was the same hole by the other road. Found by review, and the
 * test that pinned the guard used a stub store whose `source` bypassed
 * `expand()`, which is why it passed throughout.
 *
 * And the **leading `.\\`** is the other half of that same `normalize()`, which
 * only Windows produces and which an anchored test misses entirely: there
 * `normalize('https://host/cfg.json')` is `.\\https:\\host\\cfg.json`, because
 * win32 reads the `//` as a separator and makes the result explicitly relative.
 * So the scheme is no longer at the start of the string and the guard was dead
 * for the two-slash form -- which is the common one -- on Windows alone, while
 * `s3:bucket/key` kept firing because it has no slash to trigger the prefix.
 * The dead watcher the guard exists to prevent, live on the one platform the
 * suite could not see. Caught by CI on all three Windows jobs and nowhere else,
 * which is the sixth instance of that class this repository records.
 *
 * Optional rather than a second pattern, because it is the same rule: a source
 * is a URL when a scheme opens it, and `.\\` is `normalize()`'s own noise in
 * front of one. POSIX is byte for byte unaffected -- measured over thirteen
 * shapes on both platforms, the two answers differ for exactly the two URL
 * forms Windows prefixes, and all four drive spellings, an absolute path, a
 * relative one, a UNC path and a bare filename stay watched on both.
 *
 * What it costs is a **relative** path whose first segment is two or more
 * characters and a colon -- a directory literally named `data:` -- which is
 * refused and reported rather than watched. An absolute path can never match,
 * since `/` and `\\` are not `[a-z]`. Loud and rare beats silent and common,
 * which is this repository's own standing preference.
 */
const URL_SOURCE = /^(?:\.[\\/])?[a-z][a-z\d+.-]+:/i;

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
export function isWritableStore(store: ConfigStore): store is WritableConfigStore {
  const it = store as Partial<WritableConfigStore>;
  return typeof it.write === 'function' && typeof it.writeSync === 'function';
}

/** One layer, as this module holds it. */
interface Layer {
  readonly declared: ConfigLayer;
  readonly name: string;
  readonly readOnly: boolean;
  /**
   * The dotted paths this process has changed, which is what `save()` writes.
   *
   * Paths rather than a before-and-after copy of the value, which is the
   * cheaper shape *and* the more honest one: what a three-way merge needs is
   * "what did **this** process change", and a path is that said directly where
   * a deep diff is it inferred. The empty string is the whole layer, which is
   * what `apply()` records -- consistent with the rest of the module, where an
   * absent path is already the whole merged view.
   */
  readonly touched: Set<string>;
  /** The layer's own value, which `set()` mutates and the merge reads. */
  value: Record<string, unknown>;
  /**
   * What the store said a write of this document would lose.
   *
   * Not `readonly`, because a reload re-reads the file and the answer is a fact
   * about what the file now holds. Left at its construction value it is a
   * **lying diagnostic**: watch a layer whose file had no trivia, let an editor
   * add a comment the store cannot carry, and an app consulting the field
   * before saving is told the write is lossless when it is not -- which is the
   * one thing the field is documented for. Found by review.
   */
  wouldLose?: readonly Loss[];
}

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
export class Config {
  /** The layers, bottom first, including nothing synthetic. */
  readonly #layers: Layer[];
  /**
   * The merged view, rebuilt when it is next read after a layer changes.
   *
   * Lazily, which is the whole of SIG-377: a mutator marks it stale and the
   * readers -- `get()`, `has()`, and the watch diff -- rebuild it through
   * `#view()`. Nothing a mutator refuses is decided by the merge, so deferring
   * it moves no throw; `#settle()` has the argument.
   */
  #merged: unknown;
  /** Whether a layer has changed since `#merged` was built. */
  #stale = false;
  /** The schema's defaults, which sit under every layer. */
  readonly #defaults: Record<string, unknown>;
  /** The environment's values, which sit over every layer. */
  readonly #env: Record<string, unknown>;
  /** Whether a path's arrays concatenate. */
  readonly #concat: (path: string) => boolean;
  /** The settings, in declaration order. */
  readonly #settings: readonly Setting[];
  /** How long a reload waits for a write to settle. */
  readonly #debounce: number;
  /** Where a handler's throw and a read that kept failing go. */
  readonly #onError: (error: unknown) => void;
  /** How to watch, read when the first handler registers. */
  readonly #watchOpts: WatchOptions;
  /**
   * Whoever is watching, in registration order.
   *
   * One set for both forms of `watch()`, because each becomes one closure at
   * registration: the dispatch then has no branches and the two forms cannot
   * come to disagree about order.
   */
  readonly #watchers = new Set<Watcher>();
  /** The pending debounce, per layer. */
  readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The layers a reload is running for, which is the re-entrancy latch. */
  readonly #reloading = new Set<string>();
  /**
   * The layers an `await save()` is in flight for.
   *
   * A second latch rather than a wider `#reloading`, because the two refusals
   * mean opposite things about the file. A reload refused by `#reloading` is
   * one whose bytes are already being read, so a second read would read the
   * same ones and dropping it is right. A reload refused by *this* is one whose
   * file is about to be **written by us**, so the only way to be right about
   * what the file says is to read it again afterwards -- which is why that
   * refusal re-schedules and the other does not.
   *
   * A **depth** rather than a flag, because `save()` is public and `async`, so
   * two of them for one layer overlap on an app that does not await the first
   * -- and a `Set` records that a save is running rather than how many, so the
   * first one's `finally` released the latch while the second was still
   * awaiting its own read. Measured: the reload then got through mid-save,
   * cleared `touched` and reassigned `value`, and a `set()` made in that window
   * was discarded from the file **and** from memory with `save()` reporting
   * success -- which is the round-2 failure this latch exists for, reached
   * through two saves rather than one. Found by review.
   *
   * And `save()` takes it for **every** layer it is going to write before its
   * first `await`, rather than as the loop reaches each one: `#targets()`
   * decides the whole list up front, so a later target was unprotected for as
   * long as the earlier ones took and lost its changes to a reload of its own.
   * The same silent loss again, reached through a second layer. Also found by
   * review, which is the third round in a row to find a defect in this latch:
   * once that it was needed at all, once about when to let go, and once about
   * how many to hold.
   *
   * `#reloading` needs no depth: a reload is synchronous from end to end, so it
   * cannot overlap itself, and what it guards is re-entrancy from inside its
   * own dispatch rather than a second caller.
   */
  readonly #saving = new Map<string, number>();
  /** What to call to stop watching, one per watched layer. */
  #stops: (() => void)[] = [];
  /** The source the watch is running on, which `recheck()` asks. */
  #source: WatchSource | undefined;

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
  constructor(opts: ConfigOptions, docs: readonly (ConfigDocument | undefined)[]) {
    const declared = opts.layers ?? [];
    const settings = readSchema(opts.schema);
    assertLayers(declared);
    assertEnv(opts.env);
    assertWatch(opts.watch);

    this.#layers = declared.map((layer, i) => layerOf(layer, docs[i], settings));
    this.#settings = settings;
    this.#concat = concatPaths(settings);
    this.#defaults = defaultsOf(settings);
    this.#env = envOf(settings, opts.env ?? process.env);
    this.#watchOpts = opts.watch ?? {};
    this.#debounce = delay(this.#watchOpts.debounce, DEFAULT_DEBOUNCE);
    this.#onError = reporter(this.#watchOpts);
    this.#merged = undefined;
    this.#recompute();
  }

  /** What each layer is, for diagnostics. */
  get layers(): readonly ConfigLayerInfo[] {
    return this.#layers.map((layer) => ({
      dirty: layer.touched.size > 0,
      format: layer.declared.store.format,
      name: layer.name,
      readOnly: layer.readOnly,
      source: layer.declared.store.source,
      wouldLose: layer.wouldLose,
    }));
  }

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
  apply(name: string, value: unknown): void {
    const layer = this.#layer(name);

    if (!isPlainObject(value)) {
      // not translated: `apply()` is handed a value by the app
      throw new Error(
        `Cannot apply a value that is not an object to layer "${escapeControls(name)}"`
      );
    }

    // copied and validated **before** anything is assigned, which is the order
    // `Show` keeps: build first and touch nothing until there is something to
    // put there. Which is also why there is no rollback after the assignment
    // below -- every refusal is one of these two, and the merge that a later
    // read runs over a `copyValue()` output has nothing left to refuse (see
    // `#settle()`), and a guard that cannot fire is one this repository deletes
    const next = copyValue(value, name) as Record<string, unknown>;
    coerceLayer(next, this.#settings, name);
    const before = this.#before();
    layer.value = next;
    // the whole layer, which is what `save()` writes wholesale -- `apply()`'s own
    // replace-not-merge rule read from the write side. A reload is the same
    // statement and costs nothing: re-applying what was just read diffs to no
    // bytes at all, so the write is skipped.
    //
    // The paths touched before are left in rather than cleared, because
    // clearing them changed no answer -- said by a sabotage and true by
    // construction: with `''` in the set the value written *is* this layer's,
    // so applying any path of it over itself is a copy of an equal subtree
    layer.touched.add('');
    this.#stale = true;
    // **`apply()` publishes and `set()` does not**, which is the one asymmetry
    // in this class worth stating rather than smoothing over. `apply()` is a
    // *reload*: it replaces a layer with what some source now says, which is
    // what `watch()` is about -- and for a layer with no watchable source, an
    // object layer built from the app's own `import()`, it is the **only** way
    // into the diff at all. `set()` is the app composing a value it will later
    // save, so publishing it would be telling the app what it just said; it
    // would also make a handler that sets loop, with nothing but the value
    // compare to stop it
    this.#publish(before);
  }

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
  delete(path: string, name?: string): boolean {
    const parts = this.#mutablePath(path, 'delete');
    const layer = this.#writable(name, path);

    if (readPath(layer.value, parts) === undefined) {
      // nothing here to remove, and the value is somewhere a delete cannot
      // reach -- which is worth saying rather than answering `false` and
      // leaving `get()` to contradict it
      const owner = this.#readOnlyOwner(parts);
      if (owner) {
        throw new Error(this.#cannotDelete(path, owner, layer));
      }
      return false;
    }

    // unconditionally, because `readPath()` said something is there and the two
    // agree by construction: both walk with `isPlainObject()` and `Object.hasOwn`
    // at every level, so a path one finds is one the other removes. An `if`
    // here was a guard that cannot be false
    deletePath(layer.value, parts);
    this.#touch(layer, parts);
    return true;
  }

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
  get(path?: string): unknown {
    return readPath(this.#view(), segments(path));
  }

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
  has(path: string): boolean {
    return this.get(path) !== undefined;
  }

  /**
   * Removes the last value of an array in one layer.
   *
   * @param path - The dotted path.
   * @param name - The layer, or the topmost writable one.
   * @returns The value removed, or `undefined`.
   */
  pop(path: string, name?: string): unknown {
    return this.#spliceEnd(path, name, 'pop');
  }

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
  push(path: string, value: unknown, name?: string): number {
    return this.#spliceAdd(path, value, name, 'push');
  }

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
  async save(opts?: WriteOptions): Promise<readonly string[]>;
  async save(name: string, opts?: WriteOptions): Promise<readonly string[]>;
  async save(name?: string | WriteOptions, opts?: WriteOptions): Promise<readonly string[]> {
    const [which, how] = saveArgs(name, opts);
    const written: string[] = [];

    const targets = this.#targets(which);

    // the save latch, taken for **every** target before the first `await` and
    // released in one `finally` after the last. Without it a debounce that
    // fires between a layer's read and its write reloads that layer, clears
    // `touched`, and reassigns `value` -- so `#staged()` below claims no paths,
    // writes the document it read, and this returns the layer as written having
    // silently discarded the `set()` it was called to persist. Measured on a
    // store whose `read()` yields across a macrotask, which is what
    // `fs.promises.readFile` is.
    //
    // Up front rather than as the loop reaches each layer, because `#targets()`
    // decides the whole list before anything is written: a later target was
    // unprotected for as long as the earlier ones took, so one `save()` over
    // two dirty layers lost the second one's changes to a reload of its own.
    // Measured -- `save()` answered `['user', 'local']` with `local`'s `set()`
    // gone from the file *and* from memory. The same silent loss two overlapping
    // saves of one layer had, reached through a second layer instead. Found by
    // review
    for (const layer of targets) {
      this.#saving.set(layer.name, (this.#saving.get(layer.name) ?? 0) + 1);
    }

    try {
      for (const layer of targets) {
        let doc: ConfigDocument;
        try {
          doc = await layer.declared.store.read();
        } catch (e: unknown) {
          throw tooDeep(e, layer.declared);
        }
        const next = this.#staged(layer, doc, how);
        await (layer.declared.store as WritableConfigStore).write(next.write, {
          ...how,
          paths: next.paths,
        });
        this.#saved(layer, next.hold);
        written.push(layer.name);
      }
    } finally {
      // the entry goes only at the last one out, or an overlapping save of
      // this layer releases a latch it is still inside
      for (const layer of targets) {
        const depth = (this.#saving.get(layer.name) ?? 1) - 1;
        if (depth > 0) {
          this.#saving.set(layer.name, depth);
        } else {
          this.#saving.delete(layer.name);
        }
      }
    }

    return written;
  }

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
  saveSync(name?: string | WriteOptions, opts?: WriteOptions): readonly string[] {
    const [which, how] = saveArgs(name, opts);
    const written: string[] = [];

    for (const layer of this.#targets(which)) {
      const doc = readLayer(layer.declared);
      const next = this.#staged(layer, doc, how);
      (layer.declared.store as WritableConfigStore).writeSync(next.write, {
        ...how,
        paths: next.paths,
      });
      this.#saved(layer, next.hold);
      written.push(layer.name);
    }

    return written;
  }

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
  set(path: string, value: unknown, name?: string): void {
    const parts = this.#mutablePath(path, 'set');
    const layer = this.#writable(name, path);

    this.#assertRepresentable(layer, path, value);

    // `null` and `undefined` are both "not configured", which is the rule
    // `copyValue()` keeps for a key inside a document -- so writing one is
    // `delete()` said another way rather than a value, and the alternative is a
    // `set()` whose result a re-read of the same file would not reproduce.
    // `undefined` is the one an app reaches by accident:
    // `config.set('x', argv.x)` with no `--x` is the ordinary spelling.
    //
    // Only where this layer holds something, though, and otherwise nothing at
    // all. `delete()` throws where the layer has nothing and a read-only one
    // does, which is right for a caller who **asked** to remove a value -- and
    // was a throw from the ordinary spelling above over the ordinary stack,
    // system defaults under a user file. "This layer does not configure it" is
    // already true there, so the set has nothing to do (SIG-250)
    if (value === null || value === undefined) {
      if (readPath(layer.value, parts) !== undefined) {
        this.delete(path, name);
      }
      return;
    }

    const before = readPath(layer.value, parts);
    this.#assertWritable(layer, parts);
    const next = copyValue(value, layer.name);
    writePath(layer.value, parts, next);

    this.#settle(layer, parts, before);
  }

  /**
   * Removes the first value of an array in one layer.
   *
   * @param path - The dotted path.
   * @param name - The layer, or the topmost writable one.
   * @returns The value removed, or `undefined`.
   */
  shift(path: string, name?: string): unknown {
    return this.#spliceEnd(path, name, 'shift');
  }

  /**
   * Prepends to an array in one layer.
   *
   * @param path - The dotted path.
   * @param value - The value to prepend.
   * @param name - The layer, or the topmost writable one.
   * @returns The new length of that layer's array.
   */
  unshift(path: string, value: unknown, name?: string): number {
    return this.#spliceAdd(path, value, name, 'unshift');
  }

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
  watch(a: string | ConfigChangeHandler, b?: ConfigPathHandler): () => void {
    let entry: Watcher;

    if (typeof a === 'string') {
      // `segments()` rather than a split, for the one reason it exists: it
      // carries the prototype-pollution guard, and a watch is the third door a
      // caller-supplied path arrives through
      const parts = segments(a);
      if (parts.length === 0) {
        // not translated: calling this with no path is the app's mistake. The
        // whole-view form exists and is spelled differently, so answering with
        // the whole view here would be two spellings of one thing
        throw new Error('Cannot watch without a path; use watch(handler) for the whole view.');
      }
      if (typeof b !== 'function') {
        throw new TypeError('A config watch needs a handler');
      }
      entry = pathWatcher(a, parts, b);
    } else {
      if (typeof a !== 'function') {
        throw new TypeError('A config watch needs a handler');
      }
      entry = allWatcher(a);
    }

    this.#watchers.add(entry);
    if (this.#watchers.size === 1) {
      this.#start();
    }

    return () => {
      // `delete` answers whether it was there, which is what makes this
      // idempotent without a flag beside it
      if (this.#watchers.delete(entry) && this.#watchers.size === 0) {
        this.#stop();
      }
    };
  }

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
  recheck(): void {
    try {
      this.#source?.recheck?.();
    } catch (e: unknown) {
      this.#onError(e);
    }
  }

  /**
   * Starts watching every layer that has a path to watch.
   *
   * @throws Nothing: a source that refuses to watch one layer is reported and
   * the others still start, which is the dispatch's own rule about an observer.
   */
  #start(): void {
    const source = createSource(this.#watchOpts);
    this.#source = source;

    for (const layer of this.#layers) {
      const at = layer.declared.store.source;
      // a store with no source is an object layer, which `apply()` is the way
      // into the diff for
      if (typeof at !== 'string' || !at) {
        continue;
      }

      // and a source that is **not a file path** is skipped and said out loud.
      // `ConfigStore.source` is documented as "a path, a URL, or nothing", so
      // the interface invites one -- and read as a path a URL climbs from
      // `<cwd>/https:/host` to the working directory and watches that, which is
      // a watcher that is dead and says nothing. Reported rather than silently
      // skipped, because a layer with a source looks watchable where one with
      // none does not. Found by review.
      //
      // Matched on a **scheme of two or more** and a colon, with nothing about
      // slashes in it: a source reaches here through `expand()`, which
      // normalizes, so `https://host/x` arrives as `https:/host/x` and a `://`
      // test never fired for any real store. `URL_SOURCE` has the measurement
      if (URL_SOURCE.test(at)) {
        // not translated: a store's own source is the app's
        this.#onError(
          new Error(
            `Config layer "${escapeControls(layer.name)}" has a source that is not a file path: ${escapeControls(at)}`
          )
        );
        continue;
      }

      try {
        this.#stops.push(
          source(at, (recheck) => {
            // a re-read nothing prompted yields to one already waiting, which
            // is a real event's and must not be downgraded to this kind
            if (recheck === true && this.#timers.has(layer.name)) {
              return;
            }
            this.#schedule(layer, false, recheck === true);
          })
        );
      } catch (e: unknown) {
        this.#onError(e);
      }
    }
  }

  /** Stops watching, and forgets anything still waiting to be read. */
  #stop(): void {
    for (const stop of this.#stops) {
      try {
        stop();
      } catch (e: unknown) {
        // put back what was attached, and keep going: a source whose disposer
        // throws must not strand the others
        this.#onError(e);
      }
    }
    this.#stops = [];
    this.#source = undefined;

    for (const timer of this.#timers.values()) {
      clearTimeout(timer);
    }
    this.#timers.clear();
  }

  /**
   * Waits for the write to settle, then reloads once.
   *
   * One logical save is two to five events -- vim writes a backup, truncates
   * and renames; our own `save()` writes a temp file and renames it; a shell
   * redirect truncates and then writes -- so a reload per event means at least
   * one reload reads a **truncated or absent file**, which parses as `{}` and
   * clobbers a good config with nothing. The debounce coalesces them, and the
   * content compare is what makes its exact value not matter much.
   *
   * `unref()`'d, which is the rule the spinner's timer, the frame timer and the
   * update check already follow: an app that watches config is long-running for
   * its own reasons, and the watcher must not be what holds the loop open or a
   * CLI that reads config and exits does not exit.
   *
   * A new event **resets the retry**, because it reschedules from scratch --
   * which is the behaviour the retry wants and costs nothing to get.
   *
   * @param layer - The layer to reload.
   * @param retried - Whether this is the one retry a failed read gets.
   */
  #schedule(layer: Layer, retried: boolean, recheck = false): void {
    const pending = this.#timers.get(layer.name);
    if (pending) {
      clearTimeout(pending);
    }

    const timer = setTimeout(() => {
      this.#timers.delete(layer.name);
      this.#reload(layer, retried, recheck);
    }, this.#debounce);
    timer.unref?.();
    this.#timers.set(layer.name, timer);
  }

  /**
   * Re-reads one layer and publishes what moved.
   *
   * ## A read that fails is retried rather than reported
   *
   * A read that lands mid-write is **expected**, so a failure retries once and
   * only a failure that persists past another window is reported -- with the
   * last good value kept. Replacing a working config with a parse error because
   * the editor had not finished writing is the worst available outcome, and it
   * is what a naive watcher does on every save under vim.
   *
   * One retry rather than a count, because the number that matters is the
   * debounce and not this: the window has already waited for the write to
   * settle, so a read that fails twice with no event in between is a file that
   * is actually broken. A third attempt would be a second number to justify.
   *
   * ## Synchronously, which is what makes it atomic
   *
   * `readSync()` rather than `await read()`: the whole reload then happens in
   * one timer callback, so a second event's reload cannot start inside it and
   * there is no race for a latch to fix and no older read that can win. Every
   * store in this repository and both siblings implement both halves. A store
   * that genuinely cannot read synchronously -- a remote one -- throws from
   * `readSync()`, which arrives here as the retry path above and is reported:
   * such a store has no file path to watch either, and `apply()` from the app's
   * own `await read()` is its way into the diff.
   *
   * @param layer - The layer.
   * @param retried - Whether a failed read has already had its one retry.
   * @param recheck - Whether the source asked for this read with nothing seen
   * to have changed. That kind of read leaves a layer with unsaved changes alone
   * and says nothing of a read that fails -- both for the reason the source's
   * own doc gives, that nothing is known to have moved.
   */
  #reload(layer: Layer, retried: boolean, recheck = false): void {
    // the re-entrancy latch, per layer, released in a `finally` -- which is
    // `scrollTo()`'s own rule: a reload reached from inside this layer's own
    // reload marks without dispatching again, because a layer left deaf for the
    // life of the process is worse than the throw. What can reach it is the
    // caller's own code running inside the reload: a store's `readSync()`, or a
    // handler under a source that fires synchronously
    if (this.#reloading.has(layer.name)) {
      return;
    }
    // and the save latch, which re-schedules rather than dropping: the file is
    // about to hold what we are writing, so a read taken now would be read
    // against a document that is already stale. Re-scheduling terminates by
    // construction -- the reload that follows reads back what the save wrote,
    // compares equal to what `#saved()` held, and publishes nothing -- and it is
    // what keeps somebody *else's* write that landed in the same window from
    // being the one event this drops
    if (this.#saving.has(layer.name)) {
      this.#schedule(layer, retried, recheck);
      return;
    }
    // `touched` is read **now**, at the moment of the read, rather than when the
    // source asked: an edit made while the debounce waited is just as unsaved
    if (recheck && layer.touched.size > 0) {
      return;
    }
    this.#reloading.add(layer.name);

    try {
      let changed: boolean;
      let doc: ConfigDocument;
      let before: unknown;
      const held = layer.value;
      try {
        doc = layer.declared.store.readSync();
        const next = valueOf(layer.declared, doc, this.#settings);
        changed = !sameValue(next, held);
        if (changed) {
          before = this.#before();
          layer.value = next;
          this.#stale = true;
          // merged here, so that a value the merge cannot walk is a failed
          // reload rather than a throw out of every later read
          this.#view();
        }
      } catch (e: unknown) {
        layer.value = held;
        if (recheck) {
          return;
        }
        if (!retried) {
          this.#schedule(layer, true);
          return;
        }
        // the store's own error, passed through rather than wrapped: it is
        // already translated and already names the file, where a sentence of
        // ours would be a second one about one failure and would name the layer
        // instead, which is what the app called it rather than what the user
        // can open. A stack overflow names nothing, so that one is renamed
        this.#onError(tooDeep(e, layer.declared));
        return;
      }

      // cleared whether or not anything is published, because a successful read
      // means this layer **is** what the file says -- which is exactly what
      // `dirty` reports, and is the reload-overwrites-an-unsaved-set rule said
      // where it takes effect. The compare below decides whether to *publish*,
      // which is a different question
      layer.touched.clear();

      // and so is what a write of this document would lose, for the same
      // reason: it is a fact about the file as last read rather than about
      // whether the value moved. A file whose value is unchanged and whose
      // comments are not has a different answer
      layer.wouldLose = doc.wouldLose;

      if (!changed) {
        return;
      }

      try {
        this.#publish(before);
      } catch (e: unknown) {
        // the diff recurses too, and this is a timer's callback
        if (!isStackOverflow(e)) {
          throw e;
        }
        this.#onError(tooDeep(e, layer.declared));
      }
    } finally {
      this.#reloading.delete(layer.name);
    }
  }

  /**
   * Tells everyone watching what moved, or nobody where nothing did.
   *
   * The compare is the whole of point 6 -- **our own write fires the watcher**
   * -- handled structurally rather than by suppressing events for a window
   * after a `save()`: the value a reload reads back is the one we just wrote, so
   * the diff is empty and nothing is published. Which is better than a
   * timer-based suppression, because that also swallows somebody *else's* write
   * that landed in the same window.
   *
   * @param before - The merged view as it was, or `undefined` where nobody was
   * watching when it would have been built -- see `#before()`.
   */
  #publish(before: unknown): void {
    // `before` is never `undefined` for a built view, which is always an
    // object, so this is the "nobody was watching" answer as well as the count
    if (this.#watchers.size === 0 || before === undefined) {
      return;
    }

    // built here, synchronously and before any handler runs, so a handler is
    // handed the same `after` it would have been when the merge was eager --
    // and a handler that `set()`s marks a view it has already been given stale
    // rather than changing it under the others
    const after = this.#view();
    const changes = diffMerged(before, after);
    if (changes.length > 0) {
      dispatch(this.#watchers, changes, before, after, this.#onError);
    }
  }

  #assertRepresentable(layer: Layer, path: string, value: unknown): void {
    const { store } = layer.declared;
    const answer = store.canRepresent?.(value, path);

    if (answer !== undefined && answer !== true) {
      throw new Error(
        __`${escapeControls(layer.name)} cannot hold the value at "${escapeControls(path)}": ${escapeControls(answer)}`
      );
    }
  }

  /** The message a read-only `delete()` prints, which names both ways out. */
  #cannotDelete(path: string, owner: Layer, target: Layer): string {
    const where = escapeControls(owner.declared.store.source ?? owner.name);
    const here = escapeControls(target.declared.store.source ?? target.name);

    // one key rather than three, because the shape is the translator's: a
    // sentence per line would hand them three fragments and no way to reorder
    // them, which is what the i18n work already refuses for a suggestion
    return __`Cannot delete "${escapeControls(path)}": it is set in ${escapeControls(owner.name)}, which is read-only.
  Set it in ${here} to override the value, or
  remove it from ${where}.`;
  }

  /** The layer of a name, or a throw naming what there is. */
  #layer(name: string): Layer {
    const layer = this.#layers.find((it) => it.name === name);

    if (!layer) {
      // not translated: a layer name is the app's own, so naming one that is
      // not there is a bug in the app rather than anything a user did
      throw new Error(
        `Unknown config layer "${escapeControls(name)}". There is ${
          this.#layers.length === 0
            ? 'no layer at all'
            : `${this.#layers.map((it) => `"${escapeControls(it.name)}"`).join(', ')}`
        }.`
      );
    }

    return layer;
  }

  /** A path a mutator may use, refusing the one `apply()` is for. */
  #mutablePath(path: string, what: string): string[] {
    const parts = segments(path);

    if (parts.length === 0) {
      // not translated: calling a mutator with no path is the app's mistake
      throw new Error(`Cannot ${what} without a path; use apply() to replace a layer.`);
    }

    return parts;
  }

  /**
   * Refuses a write whose way down runs through something that is not an
   * object.
   *
   * `writePath()` **replaces** such a thing, which for a scalar is defensible
   * -- a layer whose `server` is `"off"` has no `server.port` to set -- and for
   * an array is silent data loss: `set('items.0', 9)` over `[1, 2, 3]` left
   * `{ "0": 9 }` and the list was gone. Measured, and found by review.
   *
   * Refused rather than special-cased for arrays, because one rule is easier to
   * be sure of than two and because the two halves disagree either way:
   * `readPath()` does not walk an array, so `get('items.0')` is `undefined`
   * until a `set()` has already destroyed the list, and `push`/`pop` treat the
   * same path as a list. A dotted path addresses object keys, and the array
   * methods are how a list is changed.
   *
   * ## And a list the merged view holds, which this layer does not
   *
   * Asking only the layer missed the ordinary arrangement: the list in a lower
   * layer and the write going to the user's, which holds nothing there. So
   * `set('items.0', 9)` wrote `{ items: { "0": 9 } }` into the user layer, an
   * object replaced the list in the merge, and `get('items')` was `{ "0": 9 }`
   * (SIG-250). Writing the element instead would mean seeding this layer with a
   * copy of the merged list, which is what `push` refuses to do for the reason
   * its entry gives -- after which a change to the defaults never reaches the
   * user again. So it is refused, naming the whole-list ways to say it.
   *
   * Only a **list**, and only where this layer has nothing of its own there. A
   * lower layer's scalar is still shadowed by the object the write makes,
   * because a scalar has nothing inside it a path could have meant; and a layer
   * holding its own object under a list somebody else wins with is writing to
   * its own structure.
   *
   * @param layer - The layer being written.
   * @param parts - The path.
   * @throws If an ancestor of the path is not an object, or is a list in the
   * merged view where this layer has nothing.
   */
  #assertWritable(layer: Layer, parts: readonly string[]): void {
    let at: unknown = layer.value;
    // the merged view's kind at each ancestor, read from the sources rather
    // than from the built view: asking the view meant a full merge before every
    // dotted `set()`, which is the cost SIG-377 took away
    const shapes = shapesAlong(
      this.#sources().map((it) => it.value),
      parts.slice(0, -1)
    );

    for (const [i, part] of parts.slice(0, -1).entries()) {
      at = isPlainObject(at) && Object.hasOwn(at, part) ? at[part] : undefined;
      const seen = shapes[i];
      const prefix = parts.slice(0, i + 1).join('.');
      if (at !== undefined && !isPlainObject(at)) {
        throw new Error(
          __`"${escapeControls(prefix)}" in ${escapeControls(layer.name)} is not an object`
        );
      }
      if (at === undefined && Array.isArray(seen)) {
        throw new Error(
          __`"${escapeControls(prefix)}" is a list, and a dotted path does not reach into one; set the whole list, or use push, pop, shift or unshift`
        );
      }
    }
  }

  /**
   * Refuses a write that would lose what a store cannot carry.
   *
   * Asked of the **document** rather than of the store, which is the whole
   * shape of the lossless rule: a reprinting store writing a file that has no
   * comments in it loses nothing, and refusing that write would be a guard
   * firing on correct code. A span store answers for free because it already
   * parsed the file, and a reprinting one can answer cheaply even though it
   * cannot preserve.
   *
   * Which also means the guard is mostly **for the sibling packages**: the
   * stores in here never report a loss, so nothing in core ever trips it.
   *
   * @param layer - The layer being written.
   * @param doc - What its store read just now.
   * @param opts - Whether this call said `lossy`.
   * @throws If something would be lost and nothing said `lossy`.
   */
  #assertLossless(layer: Layer, doc: ConfigDocument, opts: WriteOptions): void {
    const losses = doc.wouldLose ?? [];

    if (losses.length === 0 || (opts.lossy ?? layer.declared.lossy) === true) {
      return;
    }

    // a refusal that states the problem and not the remedy is the thing this
    // repository complains about repeatedly, so both ways out are in the
    // message. One key rather than a count and a plural, because the kinds are
    // the **store's** own open vocabulary -- an XML processing instruction, a
    // YAML anchor, a TOML table header -- so the detail is words this package
    // did not choose and cannot translate, which is the split
    // `Invalid JSON: {0}` already takes with V8's English
    // `lossy: true` rather than `{ lossy: true }`, because a `{...}` in a key is
    // what `should number a slot per interpolation, never name one` refuses --
    // and it is right to: a translator meeting one has no way to tell a literal
    // brace from a slot somebody spelled with a name
    throw new Error(
      __`Refusing to write ${escapeControls(layer.name)}: ${describeLosses(losses)} would be lost.
  Pass lossy: true to write anyway, or use a store that can keep what is there.`
    );
  }

  /**
   * Records that a layer was written, and holds what was staged.
   *
   * The layer takes the staged value rather than keeping what it had, so that
   * `get()` answers with this process's own changes over the document it read
   * rather than with what it held before the save.
   *
   * That is **not** the same as what the file holds, and this said it was for a
   * commit: the file is what the *store* read plus the same changes, so the two
   * differ for exactly the keys another process wrote in the window. `save()`
   * has the whole of it, including why closing that needs a third read and why a
   * third read only moves the window -- and aligning this sentence with itself
   * would be re-reading after the write, which is that. Found by review, in the
   * commit that corrected the same claim in `save()` and left this one.
   */
  #saved(layer: Layer, hold: Record<string, unknown>): void {
    layer.value = hold;
    layer.touched.clear();
    this.#stale = true;
  }

  /**
   * What to write and what to hold afterwards, built before anything is
   * written.
   *
   * Two values, because they are two different readings of one result. What is
   * **written** is the freshly read document with this process's own paths
   * applied over it, *uncoerced*: a layer holds `false` where the file says
   * `"off"`, so coercing what goes back would rewrite a spelling nobody asked
   * to change. What is **held** is the coerced copy of it, because a layer's
   * value is always one the schema has validated -- and it is built here,
   * before the write, so that a document the schema cannot hold is a refusal
   * rather than a file already on disk.
   *
   * @param layer - The layer being written.
   * @param doc - What its store read just now.
   * @param opts - Whether this call said `lossy`.
   * @returns The value to write and the value to hold.
   * @throws If the store would lose something, or the merged document is not
   * one this schema can hold.
   */
  #staged(
    layer: Layer,
    doc: ConfigDocument,
    opts: WriteOptions
  ): {
    hold: Record<string, unknown>;
    paths: readonly string[] | undefined;
    write: Record<string, unknown>;
  } {
    try {
      return this.#stage(layer, doc, opts);
    } catch (e: unknown) {
      // the copies and the overlay recurse
      throw tooDeep(e, layer.declared);
    }
  }

  #stage(
    layer: Layer,
    doc: ConfigDocument,
    opts: WriteOptions
  ): {
    hold: Record<string, unknown>;
    paths: readonly string[] | undefined;
    write: Record<string, unknown>;
  } {
    this.#assertLossless(layer, doc, opts);

    const read = doc.value ?? {};

    if (!isPlainObject(read)) {
      // not translated, for `layerOf()`'s reason: a store that answers with
      // something a layer cannot hold is a bug in that store's own source
      throw new Error(`Layer "${escapeControls(layer.name)}" read a value that is not an object`);
    }

    // `apply()` is replace rather than merge, so a layer it replaced is written
    // wholesale and the other process's keys are not honoured -- which is that
    // method's own rule read from the write side
    const write = (
      layer.touched.has('') ? copyDocument(layer.value, layer.name) : copyDocument(read, layer.name)
    ) as Record<string, unknown>;

    overlay(write, layer.value, layer.touched, layer.name);

    const hold = copyValue(write, layer.name) as Record<string, unknown>;
    coerceLayer(hold, this.#settings, layer.name);

    // what the store is told is its own, and `undefined` where the layer was
    // replaced: `apply()` is wholesale, so the other process's keys are not
    // honoured and the store diffs the whole document. Which is that method's
    // own rule reaching the one place that can honour it
    const paths = layer.touched.has('') ? undefined : [...layer.touched];

    return { hold, paths, write };
  }

  /**
   * The layers a save writes, which is every dirty writable one or the one
   * named.
   *
   * A named layer that is clean is skipped rather than rewritten, so
   * `save('user')` over nothing changed touches no file. A named one that
   * cannot be written is refused, and the message distinguishes the two
   * refusals the types already distinguish: a store that has no writer at all
   * and a layer that is not this app's to write.
   *
   * @param name - The layer, or nothing for every dirty one.
   * @returns The layers, in stack order.
   * @throws If a named layer cannot be written.
   */
  #targets(name: string | undefined): Layer[] {
    if (name === undefined) {
      return this.#layers.filter((it) => !it.readOnly && it.touched.size > 0);
    }

    const layer = this.#layer(name);

    // not translated: naming a layer is the app's own call, so naming one that
    // cannot be written is a bug in its source rather than anything a user did
    if (!isWritableStore(layer.declared.store)) {
      throw new Error(
        `Cannot save layer "${escapeControls(layer.name)}": its ${escapeControls(layer.declared.store.format)} store cannot write.`
      );
    }
    if (layer.readOnly) {
      throw new Error(`Cannot save layer "${escapeControls(layer.name)}": it is read-only.`);
    }

    return layer.touched.size > 0 ? [layer] : [];
  }

  /**
   * Validates the **whole** layer after a mutation and marks the merged view
   * stale, putting the one path back if the validation is refused.
   *
   * The whole layer rather than the setting at the written path, and that is a
   * hole rather than a cost: a path can be *inside* a declared setting or
   * *outside* one that is declared under it, and a mutation that looked at its
   * own path alone missed both. Measured, with a schema of
   * `{ server: { type: 'string' } }`, `set('server.port', 1)` left
   * `{ server: { port: 1 } }` on the layer -- which `createConfig()` would have
   * refused outright -- and with `{ 'a.b': { type: 'int' } }`,
   * `set('a', { b: 'nope' })` put the string on an `int` setting. Either way a
   * `set()` could leave a layer in a state the load path says is impossible,
   * which is the worst shape a validation hole has: the next run of the same app
   * over the same file refuses to start.
   *
   * So there is one validation pass and `apply()` already ran it, which is what
   * makes this hole-free by construction rather than by a rule about which
   * settings a path touches. What it costs is a path read per declared setting
   * per mutation, which for a config is a handful of lookups.
   *
   * Every mutation that **writes a value** runs it. `pop()` and `shift()` do
   * not, and need not: what they leave is a subset of a list the schema has
   * already accepted rather than anything a caller supplied, so there is no
   * value for a pass to judge. Found by review, as a docblock that said every
   * mutation and meant every write.
   *
   * Restoring one path is enough even though the pass rewrites every setting it
   * validates, because `coerceSetting()` is idempotent: a coerced value coerces
   * to itself, and a `null` that was dropped is absent on the second pass. So a
   * run that threw part way through has changed nothing but the path being put
   * back.
   *
   * ## The merge is not run here, and that moves no refusal
   *
   * This used to rebuild the merged view inside the guard, so that a merge
   * which threw would roll the write back. The merged view is lazy now
   * (SIG-377), and what makes that safe is that the merge has no refusal of its
   * own to defer: the only things in it that throw are `copyValue()`'s unsafe
   * key and its cycle, and every value that reaches a layer is already a
   * `copyValue()` output -- `set()`, `push()` and `unshift()` copy at the call,
   * `apply()` and a reload copy before assigning, `save()` holds a copy, and
   * `coerceSetting()` writes what a coercion produced back through one -- which
   * is the door a `type: 'json'` string becomes an object by. A copy of a copy
   * finds no unsafe key and no cycle, and the defaults and the environment are
   * merged once at construction, eagerly, where anything they hold would throw.
   * So every refusal a mutator can make is made here or before here, at the
   * call, and a later `get()` has nothing left to throw about.
   *
   * That rests on one assumption, stated because nothing enforces it: **a leaf
   * stays a leaf.** A class instance, a `Map` or a `Date` is carried by
   * reference and not walked by the copy, and an app that later re-prototypes
   * such an object to `Object.prototype` -- turning it into a plain object the
   * merge does walk -- and gives it a key that is unsafe or refers back to
   * itself has made a value the next merge refuses. Under the eager merge that
   * throw came from whichever mutator ran next; now it comes from the next read.
   * Both are equally far from the mutation that caused it, which was the app's
   * and no call of this class's, so it is recorded rather than guarded.
   * `apply()` replaces such a layer with nobody watching; with a watcher it
   * builds the view it diffs against first, and throws there too.
   *
   * @param layer - The layer that was mutated.
   * @param parts - The path that was written.
   * @param before - What that path held, for the rollback.
   * @throws If the layer is no longer one the schema can hold.
   */
  #settle(layer: Layer, parts: readonly string[], before: unknown): void {
    try {
      coerceLayer(layer.value, this.#settings, layer.name);
    } catch (e: unknown) {
      // the layer is put back before the throw escapes, because a mutation that
      // failed must not leave half of itself behind -- the rule `Show` and
      // `For` already keep about a branch that threw. Back to what was there
      // rather than to nothing: a refused `set()` over an existing value must
      // not be a `delete()`
      this.#restore(layer, parts, before);
      throw e;
    }

    // after the guard rather than inside it, because a mutation that was rolled
    // back changed nothing and has nothing for `save()` to write -- and nothing
    // for the merged view to show, so a refused write leaves `get()` handing
    // back the very object it handed back before
    layer.touched.add(parts.join('.'));
    this.#stale = true;
  }

  /**
   * Puts a path back to what it held, which is what a refused mutation owes.
   *
   * Deleting rather than writing `undefined` where there was nothing, because
   * `deletePath()` prunes the objects the write made on its way down -- without
   * which a refused `set('a.b.c', ...)` leaves `{ a: { b: {} } }` behind, and an
   * empty object is a difference the merged view can see.
   */
  #restore(layer: Layer, parts: readonly string[], before: unknown): void {
    if (before === undefined) {
      deletePath(layer.value, parts);
    } else {
      writePath(layer.value, parts, before);
    }
  }

  /**
   * Records a path as this process's and marks the merged view stale.
   *
   * The joined path rather than the segments, because a `Set` de-duplicates on
   * a primitive and `segments()` splits it back when `save()` asks -- which it
   * validates a second time, over a path it has already validated, for the
   * price of a `split`.
   */
  #touch(layer: Layer, parts: readonly string[]): void {
    layer.touched.add(parts.join('.'));
    this.#stale = true;
  }

  /**
   * The merged view, rebuilt first if a layer changed since it was built.
   *
   * The one way anything reads `#merged`, so that a reader cannot see a stale
   * one. Between two writes it hands back the same frozen object every time,
   * which is the identity an eager merge gave; a write is what makes the next
   * read a new object, also as before. What a lazy merge no longer does is
   * build the views nobody read in between.
   */
  #view(): unknown {
    if (this.#stale) {
      this.#recompute();
    }
    return this.#merged;
  }

  /**
   * The view a publish diffs against, built only where somebody will be told.
   *
   * `apply()` and a reload replace a layer and then publish, so the view they
   * diff against has to be the one `get()` would have answered a moment ago --
   * built now if a `set()` left it stale. With nobody watching there is no diff
   * to make, and building it anyway was a full merge per `apply()` that nothing
   * read, which is the cost the lazy view exists to stop paying. Nothing runs
   * between this and `#publish()` that could add a watcher, and `#publish()`
   * reads an `undefined` here as nobody watching either way.
   */
  #before(): unknown {
    return this.#watchers.size > 0 ? this.#view() : undefined;
  }

  /** What is merged, bottom first: the defaults, the layers, the environment. */
  #sources(): MergeSource[] {
    return [
      { label: DEFAULTS, value: this.#defaults },
      ...this.#layers.map((layer) => ({ label: layer.name, value: layer.value })),
      { label: ENVIRONMENT, value: this.#env },
    ];
  }

  /** Rebuilds the merged view from the layers, the defaults and the environment. */
  #recompute(): void {
    try {
      this.#merged = deepFreeze(mergeLayers(this.#sources(), this.#concat));
    } catch (e: unknown) {
      // the merge is one walk over every layer, so the one nested deepest is
      // the one to name, where there is a layer at all
      const layer = deepest(this.#layers);
      throw layer ? tooDeep(e, layer.declared) : e;
    }
    this.#stale = false;
  }

  /** The topmost read-only layer that holds a path, if one does. */
  #readOnlyOwner(parts: readonly string[]): Layer | undefined {
    for (let i = this.#layers.length - 1; i >= 0; i--) {
      const layer = this.#layers[i] as Layer;
      if (layer.readOnly && readPath(layer.value, parts) !== undefined) {
        return layer;
      }
    }
    return undefined;
  }

  /** `push` and `unshift`, which differ by one method name. */
  #spliceAdd(
    path: string,
    value: unknown,
    name: string | undefined,
    what: 'push' | 'unshift'
  ): number {
    const parts = this.#mutablePath(path, what);

    // `undefined` is not a value anywhere, which is the rule `set()` keeps by
    // deleting -- and a list has nothing to delete, so appending one is refused
    // instead. Left alone it was stored, and the first write turns it into
    // `null`: `config.push('plugins', argv.plugin)` with no `--plugin` put a
    // hole in somebody's list that reads back as data. A `null` is **not**
    // refused, because a `null` inside an array is data rather than a format
    // saying nothing -- which is the one place the two part company.
    //
    // Not translated: appending nothing is the app's own mistake, which is the
    // side `Cannot write` and `No writable config layer` are already on
    if (value === undefined) {
      throw new Error(`Cannot ${what} nothing to "${escapeControls(path)}"`);
    }

    const layer = this.#writable(name, path);

    const at = readPath(layer.value, parts);
    // a path this layer has nothing at becomes a list, which is what makes a
    // first `push` work on a layer that has never held one. A path holding
    // something that is not an array is refused rather than replaced: that is a
    // value somebody set, and turning it into a one-element list is not what
    // either method means
    if (at !== undefined && !Array.isArray(at)) {
      throw new Error(__`"${escapeControls(path)}" in ${escapeControls(layer.name)} is not a list`);
    }

    this.#assertWritable(layer, parts);

    const list = at === undefined ? [] : [...(at as unknown[])];
    const next = copyValue(value, layer.name);
    if (what === 'push') {
      list.push(next);
    } else {
      list.unshift(next);
    }

    // the **resulting list** rather than the item, which is what
    // `canRepresent`'s own `@param` says: "the value about to be written", at a
    // `path` that is "the dotted path it is being written to". The item is not
    // written to `path` -- it is written to an index of it -- so the pair core
    // used to hand over was incoherent for a push, and a store that reasons
    // about the path cannot answer it. `@ttylabs/config-xml` is the first to
    // read one: XML cannot tell a list of one occurrence from a scalar, so it
    // must know which paths a schema declared `multiple`, and every
    // `push()`/`unshift()` on such a path was refused with "declared multiple,
    // so XML cannot hold a value that is not a list" -- the commonest way to
    // add a plugin, unusable. Measured rather than reasoned.
    //
    // Nothing is lost by asking about the list: every store's check is a walk,
    // so the item is still asked about and is now named at the index it lands
    // at -- `['a', 10n]` is refused at `plugins.1`. And it changes no answer
    // for either store in here, because `jsonCanHold()` is not path-sensitive.
    this.#assertRepresentable(layer, path, list);

    writePath(layer.value, parts, list);

    this.#settle(layer, parts, at);
    return (readPath(layer.value, parts) as unknown[]).length;
  }

  /** `pop` and `shift`, which differ by one method name. */
  #spliceEnd(path: string, name: string | undefined, what: 'pop' | 'shift'): unknown {
    const parts = this.#mutablePath(path, what);
    const layer = this.#writable(name, path);
    const at = readPath(layer.value, parts);

    if (at === undefined) {
      return undefined;
    }

    if (!Array.isArray(at)) {
      throw new Error(__`"${escapeControls(path)}" in ${escapeControls(layer.name)} is not a list`);
    }

    const list = [...(at as unknown[])];
    const removed = what === 'pop' ? list.pop() : list.shift();

    // the same question, which this had none of -- so a value the store cannot
    // hold reached memory and the refusal waited for `save()`, which is the one
    // thing `canRepresent` exists to stop: "refused where it was written rather
    // than discovered at `save()`". Removing is as able to produce one as
    // adding, and XML is where that shows -- a `['a', 'b']` popped to `['a']`
    // at a path no schema declared `multiple` is a list XML cannot tell from a
    // scalar. Refused at the call, naming the fix, which is what the message
    // already says
    this.#assertRepresentable(layer, path, list);

    writePath(layer.value, parts, list);
    this.#touch(layer, parts);
    return removed;
  }

  /** The layer a mutator writes to, or a throw saying there is none. */
  #writable(name: string | undefined, path: string): Layer {
    if (name !== undefined) {
      const layer = this.#layer(name);
      if (layer.readOnly) {
        // not translated: naming a layer is the app's own call, so naming a
        // read-only one is a bug in its source rather than anything a user did
        throw new Error(
          `Cannot write "${escapeControls(path)}": layer "${escapeControls(layer.name)}" is read-only.`
        );
      }
      return layer;
    }

    // the topmost writable layer, because the stack is ordered and the top is
    // what wins: writing to a lower one means `get()` does not change, which is
    // a mutation that looks like it did nothing
    for (let i = this.#layers.length - 1; i >= 0; i--) {
      const layer = this.#layers[i] as Layer;
      if (!layer.readOnly) {
        return layer;
      }
    }

    // not translated: a config with no writable layer is one the app built that
    // way, and the fix is in its own source -- an `object()` layer on top is
    // the in-memory override every other answer to this reduces to
    throw new Error(
      'No writable config layer. Add one with `{ name, store: object() }`, which is the in-memory override layer.'
    );
  }
}

/**
 * Which of `save()`'s two spellings was used.
 *
 * One method with two signatures rather than two methods, which is the shape
 * `InputRouter.bind()` already takes: a trailing layer name is the idiom every
 * mutator here keeps, and `save()` has no positional argument for a name to
 * trail -- so `save({ lossy: true })` has to work or the common escape hatch is
 * spelled `save(undefined, { lossy: true })`.
 *
 * @param name - The first argument, which may be either.
 * @param opts - The second, which is only ever the options.
 * @returns The layer name and the options.
 */
function saveArgs(
  name: string | WriteOptions | undefined,
  opts: WriteOptions | undefined
): [string | undefined, WriteOptions] {
  return typeof name === 'string' ? [name, opts ?? {}] : [undefined, name ?? opts ?? {}];
}

/**
 * What a store said it would lose, as one phrase.
 *
 * `kind:line` rather than a sentence, and **not translated**, which is the one
 * deliberate gap in this module's messages: `Loss.kind` is an open string the
 * *store* chose -- `comment`, `anchor`, or whatever a format this package has
 * never heard of calls its own trivia -- so the phrase is assembled out of
 * words this package did not pick and cannot translate. `kind:line` is the
 * `file:line` convention the toolchain's own diagnostics already use, it needs
 * no English of its own, and it carries the count by being a list.
 *
 * Capped, because a store reporting five hundred losses would otherwise produce
 * a message nobody reads to the end of.
 *
 * @param losses - What the store reported.
 * @returns The phrase.
 */
function describeLosses(losses: readonly Loss[]): string {
  const shown = losses
    .slice(0, 10)
    .map((it) => {
      const where =
        it.line === undefined ? escapeControls(it.kind) : `${escapeControls(it.kind)}:${it.line}`;
      return it.detail === undefined ? where : `${where} (${escapeControls(it.detail)})`;
    })
    .join(', ');

  return losses.length > 10 ? `${shown}, ...` : shown;
}

/**
 * Turns one store's document into a layer, which is the half both entry points
 * share.
 *
 * The reads themselves are two real implementations and this is the one thing
 * between them, which is the shape `ConfigStore` asks of every store it
 * describes: two different I/O calls over one shared parse, with nothing
 * pretending to be anything.
 *
 * @param layer - The declared layer.
 * @param doc - What its store read.
 * @param settings - The schema.
 * @returns The layer.
 * @throws If the document is not something a layer can hold, or a setting in it
 * is not one the schema can hold.
 */
function layerOf(
  layer: ConfigLayer,
  doc: ConfigDocument | undefined,
  settings: readonly Setting[]
): Layer {
  return {
    declared: layer,
    name: layer.name,
    readOnly: layer.readOnly === true || !isWritableStore(layer.store),
    touched: new Set<string>(),
    value: valueOf(layer, doc, settings),
    wouldLose: doc?.wouldLose,
  };
}

/**
 * What a layer holds, from what its store read.
 *
 * Shared by construction and by a watcher reload, which is what makes a
 * reloaded layer the same kind of thing a constructed one is: the same
 * not-an-object refusal, the same copy, and the same coercion, so a document
 * the schema cannot hold is refused the same way whichever read it arrived
 * through. Two copies of this would be two answers to "what is a layer".
 *
 * @param layer - The declared layer, for the messages.
 * @param doc - What its store read.
 * @param settings - The schema.
 * @returns The value.
 * @throws If the document is not something a layer can hold, or a setting in it
 * is not one the schema can hold.
 */
function valueOf(
  layer: ConfigLayer,
  doc: ConfigDocument | undefined,
  settings: readonly Setting[]
): Record<string, unknown> {
  // `null` is the other way a format says nothing, which is the same reading a
  // `null` at a setting's own path gets
  const read = doc?.value ?? {};

  if (!isPlainObject(read)) {
    // not translated: a store that answers with something a layer cannot hold is
    // a bug in that store's own source
    throw new Error(`Layer "${escapeControls(layer.name)}" read a value that is not an object`);
  }

  try {
    const value = copyValue(read, layer.name) as Record<string, unknown>;
    coerceLayer(value, settings, layer.name);
    return value;
  } catch (e: unknown) {
    throw tooDeep(e, layer);
  }
}

/**
 * A stack overflow over a layer, as a refusal that names its file, or the layer
 * where its store has none. Any other error as it came.
 *
 * @param e - What was thrown.
 * @param layer - The layer being walked.
 * @returns What to throw.
 */
function tooDeep(e: unknown, layer: ConfigLayer): unknown {
  if (!isStackOverflow(e)) {
    return e;
  }
  const { source } = layer.store;
  return source
    ? readTooDeeply(escapeControls(source))
    : new CLIError(
        __`Failed to read the config layer "${escapeControls(layer.name)}": it is nested too deeply`
      );
}

/** Runs a layer's synchronous read, naming the layer where it runs the stack out. */
function readLayer(layer: ConfigLayer): ConfigDocument {
  try {
    return layer.store.readSync();
  } catch (e: unknown) {
    throw tooDeep(e, layer);
  }
}

/**
 * The layer whose value is nested the deepest, measured without recursion. A
 * value in a layer has been copied, so it holds no cycle.
 */
function deepest(layers: readonly Layer[]): Layer | undefined {
  let found = layers[0];
  let most = 0;

  for (const layer of layers) {
    const left: [unknown, number][] = [[layer.value, 1]];
    for (let next = left.pop(); next; next = left.pop()) {
      const [value, depth] = next;
      if (Array.isArray(value) || isPlainObject(value)) {
        if (depth > most) {
          most = depth;
          found = layer;
        }
        for (const it of Object.values(value as object)) {
          left.push([it, depth + 1]);
        }
      }
    }
  }

  return found;
}

/**
 * Refuses an environment that is not one.
 *
 * `envValue()` reads a key off it, and reading one off a number answers
 * `undefined` without throwing -- so a non-object quietly meant "no variable is
 * set anywhere", which is a wrong answer rather than an error. Not translated:
 * what is passed here is the app's own.
 *
 * @param env - What the caller passed.
 * @throws If it is there and is not an object.
 */
function assertEnv(env: ConfigOptions['env']): void {
  if (env === undefined) {
    return;
  }
  // an array is refused for the same reason a number is, which the first
  // version let through: `envValue([], ['PORT'])` reads a key off it and
  // answers `undefined`, so it means "no variable is set anywhere" just as
  // quietly. `Object.create(null)` is a fine environment and is accepted
  if (typeof env !== 'object' || env === null || Array.isArray(env)) {
    throw new Error('A config environment must be an object');
  }
}

/**
 * Refuses watch options that cannot mean anything.
 *
 * `assertEnv()`'s reason: a non-object quietly meant "every default", so an app
 * that asked for `poll` and mistyped the key got events it had already decided
 * would never arrive -- a wrong answer rather than an error, on the one option
 * whose whole purpose is the filesystem where the other choice does not work.
 * Not translated: these are the app's own.
 *
 * The three fields with no coercion are refused here too, and the asymmetry with
 * `debounce` and `interval` has a reason rather than being an oversight. A
 * **delay** that is not a finite number at or above zero falls back, which is
 * the rule every timer option in this library keeps. A **function** has nothing
 * to fall back to that is not a different answer: a `source` that is not one
 * would silently get the built-in watcher, so an app that handed over its own
 * file watcher would be watching with ours and never know, and an `onError`
 * that is not one would send every report to a debug log nobody reads. And
 * `poll` is neither -- a truthy non-boolean read as `true` or a non-`true`
 * value read as `false` is the "works in dev, dead in Docker" failure the
 * option exists to prevent, chosen by a typo.
 *
 * @param watch - What the caller passed.
 * @throws If it is there and is not an object, or a field cannot mean anything.
 */
function assertWatch(watch: ConfigOptions['watch']): void {
  if (watch === undefined) {
    return;
  }
  if (typeof watch !== 'object' || watch === null || Array.isArray(watch)) {
    throw new Error('Config watch options must be an object');
  }
  for (const field of ['onError', 'source'] as const) {
    const it = watch[field];
    if (it !== undefined && typeof it !== 'function') {
      throw new Error(`Config watch ${field} must be a function`);
    }
  }
  if (watch.poll !== undefined && typeof watch.poll !== 'boolean') {
    throw new Error('Config watch poll must be a boolean');
  }
}

/**
 * Refuses a layer declaration that cannot mean anything, before its store is
 * asked for anything.
 *
 * Not translated: a layer is the app's own declaration, so a bad one is a bug
 * report rather than something a user did.
 *
 * @param declared - The declared layers.
 * @throws If a declaration cannot mean anything.
 */
function assertLayers(declared: readonly ConfigLayer[]): void {
  const names = new Set<string>();

  for (const layer of declared) {
    if (!layer || typeof layer !== 'object') {
      throw new Error('A config layer must be an object');
    }
    if (typeof layer.name !== 'string' || !layer.name) {
      throw new Error('A config layer must have a name');
    }
    if (names.has(layer.name)) {
      // two layers of one name makes `set(path, value, name)` ambiguous and
      // makes every message about one of them wrong about the other
      throw new Error(`Duplicate config layer "${escapeControls(layer.name)}"`);
    }
    names.add(layer.name);

    const { store } = layer;
    if (!store || typeof store.read !== 'function' || typeof store.readSync !== 'function') {
      throw new Error(
        `Config layer "${escapeControls(layer.name)}" needs a store with read() and readSync()`
      );
    }
  }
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
export async function createConfig(opts: ConfigOptions = {}): Promise<Config> {
  const declared = opts.layers ?? [];
  assertEnv(opts.env);
  assertWatch(opts.watch);

  // refused before any store is read, which for a remote one is a network call.
  // The constructor asks again, because it has to be right when called directly
  readSchema(opts.schema);
  assertLayers(declared);

  const docs: ConfigDocument[] = [];
  for (const layer of declared) {
    try {
      docs.push(await layer.store.read());
    } catch (e: unknown) {
      throw tooDeep(e, layer);
    }
  }

  return new Config(opts, docs);
}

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
export function createConfigSync(opts: ConfigOptions = {}): Config {
  const declared = opts.layers ?? [];
  assertEnv(opts.env);
  assertWatch(opts.watch);

  readSchema(opts.schema);
  assertLayers(declared);

  return new Config(
    opts,
    declared.map((layer) => readLayer(layer))
  );
}
