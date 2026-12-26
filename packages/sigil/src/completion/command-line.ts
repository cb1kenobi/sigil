/**
 * A typed command line read against an app's command tree: what it names, what
 * can be typed at the cursor, and the usage of the command it is in (SIG-713).
 *
 * This is the half of `commandRepl()` that knows the parser. The facade in
 * `components/command-repl.ts` reaches it with `await import()`, so the
 * components entry stays free of the parser, which `dist.test.ts` holds it to.
 *
 * ## One level at a time, and only the levels the line names
 *
 * `completionSpec()` imports every command module, except a mounted sigil
 * extension's, because it runs once, at install time. Doing that per keystroke is
 * wrong twice over: it is slow, and a
 * module may do things at top level. So the walk here is the rule argv parsing
 * already follows. A word that names a command is looked up in its parent's
 * registry -- whose names come from placeholders, a routed directory's listing
 * and its `commands.json` -- and only that command's module is imported, and
 * only once the user has paused on it (`PAUSE_MS`). `db migrate` imports
 * `db/migrate.js` and nothing beside it. A sibling in a menu is listed by what
 * its placeholder knows, which is what help does for a command it has not read.
 *
 * A load is asked once per placeholder however many keystrokes ask, and what it
 * produced takes the placeholder's place in its parent's registry through
 * `replace()`, as a parse does, so the next walk finds the loaded command there.
 * A module that throws is remembered as broken and the walk stops at it: the line
 * offers nothing past a command that cannot load, and the error is the run's to
 * report, with the run's words, when somebody presses Enter.
 *
 * ## Read the way a parse reads it
 *
 * Commands resolve against the innermost command, options across the whole
 * chain, an option that takes a value takes the next word unless that word is a
 * declared option -- even when it spells a command -- and `--` ends it all. Those
 * are `parseArgv()`'s rules and the walk asks `findOption()` and `optionLikeRE`
 * from `parse.ts` rather than copying them. Where it is looser it is looser in
 * one direction: a short option group (`-abc`) is read as one option with no
 * value, and the colon form of a path (`db:migrate`) is not walked, which is the
 * shell script's own limit.
 */

import debug from '../debug/index.js';
import { environmentFeatures, holdsAll } from '../features/defaults.js';
import { currentFeatures, runInFeatures } from '../features/slot.js';
import { commandSlotIsOptional, usageTakesOptions } from '../help/command-slot.js';
import { __ } from '../i18n/index.js';
import { writeOut } from '../output.js';
import { argSpelling } from '../parser/argument/spelling.js';
import { useModuleImporter, withModuleImports } from '../parser/command/import-module.js';
import { initCommand } from '../parser/command/init-command.js';
import { GatedOffError, loadCommand } from '../parser/command/load-command.js';
import { findOption, initRootCommand, optionLikeRE, registerParserOwned } from '../parser/parse.js';
import {
  Internal,
  type InternalArgument,
  type InternalCommand,
  type InternalOption,
  type ParseState,
  type Schema,
} from '../types.js';
import { errorMessage } from '../util/error-message.js';
import { escapeControls } from '../util/escape-controls.js';
import { refusedHooks } from '../util/refused-hooks.js';
import { topicSeparator } from '../util/topic.js';
import {
  type CompletionOption,
  hasSource,
  offeredChild,
  oneLine,
  optionsOf,
  type Suggestion,
  sortedChildren,
  valuesAt,
  valuesFor,
} from './typed.js';
import { quoteWord, splitWords, wordAt, type WordAt, type WordQuote } from './words.js';

const { log } = debug('sigil:repl');

/**
 * How long the line has to rest on a command before its module is imported.
 *
 * Long enough that typing through `db migrate up` does not import `db` on the
 * way past -- a word is only looked up once a space follows it anyway -- and
 * short enough that a popup or a footer waiting on it is not noticed.
 */
export const PAUSE_MS = 80;

/** A command a line names whose module has not been read. */
export interface Pending {
  readonly child: InternalCommand;
  readonly parent: InternalCommand;
}

