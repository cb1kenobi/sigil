import { BUN_AOT_FROM } from '../src/build/compile.ts';
import { compare, isVersion } from '../src/build/runtimes.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';

/**
 * The `bun` on `PATH`, when it is one that compiles ahead of time (SIG-1389), and `undefined`
 * when there is none or it is older than `BUN_AOT_FROM`.
 *
 * One definition for every test that builds with `--aot`, because a Bun that is too old does not
 * refuse the flag -- it takes it and writes a JIT binary -- so a test gated on "there is a bun"
 * would run and pass over a binary that was never ahead of time.
 */
export const aotBun: string | undefined = ((): string | undefined => {
  const bun = whichSync('bun');

  if (bun === undefined) {
    return undefined;
  }

  // `stdout` is null when the spawn failed, which a `bun.cmd` shim does on Windows without a shell
  const version = spawnSync(bun, ['--revision'], { encoding: 'utf-8' }).stdout?.split('+')[0] ?? '';

  return isVersion(version) && compare(version, BUN_AOT_FROM) >= 0 ? bun : undefined;
})();
