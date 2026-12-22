import { diagnostic } from '../util/diagnostic.js';
import { errorMessage } from '../util/error-message.js';
import { escapeControls } from '../util/escape-controls.js';
import { runCrashLine, runSlot, type RunSlot } from '../util/run-slot.js';
import { isSystemError } from '../util/system-error.js';
import { Computed, effectBody, outsideNotify, untrack, Watcher } from './graph.js';
import { refuseAsync } from './raise.js';

/**
 * Runs the queued work. A scheduler decides *when* to call this.
 */
export type Flush = () => void;

/**
 * Asks for `flush` to be called later. Called only on the transition from
 * nothing-queued to something-queued, so a burst of writes asks once.
 *
 * A scheduler may run `flush` synchronously. That is what a frame loop driving
 * its own timing does, and what a test does to assert on exact ordering.
 */
export type Scheduler = (flush: Flush) => void;

/**
 * What a caller may say about an effect it is creating.
 */
export interface EffectOptions {
  /**
   * Hands the disposer to the caller *before* the first run, so that a first run
   * that throws can leave the effect live.
   *
   * An effect whose first run throws has no disposer to give back -- the throw
   * is what `effect()` returns -- and one nothing can dispose must not stay
   * watched, so it is torn down. A caller that has somewhere that will dispose
   * it, and says so by taking the disposer here, is the one case where that is
   * not needed: the effect stays, and runs again when a signal it read before
   * the throw changes, the same as one whose later run throws.
   */
  adopt?: (dispose: () => void) => void;
}

/**
 * Reports an error an effect threw. See `setErrorHandler()`.
 *
 * A handler that throws is skipped rather than raised: the default report writes
 * the effect's error and then the handler's.
 */
export type EffectErrorHandler = (error: unknown) => void;

/**
 * The set an effect created during another effect's body is added to, so that
 * the outer one can dispose them.
 */
type Owner = Set<() => void>;

let currentOwner: Owner | undefined;

/**
 * Whether the innermost thing running is a component body, which is the synchronous
 * call of the component function and nothing it opens a scope for. Set by the
 * renderer through `runAsComponentBody()`, the only way in from outside, and cleared by an
 * effect's body and `unowned()`; read by
 * the bare `effect()` and `resource()`, which refuse to be made there. See "A bare
 * effect() or resource() in a component body throws" in `AGENTS.md`.
 *
 * Cleared for the length of an effect's body and of `unowned()`, so it answers for
 * the code running now and never for a body further out that this was called from.
 */
let inComponentBody = false;

/**
 * Runs a component's function with the signals layer told that a body is running.
 *
 * What lets the layer below the owner tree refuse a bare `effect()` in a component
 * without importing the tree: the renderer says so here, around the one call
 * that is a body, and this layer reads one boolean. Not exported from the entry,
 * like `adoptIntoRun()`, so an app cannot set it.
 *
 * @param fn - The call of the component function.
 * @returns Whatever it returned.
 */
export function runAsComponentBody<T>(fn: () => T): T {
  const previous = inComponentBody;
  inComponentBody = true;
  try {
    return fn();
  } finally {
    inComponentBody = previous;
  }
}

/**
 * Refuses a bare `effect()` or `resource()` made while a component body runs.
 *
 * Both have no owner, so nothing would end one when the component goes: the effect
 * would keep running against a tree that is no longer there. Not exported from
 * the entry; `resource()` calls it for the one it makes.
 *
 * @param name - Which of the two was called, as the message names it.
 */
export function refuseBareInComponent(name: 'effect' | 'resource'): void {
  if (inComponentBody) {
    throw diagnostic(
      Error,
      'SIGIL_BARE_EFFECT_IN_COMPONENT',
      `A bare ${name}() was called while a component body was running: it has no owner, so nothing ends it when the component goes. Use ${name === 'effect' ? 'createEffect()' : 'createResource()'} from @ttylabs/sigil/renderer, or wrap the call in unowned() and call the disposer yourself`
    );
  }
}

/**
 * Whatever a callback returned, if it is a cleanup.
 *
 * An `async` body returns a promise, and storing that as the cleanup means the
 * *next* run calls it and fails with "previous is not a function" -- one run
 * later than the mistake and nowhere near it. An effect cannot be async anyway:
 * tracking stops at the first `await`, because by then the body has returned
 * and something else is evaluating.
 *
 * @param result - What the effect body returned.
 * @returns The cleanup, if there is one.
 */
function asCleanup(result: unknown): (() => void) | undefined {
  if (typeof result === 'function') {
    return result as () => void;
  }

  refuseAsync(result);

  // anything else is ignored rather than refused. `effect(() => count.set(n.get()))`
  // is how this reads at its best, and a concise arrow body returns whatever the
  // last call did -- refusing that would tax the good spelling to catch nothing.
  // A promise is different: it is the one return value that causes a failure
  // somewhere else, one run later
  return undefined;
}

/**
 * An independent set of effects: its own watcher, its own scheduler, its own
 * queue.
 *
 * Independent because the alternative is one global, and a global scheduler is
 * a trap the moment there is more than one thing driving frames -- two canvases
 * with different loops, a library using sigil inside a host that also does, or
 * simply two tests in one file where the first leaves a scheduler that never
 * ran and the second is dead before it starts.
 */
