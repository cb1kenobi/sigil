import { runtimeVersion } from '../src/build/bundled-extensions.ts';
import {
  addCommand,
  detectedManager,
  INSTALLERS,
  installCommand,
  packageManagerOf,
  pnpFileOf,
} from '../src/build/package-manager.ts';
import { checkRuntime } from '../src/build/runtime-range.ts';
import { word } from '../src/shell.ts';
import { bounded } from './boundary.ts';
import { tempDir } from './temp.ts';
import { existsSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The home directory the walk is asked about, when a test names one. `os.homedir()` is mocked
 * rather than `HOME` set, for the reason `runtimes-picker.test.ts` records: vitest runs this
 * in a worker thread, whose `process.env` is a copy, and `os.homedir()` reads the real one.
 */
const homes = vi.hoisted(() => ({ override: undefined as string | undefined }));

/**
 * How `realpathSync` answers for one path, when a test is simulating the Windows pair:
 * node's own leaves an 8.3 short name as it was given, and `realpathSync.native` returns
 * the long name. `redirect` serves another directory's files for a path, which is how a
 * layout at the file system root is written in a temp directory. Unset, the real calls run.
 */
const fsSeam = vi.hoisted(() => ({
  preserve: undefined as ((path: string) => string | undefined) | undefined,
  expand: undefined as ((path: string) => string | undefined) | undefined,
  redirect: undefined as ((path: string) => string | undefined) | undefined,
}));

/** Paths `packageManagerOf()` asked the filesystem about, while `fsSeen.on` is set. */
const fsSeen = vi.hoisted(() => ({ on: false, paths: [] as string[] }));

vi.mock('node:os', async (original) => {
  const os = await original<typeof import('node:os')>();
  return { ...os, homedir: () => homes.override ?? os.homedir() };
});

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();

  const note = (path: unknown): void => {
    if (fsSeen.on && (typeof path === 'string' || path instanceof URL)) {
      fsSeen.paths.push(String(path));
    }
  };

  /** The path a root layout asked to serve `path` from, or `path` when none does. */
  const relocated = (path: unknown): unknown => {
    if (typeof path !== 'string' || fsSeam.redirect === undefined) {
      return path;
    }
    return fsSeam.redirect(path) ?? path;
  };

  const realpathSync = Object.assign(
    (...args: Parameters<typeof fs.realpathSync>) => {
      const mapped = fsSeam.preserve?.(String(args[0]));
      return mapped !== undefined ? mapped : fs.realpathSync(...args);
    },
    {
      native: (...args: Parameters<typeof fs.realpathSync.native>) => {
        const mapped = fsSeam.expand?.(String(args[0]));
        return mapped !== undefined ? mapped : fs.realpathSync.native(...args);
      },
    }
  ) as typeof fs.realpathSync;

  return {
    ...fs,
    realpathSync,
    existsSync: ((path: Parameters<typeof fs.existsSync>[0]) => {
      note(path);
      return fs.existsSync(relocated(path) as Parameters<typeof fs.existsSync>[0]);
    }) as typeof fs.existsSync,
    readFileSync: ((...args: Parameters<typeof fs.readFileSync>) => {
      note(args[0]);
      return fs.readFileSync(
        relocated(args[0]) as Parameters<typeof fs.readFileSync>[0],
        args[1] as Parameters<typeof fs.readFileSync>[1]
      );
    }) as typeof fs.readFileSync,
    statSync: ((...args: Parameters<typeof fs.statSync>) => {
      note(args[0]);
      return fs.statSync(
        relocated(args[0]) as Parameters<typeof fs.statSync>[0],
        args[1] as Parameters<typeof fs.statSync>[1]
      );
    }) as typeof fs.statSync,
  };
});

