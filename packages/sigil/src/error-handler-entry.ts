/**
 * What `@ttylabs/sigil/error-handler` publishes (SIG-1232).
 *
 * The root entry is the one home of `CLIError`, `UsageError`, `errorExitCode`,
 * `errorHandler`, `errorMessage` and `renderError`, so this subpath exports only what
 * the root does not: the spelling of a value a message echoes, the question that tells
 * a Node system error from a crash, and the refusal of a parse another copy built. It is
 * a file of its own because `error-handler.ts` is the module the root, the renderer and
 * the tests import the handler from, and a module cannot publish less to one importer
 * than it does to another.
 *
 * @module
 */
export { escapeControls } from './util/escape-controls.js';
// the refusal of a parse another copy of sigil built, which a prompt asks before it
// reads one and which an ejected prompt imports from here (SIG-1116)
export { assertOwnParse } from './util/foreign-internal.js';
// the question that decides whether a failure is a report without being a
// `CLIError`, which `@ttylabs/cli` asks of what a bundle failed with
export { isSystemError } from './util/system-error.js';