export interface Effects {
  /**
   * Runs `fn` now, and again whenever a signal it read has changed.
   *
   * @param fn - What to run. May return a cleanup.
   * @param options - What the caller says about the effect.
   * @returns Disposes the effect, running any pending cleanup.
   */
  effect(fn: () => void | (() => void), options?: EffectOptions): () => void;
  /** Runs every effect that has gone stale, now. */
  flush(): void;
  /**
   * Replaces where an error thrown by an effect goes.
   *
   * A handler that throws is skipped, and the default report writes both its
   * throw and the error it was given.
   *
   * The handler that was in place can be wrapped and called later, from a timer, a
   * promise or a listener, and still prints what the `main()` call the error came from
   * says (SIG-931) -- for an error that is an object, handed on as it was given.
   *
   * @param next - The handler, or `undefined` for the default.
   * @returns The handler that was in place.
   */
  setErrorHandler(next: EffectErrorHandler | undefined): EffectErrorHandler;
  /**
   * Replaces the scheduler that decides when pending effects run.
   *
   * @param next - The scheduler, or `undefined` for the microtask default.
   * @returns The scheduler that was in place.
   */
  setScheduler(next: Scheduler | undefined): Scheduler;
}

/**
 * The default: a microtask, so a synchronous run of writes settles into one
 * pass before anything else observes the result.
 *
 * The renderer replaces this with the frame loop, which is the point of the
 * seam -- a terminal cannot absorb a repaint per microtask.
 */
const microtask: Scheduler = (fn) => queueMicrotask(fn);

/**
 * The default error report: the message, never a stack, and a non-zero exit
 * code.
 *
 * The alternative is rethrowing, and under the microtask scheduler a rethrow
 * lands in a microtask nobody is catching -- Node prints a raw stack and kills
 * the process, bypassing `main()`'s error handling, the `beforeError` hooks,
 * and any chance of putting the terminal back. This module cannot import the
 * error handler without inverting the layering, so it does the same thing by
 * hand and lets the renderer replace it with the real one. The message is the
 * handler's own `errorMessage()`, which lives in a leaf module for this reason.
 *
 * @param error - What the effect threw.
 */
const report: EffectErrorHandler = (error) => {
  write('Error in effect', error, slotOf(error) ?? delivering);
};

/**
 * The slot of the error `handOver()` is handing to a handler right now (SIG-918).
 *
 * `setErrorHandler()` returns the handler that was in place, and an app that wraps
 * it calls it from inside its own: `previous(error)`. The default report is that
 * previous handler, and it is handed an error and nothing else, so it learned the
 * slot from nowhere and asked the running call, which from a listener is none. It
 * reads this instead, which `handOver()` sets around the call it makes and puts
 * back after -- so a wrapper that calls it synchronously keeps the answer. One that
 * calls it later has nothing to read here, and reads `slots` instead (SIG-931).
 */
let delivering: RunSlot | undefined;

/**
 * The slot each error object was last handed over under (SIG-931).
 *
 * A wrapper that keeps the handler `setErrorHandler()` returned and calls it from a
 * timer or a promise is outside the delivery, so `delivering` is gone by then. The
 * slot has to travel with the error rather than with the delivery, and an error
 * object is the one thing the wrapper is certain to pass on. It is a `WeakMap` and not
 * a property so that nothing is written to an error that may be frozen, shared or
 * not ours, and so that it is gone when the error is. A thrown primitive has no
 * identity to key on, so a deferred call for one still asks the running call, as
 * it did before: a limit, and a narrow one.
 */
const slots = new WeakMap<object, RunSlot>();

/**
 * Whether a thrown value can be a `WeakMap` key.
 *
 * @param value - What was thrown.
 * @returns `true` for an object or a function.
 */
function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/**
 * The slot an error was handed over under, if it was and it is an object.
 *
 * @param error - What the handler was given.
 * @returns The slot, or `undefined`.
 */
function slotOf(error: unknown): RunSlot | undefined {
  return isObject(error) ? slots.get(error) : undefined;
}

/**
 * The slot to hand an error source, taken where the source is made (SIG-918).
 *
 * The running `main()` call's, or failing that the slot of the effect body that is
 * running, which is what an effect made inside another takes when its parent re-ran
 * from a listener (SIG-906). An event listener runs in its emitter's async context
 * and the call is gone from it, so anything that reports from one -- the renderer's
 * frame timer, the input router, a prompt -- has to take the slot when it is made, in
 * the call, and hand it back to `handOver()` and `reportBoth()` when it reports.
 *
 * @returns The slot, or `undefined` outside a `main()` call.
 */
export function captureSlot(): RunSlot | undefined {
  return runSlot() ?? bodySlot;
}

/**
 * Writes one line about an error and sets a non-zero exit code.
 *
 * @param what - What it is an error in, as the line's lead.
 * @param error - What was thrown.
 * @param slot - The `main()` call's slot the effect was created in, if it was (SIG-906).
 */
function write(what: string, error: unknown, slot?: RunSlot): void {
  writeLines([lineOf(what, error, slot)]);
}