/** What the word under the cursor is, as the walk reads it. */
export type Slot =
  /** After `--`: nothing is offered. */
  | { readonly kind: 'extra' }
  /** A dash word: an option's spelling. */
  | { readonly kind: 'option'; readonly option?: InternalOption }
  /** The value of an option, after it or after its `=`. */
  | { readonly kind: 'value'; readonly option: InternalOption; readonly prefix: string }
  /** A bare word: a subcommand, or the positional argument at `arg`. */
  | { readonly kind: 'word'; readonly arg?: InternalArgument };

/** A line, read. */
export interface Reading {
  /** The word under the cursor, or the empty word at it. */
  readonly at: WordAt;
  /** The commands the words before the cursor reach, innermost first, the root last. */
  readonly chain: readonly InternalCommand[];
  /**
   * The chain options resolve against: `chain`, then the innermost command's
   * default subcommand, last -- at a parent with one, the parent's spelling wins
   * and the default's is the last resort, which is the order the shell script
   * measured.
   */
  readonly options: readonly InternalCommand[];
  /** The first command the line names whose module has not been read, if any. */
  readonly pending?: Pending;
  /** What the word under the cursor is. */
  readonly slot: Slot;
  /** The words before the cursor's, quoting taken off, which is what a `complete` source is handed. */
  readonly words: readonly string[];
}

/** One part of a usage line, and whether the cursor is on it. */
export interface UsagePart {
  readonly current: boolean;
  readonly text: string;
}

/** What the footer says about the command a line is in. */
export interface Usage {
  /** The usage line, without the program's name: a REPL's lines do not start with it. */
  readonly parts: readonly UsagePart[];
  /** The command's description, on one line. */
  readonly desc?: string;
  /** The option or argument the cursor is on, and what it is for. */
  readonly detail?: { readonly desc?: string; readonly label: string };
}

/** Where a line's cursor is, read against the tree: what a footer or a help pane draws. */
export interface LinePlace {
  /** The positional argument the cursor is on, if it is on one. */
  readonly argument?: InternalArgument;
  /**
   * The commands the line reaches, innermost first and the root last -- with the
   * command the cursor's word names, once it names one -- which is the chain
   * `helpView()` describes.
   */
  readonly chain: readonly InternalCommand[];
  /** The option the cursor is on, or is giving a value to. */
  readonly option?: InternalOption;
  /** The first command the line names whose module has not been read, if any. */
  readonly pending?: Pending;
  /** The usage line for the innermost command, where there is one to show. */
  readonly usage?: Usage;
  /** Whether the cursor is on the option's value rather than on its spelling. */
  readonly value: boolean;
}

/** A candidate for the word under the cursor. */
export interface Candidate {
  /** A line about it, from its declaration. */
  readonly hint?: string;
  /** What is shown: the token itself. */
  readonly label: string;
  /**
   * What is ranked against `typed`: the token, or an option's spelling with its
   * dashes off, so that `-` and `--` keep the nearest-first order rather than a
   * ranking by length putting `--help` ahead of a command's own options.
   */
  readonly match: string;
  /** What replaces the range: the token quoted for where it goes, and a space. */
  readonly value: string;
}

/** What `complete()` answers: `AutocompleteRange`'s shape, with no import of it. */
export interface Completion {
  readonly from: number;
  readonly items: readonly Candidate[];
  /** What the items' `match` is ranked against: the word as typed to the cursor. */
  readonly typed: string;
  readonly to: number;
}

export interface CommandLineOptions {
  /** How the app's own modules are imported, as `main()` is told. */
  importModule?: (url: string) => Promise<unknown>;
  /** How long to wait on a command before importing it. Defaults to {@link PAUSE_MS}. */
  pause?: number;
  /** How long a `complete` source is waited on. Defaults to {@link COMPLETE_TIMEOUT_MS}. */
  timeout?: number;
  /** The schema, with whatever the REPL added to it. */
  schema: Schema;
  /**
   * The session the REPL's own commands act on, which adds them to the root the
   * line is read against: no parse runs over that root, so the `beforeParse`
   * hook {@link withReplCommands} adds them with never fires there.
   */
  session?: ReplSession;
}

