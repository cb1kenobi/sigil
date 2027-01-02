/** What a `CLIError` may be given beside its message. */
interface CLIErrorOptions {
  /** A stable, untranslated name for the kind of failure. Open-ended. */
  code?: string;
  /** What this wraps, when the failure was caused by another one. */
  cause?: unknown;
  /** The exit code the error handler sets. `1` unless given. */
  exitCode?: number;
}
/**
 * A failure the app or the framework reports on purpose.
 *
 * There are three kinds of failure and the error handler tells them apart by
 * asking one question of what was thrown: is it a `CLIError`? If it is, the
 * message was written for the person running the program and it is printed
 * alone, with no stack, and the process exits with the error's `exitCode`. If it
 * is not, it is a crash -- a `TypeError` out of `run()`, an invalid schema,
 * anything somebody threw without meaning it to reach a user -- and is printed as
 * one (see `Settings.crashes`). The exception is a Node system error, which is
 * reported the same way with its message escaped.
 *
 * `UsageError` is the subclass for what the person typed. An app subclasses this
 * for the failures of its own that it means to report, so that `catch` and
 * `beforeError` can branch on `instanceof` and a script can branch on `code`:
 *
 * ```js
 * class NoSuchProject extends CLIError {
 *   constructor(name) {
 *     super(`No project called "${name}"`, { code: 'no-such-project' });
 *   }
 * }
 * ```
 *
 * `exitCode` is an ordinary property, so a hook can change what one exits with.
 */
declare class CLIError extends Error {
  /**
   * Which failure this is, when the thrower said. Stable and not translated,
   * which is what a script reading the serialized error keys on.
   */
  readonly code: string | undefined;
  /** The exit code the error handler sets. `1` unless changed. */
  exitCode: number;
  /**
   * @param message - What to tell the user, already translated.
   * @param options - A `code`, a `cause`, and an `exitCode` other than `1`.
   */
  constructor(message: string, options?: CLIErrorOptions);
}
export { CLIErrorOptions as n, CLIError as t };