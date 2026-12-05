/**
 * Telling a command that a host is running it in this process, and not a
 * script's spawn (SIG-784, SIG-862).
 *
 * `completion --live` is a protocol between a generated shell script and a
 * process the script started: it writes to the real stdout and ends the process.
 * Any host that runs `main()` in its own process -- a `commandLine()` over a
 * screen of its own, the testing helper -- would be ended by it, so the query
 * asks here whether it is the process's own entry. Its own module and not
 * `command-line.ts`, because the testing entry marks a schema and that one pulls
 * in the whole command-line reader.
 *
 * A mark on the schema is the half a host that is not inside another `main()`
 * needs; a `main()` that is inside one is the other half, and `nested-call.ts`
 * already answers it. See `isNested()`.
 */

import type { Schema } from '../types.js';

/**
 * The key a schema is marked with when a host runs it a line at a time, shared
 * through `Symbol.for()` for the reason `run-output.ts` shares its slot: two
 * copies of the package must agree on it.
 */
const HOSTED = Symbol.for('@ttylabs/sigil.hosted');

/**
 * A copy of the schema marked as run by a host, in this process.
 *
 * `commandLine().run()` and `runCommand()` hand `main()` this copy, so that a
 * command which only makes sense as its own process -- the `completion --live`
 * query, which writes to the real stdout and ends the process -- can tell it is
 * not in one. The mark is a symbol-keyed property, so nothing that reads a schema
 * by name sees it. It is applied last, over the copy the hook wrappers made.
 *
 * @param schema - The schema a host runs.
 * @returns The marked copy.
 */
export function hosted(schema: Schema): Schema {
  return { ...schema, [HOSTED]: true } as Schema;
}

/**
 * Whether a host is running this schema in its own process.
 *
 * @param schema - `state.schema`.
 * @returns `true` for a copy {@link hosted} made.
 */
export function isHosted(schema: Schema): boolean {
  return (schema as unknown as Record<symbol, unknown>)[HOSTED] === true;
}