/**
 * What the runtime check says to do, and what it refuses to explain away (SIG-1120).
 *
 * Three things SIG-1114 left open that this file holds: the install line is the app's
 * package manager's and not always `npm`, a Yarn Plug'n'Play app is refused as what it is
 * rather than as having no runtime, and what neither of those may disturb -- an app that
 * has a runtime still builds whichever manager or `.pnp.cjs` is beside it.
 *
 * **A `.git` at the top of an app is what makes the file pass on a machine with a lockfile
 * above the temp directory** (SIG-1150). The walk stops at the nearest repository or workspace
 * root, so a test that plants one at its own top has a ceiling it set and does not depend on
 * what sits above it -- on Windows the temp directory is under the profile, which is where a
 * stray lockfile is. `bounded()` is the one place that says so.
 *
 * **And the home directory is the temp directory unless a test names another.** A `.git` is no
 * boundary when a workspace root is above it short of home, so a `TMPDIR` inside a pnpm or Yarn
 * workspace -- a `tmp/` in a monorepo -- would carry every planted ceiling up to that root's
 * lockfile. With home at the temp directory, nothing at or above it is read or asked about.
 *
 * The SIG-1178 tests are the exception: an app whose home is a sibling, a short name of the
 * directory the app is in, or a walk served as the file system root from a temp directory,
 * since a test cannot write the real root. Each one that asserts a manager plants that
 * answer in the stand-in, so a lockfile above the temp directory cannot decide the result.
 */

const own = { range: '^1.2.0', version: '1.4.0' };

/** A fresh repository's top, which `appIn()` apps under it are bounded by. */
function repoIn(prefix: string): string {
  return bounded(tempDir(prefix));
}

/** The temp directory by its real path, which the walk compares to home by. */
const TEMP_HOME = realpathSync(tmpdir());

/**
 * Whether this volume treats `Home` and `home` as one directory. The platform is a guess
 * (macOS is usually insensitive, Linux is not), so the case test asks the volume (SIG-1178).
 */
const CASE_FOLDING = (() => {
  const parent = tempDir('sigil-runtime-followups-case-probe-');
  mkdirSync(join(parent, 'Home'));
  return existsSync(join(parent, 'home'));
})();

beforeEach(() => {
  homes.override = TEMP_HOME;
  fsSeam.preserve = undefined;
  fsSeam.expand = undefined;
  fsSeam.redirect = undefined;
  fsSeen.on = false;
  fsSeen.paths = [];
});

/** Runs `run` with `process.platform` reading `win32`, and puts the real platform back. */
function asWindows(run: () => void): void {
  const previous = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...previous, value: 'win32' });
  try {
    run();
  } finally {
    if (previous !== undefined) {
      Object.defineProperty(process, 'platform', previous);
    }
  }
}

/** The file system root above `dir`, found by climbing rather than by spelling a separator. */
function filesystemRoot(dir: string): string {
  let at = dir;
  for (;;) {
    const parent = dirname(at);
    if (parent === at) {
      return at;
    }
    at = parent;
  }
}

/**
 * Runs `ask` as if its app lived at `packages/app` under the file system root.
 *
 * The root, and the directory between it and the app, are temp directories: a test cannot
 * write the real root. `realpathSync` of the app returns that virtual path, and a read of a
 * file in one of the three directories is served from the stand-in. `paths` are what the walk
 * asked for, before that serving.
 */
