/**
 * The key-sequence matcher: a pending sequence, its deadline, and the step that
 * offers a key to the trie.
 *
 * `sequence.ts` is the grammar and the trie, and says nothing about time. This is
 * the half that does: which node a half-entered sequence has reached, the one
 * timer that waits on an ambiguous node, and the order a key is offered in. It was
 * seven inner functions of `createInput()` sharing `let`s with everything
 * else the router does (SIG-398), which made the one thing that is subtle -- when
 * a key commits, cancels or continues -- testable only through a whole router
 * with a stream behind it.
 *
 * What it needs from the router is three things and nothing else, and they are
 * the whole of its context, bar the deadline it is told to wait: whether the router has stopped, which is asked after
 * every handler a sequence runs; the wrapper a timer's callback goes through, so
 * a throw nothing awaits reaches `onError`; and where a throw from a handler goes.
 * It is handed them rather than reading them off a closure, which is what makes
 * a matcher buildable with a literal `Key` and a fake timer.
 *
 * ```js
 * const matcher = createSequenceMatcher({ failed, stopped: () => false, timed: (run) => run });
 * matcher.bind(parseKeys('g g'), () => console.log('gg'));
 * matcher.step(key('g')); // true: claimed, and pending
 * ```
 */

import type { Key } from '../components/keys.js';
import { State } from '../signals/index.js';
import { MAX_TIMER_DELAY } from '../util/timer.js';
import {
  addBinding,
  createTrie,
  formatKey,
  type KeyPattern,
  type SequenceHandler,
  type SequenceNode,
} from './sequence.js';

/**
 * How long a key that is both a binding and a prefix waits to find out which.
 *
 * The same shape as `ESCAPE_TIMEOUT` and **ten times the number**, because the
 * asymmetry points the other way. That one waits for *bytes from a terminal*,
 * which arrive in microseconds unless the link is slow, and its failures are
 * "too short types a stray character into somebody's answer, too long makes
 * Escape feel late". This waits for *a human finger*, which is two orders of
 * magnitude slower, and its failures are: too short and a deliberate `g g` fires
 * `g` twice -- the silent wrong action, which is the half that one is written to
 * protect against -- while too long makes a bound `g` feel broken, which is the
 * annoyance half. Fifty milliseconds would fire `g` twice for essentially
 * everybody, so the trade is taken in the direction that does not act wrongly.
 *
 * Five hundred rather than a number fitted to anything: vim's `timeoutlen` is
 * documented at 1000ms and Emacs waits indefinitely, so those are the two poles,
 * and this sits between them. It only ever arises where an app bound **both** a
 * key and a sequence starting with it, which is the app choosing the ambiguity
 * -- so `InputOptions.sequenceTimeout` is how an app that knows its own bindings
 * picks. A node that is a prefix and *not* a binding waits with no deadline at
 * all, which is Emacs' answer and the right one: there is nothing to disambiguate
 * and any key that does not continue the sequence already cancels it.
 */
export const SEQUENCE_TIMEOUT: number = 500;

/**
 * What the matcher asks of the router that owns it.
 *
 * Each is a question or a hand-off that was a closure variable of
 * `createInput()`, written down so that the list of what a sequence depends on
 * is a type rather than a reading of a function.
 */
export interface SequenceContext {
  /**
   * Hands a throw from a sequence's deadline to the router's `onError`, or lets it
   * go on as it was. Only the deadline needs it: a handler reached from a key
   * throws back through the key's own entry.
   */
  failed(error: unknown): void;
  /**
   * How long an exact match that is also a prefix waits, as the app passed it.
   * Anything that is not a finite number at or above zero falls back to
   * `SEQUENCE_TIMEOUT`, and a finite one past `MAX_TIMER_DELAY` is clamped to it.
   */
  sequenceTimeout?: number;
  /** Whether the router has been stopped, which is asked after every handler. */
  stopped(): boolean;
  /** Wraps the callback a timer will run, so a throw nothing awaits has somewhere to go. */
  timed(run: () => void): () => void;
}