/**
 * The line to write for one error: the generic one where a built app prints a crash as
 * one, else the lead and the message.
 *
 * A Node system error's message quotes the person's own path, so it is escaped
 * here as `main()` escapes it before printing: a directory named with an escape
 * sequence in it must not put one on this terminal (SIG-906).
 *
 * @param what - What it is an error in, as the line's lead.
 * @param error - What was thrown.
 * @param slot - The `main()` call's slot the effect was created in, if it was.
 * @returns The line, without its newline.
 */
function lineOf(what: string, error: unknown, slot?: RunSlot): string {
  const message = errorMessage(error);
  return (
    crashLine(error, slot) ?? `${what}: ${isSystemError(error) ? escapeControls(message) : message}`
  );
}

/**
 * Writes lines to stderr and sets a non-zero exit code.
 *
 * @param lines - The lines, each without its newline.
 */
function writeLines(lines: readonly string[]): void {
  for (const line of lines) {
    process.stderr.write(`${line}\n`);
  }
  process.exitCode ||= 1;
}

/**
 * What a built app prints in place of an error's whole message (SIG-905).
 *
 * A crash is one generic line in a built app, which `main()` and `runApp()` already
 * follow through `Settings.crashes`, and an effect's error reached a built app's
 * user verbatim: its message, and since SIG-534 a code and a path into
 * `node_modules`. This module cannot import the error renderer, so the answer comes
 * from the running `main()` call, which put it in a slot. Outside a `main()` there
 * is none, and the message is printed whole, as it is from source.
 *
 * It is asked on the error path, so what it throws is not allowed to cost the report.
 *
 * @param error - What was thrown.
 * @param slot - The slot the effect captured when it was created, which an event
 * listener's flush still has although the call's async context is gone from it
 * (SIG-906); the running call's when there is none.
 * @returns The line to print instead of the message, if there is one.
 */
function crashLine(error: unknown, slot: RunSlot | undefined): string | undefined {
  try {
    return runCrashLine(error, slot);
  } catch {
    return undefined;
  }
}

/**
 * Hands an error to a handler, and never lets the handler's own throw out.
 *
 * The one place the rule is written, which `deliver()` asks for an effect's error
 * and the renderer asks for a frame's (SIG-674). A handler that throws is skipped,
 * and the default report says both: what it was given, which it did not take, and
 * what it threw. A handler that rethrows what it was given is one error and says
 * so once. Not exported from the signals entry: it is the renderer's, for a
 * failure that arrives where nothing is on the stack to catch what its `onError`
 * throws, and it leaves by `@ttylabs/sigil/renderer` for a component an app can eject
 * and for an app's own callback with nothing to catch it (SIG-683). The input router,
 * which sits below the renderer, imports it from here (SIG-693).
 *
 * @param handler - Where the error goes.
 * @param error - What there is to report.
 * @param what - What it is an error in, as the lead of each line written.
 * @param slot - The `main()` call's slot the error's source was created in, for the
 * report to ask what a crash prints (SIG-906).
 */
export function handOver(
  handler: EffectErrorHandler,
  error: unknown,
  what: string,
  slot?: RunSlot
): void {
  const outer = delivering;
  // a call with no slot of its own is one a wrapper made from inside a delivery, and it
  // inherits that delivery's answer rather than clearing it
  delivering = slot ?? outer;
  // the running call's when the source had none: a wrapper that calls the previous
  // handler later has no call to ask from a listener, and a stale answer from an earlier
  // delivery of the same object must not outlast this one
  const recorded = delivering ?? runSlot();
  if (recorded && isObject(error)) {
    // so that a wrapper calling the previous handler after this returns keeps it too
    slots.set(error, recorded);
  }
  try {
    handler(error);
  } catch (thrown) {
    reportBoth(what, error, thrown, slot);
  } finally {
    delivering = outer;
  }
}

/**
 * Writes an error a handler did not take, and what the handler threw for it.
 *
 * Split from `handOver()` for the renderer, which sometimes already knows the
 * handler threw and has nothing to hand it again (SIG-674).
 *
 * @param what - What it is an error in, as the lead of each line written.
 * @param error - What the handler was given.
 * @param thrown - What it threw.
 * @param slot - The `main()` call's slot the error's source was created in (SIG-906).
 */
export function reportBoth(what: string, error: unknown, thrown: unknown, slot?: RunSlot): void {
  const lines = [lineOf(what, error, slot)];
  if (!Object.is(thrown, error)) {
    // the renderer's handler raises several reports as one `AggregateError`,
    // whose own message says only that they were several
    for (const each of thrown instanceof AggregateError ? thrown.errors : [thrown]) {
      lines.push(lineOf(`${what} error handler`, each, slot));
    }
  }
  // a built app prints every crash as the same generic line, which said once is what
  // it says (SIG-905); from source each line has its own lead and none repeats
  writeLines([...new Set(lines)]);
}

/**
 * How many times a flush will drain before giving up.
 *
 * An effect may write, so a flush can dirty effects that have already run and
 * has to go round again. A cycle -- two effects each writing what the other
 * reads -- would otherwise spin forever with no clue as to which two.
 */
const MAX_PASSES = 100;

