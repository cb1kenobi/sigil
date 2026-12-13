import { runtimeVersion } from '../src/build/bundled-extensions.ts';
import {
  addCommand,
  INSTALLERS,
  packageManagerOf,
  pnpFileOf,
} from '../src/build/package-manager.ts';
import { checkRuntime } from '../src/build/runtime-range.ts';
import { word } from '../src/shell.ts';
import { tempDir } from './temp.ts';
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * What the runtime check says to do, and what it refuses to explain away (SIG-1120).
 *
 * Three things SIG-1114 left open that this file holds: the install line is the app's
 * package manager's and not always `npm`, a Yarn Plug'n'Play app is refused as what it is
 * rather than as having no runtime, and what neither of those may disturb -- an app that
 * has a runtime still builds whichever manager or `.pnp.cjs` is beside it.
 */

const own = { range: '^1.2.0', version: '1.4.0' };

/** What `checkRuntime()` says about an app, or `undefined` when it lets it through. */
function refusal(app: Parameters<typeof checkRuntime>[0]): string | undefined {
  try {
    checkRuntime(app, own);
  } catch (error: unknown) {
    return (error as Error).message;
  }
  return undefined;
}

/**
 * An app in `root` (a fresh directory unless given) with a runtime of `version` installed in
 * its `node_modules`, or none; `files` are written into the root first.
 */
function appIn(
  root: string,
  version: string | undefined,
  files: Record<string, string> = {}
): Parameters<typeof checkRuntime>[0] {
  mkdirSync(root, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, name), text);
  }
  if (version !== undefined) {
    const pkg = join(root, 'node_modules', '@ttylabs', 'sigil');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@ttylabs/sigil', version }));
  }
  return {
    entry: join(root, 'index.mjs'),
    manifest: { dependencies: ['@ttylabs/sigil'], path: join(root, 'package.json') },
    root,
  };
}

/** A fresh app with a lockfile or manifest field, and a runtime out of range. */
function appWith(files: Record<string, string>): Parameters<typeof checkRuntime>[0] {
  return appIn(tempDir('sigil-runtime-followups-'), '2.0.0', files);
}

describe('the package manager an app was installed with', () => {
  it.each([
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
    ['vlt-lock.json', 'vlt'],
  ])('should read %s as %s', (file, manager) => {
    expect(packageManagerOf(appWith({ [file]: '' }))).toBe(manager);
  });

  it.each(['package-lock.json', 'npm-shrinkwrap.json'])(
    'should read %s as npm, over a workspace root that says another manager',
    (file) => {
      // npm is also the answer when nothing is found, so only a root saying otherwise
      // proves the file is read
      const repo = tempDir('sigil-runtime-followups-npm-');
      writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
      expect(packageManagerOf(appIn(join(repo, 'app'), '2.0.0', { [file]: '' }))).toBe('npm');
    }
  );

  it("should take the same directory's first lockfile in a stable order", () => {
    expect(packageManagerOf(appWith({ 'yarn.lock': '', 'pnpm-lock.yaml': '' }))).toBe('pnpm');
  });

  it("should take a field in the app's directory over a lockfile above it, and the reverse", () => {
    const repo = tempDir('sigil-runtime-followups-field-');
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    const own = appIn(join(repo, 'a'), '2.0.0', {
      'package.json': JSON.stringify({ packageManager: 'npm@11.0.0' }),
    });
    expect(packageManagerOf(own)).toBe('npm');

    writeFileSync(join(repo, 'package.json'), JSON.stringify({ packageManager: 'pnpm@12.0.0' }));
    // a lockfile in the nearer directory beats a field at the root: nearest wins
    expect(packageManagerOf(appIn(join(repo, 'b'), '2.0.0', { 'yarn.lock': '' }))).toBe('yarn');
  });

  it('should say npm when nothing says otherwise', () => {
    expect(packageManagerOf(appWith({}))).toBe('npm');
  });

  it('should read the packageManager field, version and hash and all', () => {
    for (const [field, manager] of [
      ['pnpm@12.21.0', 'pnpm'],
      ['yarn@4.5.0+sha512.abc', 'yarn'],
      ['bun@1.2.0', 'bun'],
      ['npm@11.0.0', 'npm'],
    ]) {
      const app = appWith({ 'package.json': JSON.stringify({ packageManager: field }) });
      expect(packageManagerOf(app)).toBe(manager);
    }
  });

  it('should take the field over a lockfile, which is the stale one when they disagree', () => {
    const app = appWith({
      'package.json': JSON.stringify({ packageManager: 'pnpm@12.21.0' }),
      'package-lock.json': '{}',
    });
    expect(packageManagerOf(app)).toBe('pnpm');
  });

  it('should fall back to the lockfile for a manager it writes no line for', () => {
    const app = appWith({
      'package.json': JSON.stringify({ packageManager: 'deno@2.0.0' }),
      'pnpm-lock.yaml': '',
    });
    expect(packageManagerOf(app)).toBe('pnpm');
  });

  it('should find the lockfile of the workspace an app is a package of', () => {
    const repo = tempDir('sigil-runtime-followups-workspace-');
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    const app = appIn(join(repo, 'packages', 'app'), '2.0.0');
    expect(packageManagerOf(app)).toBe('pnpm');
  });

  it('should take the nearer directory when two of them say different things', () => {
    const repo = tempDir('sigil-runtime-followups-nearest-');
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    const app = appIn(join(repo, 'app'), '2.0.0', { 'yarn.lock': '' });
    expect(packageManagerOf(app)).toBe('yarn');
  });

  it('should read the real path of an app reached through a link, like the runtime is', () => {
    const repo = tempDir('sigil-runtime-followups-link-');
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    const real = join(repo, 'packages', 'app');
    mkdirSync(real, { recursive: true });
    const link = join(tempDir('sigil-runtime-followups-linked-'), basename(real));
    symlinkSync(real, link, 'junction');
    const app = { ...appIn(real, '2.0.0'), root: link };
    expect(runtimeVersion(app)).toBe('2.0.0');
    expect(packageManagerOf(app)).toBe('pnpm');
  });

  it('should spell the command the way each manager does', () => {
    expect(INSTALLERS.map((manager) => addCommand(manager, 'x@1'))).toStrictEqual([
      'bun add x@1',
      'npm install x@1',
      'pnpm add x@1',
      'vlt install x@1',
      'yarn add x@1',
    ]);
  });
});

