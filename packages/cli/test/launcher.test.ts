import { word } from '../src/shell.ts';
import { bounded } from './boundary.ts';
import { copyFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The launcher: what the `sigil` bin runs before it loads the toolchain (SIG-1152).
 *
 * pnpm links the **app's** `@ttylabs/sigil` to the toolchain, in range or not, and an older runtime
 * lacks the subpaths the toolchain imports -- so Node failed with `ERR_PACKAGE_PATH_NOT_EXPORTED`
 * before the refusal of SIG-1120 could print. These tests lay a copy of the built toolchain out the
 * way pnpm does, one `node_modules` holding the toolchain and the runtime side by side, with a
 * runtime that has dropped `./error-handler`, and spawn the real built bin.
 */

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '..');
const sigil = resolve(cli, '..', 'sigil');

const RUNTIME_VERSION = (
  JSON.parse(readFileSync(join(sigil, 'package.json'), 'utf-8')) as { version: string }
).version;

/** What a pnpm install lays out, so far as what the toolchain resolves goes. */
interface Installed {
  /** The `sigil` bin, which is the launcher. */
  readonly bin: string;
  /** The toolchain the launcher loads, run directly: the bin as it was before the launcher. */
  readonly toolchain: string;
  /** A directory the runtime's old copy writes a file in when it is imported. */
  readonly marker: string;
}

/**
 * A copy of the built toolchain, `range` in its manifest, beside the runtime it resolves.
 *
 * @param range - What the manifest says of the runtime, which is `workspace:^` in a checkout.
 * @param runtime - `old` for a runtime at `0.0.0` that exports its root and nothing else, and
 *   writes `marker` when imported; `unversioned` for one that exports as `old` does and names no
 *   version; `real` for this checkout's.
 */