/**
 * How many flushes may follow one another before the chain is called a cycle.
 *
 * `MAX_PASSES` is per scope by construction, so it never sees two scopes writing
 * what the other reads: each drain settles in a pass or two, announces the other
 * scope's work on the way out, and neither ever reaches its own bound. That is
 * the same failure the bound exists to prevent, one level up, and it spun
 * forever reporting nothing at all.
 *
 * A chained flush is one that was asked for while some scope was already
 * flushing, which is both shapes of it: a synchronous scheduler re-enters and a
 * microtask one runs next. A flush nobody was mid-flush for starts the count
 * again, so ordinary reactivity -- an effect writing something another scope
 * watches, once -- never approaches this.
 */
const MAX_CHAIN = 100;

/** Flushes running right now, across every scope. */
let flushesRunning = 0;

/** How many flushes have followed one another without the chain being broken. */
let flushChain = 0;

/**
 * The slot of the effect body running right now, for an effect made inside it.
 *
 * A parent that re-runs from an event listener re-creates its children in the
 * emitter's context, where the call's slot is gone, so a child takes its parent's
 * (SIG-906). Set around a body and put back after it.
 */
let bodySlot: RunSlot | undefined;

/**
 * What disposes everything a scope holds, by scope. Not on `Effects`, which is
 * public: a reset is a test's, and the one place that reaches it is the testing entry.
 */
const resets = new WeakMap<Effects, () => number>();

/**
 * Builds an independent set of effects.
 *
 * @returns The effect scope.
 */
