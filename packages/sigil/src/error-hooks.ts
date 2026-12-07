import debug from './debug/index.js';
import { collectHooks } from './hook-sources.js';
import { currentCall, startedWithin } from './nested-call.js';
import { ErrorState, type BeforeErrorHook, type ParseState, type Schema } from './types.js';
import { safeLog } from './util/safe-log.js';

const { log } = debug('sigil:error');

/**
 * Stashes the in-flight parse state on an error on its way out, so the error
 * path can still reach the matched command -- and with it the usage line worth
 * printing. Invisible to anything inspecting the error; see `ErrorState`.
 *
 * @param err - The thrown value.
 * @param state - The state that was in flight, if there was one.
 */
export function attachState(err: unknown, state: ParseState | undefined): void {
  if (!state || err === null || (typeof err !== 'object' && typeof err !== 'function')) {
    return;
  }

  try {
    Object.defineProperty(err, ErrorState, {
      configurable: true,
      enumerable: false,
      value: state,
      writable: true,
    });
  } catch {
    // a frozen error keeps its own counsel
  }
}

/**
 * Recovers the parse state `parse()` stashed on an error it threw.
 *
 * @param err - The thrown value.
 * @returns The state that was in flight, if there was one.
 */
export function stateFromError(err: unknown): ParseState | undefined {
  try {
    return (err as { [ErrorState]?: ParseState } | null | undefined)?.[ErrorState];
  } catch {
    return undefined;
  }
}

/** The `beforeError` hooks that have fired on an error, and the `main()` call that fired them. */
interface FiredRecord {
  call: object | undefined;
  hooks: Set<BeforeErrorHook>;
}

/**
 * Which hooks have already fired on which error (SIG-938), so that an error
 * leaving a nested `main()` is not reported to the same hook again by the call
 * around it.
 *
 * A `WeakMap` rather than a property under `ErrorState`: it needs no write to
 * the error, so a frozen one is recorded too, and nothing inspecting the error
 * can see it. A thrown primitive has no identity to key on and is not recorded,
 * so it fires again -- the limit, written down in `parser/AGENTS.md`.
 */
const fired = new WeakMap<object, FiredRecord>();

/**
 * The hooks already fired on `err` by a `main()` call nested inside the one
 * running this code.
 *
 * Scoped to the call because an error object can outlive a run: one an app
 * keeps and throws from two separate calls is a new failure each time, and its
 * hooks owe it a report each time.
 *
 * @param err - The thrown value.
 * @returns The hooks to skip, empty when there is no such record.
 */
function alreadyFired(err: unknown): Set<BeforeErrorHook> {
  if (err === null || (typeof err !== 'object' && typeof err !== 'function')) {
    return new Set();
  }

  const record = fired.get(err);

  return record && startedWithin(record.call, currentCall()) ? new Set(record.hooks) : new Set();
}

/**
 * Fires the `beforeError` hooks for an error on its way out.
 *
 * A hook may observe the error, mutate it, or return a replacement -- it may
 * never suppress it. Returning `undefined` (which is what a hook that only
 * looks returns) keeps the current error; returning anything else makes that
 * value the error from there on, including for the hooks that follow. A hook
 * that throws is logged and skipped: the error already in flight is the one
 * the user needs, and a broken hook must not take its place.
 *
 * Each hook fires **once per error**, however many `main()` calls the error
 * leaves through: the hooks that fired are recorded on it and on every
 * replacement a hook made, and a call around a nested one skips them while still
 * firing its own schema's. A hook that threw counts as having fired.
 *
 * @param err - The thrown value.
 * @param state - The parse state, when parsing got far enough to produce one.
 * @param schema - The schema, for errors thrown before there was a state.
 * @returns The error to report, which is `err` unless a hook replaced it.
 */
export async function fireBeforeError(
  err: unknown,
  state: ParseState | undefined,
  schema?: Schema
): Promise<unknown> {
  let current = err;
  const done = alreadyFired(err);
  // every error this call held, the original and each replacement, so a caller
  // that unwraps a `cause` and rethrows the original is recognised too
  const held = [err];

  for (const hook of collectHooks('beforeError', state, schema)) {
    if (done.has(hook)) {
      continue;
    }

    done.add(hook);

    let result: unknown;

    try {
      result = await hook(current, state);
    } catch (hookErr) {
      // `DEBUG=sigil:error` is where a broken hook confesses
      safeLog(log, hookErr);
      continue;
    }

    if (result !== undefined && result !== current) {
      current = result;
      held.push(current);
      // the replacement has to carry the state too, otherwise swapping the
      // error out costs the renderer its usage line
      attachState(current, state);
    }
  }

  for (const error of held) {
    record(error, done);
  }

  return current;
}

/**
 * Writes down which hooks have fired on the error that is leaving.
 *
 * @param err - The error being reported, which may be a hook's replacement.
 * @param hooks - Every hook that has fired on it, here or further in.
 */
function record(err: unknown, hooks: Set<BeforeErrorHook>): void {
  if (err !== null && (typeof err === 'object' || typeof err === 'function')) {
    fired.set(err, { call: currentCall(), hooks });
  }
}