function installed(range: string, runtime: 'old' | 'real' | 'unversioned'): Installed {
  const root = tempDir('sigil-launcher-');
  const scope = join(root, 'node_modules', '@ttylabs');
  const copy = join(scope, 'cli');
  const manifest = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf-8')) as {
    peerDependencies: Record<string, string>;
  };
  manifest.peerDependencies['@ttylabs/sigil'] = range;
  mkdirSync(copy, { recursive: true });
  writeFileSync(join(copy, 'package.json'), JSON.stringify(manifest));
  copyFixture(join(cli, 'dist'), join(copy, 'dist'));

  const marker = join(root, 'imported');
  const runtimeDir = join(scope, 'sigil');
  if (runtime === 'real') {
    symlinkSync(realpathSync(sigil), runtimeDir, 'junction');
  } else {
    mkdirSync(runtimeDir, { recursive: true });
    writeFileSync(
      join(runtimeDir, 'package.json'),
      JSON.stringify({
        exports: { '.': './index.mjs' },
        name: '@ttylabs/sigil',
        ...(runtime === 'old' && { version: '0.0.0' }),
      })
    );
    writeFileSync(
      join(runtimeDir, 'index.mjs'),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'imported');\nexport const main = () => {};\n`
    );
  }

  return {
    bin: join(copy, 'dist', 'sigil.mjs'),
    marker,
    toolchain: join(copy, 'dist', 'toolchain.mjs'),
  };
}

/** A directory to run in: a pnpm app, as far as the package manager is read. */
function pnpmApp(): string {
  const app = bounded(tempDir('sigil-launcher-app-'));
  writeFileSync(join(app, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
  return app;
}

describe('the sigil bin, before it loads the toolchain', () => {
  it('should fail with ERR_PACKAGE_PATH_NOT_EXPORTED when the toolchain is run on an old runtime', async () => {
    // the control: the layout is what reproduces the defect, and it is the toolchain run
    // directly -- which is what the bin was -- that shows it, so the test below cannot pass
    // by the layout having stopped being broken
    const { toolchain } = installed(`^${RUNTIME_VERSION}`, 'old');
    const ran = await run(toolchain, pnpmApp(), ['--version']);

    expect(ran.code).not.toBe(0);
    expect(ran.stderr).toContain('ERR_PACKAGE_PATH_NOT_EXPORTED');
    expect(ran.stderr).not.toContain('is installed for this app');
  });

  it('should refuse a runtime outside the range before importing it, as pnpm would be told', async () => {
    const { bin, marker } = installed(`^${RUNTIME_VERSION}`, 'old');
    const ran = await run(bin, pnpmApp(), ['--version']);

    expect(ran.stderr).not.toContain('ERR_PACKAGE_PATH_NOT_EXPORTED');
    expect(ran.stderr).toContain('@ttylabs/sigil 0.0.0 is installed for this app');
    expect(ran.stderr).toContain(`@ttylabs/cli ${RUNTIME_VERSION} builds against`);
    expect(ran.stderr).toContain(`pnpm add ${word(`@ttylabs/sigil@^${RUNTIME_VERSION}`)}`);
    expect(ran.code).toBe(1);
    // refused is not loaded: the runtime's own entry never ran
    expect(existsSync(marker)).toBe(false);
  });

  it('should say what the toolchain says for an app, in the same words', async () => {
    // one function judges both, and this is the sentence it would have printed from `check`
    const { bin } = installed('^99.0.0', 'real');
    const ran = await run(bin, pnpmApp(), ['--help']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(`@ttylabs/sigil ${RUNTIME_VERSION} is installed for this app`);
    expect(ran.stderr).toContain(
      'the code it writes imports helpers from the runtime, and those are not the same across versions.'
    );
    expect(ran.stderr).toContain(
      `Or install the @ttylabs/cli that matches @ttylabs/sigil ${RUNTIME_VERSION}.`
    );
  });

  it('should load the toolchain when the runtime is in range', async () => {
    const { bin } = installed(`^${RUNTIME_VERSION}`, 'real');
    const ran = await run(bin, pnpmApp(), ['--version']);

    expect(ran.stderr).toBe('');
    expect(ran.stdout.trim()).toBe(RUNTIME_VERSION);
    expect(ran.code).toBe(0);
  });

  it('should judge nothing in a checkout, whose range is a workspace spec', async () => {
    const { bin } = installed('workspace:^', 'real');
    const ran = await run(bin, pnpmApp(), ['--version']);

    expect(ran.stderr).toBe('');
    expect(ran.code).toBe(0);
  });

  it('should leave a runtime it cannot read a version from to the import', async () => {
    // refusing what it cannot judge would be a launcher that breaks an install it does not
    // understand; the toolchain's own import says what is wrong with this one
    const { bin } = installed(`^${RUNTIME_VERSION}`, 'unversioned');
    const ran = await run(bin, pnpmApp(), ['--version']);

    expect(ran.stderr).not.toContain('is installed for this app');
    expect(ran.stderr).not.toContain('Found no installed');
    expect(ran.stderr).toContain('ERR_PACKAGE_PATH_NOT_EXPORTED');
  });

  it('should import nothing but node builtins, which is what lets it run before the runtime', () => {
    const code = readFileSync(join(cli, 'dist', 'sigil.mjs'), 'utf-8');
    const builtins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)]);
    const specifiers = [
      ...code.matchAll(/^import\s[^;]*?from\s*["']([^"']+)["']/gm),
      ...code.matchAll(/^import\s*["']([^"']+)["']/gm),
      ...code.matchAll(/\bimport\(\s*([^)]*)\)/g),
    ].map((match) => match[1]);

    expect(specifiers.length).toBeGreaterThan(0);
    // the one dynamic import is a variable holding the toolchain's file name
    for (const specifier of specifiers.filter((it) => it !== 'TOOLCHAIN_ENTRY')) {
      expect(builtins.has(specifier), specifier).toBe(true);
    }
    expect(code.startsWith('#!/usr/bin/env node\n')).toBe(true);
  });
});