export function createEffects(): Effects {
  let scheduler: Scheduler = microtask;
  let errorHandler: EffectErrorHandler = report;

  /**
   * Hands an error to the handler, and never lets the handler's own throw out.
   *
   * `drain()` runs from a microtask, and a throw out of it lands in one nobody is
   * catching -- the raw stack and dead process the default report exists to
   * avoid, and this one is the handler's to cause rather than the effect's. So a
   * handler that throws is skipped, the way a `beforeError` hook that throws is,
   * and the default report says both: what the effect threw, which the handler
   * did not take, and what the handler threw, so neither is lost. A handler that
   * rethrows what it was given is one error and says so once (SIG-660).
   *
   * @param error - What an effect, or the scope, has to report.
   * @param slot - The slot the effect was created in, which the default report asks
   * what a crash prints. The scope's own errors are given the one of the effect it ran
   * last, and ask the running call when that had none.
   */
  function deliver(error: unknown, slot?: RunSlot): void {
    if (errorHandler === report) {
      write('Error in effect', error, slot);
      return;
    }
    handOver(errorHandler, error, 'Error in effect', slot);
  }

  /**
   * The slot each effect was created in, for the error its flush reports.
   *
   * An effect is flushed from a microtask, which keeps the async context it was
   * scheduled in, or from an event listener, which runs in the emitter's and has
   * lost the call's. Asking the running call at flush time answered the first and
   * printed a built app's whole message for the second (SIG-906), so the slot is
   * taken where the effect is made, where the call is still running.
   */
  const slotOf = new WeakMap<Computed<void>, RunSlot | undefined>();

  /**
   * The slot of the effect this scope ran last, for the errors that belong to no effect.
   *
   * A drain that gave up and a chain of flushes that never ended are about the scope
   * and not about one effect, so no slot was captured for them, and they asked the
   * running call -- which from a listener's flush is none, and a built app printed
   * the coded `SIGIL_EFFECTS_UNSETTLED` message whole (SIG-918). The effect that ran
   * last is the one the cycle was going round, and its slot is the call that made it.
   * Held until the next one runs, and it is one object.
   */
  let lastSlot: RunSlot | undefined;

  let queued = false;
  let flushing = false;
  /**
   * Set by a drain that gave up, and cleared by the next notification.
   *
   * A notification is the only evidence that something went clean to dirty
   * since, which is the only thing that makes the work worth retrying. The
   * writes the failed drain made itself all happened before this was set.
   */
  let stalled = false;
  /**
   * Effect bodies running right now in this scope, and whether a flush was
   * refused because of one.
   *
   * An effect body may write, and under a synchronous scheduler that write is
   * flushed where it happens -- which for an effect's *first* run is from inside
   * the very `get()` that is running it. The drain then reaches that computed,
   * asks it for a value it is in the middle of producing, and gets
   * "A Computed may not read itself" once per pass, a hundred times. The
   * `flushing` guard below does not cover it, because an initial run is not part
   * of any drain.
   */
  let bodies = 0;
  let deferred = false;
  /**
   * Whether a disposal this scope's caller made reached a drain that gave up.
   *
   * Disposing one side of a cycle is how a caller breaks it, and it announces
   * nothing -- so without this the give-up latches `stalled` anyway and the work
   * waits for a notification that the disposal was supposed to make unnecessary.
   * What made this hard is that a cycling drain disposes effects all by itself:
   * an effect re-running tears its children down first, so "something was
   * disposed while draining" fires on every pass and cannot tell breaking the
   * cycle from the cycle running. `teardown` is what separates them -- not by
   * counting disposals but by asking who made them, which the machinery knows
   * exactly because it is the one doing it.
   */
  let broken = false;
  /** Disposals the effect machinery is making itself, tearing children down. */
  let teardown = 0;
  /**
   * The effects made in this scope with no effect body around them, which is every
   * one that nothing else will dispose, and what a reset stops (SIG-954).
   *
   * An effect made inside another's body is in that one's `children` and goes with it,
   * so listing only these reaches all of them without counting a child twice.
   */
  const roots = new Set<() => void>();

  /** Asks the scheduler for a flush, if one is not already asked for. */
  function requestFlush(): void {
    if (!queued) {
      queued = true;
      // recorded now rather than when it runs: a microtask flush runs after the
      // one that scheduled it has finished, so by then there is nothing left to
      // ask. This is the only moment that knows
      chained = flushesRunning > 0;
      scheduler(scheduledFlush);
    }
  }

  /** Whether the flush now queued was asked for from inside another one. */
  let chained = false;

  const watcher = new Watcher(() => {
    stalled = false;
    if (flushing) {
      // the drain's own re-arm, announcing the work it is about to do -- and
      // it loops until quiet, so a flush asked for here has nothing left to
      // find. Asking anyway counted as *chained*, since this scope is mid-flush,
      // so under a frame scheduler a writer faster than a frame made every
      // frame a link in a chain and tripped `MAX_CHAIN` with no cycle anywhere
      return;
    }
    requestFlush();
  });

  /**
   * What the scheduler is handed, and the only flush `stalled` refuses.
   *
   * A drain gives up with the cycling effects still dirty, and the writes it
   * made on the way have already asked the scheduler for another flush -- one
   * that would drain the same effects, fail the same way, and ask again. A
   * flush nobody has announced anything for since the last one gave up is that
   * flush, and it does nothing. A flush the *caller* asked for is not: they may
   * have disposed the effect that was cycling, and disposal announces nothing.
   */
  function scheduledFlush(): void {
    queued = false;
    if (stalled) {
      return;
    }
    flush();
  }

  function flush(): void {
    queued = false;

    if (flushing) {
      // re-entered from inside an effect. The pass already running will see
      // whatever this one would have, because it drains until quiet
      return;
    }

    if (bodies > 0) {
      // re-entered from inside an effect body that is not part of a drain,
      // which is an initial run under a synchronous scheduler. Draining now
      // would ask a computed that is mid-run for its value. Noted rather than
      // dropped: the body will ask again on its way out, since clearing
      // `queued` above has left nothing else to
      deferred = true;
      return;
    }

    flushing = true;
    flushesRunning++;
    flushChain = chained ? flushChain + 1 : 0;
    chained = false;
    let settled = false;
    try {
      if (flushChain > MAX_CHAIN) {
        // the cross-scope cycle. Reported once and then stalled the same way
        // an in-scope one is, so the chain stops here rather than at whichever
        // scope happens to run out of patience first
        deliver(
          diagnostic(
            Error,
            'SIGIL_EFFECTS_UNSETTLED',
            `Effects did not settle after ${MAX_CHAIN} chained flushes, which usually means two scopes write what the other reads`
          ),
          lastSlot
        );
        return;
      }
      // a scheduler may run this synchronously from inside the watcher's notify
      // callback. The callback may not touch the graph; the work it scheduled
      // may, and this is the line between them.
      //
      // And untracked, for the reason an effect's first run is: a flush is
      // called wherever somebody calls it, and that can be inside another
      // scope's effect body -- a renderer's `frame()` from an effect, which is
      // a spinner's `start()` from one. Reading each pending effect tracked
      // made that caller a sink of every effect this drain ran, so a write the
      // caller never read re-validated it, and the next flush of the *caller's*
      // scope ran this scope's effects for it, outside any frame (SIG-321)
      settled = outsideNotify(() => untrack(drain));
    } finally {
      flushing = false;
      flushesRunning--;
      // a disposal the caller made during the drain is the one piece of
      // evidence that the next attempt may go differently, and it announces
      // nothing of its own
      stalled = !settled && !broken;
      broken = false;
      if (!stalled) {
        watcher.watch();
      } else {
        // what is dirty is what the drain just gave up on, and a bare re-arm
        // announces exactly that -- which asks for the flush that failed, on
        // every microtask, forever. Armed and silent instead: a later
        // clean-to-dirty transition is still heard, and the next drain
        // anybody asks for still finds these in `getPending()`.
        //
        // A drain that threw rather than returning lands here too. Nothing
        // that can throw out of it is left now that `deliver()` keeps a
        // handler's own throw in, but a drain that does is the same failure
        // one level up, and announcing work whose report throws asks for that
        // throw again forever
        watcher.rearm();
      }
    }
  }

  /**
   * Runs pending effects until nothing is left dirty.
   *
   * @returns Whether it settled, as opposed to giving up at `MAX_PASSES`.
   */
  function drain(): boolean {
    // the check is at the *start* of a pass, so the last pass's own work was
    // never looked at: a chain needing exactly `MAX_PASSES` passes did all of
    // it, settled, and was reported as a cycle anyway -- with the right values
    // already computed. Counting the work rather than the loop is what makes
    // the bound mean what it says, and it is worth the shape: a false "did not
    // settle" is a lie of exactly the kind that erodes trust in the true one
    let passes = 0;
    for (;;) {
      // re-armed *before* draining, so a write made by an effect during
      // this pass is found by the next one. What the re-arm announces asks
      // for no flush: this loop is the flush, and it runs until quiet
      watcher.watch();
      const pending = watcher.getPending();
      if (pending.length === 0) {
        return true;
      }
      if (passes === MAX_PASSES) {
        break;
      }
      passes++;
      for (const computed of pending) {
        lastSlot = slotOf.get(computed);
        try {
          computed.get();
        } catch (err) {
          deliver(err, lastSlot);
        }
      }
    }
    deliver(
      diagnostic(
        Error,
        'SIGIL_EFFECTS_UNSETTLED',
        `Effects did not settle after ${MAX_PASSES} passes, which usually means two of them write what the other reads`
      ),
      lastSlot
    );
    return false;
  }

  function effect(fn: () => void | (() => void), options?: EffectOptions): () => void {
    let cleanup: (() => void) | undefined;
    let disposed = false;

    // effects created while this one's body runs belong to it, and die when it
    // re-runs or is disposed. Without this a component that creates an effect
    // inside an effect leaks one per run, and nothing above can see them to
    // clean them up
    const children: Owner = new Set();
    const parent = currentOwner;
    const slot = captureSlot();

    /**
     * Disposes the children and runs the pending cleanup.
     *
     * `report` says where a throw goes. On a re-run it is the error handler,
     * because the alternative is letting the throw escape the effect body
     * before `fn()` has read anything -- which makes the sweep drop every
     * dependency the effect had, leaving it alive, watched, and deaf to the
     * signals it was watching. A cleanup failing should not silently unsubscribe
     * the effect from the world.
     *
     * @param report - Where to send a throw, or omitted to let it out.
     */
    const runCleanups = (report?: (error: unknown) => void): void => {
      // iterated directly, and the copy that used to be here was not needed:
      // disposing a child deletes it from this set, and a `Set` iterator is
      // specified to cope with that -- an entry removed after it has been
      // visited changes nothing, and one removed before it is skipped, which
      // is what should happen to a child a sibling's cleanup disposed. The
      // linter said as much and was silenced rather than believed
      teardown++;
      try {
        for (const dispose of children) {
          try {
            dispose();
          } catch (err) {
            if (!report) {
              throw err;
            }
            report(err);
          }
        }
      } finally {
        // these are the scope's own disposals, not a caller's, and telling
        // them apart is the whole of what makes a disposal usable as evidence
        // that a cycle was broken -- an effect re-running tears its children
        // down on every pass of a drain that is going nowhere
        teardown--;
      }
      children.clear();

      // cleared before it is called, so a cleanup that throws is not left
      // behind to be called a second time on the next run
      const previous = cleanup;
      cleanup = undefined;
      if (!previous) {
        return;
      }
      try {
        previous();
      } catch (err) {
        if (!report) {
          throw err;
        }
        report(err);
      }
    };

    const computed = new Computed<void>(
      () => {
        // `flush()` snapshots what is pending before it starts, so an effect
        // disposed by an earlier effect in the same pass is still in that
        // snapshot and would run once more -- and the read it makes on the way
        // would re-link it to its sources, quietly undoing `dispose()`
        if (disposed) {
          return;
        }
        runCleanups((error) => deliver(error, slot));
        const outer = currentOwner;
        const outerSlot = bodySlot;
        const outerComponent = inComponentBody;
        currentOwner = children;
        bodySlot = slot;
        // an effect body is not a component body: a bare effect made in one is its
        // child, and ends with it, on the first run and on every run after
        inComponentBody = false;
        bodies++;
        try {
          cleanup = asCleanup(fn());
        } finally {
          currentOwner = outer;
          bodySlot = outerSlot;
          inComponentBody = outerComponent;
          bodies--;
          // the body may have disposed this very effect, and `dispose()` cut
          // the edges of a computed that was still running: every read the
          // body made after that went through `track()` against this computed
          // and hooked the edge straight back up, so a signal kept a sink that
          // no watcher would ever drain. Released again here, after the last
          // read, and in the `finally` because a body that throws after
          // disposing itself re-linked just the same
          if (disposed) {
            computed.dispose();
          }
        }

        // and whatever the body did after disposing itself -- the cleanup it
        // just returned, a child effect it created -- belongs to a run nobody
        // will ever tear down, because `dispose()` has already been and gone
        if (disposed) {
          runCleanups();
        }
      },
      { [effectBody]: true }
    );
    slotOf.set(computed, slot);

    const dispose = (): void => {
      if (disposed) {
        return;
      }
      disposed = true;
      parent?.delete(dispose);
      roots.delete(dispose);
      watcher.unwatch(computed);
      // unwatching stops it being *notified*; its sources still hold it as a
      // sink, and a long-lived signal would keep it reachable forever
      computed.dispose();

      // disposing changes what a drain would do and announces nothing, and a
      // stalled scope is waiting for exactly that: breaking a cycle by
      // disposing one side of it is how a caller fixes one. Nothing else says
      // so -- an effect the give-up left dirty swallows a later write, since
      // propagation stops at a node already dirty. So the latch comes off and
      // what is still pending is announced, which settles now that the cycle
      // is gone, or gives up once more and stalls again
      if (stalled) {
        stalled = false;
        watcher.watch();
      }

      // and a disposal made *during* a drain is the same evidence arriving a
      // moment earlier -- an error handler shutting the cycle down, or a body
      // disposing something. It cannot latch `stalled` itself, because the
      // drain has not given up yet, so it leaves this for the `finally` to read
      if (flushing && teardown === 0) {
        broken = true;
      }

      runCleanups();
    };

    watcher.watch(computed);
    if (!parent) {
      roots.add(dispose);
    }

    // handed over before the first run, which is the whole point: a run that
    // throws never returns the disposer, so this is the only chance to give it
    options?.adopt?.(dispose);

    try {
      // counted across the whole run rather than around the body alone,
      // because the body returning is not the run finishing: the commit and
      // the dependency sweep come after it, and until those are done this
      // computed still refuses to be read. A flush let in through that window
      // asks it for the value it is in the middle of producing, which is
      // "A Computed may not read itself", once per pass, a hundred times --
      // and that is the whole of the synchronous-creation storm.
      //
      // untracked: the first run happens wherever `effect()` was called, and
      // inside another effect's body that would register this effect as a
      // dependency of the outer one
      bodies++;
      try {
        untrack(() => computed.get());
      } finally {
        bodies--;
        // a synchronous scheduler flushed a write this run made, and that
        // flush was refused because this run was the thing it would have
        // drained. Nothing else will ask for it -- the refusal happened after
        // `queued` had been cleared -- so it is asked for here, where the run
        // is over and a drain is safe again. Nested creation unwinds to the
        // outermost run before anything is asked for, which is what `bodies`
        // counts rather than flags
        if (bodies === 0 && deferred) {
          deferred = false;
          requestFlush();
        }
      }
    } catch (err) {
      if (parent || options?.adopt) {
        // something else will dispose it: the effect whose body this was made
        // in, which tears its children down on its next run and when it goes,
        // or the owner the caller handed the disposer to. So nothing leaks, and
        // the effect is what a later run that threw would have been -- watched,
        // armed, and run again when a signal it read changes. It
        // had read some before it threw, and the edges are kept (SIG-611)
        parent?.add(dispose);
        throw err;
      }
      // a throw leaves no disposer with the caller, so nothing could ever
      // unwatch it -- it would re-run on every later change, forever
      roots.delete(dispose);
      watcher.unwatch(computed);
      computed.dispose();
      runCleanups();
      disposed = true;
      throw err;
    }

    parent?.add(dispose);
    return dispose;
  }

  /**
   * Disposes every effect this scope holds, last made first (SIG-954).
   *
   * Each goes through its own `dispose()`, which is what already lifts a stall -- so a
   * scope that gave up on a cycle, or on a chain of flushes, settles once the effects
   * are gone and there is nothing to un-stall by hand. Safe from inside a flush: a
   * disposed effect that is still in the drain's snapshot does not run again, which is
   * the guard a disposal made by an error handler already relies on. One pass over what
   * was there when it started: an effect a cleanup makes while it runs stays in the set,
   * so the next reset finds it (called from inside an effect body it is that body's child
   * and goes when the body ends).
   *
   * @returns How many top-level effects were disposed.
   * @throws An `AggregateError` of what the cleanups threw, after every top-level effect
   * has been disposed. A cleanup that throws inside an effect's own children ends that
   * effect's teardown there, as its own stop function does, so what is left under it
   * keeps running; the guarantee is for the top level.
   */
  function reset(): number {
    const stops = [...roots].reverse();
    const errors: unknown[] = [];
    for (const stop of stops) {
      try {
        stop();
      } catch (error) {
        errors.push(error);
      }
    }
    lastSlot = undefined;
    if (errors.length > 0) {
      throw new AggregateError(errors, `${errors.length} cleanups threw while stopping effects`);
    }
    return stops.length;
  }

  const effects: Effects = {
    effect,
    flush,

    setErrorHandler(next) {
      const previous = errorHandler;
      errorHandler = next ?? report;
      return previous;
    },

    setScheduler(next) {
      const previous = scheduler;
      const pending = queued;
      scheduler = next ?? microtask;

      // a scheduler that was asked and never ran leaves the queue claimed and
      // the watcher disarmed. Re-arming here is what makes swapping one out --
      // between tests, or between canvases -- recoverable rather than fatal
      queued = false;
      watcher.watch();

      // and the flush the old one was handed may never arrive, so the new one
      // is asked for it. Without this a swap silently drops whatever was
      // already dirty, which reads as reactivity having stopped
      if (pending) {
        queued = true;
        scheduler(scheduledFlush);
      }

      return previous;
    },
  };
  resets.set(effects, reset);
  return effects;
}

