// The types of `arguments.mjs`, which is plain JavaScript run by hand: a test imports it,
// and under `noImplicitAny` an import with no declaration is TS7016.

/** How one option is read: a whole number of at least `min`, or any text. */
export type ArgumentOption = { min: number } | { string: true };

/** What `readArguments()` found. */
export interface ReadArguments {
  help: boolean;
  positional: string[];
  values: Record<string, number | string>;
}

/** Reads the command line of a script that is run by hand. */
export function readArguments(
  argv: string[],
  options: Readonly<Record<string, ArgumentOption>>
): ReadArguments;