/** A command tree a line is read against, built once per session. */
export interface CommandLine {
  /**
   * Completes the word under the cursor, waiting on any module the line names.
   *
   * Answers at once where nothing has to be loaded, which is what lets the popup
   * draw on the same frame as the key.
   */
  complete(
    line: string,
    cursor: number,
    signal: AbortSignal
  ): Completion | undefined | Promise<Completion | undefined>;
  /** Reads a line against what is loaded now. */
  read(line: string, cursor: number): Reading;
  /**
   * The values the slot under the cursor takes, when a `complete` source supplies
   * them -- which is what a shell script asks the app for, since a script cannot
   * call one. Waits on the modules the line names, and answers `undefined` where
   * the slot has no source, so that the script offers what it was written with.
   * Inside a mounted sigil extension it answers whatever the cursor could be, a
   * source's values included, since the script has nothing of the extension's own
   * to offer. Never rejects: a source that fails offers nothing of its own.
   */
  values(
    line: string,
    cursor: number,
    signal: AbortSignal
  ): Promise<readonly Suggestion[] | undefined>;
  /** The root the line is read from. */
  readonly root: InternalCommand;
  /**
   * Where the cursor is, from what is loaded now: the chain, the slot, the usage,
   * and the command whose module has to be read before it can say more.
   */
  place(line: string, cursor: number): LinePlace;
  /** Loads a pending command after the pause; settles when it is in the tree or broken. */
  wait(pending: Pending, signal: AbortSignal): Promise<void>;
}

/**
 * Builds the root the line is read against and returns its reader.
 *
 * The root is `parse()`'s own -- `initRootCommand()` and then
 * `registerParserOwned()` -- so `help`, `--help`, `--version` and `completion`
 * are in it exactly where a run would have them.
 *
 * @param opts - The schema, and how to import.
 * @returns The reader.
 */
