import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every lookup in a published package's source leaves the working directory out
 * (SIG-1407). What they find is run, and on Windows the working directory is
 * otherwise looked in first, so a `git.exe` in a cloned repository would be it.
 */

const PACKAGES = fileURLToPath(new URL('../../', import.meta.url));

/** The calls that look a name up, as they are written, with their arguments. */
const CALL =
  /(?<![\w.])(?:which|whichSync|whichAll|whichAllSync)\(([^()]*(?:\([^()]*\))?[^()]*)\)/g;

/**
 * What may look without saying so: a path under `System32`, which is no lookup,
 * and `resolveEditor()` and `pty`'s asking what a second lookup would find.
 */
const ALLOWED = new Map([
  ['editor.ts', ["system32('notepad.exe')", "'vi', { path }"]],
  ['spawn.ts', ['command, lookup']],
]);

/** Every source file of every package, `which.ts` itself left out. */
function sources(): string[] {
  return readdirSync(PACKAGES).flatMap((name) => {
    const src = join(PACKAGES, name, 'src');
    return readdirSync(src, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((file) => basename(file) !== 'which.ts');
  });
}

describe('what a lookup finds is run', () => {
  const calls = sources().flatMap((file) =>
    [
      ...readFileSync(file, 'utf8')
        // comments name `which()` and do not call it
        .replaceAll(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
        .matchAll(CALL),
    ].map((match) => ({ file, args: match[1]!.trim() }))
  );

  it('should be found by this test', () => {
    expect(calls.length).toBeGreaterThan(8);
  });

  it('should be looked for outside the working directory', () => {
    const without = calls.filter(
      ({ file, args }) =>
        !args.includes('excludeCwd: true') && !ALLOWED.get(basename(file))?.includes(args)
    );

    expect(without).toStrictEqual([]);
  });
});