/** The set of effects used unless something builds its own. */
const defaultEffects: Effects = createEffects();

/**
 * Disposes every effect the default scope holds, and says how many there were.
 *
 * For a test's teardown, and exported from `@ttylabs/sigil/testing` as `resetEffects()`
 * and nowhere an app imports: it is not on the signals entry, so app code cannot reach
 * it by accident. The default scope is one per process and has no list a test can read,
 * so an effect made by a helper or a component the test never saw outlives its case and
 * reports into the next (SIG-930's cycle, twice).
 *
 * @returns How many top-level effects were disposed; effects made inside another's body
 * go with it and are not counted. Zero means the case left nothing behind.
 */
export function resetDefaultEffects(): number {
  return (resets.get(defaultEffects) as () => number)();
}

/**
 * Hands `dispose` to the effect whose body is running, so it is called when that
 * run is torn down: before the body runs again, and when the effect is disposed.
 *
 * What a bare `effect()` has in place of the run's cleanups. The renderer's
 * `onCleanup()` joins the *run* of an effect it created; an effect from this
 * module with no owner above it has no such list, and the one thing it does have
 * is the set an effect created in its body is added to -- which is what this
 * adds to, with the same reporting (the error handler on a re-run, a throw out
 * of the disposer). Not exported from the entry: it is the owner tree's, for a
 * scope it opened that nothing else will dispose.
 *
 * @param dispose - What to call. A throw is reported as a child's would be.
 * @returns Whether an effect body is running to take it. `false` outside one,
 *   and inside `unowned()`, where nothing will call it and the caller keeps it.
 */