export async function openCommandLine(opts: CommandLineOptions): Promise<CommandLine> {
  const { importModule, schema } = opts;
  const pause = opts.pause ?? PAUSE_MS;
  const { timeout } = opts;
  // what a tree is gated by is settled once, here: the run this is opened under, or the declared
  // defaults and the list variable where there is none, which is what a line then reads. A command is loaded when a word asks for it, long after the
  // call that opened this has left its own slot, and a load with no store in force would
  // admit every declaration there is
  // and the run's only where it is this schema's: a host that declares other features answers
  // none of these, and a gate it cannot answer is refused rather than guessed
  const held = currentFeatures();
  const features = holdsAll(held, schema) ?? environmentFeatures(schema);
  const imports = <T>(body: () => Promise<T>): Promise<T> =>
    runInFeatures(features, () =>
      withModuleImports(() => {
        useModuleImporter(importModule);
        return body();
      })
    );

  const root = await imports(async () => {
    const cmd = await initRootCommand(schema);
    await registerParserOwned(cmd, schema);
    if (opts.session !== undefined) {
      await addReplCommands(cmd, opts.session);
    }
    return cmd;
  });

  /** A load in flight or done, per placeholder, so many asks make one. */
  const loads = new Map<InternalCommand, Promise<void>>();
  /** What a placeholder loaded to, for where `replace()` left it alone. */
  const loaded = new Map<InternalCommand, InternalCommand>();
  /** Placeholders whose module threw. */
  const broken = new Set<InternalCommand>();

  /**
   * The command a registry entry is for the walk, or why it is not one yet.
   *
   * An inline command has no module, so it is read as declared, without a load:
   * its registry and its options are already whole. What that skips is a
   * `subcommandLoaded` hook replacing it, which the run still fires.
   */
  function settled(child: InternalCommand): InternalCommand | 'broken' | 'pending' {
    const internal = child[Internal];
    if (internal.loaded || !(internal.load || internal.path || internal.dir)) {
      return loaded.get(child) ?? child;
    }
    return broken.has(child) ? 'broken' : 'pending';
  }

  function load(pending: Pending): Promise<void> {
    const { child, parent } = pending;
    let running = loads.get(child);
    if (running === undefined) {
      running = imports(() => loadCommand(child, parent)).then(
        (cmd) => {
          if (cmd !== child) {
            parent[Internal].commands.replace(child, cmd);
          }
          loaded.set(child, cmd);
        },
        (error: unknown) => {
          // the run reports it, with the run's words; a popup has nowhere to
          broken.add(child);
          // a module behind a feature that is off is a command that is not there
          if (error instanceof GatedOffError && error.command === child) {
            parent[Internal].commands.remove(child);
          }
          log(`Could not load "${child.name}" to complete it: ${errorMessage(error)}`);
        }
      );
      loads.set(child, running);
    }
    return running;
  }

  async function wait(pending: Pending, signal: AbortSignal): Promise<void> {
    if (!loads.has(pending.child)) {
      await sleep(pause, signal);
      if (signal.aborted) {
        return;
      }
    }
    await load(pending);
  }

  function read(line: string, cursor: number): Reading {
    const at = wordAt(line, cursor);
    const before = splitWords(line)
      .words.filter((word) => word.end < at.start)
      .map((word) => word.value);

    const chain: InternalCommand[] = [root];
    let pending: Pending | undefined;
    let stopped = false;
    let positional = 0;
    let terminated = false;
    /** The valued option the word before the cursor left waiting for its value. */
    let waiting: InternalOption | undefined;

    for (let i = 0; i < before.length && !stopped; i++) {
      const word = before[i] as string;
      if (terminated) {
        continue;
      }
      if (word === '--') {
        terminated = true;
        continue;
      }
      if (optionLikeRE.test(word)) {
        const eq = word.indexOf('=');
        const option = findOption(chain, eq > 0 ? word.slice(0, eq) : word);
        if (option !== undefined && !option[Internal].isFlag && eq < 0) {
          const next = before[i + 1];
          if (next === undefined) {
            waiting = option;
          } else if (!(optionLikeRE.test(next) && findOption(chain, next))) {
            // taken, so it is never read as a word of its own: a value that
            // spells a command name does not then match the command
            i++;
          }
        }
        continue;
      }
      const found = chain[0]![Internal].commands.find(word);
      if (found === undefined) {
        positional++;
        continue;
      }
      const cmd = settled(found);
      if (cmd === 'pending') {
        pending = { child: found, parent: chain[0]! };
        stopped = true;
      } else if (cmd === 'broken') {
        stopped = true;
      } else {
        chain.unshift(cmd);
        // the rest of the line is the command's own, as it is to a parse: the
        // host reads nothing after the name, so it offers nothing there either
        if (cmd.passthrough === true) {
          terminated = true;
        }
      }
    }

    const leaf = chain[0]!;
    let fallback: InternalCommand | undefined;
    const declared = leaf[Internal].commands.default;
    if (!stopped && declared !== undefined && !declared.hidden) {
      const cmd = settled(declared);
      if (cmd === 'pending') {
        pending ??= { child: declared, parent: leaf };
      } else if (cmd !== 'broken' && !cmd.hidden) {
        fallback = cmd;
      }
    }
    const options = fallback ? [...chain, fallback] : chain;

    let slot: Slot;
    if (stopped && pending === undefined) {
      // past a command that could not load there is nothing to say
      slot = { kind: 'extra' };
    } else if (terminated) {
      slot = { kind: 'extra' };
    } else if (
      waiting !== undefined &&
      !(optionLikeRE.test(at.value) && findOption(options as InternalCommand[], at.value))
    ) {
      slot = { kind: 'value', option: waiting, prefix: '' };
    } else if (at.quote === undefined && at.before.startsWith('-')) {
      const eq = at.before.indexOf('=');
      const named = findOption(
        options as InternalCommand[],
        eq > 0 ? at.before.slice(0, eq) : at.value
      );
      slot =
        eq > 0 && named !== undefined && !named[Internal].isFlag
          ? { kind: 'value', option: named, prefix: at.before.slice(0, eq + 1) }
          : { kind: 'option', option: named };
    } else {
      // the positionals belong to the command that will run: the default, where
      // the line names no subcommand of a parent that has one
      const args = (fallback ?? leaf)[Internal].args;
      const last = args.at(-1);
      slot = { kind: 'word', arg: args[positional] ?? (last?.multiple ? last : undefined) };
    }

    return { at, chain, options, pending, slot, words: before };
  }

  /**
   * The declaration whose source supplies the slot's values, when one does.
   *
   * @param slot - What the cursor is on.
   * @returns The option or the argument, or nothing.
   */
  function sourced(slot: Slot): InternalOption | InternalArgument | undefined {
    const decl = slot.kind === 'value' ? slot.option : slot.kind === 'word' ? slot.arg : undefined;
    return decl !== undefined && hasSource(decl) ? decl : undefined;
  }

  /**
   * Asks the slot's source, when it has one.
   *
   * @param reading - The line, read.
   * @param signal - Aborts when the answer is no longer wanted.
   * @returns The values to offer, or `undefined` where the slot has no source.
   */
  function ask(reading: Reading, signal: AbortSignal): Promise<readonly Suggestion[] | undefined> {
    const { slot } = reading;
    const decl = sourced(slot)!;
    return valuesAt(decl, {
      signal,
      timeout,
      typed:
        slot.kind === 'value' ? reading.at.before.slice(slot.prefix.length) : reading.at.before,
      words: reading.words,
    });
  }

  /**
   * What the slot's source said, when it has one and has been asked; and otherwise
   * what the declaration lists, which is the same answer for a slot with no source
   * and the fallback for one whose source failed.
   */
  function valuesIn(
    slot: Slot,
    decl: InternalOption | InternalArgument,
    asked?: readonly Suggestion[]
  ): readonly Suggestion[] {
    return (
      (sourced(slot) === decl ? asked : undefined) ??
      valuesFor(decl.type, decl.choices)?.map((value): Suggestion => ({ value })) ??
      []
    );
  }

  /**
   * Whether the line is somewhere nothing is offered: under a hidden command, or at a
   * hidden option's value. A hidden command is not listed and nothing under it is, which
   * is how the baked-in script treats one -- and a line can still name it, so the walk is
   * in it. Asked before a source is, so that nothing the line cannot show is run. The root
   * is not counted: it is the app, whatever its declaration says.
   *
   * @param reading - The line, read.
   * @returns Whether the answer is nothing.
   */
  function silenced(reading: Reading): boolean {
    const { slot } = reading;
    return (
      reading.chain.slice(0, -1).some((cmd) => cmd.hidden) ||
      (slot.kind === 'value' && slot.option.hidden === true)
    );
  }

  /**
   * Everything the word under the cursor could be, as the shell script has it: every
   * spelling and every listed token rather than the one a menu would show, and no
   * quoting, since the script quotes what it inserts. The app's answer for a mounted
   * extension (SIG-1026), where the script holds nothing of what the extension declares.
   *
   * What each kind of slot offers is what the baked-in script offers at the same
   * slot, so an extension is completed the way the app's own commands are: option
   * spellings for a dashed word, an option's values after it, and otherwise the
   * subcommands and the positional's values.
   *
   * @param reading - The line, read, with everything it names loaded.
   * @param asked - What the slot's source said, when it has one.
   * @returns The candidates, unfiltered by what was typed, which is the script's to do.
   */
  function everything(reading: Reading, asked?: readonly Suggestion[]): Suggestion[] {
    const { slot } = reading;
    const out: Suggestion[] = [];
    if (slot.kind === 'extra' || silenced(reading)) {
      return out;
    }
    if (slot.kind === 'value') {
      return [...valuesIn(slot, slot.option, asked)];
    }
    if (slot.kind === 'option') {
      // `--flag=` is a word the script reads as a value, and a flag or an undeclared
      // option has none to offer: spellings would be inserted after the `=`
      if (reading.at.before.includes('=')) {
        return out;
      }
      for (const option of optionsOf(reading.options)) {
        for (const spelling of option.spellings) {
          out.push(
            option.desc === undefined
              ? { value: spelling }
              : { description: option.desc, value: spelling }
          );
        }
      }
      return out;
    }
    const leaf = reading.chain[0]!;
    for (const child of sortedChildren(leaf)) {
      const offered = offeredChild(leaf, child);
      const desc = oneLine(child.desc);
      for (const token of offered?.listed ?? []) {
        out.push(desc === undefined ? { value: token } : { description: desc, value: token });
      }
    }
    if (slot.arg !== undefined) {
      out.push(...valuesIn(slot, slot.arg, asked));
    }
    return out;
  }

  function candidates(
    reading: Reading,
    cursor: number,
    asked?: readonly Suggestion[]
  ): Completion | undefined {
    const { at, slot } = reading;
    if (slot.kind === 'extra') {
      return undefined;
    }

    const typed = slot.kind === 'value' ? at.before.slice(slot.prefix.length) : at.before;
    const undashed = (text: string): string => text.replace(/^-+/, '');
    const quote = slot.kind === 'value' && slot.prefix !== '' ? undefined : at.quote;
    const prefix = slot.kind === 'value' ? slot.prefix : '';
    const items: Candidate[] = [];
    const add = (token: string, hint?: string, match: string = token): void => {
      items.push({ hint, label: token, match, value: prefix + inserted(token, quote) });
    };

    const valuesOf = (decl: InternalOption | InternalArgument): readonly Suggestion[] =>
      valuesIn(slot, decl, asked);

    if (slot.kind === 'value') {
      for (const { description, value } of valuesOf(slot.option)) {
        add(value, description);
      }
    } else if (slot.kind === 'option') {
      for (const option of optionsOf(reading.options)) {
        const spelling = spellingFor(option, typed);
        add(spelling, option.desc, undashed(spelling));
      }
    } else {
      const leaf = reading.chain[0]!;
      for (const child of sortedChildren(leaf)) {
        const offered = offeredChild(leaf, child);
        if (offered === undefined || offered.listed.length === 0) {
          continue;
        }
        // one row per command: the name, or the published alias the typed word
        // begins and the name does not, so `rm` still completes to `rm`
        const token =
          offered.listed.find((spelling) => spelling.startsWith(typed) && typed !== '') ??
          offered.listed[0]!;
        add(token, oneLine(child.desc));
      }
      if (slot.arg !== undefined) {
        for (const { description, value } of valuesOf(slot.arg)) {
          add(value, description);
        }
      }
    }

    // to the cursor: what follows it stays, as readline leaves it
    return {
      from: at.from,
      items,
      to: cursor,
      typed: slot.kind === 'option' ? undashed(typed) : typed,
    };
  }

  function complete(
    line: string,
    cursor: number,
    signal: AbortSignal
  ): Completion | undefined | Promise<Completion | undefined> {
    const reading = read(line, cursor);
    if (reading.pending === undefined) {
      return finish(reading, cursor, signal);
    }
    return (async () => {
      let next = reading;
      while (next.pending !== undefined) {
        await wait(next.pending, signal);
        if (signal.aborted) {
          return undefined;
        }
        next = read(line, cursor);
      }
      return finish(next, cursor, signal);
    })();
  }

  /**
   * The candidates once the line is read: at once where nothing has to be asked,
   * and after the slot's source where one supplies the values.
   */
  function finish(
    reading: Reading,
    cursor: number,
    signal: AbortSignal
  ): Completion | undefined | Promise<Completion | undefined> {
    if (sourced(reading.slot) === undefined) {
      return candidates(reading, cursor);
    }
    return ask(reading, signal).then((asked) =>
      signal.aborted ? undefined : candidates(reading, cursor, asked ?? [])
    );
  }

  async function values(
    line: string,
    cursor: number,
    signal: AbortSignal
  ): Promise<readonly Suggestion[] | undefined> {
    let reading = read(line, cursor);
    while (reading.pending !== undefined) {
      await wait(reading.pending, signal);
      if (signal.aborted) {
        return undefined;
      }
      reading = read(line, cursor);
    }
    // a mounted sigil extension is the app's to answer for whole: the script holds
    // nothing of what it declares, so it asks at every word at or below its name. One
    // that failed to load is not in the chain and has no answer, which is the script's
    // files -- completing nothing, and printing nothing (SIG-1026)
    if (reading.chain.some((cmd) => cmd[Internal].extension?.kind === 'sigil')) {
      if (silenced(reading)) {
        return [];
      }
      const asked = sourced(reading.slot) === undefined ? undefined : await ask(reading, signal);
      return signal.aborted ? undefined : everything(reading, asked);
    }
    return sourced(reading.slot) === undefined ? undefined : ask(reading, signal);
  }

  function place(line: string, cursor: number): LinePlace {
    if (line.trim() === '') {
      return { chain: [root], value: false };
    }
    const reading = read(line, cursor);
    const { at, slot } = reading;
    let { pending } = reading;
    let chain = reading.chain;

    // the word the cursor is in names a command: the footer is about that one,
    // which is how it follows the line as the command is typed
    let onName = false;
    if (slot.kind === 'word' && at.value !== '' && pending === undefined) {
      const found = chain[0]![Internal].commands.find(at.value);
      if (found !== undefined) {
        const cmd = settled(found);
        if (cmd === 'pending') {
          pending = { child: found, parent: chain[0]! };
        } else if (cmd !== 'broken') {
          chain = [cmd, ...chain];
          onName = true;
        }
      }
    }

    const target = chain[0]!;
    if (chain.length === 1 && target[Internal].args.length === 0 && !target.run) {
      // the root of an app that is all subcommands, with none named yet
      return { chain, pending, value: false };
    }

    const optionChain = onName ? chain : reading.options;
    const reachable = optionsOf(optionChain);
    const children = sortedChildren(target).filter((child) => offeredChild(target, child));
    const optional = commandSlotIsOptional({
      defaultChild: target[Internal].commands.default !== undefined,
      runnable: typeof target.run === 'function',
    });
    const args = (
      !onName && reading.options.length > reading.chain.length
        ? (reading.options.at(-1) as InternalCommand)
        : target
    )[Internal].args;
    const onOption = !onName && (slot.kind === 'option' || slot.kind === 'value');
    const onArg = !onName && slot.kind === 'word' ? slot.arg : undefined;

    const parts: UsagePart[] = [];
    const path = chain
      .slice(0, -1)
      .reverse()
      .map((cmd) => cmd.name);
    if (path.length > 0) {
      parts.push({ current: false, text: path.join(topicSeparator(schema)) });
    }
    // the rule `--help` asks, so a command that claims the rest of argv is not
    // promised the options of the commands above it (SIG-1464)
    const takesOptions = usageTakesOptions({
      contributed: false,
      inherited: reachable.length > 0,
      own: optionsOf([target]).length > 0,
      passthrough: target.passthrough === true,
    });
    if (takesOptions) {
      parts.push({ current: onOption, text: __`[options]` });
    }
    if (children.length > 0) {
      parts.push({ current: false, text: optional ? __`[command]` : __`<command>` });
    }
    for (const arg of args) {
      parts.push({ current: arg === onArg, text: argSpelling(arg) });
    }

    let detail: Usage['detail'];
    const option =
      slot.kind === 'value' ? slot.option : slot.kind === 'option' ? slot.option : undefined;
    if (onOption && option !== undefined) {
      const described = reachable.find((entry) =>
        entry.spellings.some(
          (spelling) => option[Internal].long.has(spelling) || option[Internal].short.has(spelling)
        )
      );
      if (described !== undefined) {
        detail = {
          desc: described.desc,
          label: described.spellings.join(', '),
        };
      }
    } else if (onArg !== undefined) {
      detail = { desc: oneLine(onArg.desc), label: argSpelling(onArg) };
    }

    return {
      argument: onArg,
      chain,
      option: onOption ? option : undefined,
      pending,
      usage: { desc: oneLine(target.desc), detail, parts },
      value: !onName && slot.kind === 'value',
    };
  }

  return { complete, place, read, root, values, wait };
}

