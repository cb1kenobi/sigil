/**
 * Whether a usage line writes its command slot as `[command]` rather than
 * `<command>` (SIG-1108).
 *
 * Leaving the command out is not an error when something answers without it: a
 * `default` child is dispatched when argv names none, and a command with a `run`
 * of its own -- the schema's, for the root -- is what runs when argv stops at it.
 * **One definition**, because the help screen, the markdown reference and the
 * REPL's usage hint each wrote the first half of that and none the second, so a
 * single-command app printed `<command>` three times over for a program that does
 * its work bare.
 *
 * Leaf module, so the completion entry can ask it without pulling the help
 * screen's element tree and theme into its graph -- and so can
 * `@ttylabs/sigil/internal/toolchain`, which publishes both rules here to the
 * toolchain and nothing else (SIG-1222). `usageTakesOptions()` lives beside it for
 * that reason: it is the other half of the usage line and has no more need of the
 * screen than this has.
 *
 * @param parts - What answers without a command.
 * @param parts.defaultChild - Whether one of its subcommands is the `default`.
 * @param parts.runnable - Whether the command itself has a `run`.
 * @returns Whether the slot is optional.
 */
export function commandSlotIsOptional(parts: {
  defaultChild: boolean;
  runnable: boolean;
}): boolean {
  return parts.defaultChild || parts.runnable;
}

/**
 * Whether a usage line says `[options]`.
 *
 * A command's own options always do. What it inherits, and what a `help` hook
 * contributes, do not under a command that claims the rest of argv: nothing after
 * its name is read as an option of the app's, so the line would promise what the
 * parser will not read (SIG-1003, SIG-1054). **One definition** of that rule,
 * because help and the markdown reference each decided it and a hook section was
 * the part they decided differently. The reference and the REPL footer have no
 * hook to ask, so they pass `contributed: false`.
 *
 * @param parts - What the command could put on the line.
 * @param parts.contributed - Whether a `help` hook section has an option in it.
 * @param parts.inherited - Whether an ancestor declares an option a reader can see.
 * @param parts.own - Whether the command declares a visible option itself.
 * @param parts.passthrough - Whether the command claims the rest of argv.
 * @returns Whether to print `[options]`.
 */
export function usageTakesOptions(parts: {
  contributed: boolean;
  inherited: boolean;
  own: boolean;
  passthrough: boolean;
}): boolean {
  return parts.own || (!parts.passthrough && (parts.inherited || parts.contributed));
}
