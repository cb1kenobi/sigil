import { n as CatalogTarget, r as PaletteEntry, t as CatalogOptions } from "./catalog-62dd6d1c.mjs";
import { m as PromptOptions } from "./prompt-9e1269b2.mjs";
interface PaletteOptions extends Omit<PromptOptions, "back" | "message">, CatalogOptions {
  /** What is being asked. Defaults to `Run a command`. */
  message?: string;
  /**
   * Whether to ask for the values the chosen command needs. Defaults to `true`.
   *
   * Turned off, the answer is the command's path and nothing else, which is
   * what a caller that wants to collect the values itself -- or to fill them in
   * from somewhere that is not a person -- asks for.
   */
  prompt?: boolean;
  /**
   * How many rows the list may take. Defaults to what the terminal has left
   * under the question.
   */
  rows?: number;
}
/** What the palette answered. */
interface PaletteResult {
  /** The argv a person would have typed, from the root. */
  readonly argv: string[];
  /** The command that was chosen. */
  readonly entry: PaletteEntry;
  /** What each slot was answered with, in the order the slots are listed. */
  readonly values: readonly (readonly string[])[];
}
/**
 * The command palette.
 *
 * Reads the registries, ranks them against what is typed, and answers with the
 * argv that runs what was chosen. Escape closes it and answers with nothing,
 * which is not an error: a palette is a thing you dismiss. Ctrl-C is still the
 * abort every prompt takes, because an app that cannot be quit because a filter
 * field swallowed it is the failure the binding order exists to prevent.
 *
 * @param target - The parse state, or anything carrying a context chain.
 * @param opts - What to ask, what to leave out, and where to draw.
 * @returns The chosen command and its argv, or nothing when it was dismissed.
 */
declare function commandPalette(target: CatalogTarget, opts?: PaletteOptions): Promise<PaletteResult | undefined>;
export { PaletteResult as n, commandPalette as r, PaletteOptions as t };