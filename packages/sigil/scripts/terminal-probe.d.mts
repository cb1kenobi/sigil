// The types of `terminal-probe.mjs`, which is plain JavaScript run by hand: a test imports
// its list of probes, and under `noImplicitAny` an import with no declaration is TS7016.
// Only what a test reads is declared.

/** One thing to draw and what a terminal that agrees with us shows. */
export interface Probe {
  title: string;
  expect: string;
  run: (canvas: never, write: never) => unknown;
}

/** Every probe, in the order the script draws them. */
export const PROBES: Probe[];
