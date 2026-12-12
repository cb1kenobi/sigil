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
 * screen's element tree and theme into its graph.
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
