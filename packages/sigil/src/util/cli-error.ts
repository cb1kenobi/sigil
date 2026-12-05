/**
 * A failure the program reports on purpose.
 *
 * A leaf module with no imports, so the parser, the error handler and the
 * published entry can all ask it without a cycle. `@ttylabs/sigil` and
 * `@ttylabs/sigil/error-handler` publish it.
 */

/**
 * The brand that says an error is a `CLIError`, written `Symbol.for()` so that
 * every copy of this package in a process agrees on it.
 */
const BRAND = Symbol.for('@ttylabs/sigil.CLIError');

/**
 * The exit code a deliberate failure asks for when it names none: `1`, "I could
 * not do what you asked", with `2` left to a usage error.
 */
export const FAILURE_EXIT_CODE = 1;

/** What a `CLIError` may be given beside its message. */
export interface CLIErrorOptions {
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
export class CLIError extends Error {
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
  constructor(message: string, options?: CLIErrorOptions) {
    super(message, options && 'cause' in options ? { cause: options.cause } : undefined);
    this.name = 'CLIError';
    this.code = options?.code;
    this.exitCode = options?.exitCode ?? FAILURE_EXIT_CODE;
  }
}

// the brand, on the prototype rather than on each instance, so it is on every
// instance of every subclass and in none of their own keys
Object.defineProperty(CLIError.prototype, BRAND, { value: true });

/**
 * Whether a thrown value is a `CLIError`, from this copy of the package or
 * another.
 *
 * Read off the brand rather than `instanceof`: an app that ends up with two
 * copies of `@ttylabs/sigil` -- one its own and one a plugin's -- has two
 * `CLIError` classes, and an error from one is not an `instanceof` the other. A
 * message somebody wrote for the user must not be printed as a crash for that
 * reason. `instanceof` is still how an app's own `catch` asks, since there it is
 * the app's own copy it holds.
 *
 * @param err - The thrown value.
 * @returns `true` when it carries the brand. Never throws.
 */
export function isCLIError(err: unknown): err is CLIError {
  try {
    return (
      typeof err === 'object' && err !== null && (err as Record<symbol, unknown>)[BRAND] === true
    );
  } catch {
    return false;
  }
}
