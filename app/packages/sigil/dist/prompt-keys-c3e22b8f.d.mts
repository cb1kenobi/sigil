import { n as Key } from "./keys-fa601273.mjs";
import { G as BindingHelp, mt as KeyPattern } from "./index-3696d4eb.mjs";
import { r as KeyHelpSource } from "./key-help-617fe9bd.mjs";
/** What a footer lists a prompt key as: fixed, or read again whenever the footer is. */
type PromptKeyHelp = BindingHelp | (() => BindingHelp | undefined);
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
interface PromptKeys<R> extends KeyHelpSource {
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
declare function promptKeys<R>(): PromptKeys<R>;
export { PromptKeys as n, promptKeys as r, PromptKeyHelp as t };