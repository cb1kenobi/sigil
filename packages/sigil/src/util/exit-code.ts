/**
 * Refuses an exit code that is not a whole number.
 *
 * What `app.exit()` and `commandLine().end()` both ask of a code, in one place, so the
 * two cannot come to disagree about what a valid one is (SIG-767): `app.exited` is the
 * value a host hands to `end()`, and a code `exit()` let through that `end()` then
 * refused was an unhandled rejection inside a `.then`. It throws rather than coerces
 * the way `main()`'s reading of `process.exitCode` does, because a code somebody
 * _passed_ is wrong at the call that passed it, with a stack that points there, where
 * one `process.exitCode` held is already a value the process has taken.
 *
 * @param code - The exit code the caller gave.
 * @throws {TypeError} When it is not an integer: a fraction, `NaN`, an infinity, a string.
 */
export function assertExitCode(code: number): void {
  if (!Number.isInteger(code)) {
    throw new TypeError('Expected an exit code that is an integer');
  }
}
