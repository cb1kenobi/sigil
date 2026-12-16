import { checkRuntime, ownRuntimeRange } from '../src/build/runtime-range.ts';
import { word } from '../src/shell.ts';
import { bounded, capped } from './boundary.ts';
import { copyFixture, linkedFixture } from './copy-fixture.ts';
import { run } from './spawned.ts';
import { tempDir } from './temp.ts';
import {
  existsSync,
  mkdirSync,
  realpathSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The range of `@ttylabs/sigil` the toolchain builds an app against (SIG-1114).
 *
 * What the code `sigil build` writes imports comes out of the app's own installed
 * runtime, so a runtime the toolchain was not written against is a build that fails when
 * it runs, or works differently, with nothing said. Each case here is one of the three
 * the ticket names -- in range, out of range, missing -- plus what the check must leave
 * alone: a checkout, whose manifest holds `workspace:^`, which is every build this
 * repository makes.
 */

const here = dirname(fileURLToPath(import.meta.url));

/** The toolchain's package directory, and the runtime's beside it. */
const cli = resolve(here, '..');
const sigil = resolve(cli, '..', 'sigil');

/** The version this checkout's runtime is. */
const RUNTIME_VERSION = (
  JSON.parse(readFileSync(join(sigil, 'package.json'), 'utf-8')) as { version: string }
).version;

/**
 * An app in a fresh directory, with a `@ttylabs/sigil` at `version` installed, or none.
 *
 * @param version - The installed runtime, or none.
 * @param root - Where the app lives. A fresh temp directory, unless a test is putting it
 *   under a workspace root it planted.
 */
function appWith(
  version: string | undefined,
  root = tempDir('sigil-runtime-range-')
): Parameters<typeof checkRuntime>[0] {
  // a repository, and a workspace root that names no manager, so neither a lockfile nor a
  // workspace above the temp directory is the app's (SIG-1150, SIG-1179)
  const topped = capped(bounded(root));
  if (version !== undefined) {
    const pkg = join(topped, 'node_modules', '@ttylabs', 'sigil');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@ttylabs/sigil', version }));
  }
  return {
    entry: join(topped, 'index.mjs'),
    manifest: { dependencies: ['@ttylabs/sigil'], path: join(topped, 'package.json') },
    root: topped,
  };
}

describe('the runtime an app has installed', () => {
  const own = { range: '^1.2.0', version: '1.4.0' };

  it('should pass a runtime inside the range', () => {
    expect(() => checkRuntime(appWith('1.2.0'), own)).not.toThrow();
    expect(() => checkRuntime(appWith('1.9.3'), own)).not.toThrow();
  });

  it('should refuse a runtime outside it, naming both versions and what to install', () => {
    expect.assertions(5);
    try {
      checkRuntime(appWith('2.0.0'), own);
    } catch (e: unknown) {
      const message = (e as Error).message;
      expect(message).toContain('@ttylabs/sigil 2.0.0');
      expect(message).toContain('@ttylabs/cli 1.4.0');
      expect(message).toContain('^1.2.0');
      // quoted as a shell reads it, which a caret is not safe in
      expect(message).toContain(`npm install ${word('@ttylabs/sigil@^1.2.0')}`);
      expect((e as Error).name).toBe('CLIError');
    }
  });

  it('should refuse a runtime older than the range as well as newer', () => {
    expect(() => checkRuntime(appWith('1.1.9'), own)).toThrow(/1\.1\.9/u);
  });

  it('should refuse an app with no runtime installed, and say where it looked', () => {
    expect(() => checkRuntime(appWith(undefined), own)).toThrow(
      /no installed @ttylabs\/sigil.*npm install '@ttylabs\/sigil@\^1\.2\.0'/su
    );
  });

  it('should refuse with npm install when a workspace root sits above the app', () => {
    // a `.git` is not a ceiling once a workspace root is above it, short of home. The
    // review of SIG-1179 ran the suite with `TMPDIR` under a `pnpm-workspace.yaml` and
    // this refusal said `pnpm add`. `capped()` stops the walk at the app.
    const above = tempDir('sigil-runtime-range-workspace-above-');
    writeFileSync(join(above, 'pnpm-workspace.yaml'), 'packages:\n  - "**"\n');
    writeFileSync(
      join(above, 'package.json'),
      `${JSON.stringify({ private: true, workspaces: ['**'] })}\n`
    );
    expect(() => checkRuntime(appWith('2.0.0', join(above, 'app')), own)).toThrow(
      `npm install ${word('@ttylabs/sigil@^1.2.0')}`
    );
  });

  it('should find a hoisted runtime through a symlink without reading a lockfile or a workspace root above its temp directory', () => {
    // `sigil check link` has the runtime above the app's real path and not above the
    // link's, and refusing it as not installed told the author to install what was there.
    // The repository used to be a plain temp directory, and the bounded root `appWith`
    // plants was thrown away with the spread, so the refusal walked out of the temp
    // directory. A `yarn.lock` above it turned `npm install` into `yarn add`, and the
    // assertion matched only the version, so the suite still passed (SIG-1179).
    // A workspace root above that lockfile reopens the walk past the `.git`, and the
    // same `yarn.lock` is read again. `capped()` on the repository stops it there.
    const outer = tempDir('sigil-runtime-range-hoist-outer-');
    writeFileSync(join(outer, 'pnpm-workspace.yaml'), 'packages:\n  - "**"\n');
    const above = join(outer, 'above');
    mkdirSync(above);
    writeFileSync(join(above, 'yarn.lock'), '');
    const repo = capped(bounded(join(above, 'repo')));
    const pkg = join(repo, 'node_modules', '@ttylabs', 'sigil');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ version: '1.2.0' }));
    const real = join(repo, 'packages', 'app');
    mkdirSync(real, { recursive: true });
    const link = join(tempDir('sigil-runtime-range-link-'), 'app');
    symlinkSync(real, link, 'junction');

    const app = { ...appWith(undefined), root: link };
    expect(() => checkRuntime(app, own)).not.toThrow();
    let message = '';
    try {
      checkRuntime(app, { range: '^2.0.0', version: '2.0.0' });
    } catch (e: unknown) {
      message = (e as Error).message;
    }
    expect(message).toContain('@ttylabs/sigil 1.2.0');
    expect(message).toContain(`npm install ${word('@ttylabs/sigil@^2.0.0')}`);
  });

  it('should quote what it prints for a shell when the range has a space in it', () => {
    expect(() =>
      checkRuntime(appWith('3.0.0'), { range: '>=1.2.0 <2.0.0', version: '1.4.0' })
    ).toThrow(/npm install '@ttylabs\/sigil@>=1\.2\.0 <2\.0\.0'/u);
  });

  it('should hold a pre-release to npm rule, so a release candidate pair agrees', () => {
    // the toolchain at `1.0.0-rc.2` packs `^1.0.0-rc.2`, which allows the runtime at
    // the same candidate and not at the one before it, nor the final release's range
    expect(() =>
      checkRuntime(appWith('1.0.0-rc.2'), { range: '^1.0.0-rc.2', version: '1.0.0-rc.2' })
    ).not.toThrow();
    expect(() =>
      checkRuntime(appWith('1.0.0-rc.1'), { range: '^1.0.0-rc.2', version: '1.0.0-rc.2' })
    ).toThrow(/1\.0\.0-rc\.1/u);
    expect(() =>
      checkRuntime(appWith('1.0.0-rc.2'), { range: '^1.0.0', version: '1.0.0' })
    ).toThrow(/1\.0\.0-rc\.2/u);
  });

  it('should leave a checkout alone: a workspace spec is no range, so nothing is judged', () => {
    // `workspace:^` is what a manifest holds until the package manager packs it, and
    // is what every build in this repository -- the examples, the demos, these tests --
    // is made by. It must not refuse them, whatever is installed or is not
    for (const range of ['workspace:^', 'workspace:*', 'workspace:~', '']) {
      expect(() => checkRuntime(appWith('9.9.9'), { range, version: '0.0.1' })).not.toThrow();
      expect(() => checkRuntime(appWith(undefined), { range, version: '0.0.1' })).not.toThrow();
    }
  });

  it('should say nothing when the toolchain declares no range at all', () => {
    expect(() => checkRuntime(appWith('9.9.9'), undefined)).not.toThrow();
  });

  it('should print no raw control character from a version it was handed', () => {
    expect.assertions(2);
    try {
      checkRuntime(appWith('1.0.0\u001b]8;;x\u0007'), own);
    } catch (e: unknown) {
      // the message's own line breaks are the one control character it is meant to hold
      expect((e as Error).message.replaceAll('\n', '')).not.toMatch(/\p{Cc}/u);
      expect((e as Error).message).toContain('@ttylabs/sigil');
    }
  });
});

