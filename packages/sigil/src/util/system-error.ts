/**
 * An error Node raised from a system call.
 *
 * A leaf module with no imports, so the error handler and the toolchain can ask
 * it without a cycle. `@ttylabs/sigil/error-handler` publishes it, and the root does not.
 */

/**
 * Whether a thrown value is one of Node's system errors: an `Error` with a string
 * `code` (`ENOENT`, `EACCES`, `EISDIR`) **and** a string `syscall` (`open`,
 * `mkdir`).
 *
 * Both, because `code` alone is set by npm, by rolldown (`PARSE_ERROR`) and by an
 * app's own errors, none of which is the file system answering a request. Node
 * sets `syscall` on every system error and nothing else commonly does, which is
 * what tells them apart. That takes in a failed `spawn` and a refused connection
 * as well as a file the file system refused. The error is tested itself and not through its `cause`: an `Error`
 * an app wrapped one in is the app's own report or its own bug, and which of the
 * two is the app's to say.
 *
 * Never throws, since it is asked on the error path and a getter of somebody's
 * own may.
 *
 * @param err - The thrown value.
 * @returns `true` when it is an `Error` carrying a string `code` and a string `syscall`.
 */
export function isSystemError(err: unknown): err is Error & { code: string; syscall: string } {
  try {
    if (!(err instanceof Error)) {
      return false;
    }

    const { code, syscall } = err as { code?: unknown; syscall?: unknown };
    return typeof code === 'string' && typeof syscall === 'string';
  } catch {
    return false;
  }
}