/** A pending sequence over a trie of bindings. */
export interface SequenceMatcher {
  /**
   * Adds a binding to the trie.
   *
   * @param patterns - The keys, in order.
   * @param handler - What to run once all of them have been pressed.
   * @returns Removes the binding, and prunes what it leaves empty.
   */
  bind(patterns: readonly KeyPattern[], handler: SequenceHandler): () => void;
  /** Throws the pending sequence away, timer and all. */
  clear(): void;
  /** The keys of the pending sequence, for a status line to render. */
  readonly sequence: State<readonly Key[]>;
  /**
   * Offers a key to the trie, after every function binding has seen it.
   *
   * @param key - The key.
   * @returns Whether the sequence machinery claimed it.
   */
  step(key: Key): boolean;
}

/**
 * Builds a matcher with a trie of its own and nothing pending.
 *
 * @param context - What the router lends it.
 * @returns The matcher.
 */
export function createSequenceMatcher(context: SequenceContext): SequenceMatcher {
  const { failed, timed } = context;
  const trie = createTrie();

  /**
   * The empty sequence, shared so that clearing one that is already clear is not
   * a write.
   *
   * `State.set()` compares with `Object.is`, so a fresh `[]` each time would be a
   * change each time -- and every key that cancels nothing would ask for a frame
   * to redraw a status line that has not moved. Frozen for the reason every
   * initial value in the property table is: `readonly` is a TypeScript fiction at
   * run time, and one caller splicing what the signal published rewrites what
   * every reader of it sees.
   */
  const NO_KEYS: readonly Key[] = Object.freeze([]);

  const sequence = new State<readonly Key[]>(NO_KEYS);

  /** The node a pending sequence has reached, or nothing pending. */
  let node: SequenceNode | undefined;

  /** The keys that got it there, which is what the signal publishes. */
  let entered: readonly Key[] = NO_KEYS;

  let seqTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * How long an exact match that is also a prefix waits.
   *
   * A value that is not a finite number at or above zero falls back, which is
   * the typewriter's own rule: `Infinity >= 0` is true and node reads a delay
   * past 2^31-1 as 1, so honouring one asks for "never" and gets "at once". And
   * a *finite* number past that ceiling is the same trap one step along, so it
   * is clamped to `MAX_TIMER_DELAY` rather than thrown away: a caller who wrote
   * one meant "as long as possible", and the longest delay there is the nearest
   * answer, where falling back to the default would be *shorter* than what they
   * asked for.
   */
  const waitFor =
    typeof context.sequenceTimeout === 'number' &&
    Number.isFinite(context.sequenceTimeout) &&
    context.sequenceTimeout >= 0
      ? Math.min(context.sequenceTimeout, MAX_TIMER_DELAY)
      : SEQUENCE_TIMEOUT;

  /**
   * Whether a node is still hanging off the trie.
   *
   * `parent` is never cleared by a prune -- only the parent's entry for the
   * child is -- so a walk up the links reaches the root from a node that was
   * unbound. What says it is still there is the parent still naming it.
   */
  function reaches(from: SequenceNode): boolean {
    let at: SequenceNode = from;
    while (at.parent) {
      if (at.parent.children.get(at.spec) !== at) {
        return false;
      }
      at = at.parent;
    }
    return at === trie;
  }

  function clearSeqTimer(): void {
    if (seqTimer !== undefined) {
      clearTimeout(seqTimer);
      seqTimer = undefined;
    }
  }

  /** Throws the pending sequence away, timer and all. */
  function clearSequence(): void {
    clearSeqTimer();
    node = undefined;
    entered = NO_KEYS;
    sequence.set(NO_KEYS);
  }

  /**
   * Runs the bindings a completed sequence reached.
   *
   * The pending state is reset by the caller **before** this runs, which is the
   * order `Show` already keeps for a different reason: a handler that moves the
   * focus -- and moving the focus is what invalidates a pending sequence -- must
   * not be clearing state the sequence it completed had already left behind, and
   * a handler that feeds more keys has to start from a clean one.
   *
   * Over a copy and a membership check, which is the rule every handler set here
   * follows: a sequence whose handler rebinds the same sequence does not hand it
   * that very completion, and one that unbinds itself is not called twice.
   *
   * @param target - The node that was reached.
   * @param keys - What was pressed to reach it.
   */
  function fire(target: SequenceNode, keys: readonly Key[]): void {
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const handler of [...target.handlers]) {
      if (!target.handlers.has(handler)) {
        continue;
      }
      handler(keys);
      // the fourth place this is asked, and the ordinary way to reach it is a
      // sequence bound twice whose first handler quits
      if (context.stopped()) {
        return;
      }
    }
  }

  /**
   * Takes a key the trie has a child for.
   *
   * Three shapes, and the third is the only one that waits. A node with no
   * children is an exact match with nothing to disambiguate, so it fires at
   * once. A node with children and no handler is a prefix, which waits with no
   * deadline at all -- there is nothing to decide between, and any key that does
   * not continue it already cancels it. A node with both is the ambiguous case
   * `SEQUENCE_TIMEOUT` is for.
   *
   * `from` is passed rather than read off `entered`, which is what makes this a
   * function of its arguments: the second call site offers a key from the
   * **root**, where the trail has to be empty whatever `entered` holds -- and a
   * handler reached from the commit just above it can have started a sequence of
   * its own by calling `feed()`. Measured on the ambient version: `g` committed,
   * its handler fed a `d`, and the outer `d` was then taken with the inner one
   * already in `entered` -- so one keystroke left a pending `d d` and the `d d`
   * binding fired with **three** keys.
   */
  function take(key: Key, next: SequenceNode, from: readonly Key[]): void {
    clearSeqTimer();
    const keys: readonly Key[] = Object.freeze([...from, key]);

    if (next.children.size === 0) {
      clearSequence();
      fire(next, keys);
      return;
    }

    node = next;
    entered = keys;
    sequence.set(keys);

    if (next.handlers.size > 0) {
      // the node and the keys are captured rather than read back, because the
      // pending state moving is what clears this timer -- so those two cannot
      // part. The **trie** can, which is a thing this comment used to deny: a
      // disposer called while the deadline is running can take the handler off
      // the very node it was armed for, and what is left is a pure prefix, which
      // waits with no deadline at all. So the handlers are asked again on the
      // way out, and firing an empty set there would have thrown the sequence
      // away for nothing. Not unref'd, which matches the key timeout beside it:
      // the router holds stdin resumed for as long as it runs, so it is never
      // the timer keeping the process alive while the router is running, and a
      // key part way through a sequence is a user mid action rather than a probe
      // nobody is awaiting. While it *is* running, which is the clause this
      // used to leave off: `endAll()` deliberately leaves both pending states
      // where they are, so between the stream ending and a `stop()` that never
      // came this can hold the loop for up to one deadline. Bounded, once, and
      // the price of the commit `endAll()` keeps -- where unref'ing would drop
      // that commit in exactly the process that was about to exit anyway
      seqTimer = setTimeout(
        timed(() => {
          seqTimer = undefined;
          if (next.handlers.size === 0) {
            return;
          }
          try {
            clearSequence();
            fire(next, keys);
          } catch (error) {
            failed(error);
          }
        }),
        waitFor
      );
    }
  }

  /**
   * Drops the last key of the pending sequence.
   *
   * Deliberately **not** re-armed even where what is left is a binding as well
   * as a prefix: Backspace is the user editing the sequence, and committing the
   * shorter binding on a deadline after an explicit undo is the opposite of what
   * they asked for.
   */
  function pop(current: SequenceNode): void {
    clearSeqTimer();
    if (entered.length <= 1) {
      clearSequence();
      return;
    }
    // a real node rather than the root, because more than one key got here
    node = current.parent;
    entered = Object.freeze(entered.slice(0, -1));
    sequence.set(entered);
  }

  /**
   * Offers a key to the trie, after every function binding has seen it.
   *
   * **The rule, which is the Ctrl-C guarantee stated positively: a pending
   * sequence claims a key only where the app bound a continuation on it.**
   * Anything else ends the sequence and is then offered from the root, so it
   * reaches the focused element and the Tab default exactly as it would have.
   * Nothing is swallowed that the app did not itself name.
   *
   * Ending it is not discarding it. A key that reached the trie and did not
   * continue the sequence has **answered** the question the deadline was waiting
   * on, so the exact match at the node reached fires on the way past -- `g` bound
   * and `g g` bound, `g` then `x`, means `g`. At the node reached and no further,
   * because committing an ancestor means saying what becomes of the keys after
   * it, which is a typeahead replay rather than a rule. **This paragraph is load
   * bearing**: it was the sentence above on its own for one version, and a body
   * aligned to that sentence is the discarded-keystroke defect back.
   *
   * Escape clears and Backspace pops, and both sit *above* the commit and *under*
   * the claims-a-continuation rule -- a continuation the app explicitly bound on
   * either wins, which is the same call Tab already gets, where a component that
   * wants it keeps it by stopping the event. Above the commit because those two
   * are the user saying "forget it", where a key is the user saying which of the
   * two they meant. Nothing is stuck either way, because a key that does not
   * continue the sequence has already ended it.
   *
   * @param key - The key.
   * @returns Whether the sequence machinery claimed it.
   */
  function sequenceStep(key: Key): boolean {
    // a pending node whose path was unbound while the sequence was part way
    // through is nothing pending, and the disposer cannot say so: `sequence.ts`
    // knows nothing about the router on purpose. Asked here instead, which is a
    // walk of two or three links and only while something is pending
    if (node && !reaches(node)) {
      clearSequence();
    }

    const spec = formatKey(key);

    if (node) {
      const next = node.children.get(spec);
      if (next) {
        take(key, next, entered);
        return true;
      }

      // a modifier makes it a different key, so Alt-Escape is not Escape and
      // `ctrl+h` is not Backspace -- those fall through to the commit below
      if (!key.ctrl && !key.meta && key.name === 'escape') {
        clearSequence();
        return true;
      }
      if (!key.ctrl && !key.meta && key.name === 'backspace') {
        pop(node);
        return true;
      }

      // the sequence is over, and a key that reached the trie and did not
      // continue it has **answered** the question the deadline was waiting on:
      // `g` bound and `g g` bound, `g` then `x`, means `g` -- which is what vim
      // does and the only reading that does not silently lose a keystroke the
      // user deliberately made. The first version discarded it, so a bound `g`
      // fired only if nothing was pressed for half a second.
      //
      // At the node reached and no further. Committing an *ancestor* would mean
      // deciding that the keys after it were spent on nothing and then saying
      // what becomes of them, which is a typeahead replay rather than a rule --
      // so a node with no handler cancels, exactly as before.
      //
      // And Escape and Backspace are above this rather than below it, which is
      // the whole distinction: those are the user saying "forget it", where a
      // key is the user saying which of the two they meant
      const reached = node;
      const keys = entered;
      clearSequence();
      if (reached.handlers.size > 0) {
        fire(reached, keys);
        if (context.stopped()) {
          return true;
        }
      }
    }

    // and then from the root, because a key that ended one sequence may start
    // another: `g` pending with `d d` bound means `d` begins that one rather
    // than being spent on cancelling
    const start = trie.children.get(spec);
    if (start) {
      // from the root, so the trail is empty -- and `entered` is deliberately
      // not what says so: a handler the commit above just ran may have started
      // a sequence of its own
      take(key, start, NO_KEYS);
      return true;
    }

    return false;
  }

  return {
    bind: (patterns, handler) => addBinding(trie, patterns, handler),
    clear: clearSequence,
    sequence,
    step: sequenceStep,
  };
}