describe("the toolchain's own range", () => {
  /** A package named `name` with `peers`, and a directory inside it `depth` levels down. */
  function packageAt(name: string, peers: Record<string, string> | undefined, depth: string[]) {
    const root = tempDir('sigil-own-range-');
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name, peerDependencies: peers, version: '2.3.4' })
    );
    const inside = join(root, ...depth);
    mkdirSync(inside, { recursive: true });
    return { inside, root };
  }

  it('should be found from the built chunks directory as well as from src/build', () => {
    // the built toolchain keeps this code in `dist/chunks/` and the source run is
    // `src/build/`: a fixed `../package.json` is right for one of them
    for (const depth of [['src', 'build'], ['dist', 'chunks'], []]) {
      const { inside } = packageAt('@ttylabs/cli', { '@ttylabs/sigil': '^2.3.4' }, depth);
      expect(ownRuntimeRange(inside)).toStrictEqual({ range: '^2.3.4', version: '2.3.4' });
    }
  });

  it('should skip a nearer manifest that is not the toolchain', () => {
    const { inside, root } = packageAt('@ttylabs/cli', { '@ttylabs/sigil': '^2.3.4' }, [
      'dist',
      'chunks',
    ]);
    writeFileSync(join(root, 'dist', 'package.json'), JSON.stringify({ name: 'something-else' }));
    expect(ownRuntimeRange(inside)?.range).toBe('^2.3.4');
  });

  it('should be nothing where the toolchain declares no peer', () => {
    const { inside } = packageAt('@ttylabs/cli', undefined, ['src']);
    expect(ownRuntimeRange(inside)).toBeUndefined();
  });

  it("should be this checkout's own manifest by default, which is a workspace spec", () => {
    const manifest = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf-8')) as {
      peerDependencies: Record<string, string>;
      version: string;
    };
    expect(ownRuntimeRange()).toStrictEqual({
      range: manifest.peerDependencies['@ttylabs/sigil'],
      version: manifest.version,
    });
    expect(manifest.peerDependencies['@ttylabs/sigil']).toBe('workspace:^');
  });
});