export function adoptIntoRun(dispose: () => void): boolean {
  if (!currentOwner) {
    return false;
  }
  currentOwner.add(dispose);
  return true;
}

/**
 * Which running effect body is current, as something to compare and nothing to
 * read: the same value for as long as one body is the innermost, a different one
 * for a body nested in it, and `undefined` outside any body or inside `unowned()`.
 *
 * What lets the owner tree tell whether the run list it holds belongs to the
 * effect now running, or to one further out that a bare `effect()` was created
 * inside. Not exported from the entry, like `adoptIntoRun()`.
 *
 * @returns An opaque token for the innermost running body.
 */
export function currentRun(): unknown {
  return currentOwner;
}

/**
 * Runs `fn` now, and again whenever a signal it read has changed.
 *
 * An effect is a `Computed` nobody reads for its value, held live by a
 * `Watcher`. Unlike a derivation it **may write** -- reacting to a change by
 * setting something else is most of what an effect is for -- and a flush keeps
 * draining until nothing is left dirty.
 *
 * `fn` may return a cleanup function, which runs before each re-run and once
 * more when the effect is disposed. An effect created inside another effect's
 * body is disposed with it.
 *
 * @param fn - What to run. May return a cleanup.
 * @returns Disposes the effect, running any pending cleanup.
 */
