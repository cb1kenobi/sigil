import { gatedOff } from '../../features/slot.js';
import { type AnyCommand, Internal, InternalCommand } from '../../types.js';
import { diagnostic } from '../../util/diagnostic.js';
import { escapeControls } from '../../util/escape-controls.js';
import { assertOwnCopy } from '../../util/foreign-internal.js';
import { assertRegistryEntry } from '../../util/registry-entry.js';
import { initCommand } from './init-command.js';
import { isUnlocked, lockCommand } from './lock-command.js';

export class CommandRegistry extends Map<string, InternalCommand> {
  // null-prototype: a command really can be named `__proto__`, and on a plain
  // object `#lookup['__proto__'] = name` goes through `Object.prototype`'s
  // accessor and is dropped, so the command registered but never matched. The
  // inherited members are the other half of it -- `constructor` and `toString`
  // read back truthy from a plain object and answered a lookup nothing declared
  #lookup: Record<string, string> = Object.create(null);
  #default: string | undefined;
  /**
   * Whether a command that was built without locking has been put in since the last
   * time every command was locked: a hint that saves a scan, and never a promise that
   * one is there (SIG-1345).
   */
  #unlocked = false;

  /**
   * Every command that leaves this registry is locked first (SIG-1345).
   *
   * A command built as a declared child is built without `lockDerived()`, which is more
   * than half of what building one costs, and argv names one of fifty. What makes that
   * safe is that nothing can assign to a command nobody holds, and this registry is the
   * only way to hold one: `get()`, `find()` and `default` lock the one they return, and
   * `values()`, `entries()`, `forEach()` and iteration lock every one before they start.
   * `keys()`, `has()` and `size` hand out no command and lock nothing. A hook is handed
   * the whole tree and sees the same commands it always saw.
   *
   * Inside this class a command is read through `super`, which asks for nothing to be
   * locked, because what the registry reads of its own members -- a name, a set of
   * aliases -- is not what locking is for.
   *
   * Every override here is `@internal`, so the declaration an app compiles against stays
   * `CommandRegistry` as it was: the overrides name `MapIterator`, which TypeScript below
   * 5.6 does not have, and nothing a caller does differs by seeing them.
   *
   * @internal
   */
  override set(name: string, cmd: InternalCommand): this {
    if (isUnlocked(cmd)) {
      this.#unlocked = true;
    }
    return super.set(name, cmd);
  }

  /** @internal */
  override get(name: string): InternalCommand | undefined {
    const cmd = super.get(name);
    if (cmd !== undefined) {
      lockCommand(cmd);
    }
    return cmd;
  }

  /**
   * `Map.prototype.getOrInsert()` and `getOrInsertComputed()`, which newer runtimes have and
   * which return the stored value without calling `get()`. Written out so that they hand
   * out nothing unlocked, and so on every runtime, where the inherited ones exist on some.
   *
   * @internal
   */
  getOrInsert(name: string, cmd: InternalCommand): InternalCommand {
    if (this.has(name)) {
      return this.get(name)!;
    }
    this.set(name, cmd);
    return cmd;
  }

  /** @internal */
  getOrInsertComputed(name: string, compute: (name: string) => InternalCommand): InternalCommand {
    if (this.has(name)) {
      return this.get(name)!;
    }
    const cmd = compute(name);
    this.set(name, cmd);
    return cmd;
  }

  /** @internal */
  override values(): MapIterator<InternalCommand> {
    this.#lockAll();
    return super.values();
  }

  /** @internal */
  override entries(): MapIterator<[string, InternalCommand]> {
    this.#lockAll();
    return super.entries();
  }

  /** @internal */
  override [Symbol.iterator](): MapIterator<[string, InternalCommand]> {
    this.#lockAll();
    return super[Symbol.iterator]();
  }

  /** @internal */
  override forEach(
    callback: (value: InternalCommand, key: string, map: Map<string, InternalCommand>) => void,
    thisArg?: unknown
  ): void {
    this.#lockAll();
    super.forEach(callback, thisArg);
  }

