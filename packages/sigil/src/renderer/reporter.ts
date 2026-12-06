/**
 * What `onError` is handed, and what it threw for it.
 *
 * A frame has more than one place that hears an error it cannot raise -- a frame
 * handler, an `onMount` callback, a teardown -- and each hands it to the caller's
 * `onError`, which is the caller's and may throw. That is this module's whole
 * subject: the list of what `onError` threw this frame and for which error
 * (`told`), the rule that every error is heard whatever `onError` did with the one
 * before (SIG-682), and the two ways a failure is written when there is nobody on
 * the stack to catch what `onError` throws (SIG-674). It was the middle of
 * `render()` (SIG-788), reachable only through a renderer with a terminal behind
 * it, so "an `onError` that throws for two errors fails the frame with the first
 * and is told about neither again" had no test that did not also build the rest.
 *
 * What it is **not** is `fail()`. That ends the renderer: it gives the screen
 * back, which is the renderer's, and then asks this to say why. The two are
 * written apart so that what is said stays in one place and what is undone stays
 * in another.
 *
 * ```js
 * const reporter = createReporter(onError);
 * reporter.tell(new Error('a handler threw')); // heard, and what onError threw is kept
 * reporter.failTold(); // throws what onError threw first, if it threw
 * ```
 */

import { handOver, reportBoth } from '../signals/effect.js';
import { raise } from '../signals/raise.js';
import type { RunSlot } from '../util/run-slot.js';

/** What `render()` lends it: the caller's `onError` and nothing else. */
export type ErrorSink = (error: unknown) => void;

/** The errors a frame has heard, and the rules for saying them. */
export interface Reporter {
  /** Forgets what this frame was told, which is the end of the frame. */
  clear(): void;
  /** Fails the frame with what `onError` threw first, if it threw for anything. */
  failTold(): void;
  /** Whether `onError` threw for anything this frame, which is what `runFrame()` asks. */
  heard(): boolean;
  /** Raises what `onError` threw: itself if it threw once, an aggregate if more. */
  raiseThrown(raised: readonly unknown[]): void;
  /** Hands each error to `onError`, every one whatever it did with the one before. */
  report(errors: readonly unknown[]): unknown[];
  /** Writes a failure from the frame timer by the default report. */
  reportOnTimer(error: unknown, fromTold: boolean): void;
  /** Hands an error to `onError`, and remembers what it threw for it. */
  tell(error: unknown): void;
  /** What the frame failed with, as `runFrame()` and `fail()` ask it. */
  thrownBy(error: unknown, fromTold: boolean): unknown[];
}

/**
 * Builds a reporter that has heard nothing.
 *
 * @param onError - Where an error goes.
 * @param slot - The `main()` call's slot the renderer was made in, which the frame
 * timer's fallback asks what a crash prints once the call has gone from its async
 * context (SIG-918).
 * @returns The reporter.
 */
export function createReporter(onError: ErrorSink, slot?: RunSlot): Reporter {
  /**
   * What `onError` threw for each error `tell()` handed it this frame, and the error.
   *
   * Kept so that the frame it goes on to fail can say both: what was thrown is
   * all `runFrame()` is handed, and the error it was reporting would be gone. A
   * list rather than the last one, because several errors in one frame are each
   * handed to `onError` whatever it did with the one before (SIG-682), and each
   * throw it made is owed a report.
   */
  let told: { error: unknown; thrown: unknown }[] = [];

  /**
   * Hands each error to `onError`, every one whatever it did with the one before.
   *
   * @returns What `onError` threw, which the caller raises: an error handler that
   *   throws is a bug in the app, and dropping it is the one answer that hides it.
   */
  function report(errors: readonly unknown[]): unknown[] {
    const raised: unknown[] = [];
    for (const error of errors) {
      try {
        onError(error);
      } catch (thrown) {
        raised.push(thrown);
      }
    }
    return raised;
  }

  /** Raises what `onError` threw: itself if it threw once, an aggregate if more. */
  function raiseThrown(raised: readonly unknown[]): void {
    raise(raised, 'Errors thrown by onError');
  }

  /**
   * Writes a failure from the frame timer by the default report.
   *
   * What `onError` threw for a frame handler's or a mount callback's error has
   * already been through it, so it is said with the error it threw for and not
   * handed back a second time.
   *
   * @param error - What the frame failed with.
   * @param fromTold - Whether `error` is the first of what `told` holds.
   */
  function reportOnTimer(error: unknown, fromTold: boolean): void {
    if (!fromTold) {
      handOver(onError, error, 'Error in frame', slot);
      return;
    }
    for (const each of told) {
      reportBoth('Error in frame', each.error, each.thrown, slot);
    }
  }

  /**
   * What the frame failed with: all of what `onError` threw for this frame's errors
   * when `error` is the first of them, and `error` alone when it is anything else.
   *
   * @param error - What the frame was failed with.
   * @param fromTold - Whether it is, as `runFrame()` knows: `settle()` ends on the
   *   first throw `told` holds whenever it holds one. Asked rather than inferred
   *   from the value, which is `undefined` for a handler that throws nothing and
   *   can equal an effect's failure when `onError` throws something shared.
   */
  function thrownBy(error: unknown, fromTold: boolean): unknown[] {
    return fromTold ? told.map((each) => each.thrown) : [error];
  }

  /**
   * Hands an error to `onError`, and remembers what it threw for it.
   *
   * A frame handler's or an `onMount` callback's throw is reported rather than
   * raised, and what `onError` throws for it goes on to fail the frame -- where
   * the failure is that throw, and the error it was given would be gone (SIG-674).
   * It does not throw itself: the caller has more errors to hand over, and one
   * that ended its loop is how the rest were lost (SIG-682). `failTold()` is what
   * fails the frame, once they have all been heard.
   *
   * @param error - What a frame handler or a mount callback threw.
   */
  function tell(error: unknown): void {
    try {
      onError(error);
    } catch (thrown) {
      told.push({ error, thrown });
    }
  }

  /** Fails the frame with what `onError` threw first, if it threw for anything. */
  function failTold(): void {
    if (told.length > 0) {
      throw told[0]!.thrown;
    }
  }

  return {
    clear() {
      told = [];
    },
    failTold,
    heard: () => told.length > 0,
    raiseThrown,
    report,
    reportOnTimer,
    tell,
    thrownBy,
  };
}