/**
 * Runs `fn` without whatever it creates belonging to the effect that is running.
 *
 * The ownership twin of `untrack()`: that one stops a read being recorded, this
 * one stops a *creation* being adopted. An effect created while another one's
 * body runs is normally a child of it and dies when that body runs again, which
 * is what stops a component leaking an effect per run -- and it is exactly wrong
 * where something else already owns the lifetime.
 *
 * The renderer's keyed list is that case and is why this exists. `For` re-runs
 * its reconcile whenever the list changes, and a row that merely *moved* keeps
 * its element and everything attached to it; the implicit parentage disposed
 * those rows' effects on every reconcile, so a row that had not gone anywhere
 * went dead -- it kept its text from whenever it was last built and stopped
 * following its own state. Nothing leaks by opting out, because the caller
 * opting out is the one that owns the branch and disposes it.
 *
 * Which is the whole of the contract: **what is created in here is yours to
 * dispose**, and there is nothing left that will do it for you. Inside a
 * component, reach for the renderer's `runWithOwner()` instead -- it does this
 * and hands the result to an owner, so the effect still dies with something. A
 * bare `unowned()` around a `createEffect()` in a component body opts out of
 * both, and the disposer it returns is the only way back.
 *
 * @param fn - What to run.
 * @returns Whatever it returned.
 */
export function unowned<T>(fn: () => T): T {
  const previous = currentOwner;
  const previousComponent = inComponentBody;
  currentOwner = undefined;
  // the caller has said the lifetime is theirs, which is what the refusal asks for
  inComponentBody = false;
  try {
    return fn();
  } finally {
    currentOwner = previous;
    inComponentBody = previousComponent;
  }
}

/**
 * Runs a function now and again whenever a signal it read changes, and returns a function that
 * stops it.
 */
export function effect(fn: () => void | (() => void), options?: EffectOptions): () => void {
  refuseBareInComponent('effect');
  return defaultEffects.effect(fn, options);
}

/**
 * The default scope's effect, without the refusal `effect()` makes in a component body.
 *
 * What the renderer's `createEffect()` makes an effect with where its owner has no
 * scope of its own: it is called from a component body by design, and the effect
 * is the owner's to dispose. Not exported from the entry.
 */
export function defaultScopeEffect(
  fn: () => void | (() => void),
  options?: EffectOptions
): () => void {
  return defaultEffects.effect(fn, options);
}

/** Runs every effect that has gone stale, now. */
export function flush(): void {
  defaultEffects.flush();
}

/**
 * Replaces the scheduler that decides when pending effects run.
 *
 * @param next - The scheduler, or `undefined` to restore the microtask one.
 * @returns The scheduler that was in place, so a caller can put it back.
 */
export function setScheduler(next: Scheduler | undefined): Scheduler {
  return defaultEffects.setScheduler(next);
}

/**
 * Replaces where an error thrown by an effect goes.
 *
 * A handler that throws is skipped, and the default report writes both its
 * throw and the error it was given.
 *
 * The handler that was in place can be wrapped and called later, from a timer or a
 * promise, and still prints what the `main()` call the error came from says (SIG-931).
 * That holds for an error that is an object, handed on as it was given; a thrown
 * string has nothing to carry the call on, so a later call for one asks whichever call is
 * running.
 *
 * @param next - The handler, or `undefined` to restore the default.
 * @returns The handler that was in place.
 */
export function setErrorHandler(next: EffectErrorHandler | undefined): EffectErrorHandler {
  return defaultEffects.setErrorHandler(next);
}