/**
 * The spelling of an option to offer for what is typed: the one the word begins,
 * so `-v` completes `-v`, and otherwise its first, which is a long one.
 *
 * @param option - The option, as a menu sees it.
 * @param typed - The word as typed.
 * @returns The spelling.
 */
function spellingFor(option: CompletionOption, typed: string): string {
  return (
    (typed.length > 1
      ? option.spellings.find((spelling) => spelling.startsWith(typed))
      : undefined) ?? option.spellings[0]!
  );
}

/**
 * A token as it goes into the line: quoted for where the cursor is, the quote
 * closed, and a space after it -- a completed word is a finished word, which is
 * what bash does for a command, and the space is in the value so that the REPL's
 * Tab rule sees it like any other character.
 *
 * @param token - The token.
 * @param quote - The quote the word opened with and the cursor is inside, if any.
 * @returns The text.
 */
function inserted(token: string, quote: WordQuote | undefined): string {
  if (quote === undefined) {
    return `${quoteWord(token)} `;
  }
  return `${quoteWord(token, quote)}${quote === "$'" ? "'" : quote} `;
}

/**
 * Waits, or stops waiting when the signal aborts.
 *
 * @param ms - How long.
 * @param signal - What cuts it short.
 */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || ms <= 0) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

export { hosted, isHosted } from './hosted.js';

