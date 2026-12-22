import { writeExecutable } from '../../sigil/test/executable.ts';
import { LINUX, VERSION, origin, packageBin, sha512 } from './runtimes-fixture.js';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The runtime embedded for a Bun target that is not this machine's is checked
 * against npm's own digest for it, like the one sigil runs (SIG-442).
 *
 * `bun build --compile --target=bun-<other>` downloads that platform's runtime
 * itself and embeds it unchecked, so a cross target goes through
 * `bunTargetRuntime()`, which fetches `@oven/bun-<triple>` and verifies it by
 * the steps SIG-411 put on a host download. No network: `fetch` is stubbed, the
 * archives are real `.tgz` files built in process, and `cache()` is mocked for the reason
 * `runtimes-cache.test.ts` records.
 *
 * The `bun` that reports a version is a shell script, so the cases that ask it
 * are POSIX only: the version is a fact about an executable and a stub is the
 * only way to give one a version no machine has.
 */

const box = tempDir('sigil-target-');

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { bunTargetRuntime, bunVersion, canBytecode, fetchNote, local } =
  await import('../src/build/runtimes.ts');

const POSIX = process.platform !== 'win32';

/**
 * A `bun` that prints what a real one prints for each flag.
 *
 * They differ, and that is the point: a canary says `1.4.5` for `--version` and
 * `1.4.5-canary.1+237bba51e` for `--revision`, and a release says `1.4.4` and
 * `1.4.4+38afee6c8`.
 */
function stub(version: string, revision: string): string {
  const path = join(
    box,
    `bun-${createHash('sha1')
      .update(version + revision)
      .digest('hex')}`
  );

  writeExecutable(
    path,
    `#!/bin/sh\ncase "$1" in --version) echo '${version}';; --revision) echo '${revision}';; esac\n`
  );

  return path;
}

/** Stubs `fetch` as npm and records every request. The integrity is `digest`, which this origin publishes. */
function npm(served: { bytes: Buffer; integrity?: string | undefined }) {
  return origin({ bytes: served.bytes, digest: served.integrity });
}

const WINDOWS = { arch: 'x64', platform: 'windows' } as const;
const MAC = { arch: 'arm64', platform: 'darwin' } as const;

/** Where a cross target's runtime is cached. */
const at = (triple: string, name = 'bun'): string =>
  join(box, 'cache', 'sigil/runtimes/bun-targets', triple, VERSION, name);

