/**
 * Two warnings that are not for the person at this prompt.
 *
 * Both of the Node features the REPL is built on are experimental, and each says so
 * once, on stderr, the first time it is used: `stripTypeScriptTypes()` on the first line
 * run, and the dynamic `import()` a script gets through `vm.constants
 * .USE_MAIN_CONTEXT_DEFAULT_LOADER` on the first one a line makes. In a terminal that
 * lands between two prompts, in front of whoever is typing, and the warning is for
 * whoever writes a program on top of the feature -- which this person did not.
 *
 * So exactly those two messages are taken out, by wrapping `process.emitWarning` once.
 * Anything else it is handed goes where it was going, and the README says the features
 * are experimental, so that nothing is hidden from the reader who wants to know.
 */

const EXPERIMENTAL =
  /^(?:stripTypeScriptTypes|vm\.USE_MAIN_CONTEXT_DEFAULT_LOADER) is an experimental feature/;

let installed = false;

/** Takes the two warnings out of this process, once. */
export function quietExperimental(): void {
  if (installed) {
    return;
  }
  installed = true;
  const emit = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    if (EXPERIMENTAL.test(typeof warning === 'string' ? warning : warning.message)) {
      return;
    }
    return (emit as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
}
