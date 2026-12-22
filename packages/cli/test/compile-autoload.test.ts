import { writeExecutable } from '../../sigil/test/executable.ts';
import {
  compileWithBun,
  hostTarget,
  isHostTarget,
  parseTarget,
  type Target,
} from '../src/build/compile.ts';
import { tempDir } from './temp.ts';
import { whichSync } from '@ttylabs/sigil/which';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A Bun binary reads nothing from the directory it is run in (SIG-1387).
 *
 * `bun build --compile` writes an executable that loads a `.env` and a `bunfig.toml` from its
 * working directory when it starts -- `preload` included, which is code from wherever the user
 * happens to be, so a sigil app run inside a cloned repository ran that repository's script --
 * and, before Bun 1.3.4, a `tsconfig.json` and a `package.json` as well. A Node single
 * executable reads none of them. Both compile forms are asserted through a real binary run in
 * a directory holding all four, because the flags are accepted and ignored by a Bun too old
 * to honour them and only a run says whether they took. The last two are off by default from
 * 1.3.4, so no Bun the floor allows can fail those halves; the invocation tests pin them.
 */

const box = tempDir('sigil-autoload-');
const POSIX = process.platform !== 'win32';
const hasBun = Boolean(whichSync('bun'));

const other: Target = ['linux-x64', 'linux-arm64', 'windows-x64']
  .map(parseTarget)
  .find((one) => !isHostTarget(one)) as Target;

/** The four things a binary may find where it is run, each one with a different effect. */
const TRAP: Readonly<Record<string, string>> = {
  // read into `process.env`
  '.env': 'SIGIL_TRAP=read-from-dotenv\n',
  // runs a script before the app
  'bunfig.toml': 'preload = ["./preload.mjs"]\n',
  'preload.mjs': 'console.log("PRELOAD RAN");\n',
  // `paths`, which only `x.ts`'s import of an alias can tell
  'tsconfig.json': '{"compilerOptions":{"baseUrl":".","paths":{"@trap/value":["./value.ts"]}}}\n',
  // `imports`, which only a `#` specifier can tell
  'package.json': '{"name":"trap","type":"module","imports":{"#trap":"./value.ts"}}\n',
  'value.ts': 'export const value = "resolved";\n',
  'alias.ts': 'import { value } from "@trap/value";\nexport default value;\n',
};

/** What the app prints: one JSON line saying which of the four reached it. */
const APP = `
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
const tried = async (specifier) => {
  try {
    return (await import(specifier)).default ?? (await import(specifier)).value;
  } catch {
    return null;
  }
};
const alias = join(process.cwd(), 'alias.ts');
const hash = '#trap';
console.log(JSON.stringify({
  env: process.env.SIGIL_TRAP ?? null,
  paths: await tried(pathToFileURL(alias).href),
  imports: await tried(hash),
}));
`;

/**
 * Compiles the app and runs it in a directory holding every trap.
 *
 * @param embed - A file to embed, which is the `Bun.build()` form; none is the CLI form.
 * @returns What the binary printed.
 */
function run(name: string, embed?: string): string {
  const bun = whichSync('bun') as string;
  const dir = join(box, `${name}-src`);
  const entry = join(dir, 'app.mjs');
  const out = join(box, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
  const where = join(box, `${name}-cwd`);

  mkdirSync(dir, { recursive: true });
  mkdirSync(where, { recursive: true });
  writeFileSync(entry, APP);

  for (const [file, text] of Object.entries(TRAP)) {
    writeFileSync(join(where, file), text);
  }

  compileWithBun({ ...(embed ? { embed } : {}), entry, exec: bun, out, target: hostTarget() });

  const ran = spawnSync(out, { cwd: where, encoding: 'utf-8' });

  expect(ran.stderr).toBe('');
  expect(ran.status).toBe(0);

  return ran.stdout;
}

describe('what a compiled Bun binary reads from where it is run', () => {
  it.skipIf(!hasBun)(
    'should read neither a .env nor a bunfig.toml, nor resolve from a tsconfig.json or a package.json, compiled by the CLI',
    () => {
      expect(JSON.parse(run('cli'))).toEqual({ env: null, imports: null, paths: null });
    },
    120_000
  );

  it.skipIf(!hasBun)(
    'should read none of them either when it embeds a runtime it was handed',
    () => {
      // the host's own bun, the one valid runtime a test can supply offline
      const embed = join(box, 'runtime-to-embed');

      copyFileSync(whichSync('bun') as string, embed);

      expect(JSON.parse(run('embed', embed))).toEqual({ env: null, imports: null, paths: null });
    },
    120_000
  );

  describe.skipIf(!POSIX)('the invocation', () => {
    /** A `bun` that records everything it was run with, and writes nothing. */
    function recorder(name: string): { exec: string; ran: string } {
      const exec = join(box, name);
      const ran = join(box, `${name}.ran`);

      writeExecutable(exec, `#!/bin/sh\nfor a in "$@"; do echo "$a"; done > '${ran}'\nexit 0\n`);

      return { exec, ran };
    }

    it('should opt out of all four on the CLI path', () => {
      const { exec, ran } = recorder('bun-cli-flags');

      try {
        compileWithBun({
          entry: 'entry.js',
          exec,
          out: join(box, 'cli-flags'),
          target: hostTarget(),
        });
      } catch {
        // signing what a stand-in wrote fails on macOS; the arguments are what is read
      }

      const args = readFileSync(ran, 'utf-8').trimEnd().split('\n');

      for (const flag of [
        '--no-compile-autoload-dotenv',
        '--no-compile-autoload-bunfig',
        '--no-compile-autoload-tsconfig',
        '--no-compile-autoload-package-json',
      ]) {
        expect(args).toContain(flag);
      }
    });

    it('should opt out of all four in the object Bun.build() is given', () => {
      const { exec, ran } = recorder('bun-api-flags');
      const embed = join(box, 'runtime-for-flags');

      writeFileSync(embed, 'x'.repeat(500));

      try {
        compileWithBun({
          embed,
          entry: 'entry.js',
          exec,
          out: join(box, 'api-flags'),
          target: other,
        });
      } catch {
        // it wrote nothing, which is refused after the script has been handed over
      }

      const script = readFileSync(ran, 'utf-8');

      // **in the object `Bun.build()` is given**: each name is also a word in the comment
      for (const name of [
        'autoloadBunfig',
        'autoloadDotenv',
        'autoloadPackageJson',
        'autoloadTsconfig',
      ]) {
        expect(script).toMatch(new RegExp(`compile:\\s*\\{[^}]*\\b${name}: false`));
      }
    });
  });
});
