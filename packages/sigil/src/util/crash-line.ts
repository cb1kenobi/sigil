/**
 * What a crash is printed as when it may not say what it was, and the one place
 * that sentence is written (SIG-905).
 *
 * `error-handler.ts` renders a crash with it, and `main()` hands the effect
 * variant to the signals graph through the run's slot. It is a module of its own
 * and not part of the error handler because the second of those is called by
 * `src/index.ts` alone: `effectCrashLine()` was exported from
 * `@ttylabs/sigil/error-handler` for no reader outside the package, and the entry
 * is where a name becomes API (SIG-1221).
 *
 * @module
 */

import debug from '../debug/index.js';
import { __ } from '../i18n/index.js';
import { isCLIError } from './cli-error.js';
import { safeLog } from './safe-log.js';
import { isSystemError } from './system-error.js';

const { log } = debug('sigil:error');

/**
 * What a crash says when it may not say what it was.
 *
 * Written for the person running a built app, who cannot do anything with
 * `Cannot read properties of undefined` and should not be shown a path on the
 * author's machine: it names no error and no frame, and tells them how to get
 * the rest. `DEBUG=sigil:error` is the route that already existed, since the
 * handler logs the whole error before it renders it.
 *
 * @returns The sentence, translated.
 */
export function genericCrashMessage(): string {
  return __`Something went wrong. Run it again with DEBUG=sigil:error set to see what happened.`;
}

/**
 * The line a crash is printed as when it may not say what it was.
 *
 * @returns `Error: ` and the generic sentence, translated.
 */
export function genericCrashLine(): string {
  return __`Error: ${genericCrashMessage()}`;
}

/**
 * What the default effect error handler prints for an error, if not its message
 * (SIG-905).
 *
 * The same rule `humanText()` applies, asked by an error that did not come through
 * `main()`'s own path: an effect threw. A `CLIError` and a system error are
 * reports and keep their message, and a crash in a call that prints crashes as
 * one generic line is that line, with the whole error logged to `DEBUG=sigil:error`
 * as `errorHandler()` logs it. Read from the slot the effect captured, so a nested call
 * that says otherwise is answered for.
 *
 * @param err - What the effect threw.
 * @param crashes - The slot's `crashes`, which the effect captured with the slot
 * rather than reading from the running call (SIG-906).
 * @returns The line, or `undefined` for the message to be printed whole.
 */
export function effectCrashLine(
  err: unknown,
  crashes: 'message' | 'stack' | undefined
): string | undefined {
  if (isCLIError(err) || isSystemError(err) || crashes !== 'message') {
    return undefined;
  }
  safeLog(log, err);
  return genericCrashLine();
}