  /**
   * The registered commands as they are held, locking none of them (SIG-1379): for a reader
   * inside the package that takes strings off a command and never hands one on, which is
   * what a "did you mean" does with a level it is about to report an error about.
   *
   * @internal
   * @returns The commands, in registration order.
   */
  unlockedValues(): MapIterator<InternalCommand> {
    return super.values();
  }

  #lockAll(): void {
    if (this.#unlocked) {
      this.#unlocked = false;
      for (const cmd of super.values()) {
        lockCommand(cmd);
      }
    }
  }

  /**
   * Registers a command.
   *
   * A command that is already built is registered at once, and the call returns
   * nothing: that is every caller inside the parser, and it must stay synchronous
   * or a refusal would become a rejection nobody awaits. A **declaration** is built
   * first, which is asynchronous, so the call answers with a promise -- the way
   * `OptionRegistry.add()` does, and the form a hook uses, because `initCommand()`
   * is not exported and a hook could not build one. `await` it: a declaration the
   * hook never awaits is a command that may not be registered when the parse
   * reaches it.
   *
   * A declaration's relative `path` is read from the working directory, as an inline
   * schema's is, since a hook has no file the declaration came from.
   *
   * @param cmd - The command, or its declaration.
   */
  add(cmd: InternalCommand): void;
  add(cmd: AnyCommand): Promise<void>;
  add(cmd: AnyCommand | InternalCommand): Promise<void> | void {
    // before anything is read off it: `null` has no `name`, and another copy's command
    // has no state under *this* copy's `Internal`, so reading it is a `TypeError` about
    // `undefined` that says nothing of why
    assertRegistryEntry(cmd, 'command');
    assertOwnCopy(cmd, 'command', cmd.name);

    if (!(Internal in cmd)) {
      // a declaration: built by `initCommand()`, which copies it, and then registered
      // like any other. The registration is the same call, so every rule `add()` holds a
      // command to -- a name nobody else may take, one default -- holds here too
      return initCommand(cmd).then((built) => this.add(built));
    }

    this.#register(cmd as InternalCommand);
  }

  #register(cmd: InternalCommand): void {
    const { name } = cmd;

    // a command whose feature is off does not exist: it is not registered, so it is not a
    // name that matches, a spelling a sibling is refused for taking, a suggestion, a line
    // of help or a word a shell completes -- nothing that reads this registry meets it.
    // And a sibling of the same name behind the opposite gate is the one that registers
    if (gatedOff(cmd.feature, () => `the "${escapeControls(name)}" command`)) {
      return;
    }

    this.assertReachable(cmd);

    this.#claimDefault(cmd);

    this.set(name, cmd);
    this.#lookup[name] = name;

    for (const alias of cmd[Internal].aliases) {
      this.#lookup[alias] = name;
    }
  }

  /**
   * Takes a command out, with every spelling that reaches it, for one whose module
   * turned out to declare a feature that is off (SIG-1441). A spelling it had taken
   * from a sibling is not handed back: both callers are past reading argv for it.
   *
   * @internal
   * @param cmd - The command the registry holds.
   */
  remove(cmd: InternalCommand): void {
    const { name } = cmd;

    if (super.get(name) !== cmd) {
      return;
    }

    this.delete(name);

    for (const spelling in this.#lookup) {
      if (this.#lookup[spelling] === name) {
        delete this.#lookup[spelling];
      }
    }

    if (this.#default === name) {
      this.#default = undefined;
    }
  }

  /**
   * Puts a loaded command where its placeholder was.
   *
   * Not `add()`, because `add()` is a registration and a registration is the
   * latest one: every spelling it names is claimed over whoever held it, which
   * is right for a command arriving and wrong for one that was declared long
   * ago and has only now been read. The module *is* the placeholder's
   * declaration, so the loaded command keeps the placeholder's position and
   * every spelling the placeholder won, and a spelling only the module names is
   * settled by declaration order -- it is claimed from a sibling declared
   * before this command and left with one declared after it, which is the
   * answer the registry would have given had the module been read when the
   * schema was built.
   *
   * Nothing here reads the loaded command's `default`: that was settled by the placeholder
   * when it was registered, and a module's own is never read, and nor is the `default` of a
   * command a `subcommandLoaded` hook returns in its place (SIG-1053).
   *
   * A module that renames the command is re-keyed in place, and every spelling
   * that reached the placeholder reaches the renamed command. Renaming onto a
   * sibling's name, or an alias that is one, never gets here: `loadCommand()`
   * refuses it with `assertReachable()` before anything is written back.
   *
   * @param placeholder - The command the registry holds.
   * @param loaded - What `loadCommand()` made of it.
   */
  replace(placeholder: InternalCommand, loaded: InternalCommand): void {
    assertOwnCopy(loaded, 'command', loaded.name);

    const from = placeholder.name;
    const to = loaded.name;

    // somebody already changed what this name is, so there is no position left
    // to keep and nothing here to replace
    if (super.get(from) !== placeholder) {
      return;
    }

    if (to === from) {
      // a `Map` keeps an existing key where it was
      this.set(to, loaded);
    } else {
      const entries = [...super.entries()];
      this.clear();
      for (const [name, cmd] of entries) {
        if (name === from) {
          this.set(to, loaded);
        } else if (name !== to) {
          this.set(name, cmd);
        }
      }

      for (const spelling in this.#lookup) {
        if (this.#lookup[spelling] === from) {
          this.#lookup[spelling] = to;
        }
      }

      if (this.#default === from) {
        this.#default = to;
      }
    }

    // no `#claimDefault(loaded)` here, and that is the rule rather than an omission: whether a
    // command is the default was settled when the placeholder was registered, which is the
    // one place `default` is read for a command that is only a path. The module's own is
    // never read, so a load -- including one a refused `:` walk recorded -- must not
    // start a claim the registry would not have made, or end the one it did
    const position = new Map([...this.keys()].map((name, i) => [name, i]));
    const here = position.get(to)!;

    for (const spelling of [to, ...loaded[Internal].aliases]) {
      const owner = this.#lookup[spelling];
      const at = owner === undefined ? undefined : position.get(owner);

      if (at === undefined || at < here) {
        this.#lookup[spelling] = to;
      }
    }
  }

  find(name?: string): InternalCommand | undefined {
    return name ? this.get(this.#lookup[name]) : undefined;
  }

  /**
   * The command to run when argv never named one. `undefined` unless exactly
   * one registered command is marked `default`.
   */
  get default(): InternalCommand | undefined {
    return this.#default === undefined ? undefined : this.get(this.#default);
  }

  #claimDefault(cmd: InternalCommand): void {
    const { name } = cmd;

    if (cmd.default) {
      // two siblings both claiming to be the default is a schema bug with no
      // right answer, and picking one of them would pick it by registration
      // order -- which for a directory of command modules is whatever the
      // file system felt like. The names are sorted so the message does not
      // depend on that order either
      if (this.#default !== undefined && this.#default !== name) {
        const [a, b] = [this.#default, name].sort();
        throw diagnostic(
          Error,
          'SIGIL_DEFAULT_COMMAND_CONFLICT',
          `Only one default command is allowed: "${escapeControls(a)}" and "${escapeControls(b)}" are both default`
        );
      }
      this.#default = name;
    } else if (this.#default === name) {
      // a registration under the default's own name that is not itself marked default
      this.#default = undefined;
    }
  }

  /**
   * Refuses a command that would leave a sibling with no spelling: an alias
   * that is a sibling's name, in either order, or a loaded module renaming its
   * command onto one.
   *
   * A later registration wins a shared spelling, which is harmless between two
   * aliases -- the loser is still reachable by its name -- and is a trapdoor
   * when the spelling is a sibling's **name**: `{ ship: {}, other: { alias:
   * 'ship' } }` routes `ship` to `other`, leaves the `ship` command with no
   * spelling at all, and still lists it in help. Asked of both directions,
   * because the alias may arrive before the name or after it and either way
   * one command has lost the one spelling that must always reach it.
   *
   * `add()` asks it of every sibling it registers. `loadCommand()` asks it of
   * a command that has just loaded, before anything writes it back -- a
   * module's own aliases, and a `subcommandLoaded` replacement's, are only
   * known then -- so the answer does not depend on whether, or how, a caller
   * puts the loaded command into this registry afterwards. It asks with the
   * placeholder's name as the slot, so the placeholder is not mistaken for a
   * sibling of the command it became, and `replace()` does not ask again.
   *
   * @param cmd - The command arriving.
   * @param slot - The name of the registered command `cmd` stands in for, which
   *   is its own name unless a loaded module renamed it. That command is the
   *   one being replaced rather than a sibling, so it is not asked about.
   */
  assertReachable(cmd: InternalCommand, slot: string = cmd.name): void {
    const { name } = cmd;

    // a loaded module that renames its command onto a sibling's name is the
    // same outcome arriving another way: writing it back under that name takes
    // the sibling's key, and the sibling is left with no spelling at all. Only
    // reachable through a rename, since `add()` passes no slot and a command
    // registered under its own name is a replacement rather than a sibling
    if (name !== slot && this.has(name)) {
      throw renamedOntoName(slot, name, super.get(name)!);
    }

    for (const alias of cmd[Internal].aliases) {
      if (alias !== name && alias !== slot && this.has(alias)) {
        throw shadowsName(name, alias, super.get(alias)!);
      }
    }

    for (const sibling of super.values()) {
      if (sibling.name !== name && sibling.name !== slot && sibling[Internal].aliases.has(name)) {
        throw shadowsName(sibling.name, name, cmd);
      }
    }
  }
}

