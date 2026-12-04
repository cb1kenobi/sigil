/**
 * A prompt's key table, in a module that imports no prompt.
 *
 * `prompt.ts` held it, and the REPL builds its own key table the same way and
 * wanted nothing else a prompt does, so `repl()` and `commandRepl()` loaded `run()`
 * and the line engine to get a map from a key to a function (SIG-774).
 * `prompt.ts` re-exports every name, so `PromptKeys` is one type and `promptKeys()`
 * one function from either path.
 */

import {
  type BindingHelp,
  type BindingInfo,
  formatKey,
  type Key,
  type KeyPattern,
  parseKeys,
} from '../input/index.js';
import { State, untrack } from '../signals/index.js';
import type { KeyHelpSource } from './key-help.js';

/** What a footer lists a prompt key as: fixed, or read again whenever the footer is. */
export type PromptKeyHelp = BindingHelp | (() => BindingHelp | undefined);

/**
 * The keys a prompt answers by name, each with what its footer says about it.
 *
 * The prompt's own key table rather than bindings on the router, and that is the
 * decision SIG-205 records under "The built-in prompts draw the footer": a
 * borrowed router belongs to the app, whose described keys would be a false
 * statement under a prompt that swallows every key, and dispatch stays the one
 * function binding `run()` makes, so Ctrl-C, `claims()` and the one-key queue are
 * what they were. It is a {@link KeyHelpSource}, which is the whole of what the
 * footer asks of a router.
 */
export interface PromptKeys<R> extends KeyHelpSource {
  /**
   * Answers a key, and lists it unless `help` is absent or says nothing.
   *
   * A key is matched the way the router matches one -- by its canonical spelling,
   * modifiers and all -- so `up` is not `shift+up`. The first one registered wins.
   *
   * @param keys - One key, as `bind()` spells it, or a pattern for a key built at
   *   run time.
   * @param run - What it does.
   * @param help - What the footer says, or a function asked each time it is read.
   */
  on(keys: string | KeyPattern, run: (k: Key) => R, help?: PromptKeyHelp): void;
  /** The handler a key is bound to, if any. */
  match(k: Key): ((k: Key) => R) | undefined;
  /** Asks the footer to read the help again, after a state a help function reads has moved. */
  refresh(): void;
}

/**
 * Builds an empty {@link PromptKeys}.
 *
 * @returns The table.
 */
export function promptKeys<R>(): PromptKeys<R> {
  const entries: { help: PromptKeyHelp | undefined; run: (k: Key) => R; spec: string }[] = [];
  const revision = new State(0);

  return {
    bindings(): readonly BindingInfo[] {
      revision.get();
      const out: BindingInfo[] = [];
      for (const entry of entries) {
        const help = typeof entry.help === 'function' ? entry.help() : entry.help;
        if (help === undefined || help.description === '') {
          continue;
        }
        out.push(
          Object.freeze({
            description: help.description,
            group: help.group,
            keys: entry.spec,
            priority: Number.isFinite(help.priority) ? (help.priority as number) : 0,
            scope: undefined,
          })
        );
      }
      return out;
    },

    match(k: Key): ((k: Key) => R) | undefined {
      const spec = formatKey(k);
      return entries.find((entry) => entry.spec === spec)?.run;
    },

    // untracked, whole: called from inside effects, which a read of the revision
    // it bumps would subscribe to their own write (SIG-306, `src/signals/AGENTS.md`)
    on(keys: string | KeyPattern, run: (k: Key) => R, help?: PromptKeyHelp): void {
      untrack(() => {
        let pattern: KeyPattern;
        if (typeof keys === 'string') {
          const patterns = parseKeys(keys);
          // a prompt reads one key at a time, so a sequence is a binding that could
          // never be matched -- refused where it is written, like the router's own
          if (patterns.length !== 1) {
            throw new TypeError(`A prompt key is one key, not a sequence: "${keys}"`);
          }
          pattern = patterns[0] as KeyPattern;
        } else {
          pattern = keys;
        }
        entries.push({ help, run, spec: formatKey(pattern) });
        revision.set(revision.get() + 1);
      });
    },

    refresh(): void {
      untrack(() => revision.set(revision.get() + 1));
    },
  };
}