/** What the REPL's own commands need of the session they are in. */
export interface ReplSession {
  /** Ends the session once the command that asked returns. */
  exit(): void;
  /** The lines entered so far, oldest first. */
  history(): readonly string[];
}

/**
 * A copy of the schema whose root also has the REPL's own commands: `exit`,
 * with `quit` as its alias, and `history [count]`. `help` is the parser's.
 *
 * Real commands, added to the root's registry by a wrapped `beforeParse` hook --
 * which fires once the parser has added `help` and `completion` and before argv
 * is walked -- so they complete, show their usage and answer `--help` like
 * everything else. They are added only under a name the app left free, asked of
 * `find()`, which answers for aliases too: the app's own `exit` or `history`
 * wins, the way an app's own `completion` keeps `registerCompletion()` from
 * adding one. Where the app has a `quit` and no `exit`, `exit` is added alone,
 * and the other way round.
 *
 * The app's own `beforeParse` runs first, so a command it adds is the app's
 * too. A hook that is not a function is left where it is for `parse()` to
 * refuse, in `parse()`'s words.
 *
 * @param schema - The app's schema, which is not written to.
 * @param session - The session the commands act on.
 * @returns The copy.
 */
export function withReplCommands(schema: Schema, session: ReplSession): Schema {
  // an invalid `hooks` is left for `parse()` to refuse, in its words: a spread
  // turns `5` and `[]` into `{}` (SIG-949)
  if (refusedHooks(schema.hooks)) {
    return schema;
  }
  const own = schema.hooks?.beforeParse;
  if (own !== undefined && typeof own !== 'function') {
    return schema;
  }
  return {
    ...schema,
    hooks: {
      ...schema.hooks,
      async beforeParse(state: ParseState): Promise<void> {
        await own?.(state);
        await addReplCommands(state.contexts.at(-1) as InternalCommand, session);
      },
    },
  };
}

