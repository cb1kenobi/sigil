// The types of `base-checkout.mjs`, which is plain JavaScript run by hand: a test imports
// it, and under `noImplicitAny` an import with no declaration is TS7016.

/** One command a checkout needs before its `dist/` is there to be read. */
export interface BuildStep {
  args: string[];
  command: string;
  label: string;
}

/** What a checkout needs before its `dist/` is there to be read. */
export const BUILD_STEPS: BuildStep[];

/** Runs a command and says how it ended. */
export function run(
  command: string,
  args: string[],
  options?: { cwd?: string; inherit?: boolean }
): Promise<{ code: number | null; output: string }>;

/** The commit a ref names. */
export function commitOf(repo: string, ref: string): string;

/** Makes a checkout of `ref`, builds it, hands it to `use`, and removes it. */
export function withBaseCheckout<T>(
  repo: string,
  ref: string,
  use: (root: string, sha: string) => Promise<T>,
  options?: { steps?: BuildStep[]; log?: (line: string) => void }
): Promise<T>;
