/**
 * Whether a test that opens a pty through `bun` has to run here, or may skip
 * (SIG-865).
 *
 * Nothing in node opens a pty, so `Bun.spawn({ terminal })` is the only way this
 * repository has to drive a real terminal, and a test that needs one is gated on
 * there being a `bun`. A gate that only skips is a gate that goes quiet: CI lost
 * its `bun` and the real-bash half of `completion.test.ts` skipped and reported
 * green. So the one rule lives here, for the files that need it
 * (`packages/cli/test/hung-up-terminal.test.ts` and `completion.test.ts` beside this file,
 * and `vt/spawn.test.ts`, which runs a Bun *host* and opens no pty):
 * Windows has no pty of this kind and always skips, and anywhere else a missing
 * `bun` skips **except on CI**, where the test has to run and so fails.
 *
 * It takes the `bun` the caller found instead of looking one up, because the
 * two packages find it through different `whichSync()`s -- `@ttylabs/cli`'s tests
 * read the built package and `@ttylabs/sigil`'s read its source -- and a lookup
 * here would have to import one of them.
 *
 * @param found - What `whichSync('bun')` answered.
 * @returns The `bun` to run, if a pty can exist here at all; whether there is
 *   one; whether CI demands one; and whether the suite should skip.
 */
export function bunPty(found: string | undefined): {
  available: boolean;
  bun: string | undefined;
  mustRun: boolean;
  skip: boolean;
} {
  const windows = process.platform === 'win32';
  const bun = windows ? undefined : found;
  const available = bun !== undefined;
  const mustRun = !windows && process.env.CI !== undefined;

  return { available, bun, mustRun, skip: windows || (!available && !mustRun) };
}