/**
 * Adds the REPL's commands under whichever of their names are free.
 *
 * @param root - The root command.
 * @param session - The session they act on.
 */
async function addReplCommands(root: InternalCommand, session: ReplSession): Promise<void> {
  const { commands } = root[Internal];
  const leave = ['exit', 'quit'].filter((name) => commands.find(name) === undefined);
  if (leave.length > 0) {
    const cmd = await initCommand({
      desc: __`Leave the REPL`,
      // a name string rather than the `alias` property, because `quit` is one to
      // publish: help and the popup list a name-string alias and not a property one
      name: leave.join(', '),
      run(): void {
        session.exit();
      },
    });
    cmd[Internal].builtIn = true;
    commands.add(cmd);
  }

  if (commands.find('history') === undefined) {
    const cmd = await initCommand({
      args: [{ desc: __`How many of the newest to list`, name: '[count]', type: 'int' }],
      desc: __`List the lines entered so far`,
      name: 'history',
      run(state: ParseState): void {
        writeOut(historyLines(session.history(), state.argv.count as number | undefined));
      },
    });
    cmd[Internal].builtIn = true;
    commands.add(cmd);
  }
}

/**
 * The history as `history` prints it: numbered from the oldest, as bash does,
 * with a line of a multiline entry under the first and every piece escaped --
 * the file is the user's and another process's, so what it holds is not trusted
 * to be inert.
 *
 * @param entries - The lines, oldest first.
 * @param count - How many of the newest to list, or all of them.
 * @returns The text, a line per row, or nothing for an empty history.
 */
export function historyLines(entries: readonly string[], count?: number): string {
  const shown = count === undefined ? entries : entries.slice(entries.length - Math.max(0, count));
  const first = entries.length - shown.length + 1;
  const width = String(entries.length).length;
  const indent = ' '.repeat(width + 2);
  return shown
    .map((entry, i) => {
      const lines = entry.split('\n').map((piece) => escapeControls(piece));
      return `${String(first + i).padStart(width)}  ${lines.join(`\n${indent}`)}\n`;
    })
    .join('');
}