describe('sigil check, from the built toolchain', () => {
  /**
   * A copy of the built toolchain whose manifest says `range`, which is what a published
   * one holds in place of `workspace:^`. The copy is the whole of what a spawned
   * toolchain reads of itself -- `dist/` and the manifest -- with the dependencies it
   * imports linked beside it, so what runs is the built chunks and not the source.
   */
  function toolchainWith(range: string): string {
    const root = tempDir('sigil-toolchain-copy-');
    const manifest = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf-8')) as {
      dependencies: Record<string, string>;
      peerDependencies: Record<string, string>;
    };
    manifest.peerDependencies['@ttylabs/sigil'] = range;
    writeFileSync(join(root, 'package.json'), JSON.stringify(manifest));
    copyFixture(join(cli, 'dist'), join(root, 'dist'));
    // one junction per dependency, to where it really is, rather than one to the whole
    // `node_modules`: a pnpm link inside a linked directory is a junction reached through
    // a junction, which node on Windows did not resolve (`Cannot find package
    // '@ttylabs/sigil'` from the copy, on all three Windows jobs). A link straight to the
    // real directory is what `linkedFixture()` makes, and resolves everywhere
    for (const name of Object.keys(manifest.dependencies)) {
      const link = join(root, 'node_modules', name);
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(realpathSync(join(cli, 'node_modules', name)), link, 'junction');
    }
    // the toolchain itself and not the bin, which is the launcher since SIG-1152: the launcher
    // asks the same question of the copy the toolchain resolves, and in this layout that copy
    // is the app's, so a bin would be refused there and never reach what these test.
    // `launcher.test.ts` runs the bin
    return join(root, 'dist', 'toolchain.mjs');
  }

  const fixture = join(here, 'fixtures', 'buildable');

  it('should refuse an app whose runtime is outside the range, and exit 1', async () => {
    const app = capped(bounded(linkedFixture(fixture, 'sigil-runtime-range-app-')));
    const bin = toolchainWith('^99.0.0');

    const ran = await run(bin, app, ['check']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(`@ttylabs/sigil ${RUNTIME_VERSION} is installed for this app`);
    expect(ran.stderr).toContain('^99.0.0');
    expect(ran.stderr).toContain(`npm install ${word('@ttylabs/sigil@^99.0.0')}`);
  });

  it('should refuse a build the same way, and write no dist', async () => {
    const app = capped(bounded(linkedFixture(fixture, 'sigil-runtime-range-build-')));
    const ran = await run(toolchainWith('^99.0.0'), app, ['build']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(`npm install ${word('@ttylabs/sigil@^99.0.0')}`);
    expect(existsSync(join(app, 'dist'))).toBe(false);
  });

  it('should refuse an app that has no runtime installed', async () => {
    const app = bounded(tempDir('sigil-runtime-range-none-'));
    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify({ dependencies: { '@ttylabs/sigil': '*' }, name: 'none', type: 'module' })
    );
    writeFileSync(join(app, 'index.js'), "export default { name: 'none' };\n");
    capped(app);

    const ran = await run(toolchainWith('^99.0.0'), app, ['check']);

    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain('Found no installed @ttylabs/sigil');
    expect(ran.stderr).toContain(`npm install ${word('@ttylabs/sigil@^99.0.0')}`);
  });

  it('should pass an app whose runtime is inside it, in check', async () => {
    // in range, so the check returns before the install line and nothing above the
    // temp directory is read. The three refusals above are the ones that walk.
    const app = linkedFixture(fixture, 'sigil-runtime-range-ok-');
    const ran = await run(toolchainWith(`^${RUNTIME_VERSION}`), app, ['check']);

    expect(ran.stderr).not.toContain('is installed for this app');
    expect(ran.code).toBe(0);
  });
});
