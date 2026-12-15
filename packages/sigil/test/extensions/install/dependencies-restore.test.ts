import { installDependencies } from '../../../src/extensions/install/dependencies.js';
import { installExtension } from '../../../src/extensions/install/index.js';
import { CLIError } from '../../../src/util/cli-error.js';
import { REMOVAL_LEAK, refusedRemoval } from '../../refused-removal.js';
import { tgz } from '../../tar.js';
import { tempDir } from '../../temp.js';
import { sigilPkg, stubManager } from './helpers.js';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What a failure to put the package back means (SIG-1125).
 *
 * `withDependenciesOnly()` writes a `package.json` with no `scripts` for the second install, and
 * puts the real one back afterwards -- and takes away the `bunfig.toml` that install was given --
 * in a `finally`. A step of that which throws replaces what the `try` was throwing, so the user
 * saw `EBUSY ... open '<scratch>/package.json'` where the package manager's own error belonged.
 * With **no** error in flight the same failure means the directory about to become the extension
 * has no `scripts`, or a `bunfig.toml` that turns every later install's scripts on, so it is
 * reported rather than installed. Nothing else makes a write or a removal fail the same way on
 * every platform, so `node:fs` is replaced here by one that refuses what these tests arm. The
 * write stays `EBUSY` from `open`, which a held file answered on node 22, 24 and 26. The removal
 * throws `refusedRemoval()`, the error this node gives for a file.
 */
const refuse = vi.hoisted(() => ({
  /** Fails the next write of a `package.json` that is given bytes: the put-back, not the edit. */
  restore: false,
  /** Fails the removal of a file of this name. */
  removal: undefined as string | undefined,
}));

vi.mock('node:fs', async (original) => {
  const { refusedRemoval: refuseRemoval } = await import('../../refused-removal.js');
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    rmSync(path: string, options?: Parameters<typeof actual.rmSync>[1]): void {
      // only a file that is there, as a real removal of nothing never throws
      if (
        refuse.removal !== undefined &&
        basename(String(path)) === refuse.removal &&
        actual.existsSync(path)
      ) {
        throw refuseRemoval(String(path), 'unlink');
      }

      actual.rmSync(path, options);
    },
    writeFileSync(path: string, data: string | Uint8Array, options?: never): void {
      // the edit is a string and the put-back is the bytes that were read
      if (refuse.restore && basename(String(path)) === 'package.json' && typeof data !== 'string') {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${path}'`), {
          code: 'EBUSY',
          path,
        });
      }

      actual.writeFileSync(path, data, options);
    },
  };
});

/** What a manager that fails the install with scripts on says. */
const FAILED = 'the manager failed: left is not installed';

let box: string;
let dir: string;

/** A package manager called `name`, on a `PATH` that is its directory and nothing else. */
function manager(name: string, fail?: string): void {
  vi.stubEnv(
    'PATH',
    stubManager(box, name, {
      // a dependency with a script, so there is something for the second install to be asked about
      env: {
        STUB_DEP: JSON.stringify({ scripts: { postinstall: 'node x.js' } }),
        ...(fail === undefined ? {} : { STUB_FAIL: fail }),
      },
      log: join(box, 'stub.log'),
    })
  );
}

/** A package on disk that depends on `left`. */
function bare(): string {
  const at = join(box, 'bare');

  mkdirSync(at, { recursive: true });
  writeFileSync(
    join(at, 'package.json'),
    JSON.stringify({ dependencies: { left: '1' }, name: 'bare', scripts: { prepare: 'husky' } })
  );

  return at;
}

/** The options of a run that goes on to the second install, arming what fails at that point. */
function arming(): Parameters<typeof installDependencies>[2] {
  return {
    allowScripts: true,
    onScripts: () => {
      refuse.restore = true;
    },
  };
}

beforeEach(() => {
  box = tempDir('sigil-ext-restore-');
  dir = join(box, 'extensions');
});

afterEach(() => {
  refuse.restore = false;
  refuse.removal = undefined;
  vi.unstubAllEnvs();
});

describe('a package that could not be put back after its scripts ran', () => {
  it('should keep the manager failure, not the manifest that could not be written', async () => {
    manager('npm', FAILED);

    const error = await installDependencies(
      bare(),
      { dependencies: { left: '1' } },
      arming()
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toMatch(/the manager failed: left is not installed/);
    expect((error as Error).message).not.toMatch(/EBUSY|put back/);
  });

  it('should keep the manager failure, not a bunfig.toml that could not be removed', async () => {
    manager('bun', FAILED);
    refuse.removal = 'bunfig.toml';

    const error = await installDependencies(
      bare(),
      { dependencies: { left: '1' } },
      { allowScripts: true, onScripts: () => undefined }
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toMatch(/the manager failed: left is not installed/);
    expect((error as Error).message).not.toMatch(REMOVAL_LEAK);
    // the put-back CLIError interpolates the code alone, `(EPERM)` from node 24
    // on, which REMOVAL_LEAK does not match. The words are what a leak adds.
    expect((error as Error).message).not.toMatch(/put back/);
  });

  it('should fail an install whose package.json cannot be put back, and say what, without the path', async () => {
    manager('npm');

    const at = bare();
    const error = await installDependencies(at, { dependencies: { left: '1' } }, arming()).catch(
      (e: unknown) => e
    );

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toBe(
      "The package could not be put back as it was shipped after its dependencies' install scripts ran (EBUSY), so nothing was installed."
    );
    expect((error as Error).message).not.toContain(basename(at));
    // the cause is the file system's, for whoever reads the stack
    expect(((error as Error).cause as { code?: string }).code).toBe('EBUSY');
  });

  it('should fail an install whose bunfig.toml cannot be removed, rather than ship one that turns scripts on', async () => {
    manager('bun');
    refuse.removal = 'bunfig.toml';

    const error = await installDependencies(
      bare(),
      { dependencies: { left: '1' } },
      { allowScripts: true, onScripts: () => undefined }
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toMatch(
      new RegExp(
        `could not be put back as it was shipped.*\\(${refusedRemoval('bunfig.toml', 'unlink').code}\\)`
      )
    );
  });

  it('should install nothing, and leave no scratch directory the sweep has to find, when it fails', async () => {
    manager('npm');

    const pack = join(box, 'ext.tgz');

    mkdirSync(box, { recursive: true });
    writeFileSync(
      pack,
      tgz(sigilPkg('ext', '1.0.0', { dependencies: { left: '^1' }, scripts: { prepare: 'husky' } }))
    );

    const error = await installExtension(pack, {
      allowScripts: true,
      dir,
      onScripts: () => {
        refuse.restore = true;
      },
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CLIError);
    expect((error as Error).message).toMatch(/so nothing was installed\.$/);
    expect((error as Error).message).not.toContain('.partial-');
    // no mount. A `.partial-*` is left out for the reason `git.test.ts`'s `left()` leaves it out: the
    // manager just ran in it, and Windows may keep the directory for the sweep
    expect(
      (existsSync(dir) ? readdirSync(dir) : []).filter((name) => !name.startsWith('.partial-'))
    ).toEqual([]);
  });

  it('should put everything back when nothing refuses', async () => {
    manager('bun');

    const at = bare();

    await installDependencies(
      at,
      { dependencies: { left: '1' } },
      { allowScripts: true, onScripts: () => undefined }
    );

    expect(JSON.parse(readFileSync(join(at, 'package.json'), 'utf-8')).scripts).toEqual({
      prepare: 'husky',
    });
    expect(existsSync(join(at, 'bunfig.toml'))).toBe(false);
  });
});