describe.skipIf(!POSIX)('the runtime embedded for another platform', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("should be the target's own npm package, checked against its integrity and cached beside a record", async () => {
    const bytes = packageBin('bun', 'LINUX-RUNTIME');
    const calls = npm({ bytes, integrity: sha512(bytes) });

    const path = await bunTargetRuntime(VERSION, LINUX);

    expect(path).toBe(at('bun-linux-x64'));
    expect(readFileSync(path, 'utf-8')).toBe('LINUX-RUNTIME');
    expect(calls.map((one) => one.url)).toEqual([
      'https://registry.npmjs.org/@oven%2fbun-linux-x64/9.9.9',
      'https://registry.npmjs.org/@oven/bun-linux-x64/-/bun-linux-x64-9.9.9.tgz',
    ]);

    const record = JSON.parse(readFileSync(join(path, '..', 'sigil-verified.json'), 'utf-8'));
    expect(record).toMatchObject({ runtime: 'bun', target: 'bun-linux-x64', version: VERSION });
  });

  it("should be a Windows target's bun.exe, from the Windows package", async () => {
    const bytes = packageBin('bun.exe', 'WINDOWS-RUNTIME');
    const calls = npm({ bytes, integrity: sha512(bytes) });

    const path = await bunTargetRuntime(VERSION, WINDOWS);

    expect(path).toBe(at('bun-windows-x64', 'bun.exe'));
    expect(readFileSync(path, 'utf-8')).toBe('WINDOWS-RUNTIME');
    expect(calls[1]?.url).toBe(
      'https://registry.npmjs.org/@oven/bun-windows-x64/-/bun-windows-x64-9.9.9.tgz'
    );
  });

  it('should spell arm64 the way npm does', async () => {
    const bytes = packageBin('bun', 'MAC-RUNTIME');
    const calls = npm({ bytes, integrity: sha512(bytes) });

    await bunTargetRuntime(VERSION, MAC);

    expect(calls[0]?.url).toBe('https://registry.npmjs.org/@oven%2fbun-darwin-aarch64/9.9.9');
    expect(existsSync(at('bun-darwin-aarch64'))).toBe(true);
  });

  it('should be refused when the package does not match what npm publishes for it', async () => {
    const wanted = sha512(packageBin('bun', 'REAL'));
    const bytes = Buffer.from('not what npm published');
    npm({ bytes, integrity: wanted });

    const refusal = await bunTargetRuntime(VERSION, LINUX).catch((error: Error) => error);

    expect(refusal).toBeInstanceOf(Error);
    expect((refusal as Error).message).toContain('Refusing bun 9.9.9');
    expect((refusal as Error).message).toContain('bun-linux-x64-9.9.9.tgz');
    expect((refusal as Error).message).toContain('Nothing was extracted or run');
    expect(existsSync(at('bun-linux-x64'))).toBe(false);
    expect(readdirSync(join(box, 'cache', 'sigil/runtimes/bun-targets/bun-linux-x64'))).toEqual([]);
  });

  it('should be refused when npm publishes no integrity to check it against', async () => {
    const bytes = packageBin('bun', 'REAL');
    const calls = npm({ bytes });

    await expect(bunTargetRuntime(VERSION, LINUX)).rejects.toThrow(/publishes no sha512 integrity/);

    // the document only: nothing was downloaded to be left unchecked
    expect(calls).toHaveLength(1);
    expect(existsSync(at('bun-linux-x64'))).toBe(false);
  });

  it('should be used from the cache, without a request, while it still matches its record', async () => {
    const bytes = packageBin('bun', 'LINUX-RUNTIME');
    npm({ bytes, integrity: sha512(bytes) });
    await bunTargetRuntime(VERSION, LINUX);

    const calls = npm({ bytes: Buffer.from('never read') });
    const again = await bunTargetRuntime(VERSION, LINUX);

    expect(again).toBe(at('bun-linux-x64'));
    expect(calls).toEqual([]);
  });

  it('should be discarded and fetched again when the cached copy no longer matches its record', async () => {
    const bytes = packageBin('bun', 'LINUX-RUNTIME');
    npm({ bytes, integrity: sha512(bytes) });
    await bunTargetRuntime(VERSION, LINUX);
    writeFileSync(at('bun-linux-x64'), 'SWAPPED');

    const calls = npm({ bytes, integrity: sha512(bytes) });
    const told: (string | undefined)[] = [];
    const path = await bunTargetRuntime(VERSION, LINUX, (_, discarded) => told.push(discarded));

    expect(readFileSync(path, 'utf-8')).toBe('LINUX-RUNTIME');
    expect(told).toEqual(['no longer matches its verification record']);
    expect(calls).toHaveLength(2);
  });

  it("should not take another platform's verified copy for its own", async () => {
    // a record says what it was verified as, and a directory can be copied: the
    // Linux runtime put where the Mac one belongs is a binary that matches its
    // record and is not a runtime for that target
    const bytes = packageBin('bun', 'LINUX-RUNTIME');
    npm({ bytes, integrity: sha512(bytes) });
    await bunTargetRuntime(VERSION, LINUX);

    mkdirSync(join(at('bun-darwin-aarch64'), '..'), { recursive: true });
    for (const file of ['bun', 'sigil-verified.json']) {
      copyFileSync(
        join(at('bun-linux-x64'), '..', file),
        join(at('bun-darwin-aarch64'), '..', file)
      );
    }

    const mac = packageBin('bun', 'MAC-RUNTIME');
    const calls = npm({ bytes: mac, integrity: sha512(mac) });
    const path = await bunTargetRuntime(VERSION, MAC);

    expect(readFileSync(path, 'utf-8')).toBe('MAC-RUNTIME');
    expect(calls).toHaveLength(2);
  });

  it('should never be offered as a bundler this machine could run', async () => {
    const bytes = packageBin('bun', 'LINUX-RUNTIME');
    npm({ bytes, integrity: sha512(bytes) });
    await bunTargetRuntime(VERSION, LINUX);

    expect(local('bun', LINUX).map((one) => one.version)).not.toContain(VERSION);
  });

  it("should be the version it was asked for, from that version's package", async () => {
    const bytes = packageBin('bun', 'LINUX-RUNTIME');
    const calls = npm({ bytes, integrity: sha512(bytes) });

    await bunTargetRuntime('1.2.3', LINUX).catch(() => undefined);

    expect(calls[0]?.url).toBe('https://registry.npmjs.org/@oven%2fbun-linux-x64/1.2.3');
  });
});