function atFilesystemRoot<T>(
  files: {
    root?: Record<string, string>;
    mid?: Record<string, string>;
    app?: Record<string, string>;
  },
  ask: (app: Parameters<typeof packageManagerOf>[0]) => T
): { root: string; paths: string[]; result: T } {
  const scratch = tempDir('sigil-runtime-followups-virtroot-');
  const rootDir = join(scratch, 'root');
  const midDir = join(scratch, 'mid');
  const appDir = join(scratch, 'app');
  const write = (dir: string, entries: Record<string, string> | undefined): void => {
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(entries ?? {})) {
      writeFileSync(join(dir, name), text);
    }
  };
  write(rootDir, files.root);
  write(midDir, files.mid);
  const app = appIn(appDir, undefined, files.app);
  const root = filesystemRoot(scratch);
  const virtualMid = join(root, 'packages');
  const virtualApp = join(virtualMid, 'app');
  const standIn = (path: string): string | undefined => {
    const parent = dirname(path);
    const name = basename(path);
    if (parent === virtualApp) {
      return join(appDir, name);
    }
    if (parent === virtualMid) {
      return join(midDir, name);
    }
    if (parent === root) {
      return join(rootDir, name);
    }
    return undefined;
  };

  fsSeam.preserve = (path) => (path === resolve(app.root) ? virtualApp : undefined);
  fsSeam.redirect = standIn;
  fsSeen.paths = [];
  fsSeen.on = true;
  try {
    return { root, paths: fsSeen.paths, result: ask(app) };
  } finally {
    fsSeen.on = false;
    fsSeam.preserve = undefined;
    fsSeam.redirect = undefined;
  }
}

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
  return appIn(repoIn('sigil-runtime-followups-'), '2.0.0', files);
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
      const repo = repoIn('sigil-runtime-followups-npm-');
      writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
      expect(packageManagerOf(appIn(join(repo, 'app'), '2.0.0', { [file]: '' }))).toBe('npm');
    }
  );

  it("should take the same directory's first lockfile in a stable order", () => {
    expect(packageManagerOf(appWith({ 'yarn.lock': '', 'pnpm-lock.yaml': '' }))).toBe('pnpm');
  });

  it("should take a field in the app's directory over a lockfile above it, and the reverse", () => {
    const repo = repoIn('sigil-runtime-followups-field-');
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
    const repo = repoIn('sigil-runtime-followups-workspace-');
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    const app = appIn(join(repo, 'packages', 'app'), '2.0.0');
    expect(packageManagerOf(app)).toBe('pnpm');
  });

  it('should take the nearer directory when two of them say different things', () => {
    const repo = repoIn('sigil-runtime-followups-nearest-');
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    const app = appIn(join(repo, 'app'), '2.0.0', { 'yarn.lock': '' });
    expect(packageManagerOf(app)).toBe('yarn');
  });

  it('should read the real path of an app reached through a link, like the runtime is', () => {
    const repo = repoIn('sigil-runtime-followups-link-');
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
    const app = appIn(repoIn('sigil-runtime-followups-none-'), undefined, {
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
    return appIn(repoIn('sigil-runtime-followups-pnp-'), undefined, {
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
    const repo = repoIn('sigil-runtime-followups-pnp-root-');
    writeFileSync(join(repo, '.pnp.cjs'), '');
    const app = appIn(join(repo, 'packages', 'app'), undefined);
    // the real path is where the walk starts, which a temp directory may not be on macOS
    expect(pnpFileOf(app)).toBe(join(realpathSync(repo), '.pnp.cjs'));
    expect(refusal(app)).toContain("Yarn Plug'n'Play");
  });

  it("should not be taken for the app's when the app names another manager", () => {
    // a `.pnp.cjs` in a home directory is what a stray `yarn` leaves behind, and a pnpm app
    // below it that is not installed yet must be told to run pnpm and not to configure Yarn
    const home = repoIn('sigil-runtime-followups-pnp-home-');
    writeFileSync(join(home, '.pnp.cjs'), '');
    const app = appIn(join(home, 'proj', 'app'), undefined, { 'pnpm-lock.yaml': '' });
    expect(pnpFileOf(app)).toBeUndefined();
    expect(refusal(app)).toContain('Found no installed @ttylabs/sigil');
    expect(refusal(app)).toContain('pnpm add');
  });

  it('should not be refused when the runtime is in a node_modules anyway', () => {
    // `nodeLinker: node-modules` leaves a stale `.pnp.cjs` behind often enough, and an app
    // that has what the build reads is not one that is unsupported
    const app = appIn(repoIn('sigil-runtime-followups-pnp-linked-'), '1.2.0', {
      '.pnp.cjs': '',
    });
    expect(refusal(app)).toBeUndefined();
  });

  it('should leave an app with no Plug and Play file on the message it always had', () => {
    const app = appIn(repoIn('sigil-runtime-followups-no-pnp-'), undefined);
    expect(pnpFileOf(app)).toBeUndefined();
    expect(refusal(app)).toContain('Found no installed @ttylabs/sigil');
  });
});

describe('where the walk for the package manager stops (SIG-1150)', () => {
  /** A directory holding a lockfile that no app below a boundary may read. */
  function outer(files: Record<string, string>): string {
    const dir = tempDir('sigil-runtime-followups-outer-');
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(dir, name), text);
    }
    return dir;
  }

  it('should not read a lockfile above the repository the app is in', () => {
    const above = outer({ 'pnpm-lock.yaml': '', 'yarn.lock': '' });
    const repo = bounded(join(above, 'repo'));
    expect(packageManagerOf(appIn(join(repo, 'app'), '2.0.0'))).toBe('npm');
  });

  it('should not read a packageManager field above the repository either', () => {
    const above = outer({ 'package.json': JSON.stringify({ packageManager: 'yarn@4.5.0' }) });
    const repo = bounded(join(above, 'repo'));
    expect(packageManagerOf(appIn(join(repo, 'app'), '2.0.0'))).toBe('npm');
  });

  it('should still read the repository top itself, which is where a workspace keeps its lockfile', () => {
    const above = outer({ 'yarn.lock': '' });
    const repo = bounded(join(above, 'repo'));
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    expect(packageManagerOf(appIn(join(repo, 'packages', 'app'), '2.0.0'))).toBe('pnpm');
  });

  it('should take a .git that is a file, as a worktree and a submodule have', () => {
    const above = outer({ 'pnpm-lock.yaml': '' });
    const repo = bounded(join(above, 'repo'), 'file');
    expect(packageManagerOf(appIn(join(repo, 'app'), '2.0.0'))).toBe('npm');
  });

  it('should walk past a submodule to the workspace it is a member of', () => {
    const above = outer({ 'yarn.lock': '' });
    const workspace = bounded(join(above, 'ws'));
    writeFileSync(join(workspace, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
    writeFileSync(join(workspace, 'pnpm-lock.yaml'), '');
    const member = bounded(join(workspace, 'packages', 'app'), 'file');
    // the lockfile is at the root, and the yarn.lock above the root is still not read
    expect(packageManagerOf(appIn(member, '2.0.0'))).toBe('pnpm');
    expect(packageManagerOf(appIn(join(member, 'cli'), '2.0.0'))).toBe('pnpm');
  });

  it.each([
    ['an array', ['vendor/*']],
    ['a Yarn classic object', { packages: ['vendor/*'] }],
  ])('should walk past a clone to a package.json with workspaces as %s', (_, workspaces) => {
    const above = outer({ 'pnpm-lock.yaml': '' });
    const workspace = join(above, 'ws');
    mkdirSync(workspace);
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({ workspaces }));
    writeFileSync(join(workspace, 'yarn.lock'), '');
    const clone = bounded(join(workspace, 'vendor', 'app'));
    expect(packageManagerOf(appIn(clone, '2.0.0'))).toBe('yarn');
  });

  it('should still stop at a repository whose only workspace is the home directory or above it', () => {
    const above = outer({ 'pnpm-workspace.yaml': 'packages:\n  - "**"\n', 'pnpm-lock.yaml': '' });
    const home = join(above, 'home');
    mkdirSync(home);
    writeFileSync(join(home, 'package.json'), JSON.stringify({ workspaces: ['**'] }));
    writeFileSync(join(home, 'yarn.lock'), '');
    homes.override = home;
    // a stray lockfile between the repository and the home directory, which a walk that went
    // on past the repository would read
    mkdirSync(join(home, 'projects'));
    writeFileSync(join(home, 'projects', 'yarn.lock'), '');
    const repo = bounded(join(home, 'projects', 'repo'), 'file');
    expect(packageManagerOf(appIn(join(repo, 'app'), '2.0.0'))).toBe('npm');
  });

  it('should stop at a pnpm workspace root with no repository around it', () => {
    const above = outer({ 'yarn.lock': '' });
    const workspace = join(above, 'ws');
    mkdirSync(workspace);
    writeFileSync(join(workspace, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
    const app = appIn(join(workspace, 'packages', 'app'), '2.0.0');
    // the root's own file says pnpm, and what is above it says nothing
    expect(packageManagerOf(app)).toBe('pnpm');

    // and finds the lockfile that is at that root
    writeFileSync(join(workspace, 'yarn.lock'), '');
    expect(packageManagerOf(app)).toBe('yarn');
  });

  it.each([
    ['an array', ['packages/*']],
    ['a Yarn classic object', { packages: ['packages/*'] }],
  ])('should stop at a package.json with workspaces as %s', (_, workspaces) => {
    const above = outer({ 'pnpm-lock.yaml': '' });
    const workspace = join(above, 'ws');
    mkdirSync(workspace);
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({ workspaces }));
    const app = appIn(join(workspace, 'packages', 'app'), '2.0.0');
    expect(packageManagerOf(app)).toBe('npm');

    writeFileSync(join(workspace, 'yarn.lock'), '');
    expect(packageManagerOf(app)).toBe('yarn');
  });

  it('should not stop at a package.json that has no workspaces', () => {
    // a member package has a manifest of its own, and is what the walk starts in
    const repo = repoIn('sigil-runtime-followups-member-');
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    const app = appIn(join(repo, 'packages', 'app'), '2.0.0', {
      'package.json': JSON.stringify({ name: 'app', workspaces: null }),
    });
    expect(packageManagerOf(app)).toBe('pnpm');
  });

  it('should not read the home directory, nor go above it', () => {
    // the stray files are in the home directory and in the directory above it
    const above = outer({ 'yarn.lock': '' });
    const home = join(above, 'home');
    mkdirSync(home);
    writeFileSync(join(home, 'pnpm-lock.yaml'), '');
    writeFileSync(join(home, '.pnp.cjs'), '');
    homes.override = home;
    // no repository and no workspace anywhere: only the home directory stops this walk
    const app = appIn(join(home, 'projects', 'app'), undefined);
    expect(detectedManager(app)).toBeUndefined();
    expect(pnpFileOf(app)).toBeUndefined();
    const message = refusal(app);
    expect(message).toContain('Found no installed @ttylabs/sigil');
    expect(message).toContain('npm install');
    expect(message).not.toContain('pnpm');
    expect(message).not.toContain("Yarn Plug'n'Play");
  });

  it('should read the home directory when the app is in it, and nothing above it', () => {
    const above = outer({ 'yarn.lock': '' });
    const home = join(above, 'home');
    mkdirSync(home);
    homes.override = home;
    expect(packageManagerOf(appIn(home, '2.0.0'))).toBe('npm');

    writeFileSync(join(home, 'pnpm-lock.yaml'), '');
    expect(packageManagerOf(appIn(home, '2.0.0'))).toBe('pnpm');
  });

  it('should say pnpm for a workspace that has no lockfile yet, from its member as well', () => {
    const above = outer({ 'package-lock.json': '' });
    const workspace = join(above, 'ws');
    mkdirSync(workspace);
    writeFileSync(join(workspace, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
    expect(packageManagerOf(appIn(workspace, undefined))).toBe('pnpm');
    expect(packageManagerOf(appIn(join(workspace, 'packages', 'app'), undefined))).toBe('pnpm');
    expect(refusal(appIn(workspace, undefined))).toContain('pnpm add -w');
  });

  it('should rank the workspace file below a lockfile', () => {
    const workspace = outer({ 'pnpm-workspace.yaml': '', 'package-lock.json': '' });
    expect(packageManagerOf(appIn(workspace, '2.0.0'))).toBe('npm');
  });

  it('should not look for a Plug and Play file above the repository', () => {
    const above = outer({ '.pnp.cjs': '' });
    const repo = bounded(join(above, 'repo'));
    const app = appIn(join(repo, 'app'), undefined);
    expect(pnpFileOf(app)).toBeUndefined();
    expect(refusal(app)).toContain('Found no installed @ttylabs/sigil');
  });

  it.skipIf(!CASE_FOLDING)(
    'should treat a differently cased Windows home as the home directory, which case-folding already did',
    () => {
      // SIG-1150 folded case. This pins that, and it passes with the native call removed.
      // The 8.3 test below is the half SIG-1178 adds.
      const parent = tempDir('sigil-runtime-followups-case-');
      const home = join(parent, 'Home');
      mkdirSync(home);
      writeFileSync(join(home, 'pnpm-lock.yaml'), '');
      // the other spelling of the same directory: what `homedir()` can hand back
      homes.override = join(parent, 'home');

      asWindows(() => {
        expect(packageManagerOf(appIn(join(home, 'projects', 'app'), '2.0.0'))).toBe('npm');
      });
    }
  );

  it('should treat a Windows 8.3 home directory as the home directory', () => {
    const parent = tempDir('sigil-runtime-followups-short-');
    const home = join(parent, 'home');
    mkdirSync(home);
    writeFileSync(join(home, 'pnpm-lock.yaml'), '');
    // a short name this volume cannot create. Windows' own `realpathSync` returns it
    // unchanged, and `realpathSync.native` returns the long name captured above.
    const short = join(parent, 'HOME8~1');
    const canonical = realpathSync.native(home);
    fsSeam.preserve = (path) => (path === short ? short : undefined);
    fsSeam.expand = (path) => (path === short ? canonical : undefined);

    try {
      homes.override = short;
      asWindows(() => {
        expect(packageManagerOf(appIn(join(home, 'projects', 'app'), '2.0.0'))).toBe('npm');
      });
    } finally {
      fsSeam.preserve = undefined;
      fsSeam.expand = undefined;
    }
  });

  it('should not let a lockfile at an undeclared file system root name the manager', () => {
    const { root, paths, result } = atFilesystemRoot({ root: { 'yarn.lock': '' } }, (app) =>
      packageManagerOf(app)
    );
    expect(result).toBe('npm');
    const atRoot = paths.filter((path) => dirname(path) === root).map((path) => basename(path));
    // the walk asks whether the root is a project, and does not go on to a lockfile
    expect(atRoot).toEqual(expect.arrayContaining(['package.json', 'pnpm-workspace.yaml', '.git']));
    for (const lock of [
      'pnpm-lock.yaml',
      'package-lock.json',
      'npm-shrinkwrap.json',
      'yarn.lock',
      'bun.lock',
      'bun.lockb',
      'vlt-lock.json',
    ]) {
      expect(atRoot).not.toContain(lock);
    }
  });

  it('should read a workspace whose root is the file system root', () => {
    const { result } = atFilesystemRoot(
      {
        root: {
          'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
          'pnpm-lock.yaml': '',
        },
      },
      (app) => packageManagerOf(app)
    );
    expect(result).toBe('pnpm');
  });

  it('should read a package.json workspaces root at the file system root', () => {
    const { result } = atFilesystemRoot(
      {
        root: {
          'package.json': JSON.stringify({ workspaces: ['packages/*'] }),
          'yarn.lock': '',
        },
      },
      (app) => packageManagerOf(app)
    );
    expect(result).toBe('yarn');
  });

  it('should read a repository whose root is the file system root', () => {
    const { result } = atFilesystemRoot(
      { root: { '.git': '', 'package.json': '{}', 'pnpm-lock.yaml': '' } },
      (app) => packageManagerOf(app)
    );
    expect(result).toBe('pnpm');
  });

  it('should walk past a repository to a workspace at the file system root', () => {
    const { result } = atFilesystemRoot(
      {
        root: {
          'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
          'pnpm-lock.yaml': '',
        },
        mid: { '.git': '' },
      },
      (app) => packageManagerOf(app)
    );
    expect(result).toBe('pnpm');
  });

  it('should find a Plug and Play file in a repository at the file system root', () => {
    const { root, result } = atFilesystemRoot(
      { root: { '.git': '', 'yarn.lock': '', '.pnp.cjs': '' } },
      (app) => pnpFileOf(app)
    );
    expect(result).toBe(join(root, '.pnp.cjs'));
  });

  it('should still read a lockfile above an app that sits outside the home directory', () => {
    const above = tempDir('sigil-runtime-followups-outside-');
    const home = join(above, 'home');
    mkdirSync(home);
    writeFileSync(join(above, 'yarn.lock'), '');
    homes.override = home;
    expect(packageManagerOf(appIn(join(above, 'srv', 'app'), '2.0.0'))).toBe('yarn');
  });
});

describe('devEngines.packageManager (SIG-1150)', () => {
  /** An app whose manifest is `manifest` and which has `files` beside it. */
  function appDeclaring(
    manifest: unknown,
    files: Record<string, string> = {}
  ): Parameters<typeof checkRuntime>[0] {
    return appWith({ 'package.json': JSON.stringify(manifest), ...files });
  }

  it('should read an object', () => {
    const app = appDeclaring({ devEngines: { packageManager: { name: 'pnpm', version: '^12' } } });
    expect(packageManagerOf(app)).toBe('pnpm');
  });

  it('should read the first known manager of a list', () => {
    const app = appDeclaring({
      devEngines: {
        packageManager: [{ name: 'deno' }, { name: 'bun', onFail: 'warn' }, { name: 'yarn' }],
      },
    });
    expect(packageManagerOf(app)).toBe('bun');
  });

  it('should rank above packageManager, which ranks above a lockfile', () => {
    const app = appDeclaring(
      { devEngines: { packageManager: { name: 'bun' } }, packageManager: 'pnpm@12.21.0' },
      { 'yarn.lock': '' }
    );
    expect(packageManagerOf(app)).toBe('bun');

    const field = appDeclaring({ packageManager: 'pnpm@12.21.0' }, { 'yarn.lock': '' });
    expect(packageManagerOf(field)).toBe('pnpm');
  });

  it('should ask the next kind when it names a manager there is no line for', () => {
    const app = appDeclaring(
      { devEngines: { packageManager: { name: 'deno' } }, packageManager: 'yarn@4.5.0' },
      { 'pnpm-lock.yaml': '' }
    );
    expect(packageManagerOf(app)).toBe('yarn');
  });

  it.each([
    ['a string', 'pnpm'],
    ['null', null],
    ['a number', 7],
    ['a list of strings', ['pnpm']],
    ['an entry with no name', [{}, null, 3]],
    ['an entry whose name is not a string', { name: ['pnpm'] }],
  ])('should read %s as saying nothing, and fall through to the lockfile', (_, packageManager) => {
    const app = appDeclaring({ devEngines: { packageManager } }, { 'yarn.lock': '' });
    expect(packageManagerOf(app)).toBe('yarn');
  });

  it('should read devEngines that is not an object as saying nothing', () => {
    for (const devEngines of ['pnpm', null, 3, []]) {
      expect(packageManagerOf(appDeclaring({ devEngines }, { 'yarn.lock': '' }))).toBe('yarn');
    }
  });

  it('should rank within one directory only, so the nearer lockfile still wins', () => {
    const repo = repoIn('sigil-runtime-followups-dev-nearest-');
    writeFileSync(
      join(repo, 'package.json'),
      JSON.stringify({ devEngines: { packageManager: { name: 'pnpm' } } })
    );
    expect(packageManagerOf(appIn(join(repo, 'app'), '2.0.0', { 'yarn.lock': '' }))).toBe('yarn');
  });

  it('should name that manager in the line the refusal prints', () => {
    const app = appDeclaring({ devEngines: { packageManager: { name: 'pnpm' } } });
    expect(refusal(app)).toContain('pnpm add');
  });
});

describe('the workspace flag on a pnpm install line (SIG-1150)', () => {
  const spec = word('@ttylabs/sigil@^1.2.0');
  const workspace = 'packages:\n  - packages/*\n';

  it('should say -w for a pnpm app that is the workspace root', () => {
    const app = appIn(repoIn('sigil-runtime-followups-w-root-'), '2.0.0', {
      'pnpm-workspace.yaml': workspace,
      'pnpm-lock.yaml': '',
    });
    expect(installCommand(app, spec)).toBe(`pnpm add -w ${spec}`);
    expect(refusal(app)).toContain(`pnpm add -w ${spec}`);
  });

  it('should not say it for a package under the workspace root, which would add to the root', () => {
    const repo = repoIn('sigil-runtime-followups-w-member-');
    writeFileSync(join(repo, 'pnpm-workspace.yaml'), workspace);
    writeFileSync(join(repo, 'pnpm-lock.yaml'), '');
    const app = appIn(join(repo, 'packages', 'app'), '2.0.0');
    expect(installCommand(app, spec)).toBe(`pnpm add ${spec}`);
  });

  it('should not say it for a pnpm app that is not in a workspace', () => {
    expect(installCommand(appWith({ 'pnpm-lock.yaml': '' }), spec)).toBe(`pnpm add ${spec}`);
  });

  it('should not say it for another manager at a workspace root', () => {
    const app = appIn(repoIn('sigil-runtime-followups-w-npm-'), '2.0.0', {
      'package.json': JSON.stringify({ workspaces: ['packages/*'], packageManager: 'npm@11.0.0' }),
      // what an unguarded flag would be taken from
      'pnpm-workspace.yaml': workspace,
    });
    expect(installCommand(app, spec)).toBe(`npm install ${spec}`);
  });
});