/**
 * The error for an alias that takes a sibling's name.
 *
 * A built-in sibling -- the `help` or `completion` the parser added -- is said
 * to be one, and the only remedy offered is removing the alias: the app never
 * declared that command, so "rename one of the two" would name something the
 * author cannot rename. Asked of the marker rather than the name, so an app's
 * own command called `help` is a sibling like any other.
 *
 * @param owner - The command declaring the alias.
 * @param name - The alias, which is also the sibling's name.
 * @param shadowed - The sibling whose name it is.
 * @returns The error, naming both commands and what to do.
 */
function shadowsName(owner: string, name: string, shadowed: InternalCommand): Error {
  if (shadowed[Internal].builtIn) {
    return diagnostic(
      Error,
      'SIGIL_COMMAND_NAME_TAKEN',
      `The "${escapeControls(owner)}" command's alias "${escapeControls(name)}" is the name of the built-in "${escapeControls(name)}" command, so remove the alias`
    );
  }
  return diagnostic(
    Error,
    'SIGIL_COMMAND_NAME_TAKEN',
    `The "${escapeControls(owner)}" command's alias "${escapeControls(name)}" is the name of a sibling command: "${escapeControls(name)}" would run "${escapeControls(owner)}" and nothing could reach the "${escapeControls(name)}" command, so remove the alias or rename one of the two`
  );
}

/**
 * The error for a loaded module that renames its command onto a sibling's
 * name, said the way `shadowsName()` says an alias -- including for a built-in
 * sibling, where the only name the author can change is the module's.
 *
 * @param slot - The name the command was declared under, which is what the
 *   reader will find in their schema.
 * @param name - The name the module gives it, which is also the sibling's.
 * @param shadowed - The sibling whose name it is.
 * @returns The error, naming both and what to do.
 */
function renamedOntoName(slot: string, name: string, shadowed: InternalCommand): Error {
  if (shadowed[Internal].builtIn) {
    return diagnostic(
      Error,
      'SIGIL_COMMAND_NAME_TAKEN',
      `The "${escapeControls(slot)}" command's module renames it "${escapeControls(name)}", which is the name of the built-in "${escapeControls(name)}" command, so give it another name`
    );
  }
  return diagnostic(
    Error,
    'SIGIL_COMMAND_NAME_TAKEN',
    `The "${escapeControls(slot)}" command's module renames it "${escapeControls(name)}", which is the name of a sibling command: "${escapeControls(name)}" would run "${escapeControls(slot)}" and nothing could reach the "${escapeControls(name)}" command, so rename one of the two`
  );
}