describe('what a bundler reports', () => {
  it.skipIf(!POSIX)('should be a release version, without its build id', () => {
    expect(bunVersion(stub('1.4.4', '1.4.4+38afee6c8'))).toBe('1.4.4');
  });

  it.skipIf(!POSIX)('should refuse a canary, which prints its release number for --version', () => {
    // what a real canary prints: `--version` alone cannot tell it from 1.4.5
    expect(() => bunVersion(stub('1.4.5', '1.4.5-canary.1+237bba51e'))).toThrow(
      /did not report a release version \(it said "1.4.5-canary.1\+237bba51e"\)/
    );
  });

  it.skipIf(!POSIX)(
    'should refuse a Bun that ignores the flags that keep a binary out of its working directory',
    () => {
      // 1.3.3 honours the .env and bunfig.toml ones and has no tsconfig.json or package.json
      // one, and reads both of those files; 1.2.23 takes every flag and ignores it (SIG-1387).
      // 1.2.20 also takes `compile` in Bun.build(), writes nothing and says success
      for (const old of ['1.2.20', '1.2.23', '1.3.0', '1.3.3']) {
        expect(() => bunVersion(stub(old, `${old}+abcdef123`))).toThrow(/use 1\.3\.4 or newer/i);
      }

      expect(bunVersion(stub('1.3.4', '1.3.4+abcdef123'))).toBe('1.3.4');
      expect(bunVersion(stub('1.5.0', '1.5.0+abcdef123'))).toBe('1.5.0');
    }
  );

  it.skipIf(!POSIX)(
    'should accept a canary where there is no digest to check, past the floor',
    () => {
      const canary = (version: string) =>
        stub(version.split('-')[0] as string, `${version}+237bba51e`);

      expect(bunVersion(canary('1.5.1-canary.1'), { canary: true })).toBe('1.5.1-canary.1');
      // a canary of the floor itself is older than the release that has the flags
      expect(() => bunVersion(canary('1.3.4-canary.9'), { canary: true })).toThrow(
        /use 1\.3\.4 or newer/i
      );
      expect(() => bunVersion(canary('1.2.0-canary.9'), { canary: true })).toThrow(
        /use 1\.3\.4 or newer/i
      );
    }
  );

  it.skipIf(!POSIX)('should refuse what is not a version at all', () => {
    expect(() => bunVersion(stub('../../x', '../../x'))).toThrow(/release version/);
  });

  describe('as bytecode is asked of it (SIG-1388)', () => {
    it.each([
      ['1.4.1', true],
      ['1.4.4', true],
      ['1.5.0', true],
      ['1.10.0', true],
      ['2.0.0', true],
      // an ES module takes bytecode from 1.3.9, and 1.4.1 is where a build for another platform does
      ['1.4.0', false],
      ['1.3.14', false],
      ['1.3.9', false],
      ['1.2.23', false],
      [undefined, false],
      // a prerelease is older than the release it is named for
      ['1.4.1-canary.1', false],
      ['1.4.2-canary.1', true],
    ])('should say %s is %s', (version, can) => {
      expect(canBytecode(version)).toBe(can);
    });
  });

  it('should say which platform a fetch is for', () => {
    expect(fetchNote('bun', '1.4.4', undefined, LINUX)).toBe(
      'Fetching bun 1.4.4 runtime for bun-linux-x64, which is not on this machine...'
    );
    expect(fetchNote('bun', '1.4.4', 'has no verification record', LINUX)).toContain(
      'The cached bun 1.4.4 runtime for bun-linux-x64 has no verification record'
    );
    expect(fetchNote('bun', '1.4.4')).toBe('Fetching bun 1.4.4, which is not on this machine...');
  });
});