describe('the install line the refusal prints', () => {
  const spec = word('@ttylabs/sigil@^1.2.0');

  it('should name the manager of an app whose runtime is out of range', () => {
    expect(refusal(appWith({ 'pnpm-lock.yaml': '' }))).toContain(`pnpm add ${spec}`);
    expect(refusal(appWith({ 'yarn.lock': '' }))).toContain(`yarn add ${spec}`);
    expect(refusal(appWith({ 'package-lock.json': '' }))).toContain(`npm install ${spec}`);
  });

  it('should name it for an app with no runtime at all, as well', () => {
    const app = appIn(tempDir('sigil-runtime-followups-none-'), undefined, {
      'pnpm-lock.yaml': '',
    });
    expect(refusal(app)).toContain(`Found no installed @ttylabs/sigil`);
    expect(refusal(app)).toContain(`pnpm add ${spec}`);
    expect(refusal(app)).not.toContain('npm install');
  });

  it('should still say npm for an app with nothing to read', () => {
    expect(refusal(appWith({}))).toContain(`npm install ${spec}`);
  });
});

describe('a Yarn Plug and Play app', () => {
  /** An app with no runtime in a `node_modules`, and Yarn's file beside it. */
  function pnpApp(file: string): Parameters<typeof checkRuntime>[0] {
    return appIn(tempDir('sigil-runtime-followups-pnp-'), undefined, {
      [file]: '',
      'yarn.lock': '',
    });
  }

  it.each(['.pnp.cjs', '.pnp.js', '.pnp.loader.mjs'])(
    'should be refused as unsupported, not as having no runtime, with %s',
    (file) => {
      const message = refusal(pnpApp(file));
      expect(message).toContain("Yarn Plug'n'Play");
      expect(message).toContain('does not support');
      expect(message).toContain('nodeLinker: node-modules');
      expect(message).toContain(file);
      expect(message).not.toContain('Found no installed');
      expect(message).not.toContain('npm install');
    }
  );

  it('should be found from the workspace root above the app', () => {
    const repo = tempDir('sigil-runtime-followups-pnp-root-');
    writeFileSync(join(repo, '.pnp.cjs'), '');
    const app = appIn(join(repo, 'packages', 'app'), undefined);
    // the real path is where the walk starts, which a temp directory may not be on macOS
    expect(pnpFileOf(app)).toBe(join(realpathSync(repo), '.pnp.cjs'));
    expect(refusal(app)).toContain("Yarn Plug'n'Play");
  });

  it("should not be taken for the app's when the app names another manager", () => {
    // a `.pnp.cjs` in a home directory is what a stray `yarn` leaves behind, and a pnpm app
    // below it that is not installed yet must be told to run pnpm and not to configure Yarn
    const home = tempDir('sigil-runtime-followups-pnp-home-');
    writeFileSync(join(home, '.pnp.cjs'), '');
    const app = appIn(join(home, 'proj', 'app'), undefined, { 'pnpm-lock.yaml': '' });
    expect(pnpFileOf(app)).toBeUndefined();
    expect(refusal(app)).toContain('Found no installed @ttylabs/sigil');
    expect(refusal(app)).toContain('pnpm add');
  });

  it('should not be refused when the runtime is in a node_modules anyway', () => {
    // `nodeLinker: node-modules` leaves a stale `.pnp.cjs` behind often enough, and an app
    // that has what the build reads is not one that is unsupported
    const app = appIn(tempDir('sigil-runtime-followups-pnp-linked-'), '1.2.0', {
      '.pnp.cjs': '',
    });
    expect(refusal(app)).toBeUndefined();
  });

  it('should leave an app with no Plug and Play file on the message it always had', () => {
    const app = appIn(tempDir('sigil-runtime-followups-no-pnp-'), undefined);
    expect(pnpFileOf(app)).toBeUndefined();
    expect(refusal(app)).toContain('Found no installed @ttylabs/sigil');
  });
});
