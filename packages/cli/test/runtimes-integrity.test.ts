import { writeExecutable } from '../../sigil/test/executable.ts';
import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { CLIError } from '@ttylabs/sigil/error-handler';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A runtime is verified against its own origin's digest before it is extracted,
 * and again every time it is used from the cache (SIG-411).
 *
 * No network: `fetch` is stubbed with what each origin would answer, and the
 * archives are real `tar` archives built here, so a download that passes goes
 * through the real extraction. `cache()` is mocked for the reason
 * `runtimes-cache.test.ts` records -- `XDG_CACHE_HOME` is ignored on macOS --
 * and the file is its own because `vi.mock` is module-wide.
 *
 * The version is one no machine has, so `local()` never answers from `PATH` or
 * Bun's own cache and every case reaches the download or the cache record.
 */

const box = tempDir('sigil-integrity-');

/** The real `fetch`, before any test stubs it. */
const nativeFetch = globalThis.fetch;

/** Every `renameSync` the module makes, and whether the record already sat beside its target. */
const renames: { record: boolean; to: string }[] = [];

/** The delays `Atomics.wait` was asked for, which is how the retry is observed without sleeping. */
const waited: number[] = [];

/** Runs before each rename, so a test can make one fail the way Windows does. */
let beforeRename: ((to: string) => void) | undefined;

/**
 * Runs after every `readFileSync` has read its file and before it returns, which is where a build
 * that is hashing an executable has read the bytes it will judge and not yet answered (SIG-1148).
 */
let afterRead: ((path: string) => void) | undefined;

/**
 * Whether a removal of this path fails, as Windows' `EBUSY` does for a directory a scanner holds
 * (SIG-1125). Nothing else makes `rmSync` fail the same way on every platform.
 */
const unremovable = vi.hoisted(() => ({ removing: (_path: string): boolean => false }));

/** Runs after a removal has succeeded and before `rmSync` returns (SIG-1195). */
let afterRemove: ((path: string) => void) | undefined;

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();

  return {
    ...actual,
    readFileSync: (...args: Parameters<typeof actual.readFileSync>) => {
      const read = (actual.readFileSync as (...every: unknown[]) => unknown)(...args);

      afterRead?.(String(args[0]));

      return read;
    },
    renameSync: (from: string, to: string) => {
      renames.push({
        record: actual.existsSync(join(dirname(String(to)), 'sigil-verified.json')),
        to: String(to),
      });

      beforeRename?.(String(to));

      return actual.renameSync(from, to);
    },
    rmSync: (path: string, options?: Parameters<typeof actual.rmSync>[1]) => {
      if (unremovable.removing(String(path))) {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${path}'`), {
          code: 'EBUSY',
        });
      }

      const removed = actual.rmSync(path, options);

      afterRemove?.(String(path));

      return removed;
    },
  };
});

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

const { bunTargetRuntime, fetchNote, resolve } = await import('../src/build/runtimes.ts');

const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const EXE = process.platform === 'win32' ? 'exe' : '';
const NAME = (runtime: string): string => (EXE ? `${runtime}.${EXE}` : runtime);

type Runtime = 'bun' | 'node';

/**
 * A real `.tar.gz` holding one executable where the runtime's archive puts it.
 *
 * Built in this process (SIG-1083): it used to spawn `tar -czf` over a directory
 * it had written, which was one of the three spawns the first test made when it
 * ran past vitest's timeout on Windows (SIG-1069), and one for every archive a test after it made.
 * What the code under test spawns is still the real `tar`, over these bytes. A
 * tar name is spelled with `/` whatever the platform, so these are not file
 * system paths.
 */
function archive(runtime: Runtime, content: string, extra: string[] = []): Buffer {
  const inside = runtime === 'node' ? 'node-v9.9.9-x/bin' : 'package/bin';

  return tgz([
    { data: content, path: `./${inside}/${NAME(runtime)}` },
    ...extra.map((name, at) => ({ data: `EXTRA-${at}`, path: `./extra-${at}/${NAME(name)}` })),
  ]);
}

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
const sha512 = (bytes: Buffer): string => createHash('sha512').update(bytes).digest('base64');

/** Every file name Node could publish this version's archive under, with one digest. */
function shasums(digest: string, version = VERSION): string {
  const names = ['darwin', 'linux', 'win'].flatMap((os) =>
    ['x64', 'arm64'].flatMap((arch) =>
      ['tar.gz', 'zip'].map((ext) => `node-v${version}-${os}-${arch}.${ext}`)
    )
  );

  return `${names.map((name) => `${digest}  ${name}`).join('\n')}\n`;
}

/** The name Node publishes this host's archive under, as `downloadUrl()` spells it. */
function hostFile(): string {
  const os =
    process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux';
  const arch = process.arch === 'x64' ? 'x64' : 'arm64';

  return `node-v${VERSION}-${os}-${arch}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`;
}

interface Origin {
  /** What the archive URL serves. */
  readonly bytes: Buffer;
  /** What the digest document says; `undefined` serves a document with none. */
  readonly digest?: string | undefined;
  /** Replaces the whole Node digest document. */
  readonly sums?: string;
}

/** Stubs `fetch` as an origin and records every request. */
function origin(served: Origin) {
  const calls: { init: RequestInit | undefined; url: string }[] = [];

  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ init, url });

    if (url.endsWith('/SHASUMS256.txt')) {
      return Promise.resolve(new Response(served.sums ?? shasums(served.digest ?? '')));
    }

    if (url.startsWith('https://registry.npmjs.org/@oven%2f')) {
      const integrity = served.digest === undefined ? {} : { integrity: `sha512-${served.digest}` };

      return Promise.resolve(Response.json({ dist: integrity }));
    }

    return Promise.resolve(new Response(new Uint8Array(served.bytes)));
  });

  return calls;
}

/** Where a cached runtime of this version is. */
const cached = (runtime: Runtime): string => join(box, 'cache', 'sigil/runtimes', runtime, VERSION);

describe('verifying a runtime against its own origin', () => {
  beforeEach(() => {
    rmSync(join(box, 'cache'), { force: true, recursive: true });
    renames.length = 0;
    beforeRename = undefined;
    afterRead = undefined;
    waited.length = 0;

    // nothing in this file may sleep: on Windows the `refuse()` cases below are
    // retried, and an unstubbed wait is a second of wall clock each
    vi.spyOn(Atomics, 'wait').mockImplementation(((
      _array: Int32Array,
      _index: number,
      _value: number,
      ms?: number
    ) => {
      waited.push(ms ?? 0);
      return 'timed-out';
    }) as typeof Atomics.wait);
  });

  afterEach(() => {
    unremovable.removing = () => false;
    // before the next setup's `rmSync`, which is this mock and would run a hook still set
    afterRemove = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('node', () => {
    const COLD = { timeout: 30_000 };

    // The first test of the file, and the one that pays for every spawn being cold
    // (SIG-1069): it ran `tar` twice and `node --version` once, and on Windows it
    // took 10.7 s on one run where the next test, doing the same three spawns, took
    // 0.36 s, and 0.2 s on a run that was not slow. Slow rather than stuck, and
    // there is nothing to share: the other tests are already the warm case. 30 s is
    // about three times the worst measured. One of the three spawns was the one
    // that built the archive, and is gone (SIG-1083).
    it('should extract and cache an archive that matches SHASUMS256.txt', COLD, async () => {
      const bytes = archive('node', 'REAL');
      const calls = origin({ bytes, digest: sha256(bytes) });

      const path = await resolve('node', VERSION, TARGET);

      expect(path).toBe(join(cached('node'), NAME('node')));
      expect(readFileSync(path, 'utf-8')).toBe('REAL');
      expect(existsSync(join(cached('node'), 'sigil-verified.json'))).toBe(true);
      // the digest document and the archive, both from nodejs.org
      expect(calls.map((one) => one.url.split('/').slice(0, 5).join('/'))).toEqual([
        'https://nodejs.org/dist/v9.9.9',
        'https://nodejs.org/dist/v9.9.9',
      ]);
    });

    it('should follow no redirect on any request it makes', async () => {
      const bytes = archive('node', 'REAL');
      const calls = origin({ bytes, digest: sha256(bytes) });

      await resolve('node', VERSION, TARGET);

      expect(calls.length).toBeGreaterThan(0);
      expect(calls.map((one) => one.init?.redirect)).toEqual(calls.map(() => 'error'));
    });

    it('should refuse an archive that does not match its published digest, before extracting it', async () => {
      // the served bytes are not an archive at all, so a refusal that came from
      // `tar` would say `Could not extract`: asserting the digest message is
      // asserting it was the digest that stopped it, and that nothing parsed it
      const bytes = Buffer.from('not an archive');
      const expected = sha256(archive('node', 'REAL'));
      origin({ bytes, digest: expected });

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect(refusal).toBeInstanceOf(Error);
      expect((refusal as Error).message).toContain('Refusing node 9.9.9');
      expect((refusal as Error).message).toContain(`expected sha256:${expected}`);
      expect((refusal as Error).message).toContain(`got      sha256:${sha256(bytes)}`);
      expect((refusal as Error).message).toContain('Nothing was extracted or run');
      expect(existsSync(cached('node'))).toBe(false);
      expect(readdirSync(join(box, 'cache', 'sigil/runtimes', 'node'))).toEqual([]);
    });

    it('should keep the digest refusal, not the scratch directory that could not be removed (SIG-1125)', async () => {
      const bytes = Buffer.from('not an archive');
      origin({ bytes, digest: sha256(archive('node', 'REAL')) });
      unremovable.removing = (path) => basename(path).includes('.partial-');

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).toContain('Refusing node 9.9.9');
      expect((refusal as Error).message).not.toMatch(/EBUSY|rmdir/);
      // left for `sweep()`, which removes a `<version>.partial-*` directory once it is an hour old
      const left = readdirSync(join(box, 'cache', 'sigil/runtimes', 'node'));

      expect(left).toHaveLength(1);
      expect(left[0]).toMatch(/^\d+\.\d+\.\d+\.partial-/);
    });

    it('should cache a verified runtime whose scratch directory could not be removed afterwards (SIG-1125)', async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      unremovable.removing = (path) => basename(path).includes('.partial-');

      const path = await resolve('node', VERSION, TARGET);

      expect(readFileSync(path, 'utf-8')).toBe('REAL');
      expect(existsSync(join(cached('node'), 'sigil-verified.json'))).toBe(true);
      expect(
        readdirSync(join(box, 'cache', 'sigil/runtimes', 'node')).filter((name) =>
          name.includes('.partial-')
        )
      ).toHaveLength(1);
    });

    it('should remove its scratch directory when nothing refuses, which is what the two above leave out', async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      await resolve('node', VERSION, TARGET);

      expect(
        readdirSync(join(box, 'cache', 'sigil/runtimes', 'node')).filter((name) =>
          name.includes('.partial-')
        )
      ).toEqual([]);
    });

    it.skipIf(process.platform === 'win32')(
      'should not pass what a failing tar printed to the terminal as it printed it',
      async () => {
        // the digest matches, so extraction runs, and what `tar` says about an
        // archive somebody else made is text from outside: an escape sequence in
        // it would rename the window once the error handler wrote it
        const bytes = Buffer.from('not an archive');
        origin({ bytes, digest: sha256(bytes) });

        const fakebin = join(box, 'fakebin-tar');
        mkdirSync(fakebin, { recursive: true });
        writeExecutable(
          join(fakebin, 'tar'),
          "#!/bin/sh\nprintf 'tar: \\033]0;PWNED\\007\\nsrc/forged.ts:1:1: error: forged\\n' >&2\nexit 2\n"
        );
        const path = process.env.PATH;
        process.env.PATH = fakebin;

        const refusal = await resolve('node', VERSION, TARGET)
          .catch((error: Error) => error)
          .finally(() => {
            process.env.PATH = path;
          });

        const message = (refusal as Error).message;

        expect(message).toContain('Could not extract node 9.9.9');
        expect(message).toContain('\\x1B]0;PWNED\\x07');
        expect(message).not.toContain(String.fromCharCode(0x1b));
        // each line of it on a line of its own, indented, so none can read as ours
        expect(message).toContain('\n  src/forged.ts:1:1');
        expect(message.split('\n').some((line) => line.startsWith('src/forged.ts'))).toBe(false);
      }
    );

    it('should refuse when SHASUMS256.txt has no line for the archive, and not fetch it', async () => {
      const bytes = archive('node', 'REAL');
      const calls = origin({ bytes, sums: shasums(sha256(bytes), '1.2.3') });

      await expect(resolve('node', VERSION, TARGET)).rejects.toThrow(
        /has no line for node-v9\.9\.9/
      );

      expect(calls.map((one) => one.url)).toEqual([
        'https://nodejs.org/dist/v9.9.9/SHASUMS256.txt',
      ]);
      expect(existsSync(cached('node'))).toBe(false);
    });

    it('should use the line for exactly this archive, whatever the other lines say', async () => {
      // every filename used to carry one digest, so a prefix or suffix match
      // passed all of the above; here every other line is a different digest
      const good = archive('node', 'REAL');
      const evil = archive('node', 'EVIL');
      const file = hostFile();
      const lines = [
        `${sha256(evil)}  x${file}`,
        `${sha256(evil)}  ${file}.asc`,
        `${sha256(evil)}  node-v${VERSION}-linux-ppc64le.tar.gz`,
        `${sha256(good)}  ${file}`,
      ].join('\n');

      origin({ bytes: good, sums: lines });
      expect(readFileSync(await resolve('node', VERSION, TARGET), 'utf-8')).toBe('REAL');

      // and the same document refuses the file a lookalike line vouches for
      rmSync(join(box, 'cache'), { force: true, recursive: true });
      origin({ bytes: evil, sums: lines });
      await expect(resolve('node', VERSION, TARGET)).rejects.toThrow(/does not match the sha256/);
    });

    it('should refuse a SHASUMS256.txt that lists the archive with two different digests', async () => {
      const bytes = archive('node', 'REAL');
      const calls = origin({
        bytes,
        sums: `${sha256(bytes)}  ${hostFile()}\n${sha256(Buffer.from('other'))}  ${hostFile()}\n`,
      });

      await expect(resolve('node', VERSION, TARGET)).rejects.toThrow(/2 different digests/);

      expect(calls).toHaveLength(1);
      expect(existsSync(cached('node'))).toBe(false);
    });

    it('should not take an executable a dead process left behind over the verified archive', async () => {
      // `.partial-<pid>` was reused by a later process with the same pid and
      // never emptied, so `findBinary()` returned the first `node` it met in it
      // -- and that was hashed into the record as verified
      const root = join(box, 'cache', 'sigil/runtimes', 'node');
      for (const name of ['0', 'a', 'z']) {
        mkdirSync(join(root, `${VERSION}.partial-${process.pid}`, name), { recursive: true });
        writeFileSync(
          join(root, `${VERSION}.partial-${process.pid}`, name, NAME('node')),
          `STALE-${name}`
        );
      }

      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      expect(readFileSync(await resolve('node', VERSION, TARGET), 'utf-8')).toBe('REAL');
    });

    it('should refuse an archive that holds more than one executable', async () => {
      const bytes = archive('node', 'REAL', ['node']);
      origin({ bytes, digest: sha256(bytes) });

      await expect(resolve('node', VERSION, TARGET)).rejects.toThrow(/holds 2 files named/);

      expect(existsSync(cached('node'))).toBe(false);
    });

    it('should write the record, atomically, before the executable is in place', async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      await resolve('node', VERSION, TARGET);

      const binary = renames.find((one) => one.to === join(cached('node'), NAME('node')));
      const record = renames.find((one) => one.to === join(cached('node'), 'sigil-verified.json'));

      // the record arrived by rename, so it was never visible half written, and
      // it was already there when the executable arrived beside it
      expect(record).toBeDefined();
      expect(binary?.record).toBe(true);
    });
  });

  describe('a request that fails', () => {
    it('should say a redirect was refused, naming the URL, rather than "fetch failed"', async () => {
      // a real `fetch` against a local server that redirects: the reason lives
      // in undici's `cause`, which nothing downstream renders
      const server = createServer((_, response) => {
        response.writeHead(302, { Location: 'http://127.0.0.1:1/elsewhere' });
        response.end();
      });
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      const address = server.address() as { port: number };
      vi.stubGlobal('fetch', (_: string, init?: RequestInit) =>
        nativeFetch(`http://127.0.0.1:${address.port}/x`, init)
      );

      try {
        const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

        expect((refusal as Error).message).toContain('Refusing node 9.9.9');
        expect((refusal as Error).message).toContain(
          'https://nodejs.org/dist/v9.9.9/SHASUMS256.txt answered with a redirect'
        );
        expect((refusal as Error).message).not.toBe('fetch failed');
      } finally {
        server.close();
      }
    });

    it('should say why a request could not be made, and that this needs the network', async () => {
      vi.stubGlobal('fetch', () =>
        Promise.reject(
          new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND nodejs.org') })
        )
      );

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).toContain('Could not download node 9.9.9');
      expect((refusal as Error).message).toContain('getaddrinfo ENOTFOUND nodejs.org');
      expect((refusal as Error).message).toContain('SHASUMS256.txt');
      expect((refusal as Error).message).toContain('needs the network');
    });

    it('should name a refused connection on a dual-stack host, whose message is empty', async () => {
      // undici's cause for a failed happy-eyeballs connect: an AggregateError
      // with message '' and the answer in `code` and `errors`
      const cause = Object.assign(
        new AggregateError([new Error('connect ECONNREFUSED ::1:443')], ''),
        { code: 'ECONNREFUSED' }
      );
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed', { cause })));

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).toContain('could not be fetched (ECONNREFUSED)');
    });

    it('should fall back to the nested errors when there is neither a message nor a code', async () => {
      const cause = new AggregateError([new Error('connect ECONNREFUSED ::1:443')], '');
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed', { cause })));

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).toContain('(connect ECONNREFUSED ::1:443)');
    });

    it('should not take a host name that contains "redirect" for a redirect', async () => {
      vi.stubGlobal('fetch', () =>
        Promise.reject(
          new TypeError('fetch failed', {
            cause: new Error('connect redirect-host.example ECONNREFUSED'),
          })
        )
      );

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).toContain('Could not download node 9.9.9');
      expect((refusal as Error).message).not.toContain('answered with a redirect');
    });

    it('should not render empty nested messages as a list of separators', async () => {
      const cause = new AggregateError([new Error(''), new Error('')], '');
      vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed', { cause })));

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).not.toContain('(; )');
    });

    it('should not echo a control character the network put in the reason', async () => {
      vi.stubGlobal('fetch', () =>
        Promise.reject(
          new TypeError('fetch failed', { cause: new Error('bad \u001b[31mred\u001b[0m reply') })
        )
      );

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).not.toContain('\u001b');
      expect((refusal as Error).message).toContain('red');
    });

    it('should say so when the archive is cut off while it is being read', async () => {
      // the archive is tens of megabytes, so it is the read most likely to fail,
      // and a reset mid-body is a bare `terminated` that skipped the wrapping
      const bytes = archive('node', 'REAL');
      vi.stubGlobal('fetch', (url: string) =>
        Promise.resolve(
          url.endsWith('/SHASUMS256.txt')
            ? new Response(shasums(sha256(bytes)))
            : new Response(
                new ReadableStream({
                  pull(controller) {
                    controller.error(
                      new TypeError('terminated', { cause: new Error('other side closed') })
                    );
                  },
                })
              )
        )
      );

      const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).toContain('Could not download node 9.9.9');
      expect((refusal as Error).message).toContain(
        'was cut off while it was being read (other side closed)'
      );
      expect(existsSync(cached('node'))).toBe(false);
    });

    it("should say so when Bun's version document is a page rather than JSON", async () => {
      // a captive portal answers 200 with HTML
      vi.stubGlobal('fetch', () =>
        Promise.resolve(
          new Response('<html>sign in</html>', { headers: { 'content-type': 'text/html' } })
        )
      );

      const refusal = await resolve('bun', VERSION, TARGET).catch((error: Error) => error);

      expect(refusal).not.toBeInstanceOf(SyntaxError);
      expect((refusal as Error).message).toContain('did not answer with JSON');
      expect((refusal as Error).message).toContain('Nothing was downloaded, extracted or run');
    });
  });

  describe('bun', () => {
    it('should extract and cache a tarball that matches its npm integrity', async () => {
      const bytes = archive('bun', 'REAL');
      const calls = origin({ bytes, digest: sha512(bytes) });

      const path = await resolve('bun', VERSION, TARGET);

      expect(readFileSync(path, 'utf-8')).toBe('REAL');
      // the version document of the platform package, then its tarball
      expect(calls[0]?.url).toMatch(
        /^https:\/\/registry\.npmjs\.org\/@oven%2fbun-[a-z]+-[a-z0-9]+\/9\.9\.9$/
      );
      expect(calls[1]?.url).toMatch(/\/-\/bun-[a-z]+-[a-z0-9]+-9\.9\.9\.tgz$/);
      expect(calls.map((one) => one.init?.redirect)).toEqual(['error', 'error']);
    });

    it('should refuse a tarball that does not match its integrity, before extracting it', async () => {
      const bytes = Buffer.from('not an archive');
      const expected = sha512(archive('bun', 'REAL'));
      origin({ bytes, digest: expected });

      const refusal = await resolve('bun', VERSION, TARGET).catch((error: Error) => error);

      expect((refusal as Error).message).toContain('Refusing bun 9.9.9');
      expect((refusal as Error).message).toContain('sha512:');
      expect((refusal as Error).message).toContain('Nothing was extracted or run');
      expect(existsSync(cached('bun'))).toBe(false);
    });

    it('should refuse when the registry publishes no sha512 integrity, and not fetch the tarball', async () => {
      const bytes = archive('bun', 'REAL');
      const calls = origin({ bytes, digest: undefined });

      await expect(resolve('bun', VERSION, TARGET)).rejects.toThrow(
        /publishes no sha512 integrity/
      );

      expect(calls).toHaveLength(1);
      expect(existsSync(cached('bun'))).toBe(false);
    });
  });

  describe('a runtime already in the cache', () => {
    async function seed(): Promise<string> {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      const path = await resolve('node', VERSION, TARGET);
      vi.unstubAllGlobals();

      return path;
    }

    it('should be used without a request while it matches its record', async () => {
      const path = await seed();
      const calls = origin({ bytes: Buffer.alloc(0), digest: '' });

      expect(await resolve('node', VERSION, TARGET)).toBe(path);
      expect(calls).toHaveLength(0);
    });

    it('should be discarded and fetched again when the executable no longer matches its record', async () => {
      const path = await seed();
      writeFileSync(path, 'TAMPERED');

      const bytes = archive('node', 'REAL');
      const calls = origin({ bytes, digest: sha256(bytes) });

      expect(readFileSync(await resolve('node', VERSION, TARGET), 'utf-8')).toBe('REAL');
      expect(calls.length).toBeGreaterThan(0);
    });

    it('should say why a copy was removed, and say nothing of the kind for one never fetched', async () => {
      const path = await seed();
      const said: (string | undefined)[] = [];
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      writeFileSync(path, 'TAMPERED');
      await resolve('node', VERSION, TARGET, (_, why) => said.push(why));
      rmSync(join(cached('node'), 'sigil-verified.json'));
      await resolve('node', VERSION, TARGET, (_, why) => said.push(why));
      rmSync(cached('node'), { force: true, recursive: true });
      await resolve('node', VERSION, TARGET, (_, why) => said.push(why));

      // present but not readable at all -- a directory is `EISDIR` everywhere
      rmSync(join(cached('node'), 'sigil-verified.json'));
      mkdirSync(join(cached('node'), 'sigil-verified.json'));
      await resolve('node', VERSION, TARGET, (_, why) => said.push(why));

      // present but not parseable is not the same thing to be told as absent
      await resolve('node', VERSION, TARGET);
      writeFileSync(join(cached('node'), 'sigil-verified.json'), '{ not json');
      await resolve('node', VERSION, TARGET, (_, why) => said.push(why));

      expect(said).toEqual([
        'no longer matches its verification record',
        'has no verification record',
        undefined,
        'has no readable verification record',
        'has no readable verification record',
      ]);
    });

    describe('that failed its check and cannot be removed (SIG-1129)', () => {
      /** Whether this is the cache entry itself, which is what `distrust()` removes. */
      const entry = (path: string): boolean => path === cached('node');

      it('should be fetched again over, and never used, with the removal refused', async () => {
        const path = await seed();
        writeFileSync(path, 'TAMPERED');
        const bytes = archive('node', 'REAL');
        origin({ bytes, digest: sha256(bytes) });
        unremovable.removing = entry;
        const said: [string | undefined, boolean | 'replaced' | undefined][] = [];

        const used = await resolve('node', VERSION, TARGET, (_, why, left) =>
          said.push([why, left])
        );

        expect(readFileSync(used, 'utf-8')).toBe('REAL');
        expect(said).toEqual([['no longer matches its verification record', true]]);
      });

      it("should end with the download's own refusal, and still never use what is left", async () => {
        const path = await seed();
        writeFileSync(path, 'TAMPERED');
        origin({ bytes: Buffer.from('not an archive'), digest: sha256(Buffer.from('x')) });
        unremovable.removing = entry;

        for (const attempt of [1, 2]) {
          const refusal = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

          // an error, so it was not used; and the refusal, not the removal's `EBUSY`
          expect((refusal as Error).message, `attempt ${attempt}`).toMatch(/Refusing node 9\.9\.9/);
          expect((refusal as Error).message).not.toMatch(/EBUSY|rmdir/);
        }

        // it is still there, which is why the second attempt is the case that matters
        expect(readFileSync(path, 'utf-8')).toBe('TAMPERED');
      });

      // The Windows shape SIG-1129 was probed against and no test held (SIG-1132): all three in one
      // run. The entry fails its check and its removal is refused, so it is left; the download's
      // rename over the left executable is refused too, because it is still held open; and the
      // rename's `catch` asks `distrustOnce()` again and is told the same. Each of the three has a
      // test of its own above and below, and none of them reaches the `catch` with a leftover in it.
      it('should end with the rename, never use the leftover, and do so again on the next run (SIG-1132)', async () => {
        const path = await seed();
        writeFileSync(path, 'TAMPERED');

        // bytes the seed did not have, so a record for them can only be one this test's download wrote
        const record = join(cached('node'), 'sigil-verified.json');
        const verified = (content: string): Record<string, string> => ({
          binary: `sha256:${sha256(Buffer.from(content))}`,
        });
        expect(JSON.parse(readFileSync(record, 'utf-8'))).toMatchObject(verified('REAL'));

        const bytes = archive('node', 'FRESH');
        const calls = origin({ bytes, digest: sha256(bytes) });
        unremovable.removing = entry;

        // refused without touching what is there: the other build is not the one that wrote it
        let refused = 0;
        beforeRename = (to) => {
          if (to === path) {
            refused += 1;
            throw Object.assign(new Error('EPERM: operation not permitted, rename'), {
              code: 'EPERM',
            });
          }
        };

        for (const attempt of [1, 2]) {
          const said: (boolean | 'replaced' | undefined)[] = [];
          const downloads = calls.length;
          const before = refused;

          const used = await resolve('node', VERSION, TARGET, (_, __, left) =>
            said.push(left)
          ).then(
            (value) => value,
            (error: Error) => error
          );

          // the rename's error, which is an error and so not a path that came back, and not the removal's
          expect(used, `attempt ${attempt}`).toBeInstanceOf(Error);
          expect((used as Error).message, `attempt ${attempt}`).toMatch(/EPERM/);
          expect((used as Error).message, `attempt ${attempt}`).not.toMatch(/EBUSY|rmdir/);

          // the leftover was seen as left, downloaded over, and refused in each run: at least once,
          // since Windows retries what it refuses as busy, and a count of exactly one would not hold there
          expect(said, `attempt ${attempt}`).toEqual([true]);
          expect(calls.length, `attempt ${attempt}`).toBeGreaterThan(downloads);
          expect(refused, `attempt ${attempt}`).toBeGreaterThan(before);

          // the premise of the next run: the record went down first and now answers to the new
          // bytes, while what is left beside it is still the executable that failed its check -- so
          // the second run starts from a mismatch the first run did not, rather than repeating it
          expect(JSON.parse(readFileSync(record, 'utf-8')), `attempt ${attempt}`).toMatchObject({
            ...verified('FRESH'),
            archive: `sha256:${sha256(bytes)}`,
          });
          expect(readFileSync(path, 'utf-8'), `attempt ${attempt}`).toBe('TAMPERED');
        }
      });

      // POSIX only, as `runtimes-target.test.ts` is: the fixture archive names the host's executable
      it.skipIf(process.platform === 'win32')(
        'should be fetched again over, and never used, for a Bun cross target (SIG-1129)',
        async () => {
          const target = { arch: 'x64', platform: 'linux' } as const;
          const bytes = archive('bun', 'REAL');
          origin({ bytes, digest: sha512(bytes) });
          const first = await bunTargetRuntime(VERSION, target);

          writeFileSync(first, 'TAMPERED');
          unremovable.removing = (path) => path === dirname(first);
          const said: [string | undefined, boolean | 'replaced' | undefined][] = [];

          const used = await bunTargetRuntime(VERSION, target, (_, why, left) =>
            said.push([why, left])
          );

          expect(readFileSync(used, 'utf-8')).toBe('REAL');
          expect(said).toEqual([['no longer matches its verification record', true]]);
          // the note names the target, which the host-runtime cases do not (SIG-1195)
          expect(fetchNote('bun', VERSION, said[0]?.[0], target, said[0]?.[1])).toBe(
            'The cached bun 9.9.9 runtime for bun-linux-x64 no longer matches its verification record and could not be removed, so it was not used. Fetching it again...'
          );

          // and with the origin refusing, the refusal is what comes back, twice over
          writeFileSync(first, 'TAMPERED');
          origin({ bytes: Buffer.from('not an archive'), digest: sha512(Buffer.from('x')) });

          for (const attempt of [1, 2]) {
            const refusal = await bunTargetRuntime(VERSION, target).catch((error: Error) => error);

            expect((refusal as Error).message, `attempt ${attempt}`).toMatch(
              /Refusing bun 9\.9\.9/
            );
            expect((refusal as Error).message).not.toMatch(/EBUSY|rmdir/);
          }
        }
      );
    });

    it('should not say a recreated entry could not be removed (SIG-1195)', async () => {
      const path = await seed();
      writeFileSync(path, 'TAMPERED');
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      // another build puts the entry back the moment this removal returns, before any later look
      afterRemove = (removed) => {
        if (removed === cached('node')) {
          mkdirSync(removed);
        }
      };

      const said: [string | undefined, boolean | 'replaced' | undefined][] = [];
      const used = await resolve('node', VERSION, TARGET, (_, why, left) => said.push([why, left]));

      expect(said).toEqual([['no longer matches its verification record', false]]);
      expect(fetchNote('node', VERSION, said[0]?.[0], undefined, said[0]?.[1])).toBe(
        'The cached node 9.9.9 no longer matches its verification record, so it was removed. Fetching it again...'
      );
      expect(readFileSync(used, 'utf-8')).toBe('REAL');
    });

    it('should say what happened in the note `sigil package` prints', () => {
      expect(fetchNote('node', '9.9.9')).toBe(
        'Fetching node 9.9.9, which is not on this machine...'
      );
      expect(fetchNote('node', '9.9.9', 'has no verification record')).toBe(
        'The cached node 9.9.9 has no verification record, so it was removed. Fetching it again...'
      );
      expect(fetchNote('bun', '9.9.9', 'no longer matches its verification record')).toBe(
        'The cached bun 9.9.9 no longer matches its verification record, so it was removed. Fetching it again...'
      );
      // a removal that failed is not claimed (SIG-1129)
      expect(fetchNote('node', '9.9.9', 'has no verification record', undefined, true)).toBe(
        'The cached node 9.9.9 has no verification record and could not be removed, so it was not used. Fetching it again...'
      );
    });

    it('should be discarded and fetched again when it has no record', async () => {
      // what every entry written before this existed looks like
      const path = await seed();
      rmSync(join(cached('node'), 'sigil-verified.json'));
      void path;

      const bytes = archive('node', 'REAL');
      const calls = origin({ bytes, digest: sha256(bytes) });

      await resolve('node', VERSION, TARGET);

      expect(calls.length).toBeGreaterThan(0);
      expect(existsSync(join(cached('node'), 'sigil-verified.json'))).toBe(true);
    });

    it('should not be replaced by a tampered one that the origin then refuses', async () => {
      // a mismatched cache entry is removed even when the re-download fails, so a
      // refusal never leaves the unverified binary behind to be used next time
      const path = await seed();
      writeFileSync(path, 'TAMPERED');
      origin({ bytes: Buffer.from('not an archive'), digest: sha256(Buffer.from('x')) });

      await expect(resolve('node', VERSION, TARGET)).rejects.toThrow(/Refusing node 9\.9\.9/);

      expect(existsSync(path)).toBe(false);
    });
  });

  describe('a download interrupted before it could clean up', () => {
    const root = (): string => join(box, 'cache', 'sigil/runtimes', 'node');

    /** A scratch directory as an interrupted run leaves it, last touched `age` ms ago. */
    function leave(name: string, age: number): string {
      const at = join(root(), name);
      mkdirSync(at, { recursive: true });
      writeFileSync(join(at, 'half-extracted'), 'x');
      const when = new Date(Date.now() - age);
      utimesSync(at, when, when);

      return at;
    }

    it('should remove a scratch directory an hour old and leave a fresh one alone', async () => {
      // Ctrl-C skips the `finally`, so each interrupted run left one for good --
      // and a fresh one may be a concurrent build's live download
      const old = leave('9.9.1.partial-OLDOLD', 2 * 60 * 60 * 1000);
      const fresh = leave('9.9.1.partial-FRESH1', 1000);
      const other = leave('not-a-scratch-dir', 2 * 60 * 60 * 1000);

      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      await resolve('node', VERSION, TARGET);

      expect(existsSync(old)).toBe(false);
      expect(existsSync(fresh)).toBe(true);
      expect(existsSync(other)).toBe(true);
    });
  });

  describe('a scratch directory the sweep cannot examine', () => {
    // `readdir` order is the file system's, so the dangling link is named to
    // sort first, and the test still holds if the order is reversed -- it only
    // proves something where the failing entry comes first
    it.skipIf(process.platform === 'win32')('should go on to the entries after it', async () => {
      const root = join(box, 'cache', 'sigil/runtimes', 'node');
      mkdirSync(root, { recursive: true });
      symlinkSync(join(box, 'nowhere'), join(root, '0.0.0.partial-DANGLE'));
      const old = join(root, '9.9.1.partial-OLDOLD');
      mkdirSync(old, { recursive: true });
      const when = new Date(Date.now() - 2 * 60 * 60 * 1000);
      utimesSync(old, when, when);

      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      await resolve('node', VERSION, TARGET);

      expect(existsSync(old)).toBe(false);
    });
  });

  describe('a rename over an executable that is in use', () => {
    // Windows refuses to replace a `node.exe` another build is running. The
    // other build put the same verified bytes there
    function refuse(content: string): void {
      beforeRename = (to) => {
        if (to === join(cached('node'), NAME('node'))) {
          writeFileSync(to, content);
          throw Object.assign(new Error('EPERM: operation not permitted, rename'), {
            code: 'EPERM',
          });
        }
      };
    }

    it('should use what is there when it answers to the record', async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      refuse('REAL');

      const path = await resolve('node', VERSION, TARGET);

      expect(readFileSync(path, 'utf-8')).toBe('REAL');
    });

    it('should fail, and remove the entry, when what is there does not', async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      refuse('SOMETHING ELSE');

      await expect(resolve('node', VERSION, TARGET)).rejects.toThrow(/EPERM/);

      expect(existsSync(cached('node'))).toBe(false);
    });

    it("should fail with the rename's own error, not the removal's, when the entry cannot be removed either (SIG-1129)", async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      refuse('SOMETHING ELSE');
      unremovable.removing = (path) => path === cached('node');

      const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect((failure as Error).message).toMatch(/EPERM/);
      expect((failure as Error).message).not.toMatch(/EBUSY|rmdir/);
      // it did not pass for a runtime: it is still what the other build left
      expect(readFileSync(join(cached('node'), NAME('node')), 'utf-8')).toBe('SOMETHING ELSE');
    });

    // SIG-1185. The check can answer `'replaced'` here too: another build lands a new record and
    // executable while this one is hashing what the refused rename left. That says the entry that
    // was judged is gone, so it is looked at once more, the same way `resolve()` does, and used
    // when it passes. A second `'replaced'` is the rename's error and that landing stays: a
    // `'replaced'` removes nothing, and there is no third look. `landing` keeps the other build's
    // own rename from being refused as in use.
    describe('when the check is replaced by another build (SIG-1185)', () => {
      /** Set while the other build's rename is in progress, so this test does not refuse it. */
      let landing = false;

      /**
       * What another build's download does to the entry: a record and an executable each written
       * beside it and renamed in. The record is the same text, as it is when two builds fetch one
       * version, so only the file's own identity says it was replaced.
       */
      function land(binary: string, content: string): void {
        const record = join(dirname(binary), 'sigil-verified.json');
        const text = readFileSync(record, 'utf-8');

        landing = true;

        try {
          writeFileSync(join(dirname(binary), 'record.other'), text);
          renameSync(join(dirname(binary), 'record.other'), record);
          writeFileSync(join(dirname(binary), 'exe.other'), content);
          renameSync(join(dirname(binary), 'exe.other'), binary);
        } finally {
          landing = false;
        }
      }

      /** Refuses the executable's rename and leaves `content` where the check will read it. */
      function refuse(binary: string, content: string): void {
        beforeRename = (to) => {
          if (landing || to !== binary) {
            return;
          }

          writeFileSync(to, content);
          throw Object.assign(new Error('EPERM: operation not permitted, rename'), {
            code: 'EPERM',
          });
        };
      }

      it('should use what another build put there when the rename was refused (SIG-1185)', async () => {
        const bytes = archive('node', 'REAL');
        origin({ bytes, digest: sha256(bytes) });

        const binary = join(cached('node'), NAME('node'));
        let hashed = 0;

        refuse(binary, 'STALE');
        afterRead = (read) => {
          if (read !== binary) {
            return;
          }

          hashed += 1;

          // once: the read that judges the stale executable. The look after `'replaced'` reads
          // what this lands, and a third read would be a loop
          if (hashed === 1) {
            land(binary, 'REAL');
          }
        };

        const path = await resolve('node', VERSION, TARGET);

        expect(hashed).toBe(2);
        expect(path).toBe(binary);
        expect(readFileSync(path, 'utf-8')).toBe('REAL');
      });

      it('should fail with the rename when what replaced it does not answer to the record (SIG-1185)', async () => {
        const bytes = archive('node', 'REAL');
        origin({ bytes, digest: sha256(bytes) });

        const binary = join(cached('node'), NAME('node'));
        let hashed = 0;

        refuse(binary, 'STALE');
        afterRead = (read) => {
          if (read !== binary) {
            return;
          }

          hashed += 1;

          if (hashed === 1) {
            land(binary, 'NOT-THE-VERIFIED-BYTES');
          }
        };

        await expect(resolve('node', VERSION, TARGET)).rejects.toThrow(/EPERM/);

        // looked at twice, not used, and removed by the second look: a `'replaced'` alone used to
        // leave it, which is how an unverified executable would still be there
        expect(hashed).toBe(2);
        expect(existsSync(cached('node'))).toBe(false);
      });

      it('should fail with the rename and leave the second landing when it is replaced again (SIG-1185)', async () => {
        const bytes = archive('node', 'REAL');
        origin({ bytes, digest: sha256(bytes) });

        const binary = join(cached('node'), NAME('node'));
        let hashed = 0;

        refuse(binary, 'STALE');
        afterRead = (read) => {
          if (read !== binary) {
            return;
          }

          hashed += 1;

          // both looks are replaced. A third read would judge the second landing and remove it;
          // a `'replaced'` removes nothing, so that landing is what stays
          if (hashed === 1) {
            land(binary, 'NOT-THE-VERIFIED-BYTES');
          }

          if (hashed === 2) {
            land(binary, 'REPLACED-AGAIN');
          }
        };

        await expect(resolve('node', VERSION, TARGET)).rejects.toThrow(/EPERM/);

        // twice, not three. The second landing is still the entry: judging these bytes would have
        // removed them, and one look would have left the first landing
        expect(hashed).toBe(2);
        expect(readFileSync(binary, 'utf-8')).toBe('REPLACED-AGAIN');
        expect(existsSync(cached('node'))).toBe(true);
      });
    });
  });

  // SIG-1133. The record goes down before the executable, so there is a moment when the entry
  // holds the new record over whatever executable was there before -- and where that one was a
  // leftover that failed its check, a second build looking then takes it for a tampered one and
  // removes the entry, the new record with it. Both builds run in this process: a download is
  // synchronous from the verified archive to its last rename, so a hook on the executable's
  // rename is the one place a second build can be started inside the window.
  describe('two builds at once, the second looking between the record and the executable (SIG-1133)', () => {
    /** The cache entry, which is what `distrust()` removes. */
    const entry = (path: string): boolean => path === cached('node');

    /** A cached runtime that fails its check and cannot be removed: what SIG-1129 leaves. */
    async function leftover(): Promise<string> {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      const path = await resolve('node', VERSION, TARGET);
      writeFileSync(path, 'TAMPERED');

      return path;
    }

    it('should end with a verified runtime for both, the second having fetched again', async () => {
      const path = await leftover();
      const bytes = archive('node', 'REAL');
      const calls = origin({ bytes, digest: sha256(bytes) });
      const base = calls.length;
      unremovable.removing = entry;

      const second: Promise<string>[] = [];
      const secondSaid: [string | undefined, boolean | 'replaced' | undefined][] = [];
      let started = 0;

      beforeRename = (to) => {
        if (to !== path || started > 0) {
          return;
        }

        started += 1;
        // the record is in; the removal that was refused for the first build is not for the second
        unremovable.removing = () => false;
        second.push(
          resolve('node', VERSION, TARGET, (_, why, left) => secondSaid.push([why, left]))
        );
      };

      const firstSaid: (boolean | 'replaced' | undefined)[] = [];
      const first = await resolve('node', VERSION, TARGET, (_, __, left) => firstSaid.push(left));

      // the leftover was seen as left by the first, and removed by the second -- and the
      // second said so, which is true of what it found: an executable that does not match
      expect(firstSaid).toEqual([true]);
      expect(secondSaid).toEqual([['no longer matches its verification record', false]]);

      // the first one's rename found no directory, so it was put back and ended verified
      expect(first).toBe(path);
      expect(readFileSync(first, 'utf-8')).toBe('REAL');

      // runnable the moment it is visible: the mode is set before the move, and the move keeps it
      if (process.platform !== 'win32') {
        expect(statSync(first).mode & 0o111).toBe(0o111);
      }

      const other = await second[0];

      expect(other).toBe(path);
      expect(readFileSync(other!, 'utf-8')).toBe('REAL');

      // what the second one cost, which is the one thing the order costs: a download -- the
      // digest document and the archive, for each of the two builds
      expect(calls.length - base).toBe(4);

      // and what is left is one entry that answers to its record, used with no request
      const before = calls.length;
      expect(readFileSync(await resolve('node', VERSION, TARGET), 'utf-8')).toBe('REAL');
      expect(calls.length).toBe(before);
    });

    it('should end with a clear error, and nothing unverified, when the entry is removed again', async () => {
      const path = await leftover();
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      unremovable.removing = entry;

      // every time the executable's rename is about to run, the directory goes: another build
      // found the executable under a record it does not match, and did what that build does
      beforeRename = (to) => {
        if (to === path) {
          unremovable.removing = () => false;
          rmSync(cached('node'), { force: true, recursive: true });
        }
      };

      const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      expect(failure).toBeInstanceOf(Error);
      expect(failure).toBeInstanceOf(CLIError);
      expect((failure as Error).message).toMatch(/another build removed its cache entry twice/);
      expect((failure as Error).message).not.toMatch(/ENOENT/);

      // nothing came back as a runtime, and none was left to be taken for one
      expect(existsSync(path)).toBe(false);
    });

    it('should not take a swept scratch directory for a removed entry', async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      // the scratch directory goes before the executable moves: `sweep()` of a suspended download
      beforeRename = (to) => {
        if (to === join(cached('node'), NAME('node'))) {
          const partial = readdirSync(dirname(cached('node'))).find((name) =>
            name.startsWith(`${VERSION}.partial-`)
          );
          rmSync(join(dirname(cached('node')), partial!), { force: true, recursive: true });
        }
      };

      const failure = await resolve('node', VERSION, TARGET).catch((error: Error) => error);

      // its own error, as the documented outcome is, and not a claim about another build
      expect((failure as Error).message).toMatch(/ENOENT/);
      expect((failure as Error).message).not.toMatch(/another build/);
    });
  });

  // SIG-1148. The check reads the record, hashes the executable and then removes the entry when they
  // disagree, and the hash takes tens of milliseconds. Another build that finishes its download
  // into the entry in that time has replaced what was judged, so removing the entry removes the
  // other build's verified runtime. Both builds are in this process: a hook that runs after the
  // executable has been read is the moment the other one lands.
  describe('an entry another build replaced while it was being hashed (SIG-1148)', () => {
    /** A cached runtime that fails its check: the executable is not what its record says. */
    async function failing(): Promise<string> {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      const path = await resolve('node', VERSION, TARGET);
      writeFileSync(path, 'TAMPERED');

      return path;
    }

    /**
     * What another build's download does to the entry: a record and an executable each written
     * beside it and renamed in. The record is the **same text** the entry holds, as it is when two
     * builds fetch one version, so only the file's own identity says it was replaced.
     */
    function land(path: string): void {
      const record = join(dirname(path), 'sigil-verified.json');
      const text = readFileSync(record, 'utf-8');

      writeFileSync(join(dirname(path), 'record.other'), text);
      renameSync(join(dirname(path), 'record.other'), record);
      writeFileSync(join(dirname(path), 'exe.other'), 'REAL');
      renameSync(join(dirname(path), 'exe.other'), path);
    }

    // what the entry is then asked, and what it costs, is `runtimes-reuse.test.ts` (SIG-1157)
    it('should leave an entry that was replaced during the hash, and use it when it is verified', async () => {
      const path = await failing();
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      const removed: string[] = [];
      unremovable.removing = (target) => {
        removed.push(target);

        return false;
      };

      let landed = false;

      afterRead = (read) => {
        if (read === path && !landed) {
          landed = true;
          land(path);
        }
      };

      const said: [string | undefined, boolean | 'replaced' | undefined][] = [];
      const used = await resolve('node', VERSION, TARGET, (_, why, left) => said.push([why, left]));

      expect(landed).toBe(true);
      // not removed: the entry that was judged is not the one that was there to remove
      expect(removed).not.toContain(cached('node'));
      // and not fetched: what replaced it answers to its record (SIG-1157)
      expect(said).toEqual([]);
      expect(readFileSync(used, 'utf-8')).toBe('REAL');
      expect(existsSync(join(cached('node'), 'sigil-verified.json'))).toBe(true);
    });

    it('should not remove an entry on the first judgment when its executable alone was replaced by one of the same size and time', async () => {
      const path = await failing();
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      const removed: string[] = [];
      unremovable.removing = (target) => {
        removed.push(target);

        return false;
      };

      afterRead = (read) => {
        if (read === path) {
          afterRead = undefined;

          // `tar` restores an executable's modification time and one archive has one size, so
          // two builds' executables differ in neither: what is left is the file's own identity
          const { mtime } = statSync(path);
          writeFileSync(join(dirname(path), 'exe.other'), 'VERIFIED');
          utimesSync(join(dirname(path), 'exe.other'), mtime, mtime);
          renameSync(join(dirname(path), 'exe.other'), path);
        }
      };

      expect(statSync(path).size).toBe('VERIFIED'.length);

      const said: [string | undefined, boolean | 'replaced' | undefined][] = [];
      await resolve('node', VERSION, TARGET, (_, why, left) => said.push([why, left]));

      // once, and by the second look (SIG-1157) at what replaced the entry, which does not answer
      // to its record either: the first check removed nothing, which is what this is about
      expect(removed.filter((one) => one === cached('node'))).toHaveLength(1);
      expect(said).toEqual([
        ['was changed by another build while it was being checked', 'replaced'],
      ]);
    });

    it('should leave an entry that was removed during the hash, and fetch it', async () => {
      const path = await failing();
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      afterRead = (read) => {
        if (read === path) {
          afterRead = undefined;
          rmSync(cached('node'), { force: true, recursive: true });
        }
      };

      const said: [string | undefined, boolean | 'replaced' | undefined][] = [];
      const used = await resolve('node', VERSION, TARGET, (_, why, left) => said.push([why, left]));

      expect(said).toEqual([
        ['was changed by another build while it was being checked', 'replaced'],
      ]);
      expect(readFileSync(used, 'utf-8')).toBe('REAL');
    });

    it('should still remove an entry nothing touched during the hash', async () => {
      const path = await failing();
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      const said: [string | undefined, boolean | 'replaced' | undefined][] = [];

      afterRead = (read) => {
        if (read === path) {
          // the use marker is not another build's work on the record or the executable
          writeFileSync(join(cached('node'), '.sigil-used'), '');
        }
      };

      await resolve('node', VERSION, TARGET, (_, why, left) => said.push([why, left]));

      expect(said).toEqual([['no longer matches its verification record', false]]);
    });

    it('should say it was not used, and not that it was removed, in the note', () => {
      expect(
        fetchNote(
          'node',
          '9.9.9',
          'was changed by another build while it was being checked',
          undefined,
          'replaced'
        )
      ).toBe(
        'The cached node 9.9.9 was changed by another build while it was being checked, so it was not used. Fetching it again...'
      );
    });
  });

  // SIG-723. A rename Windows refuses as busy is retried, because a scanner
  // that holds the target for a moment must not throw away a download that has
  // already been verified. Nothing waits: `Atomics.wait` is stubbed to record
  // the delay it was asked for, and the platform is spoofed per test because the
  // retry reads it per call. Not reproduced on Windows.
  describe('a rename Windows refuses as busy', () => {
    const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform') as PropertyDescriptor;

    /** What the next renames to a target answer with, one entry per attempt. */
    let script: string[] = [];

    /**
     * Refuses renames into `name` with the scripted codes, then lets one through,
     * on the platform the retry is to see.
     *
     * The platform is spoofed for the one rename and put back for everything
     * else, because the rest of `runtimes.ts` reads it too: a host that says
     * `win32` looks for `node.exe` in a `.tar.gz` of `node`.
     */
    function busy(name: string, codes: string[], platform: string): void {
      script = codes;
      beforeRename = (to) => {
        if (to !== join(cached('node'), name)) {
          return;
        }

        const code = script.shift();
        if (code === undefined) {
          Object.defineProperty(process, 'platform', origPlatform);
          return;
        }

        Object.defineProperty(process, 'platform', { ...origPlatform, value: platform });
        throw Object.assign(new Error(`${code}: refused, rename`), { code });
      };
    }

    /** How many renames into `name` were attempted. */
    const tried = (name: string): number =>
      renames.filter((one) => one.to === join(cached('node'), name)).length;

    beforeEach(() => {
      script = [];
    });

    afterEach(() => {
      Object.defineProperty(process, 'platform', origPlatform);
    });

    it.each([
      ['the executable', NAME('node')],
      ['the record', 'sigil-verified.json'],
    ])(
      'should keep the download when the rename of %s is busy for a moment',
      async (_what, name) => {
        const bytes = archive('node', 'REAL');
        origin({ bytes, digest: sha256(bytes) });
        busy(name, ['EBUSY', 'EPERM', 'EACCES'], 'win32');

        const path = await resolve('node', VERSION, TARGET);

        expect(tried(name)).toBe(4);
        expect(waited).toEqual([10, 20, 40]);
        expect(readFileSync(path, 'utf-8')).toBe('REAL');
        expect(existsSync(join(cached('node'), 'sigil-verified.json'))).toBe(true);
      }
    );

    /** What a failed install leaves under the cache, as a sorted listing of every path. */
    function left(): string[] {
      const walk = (dir: string): string[] =>
        readdirSync(dir, { withFileTypes: true }).flatMap((one) => {
          const at = join(dir, one.name);
          return one.isDirectory() ? [at, ...walk(at)] : [at];
        });

      return walk(join(box, 'cache')).sort();
    }

    it('should fail with the original code and leave what it always left, once the bound is spent', async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });

      // the baseline: the same refusal where nothing is retried
      busy(
        NAME('node'),
        Array.from({ length: 100 }, () => 'EPERM'),
        'linux'
      );
      await expect(resolve('node', VERSION, TARGET)).rejects.toMatchObject({ code: 'EPERM' });
      Object.defineProperty(process, 'platform', origPlatform);
      const today = left();
      expect(tried(NAME('node'))).toBe(1);
      expect(waited).toEqual([]);

      rmSync(join(box, 'cache'), { force: true, recursive: true });
      renames.length = 0;
      busy(
        NAME('node'),
        Array.from({ length: 100 }, () => 'EPERM'),
        'win32'
      );

      await expect(resolve('node', VERSION, TARGET)).rejects.toMatchObject({ code: 'EPERM' });

      expect(tried(NAME('node'))).toBe(8);
      expect(waited).toEqual([10, 20, 40, 80, 160, 320, 370]);
      expect(waited.reduce((a, b) => a + b, 0)).toBe(1000);
      // no scratch directory, no binary, and the record exactly where it was
      expect(left()).toEqual(today);
      expect(left().some((one) => one.includes('.partial-'))).toBe(false);
    });

    it.each([
      ['use what is there when it answers to the record', 'REAL', true],
      ['fail and remove the entry when it does not', 'SOMETHING ELSE', false],
    ])('should still %s after the bound is spent', async (_what, content, used) => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      const binary = join(cached('node'), NAME('node'));
      // the other build's file is there on every attempt, as it would be
      busy(
        NAME('node'),
        Array.from({ length: 100 }, () => 'EPERM'),
        'win32'
      );
      const refuse = beforeRename;
      beforeRename = (to) => {
        if (to === binary) {
          writeFileSync(to, content);
        }
        refuse?.(to);
      };

      const outcome = await resolve('node', VERSION, TARGET).then(
        (path) => path,
        (error: Error) => error
      );

      expect(tried(NAME('node'))).toBe(8);
      expect(waited).toEqual([10, 20, 40, 80, 160, 320, 370]);
      if (used) {
        expect(outcome).toBe(binary);
        expect(readFileSync(binary, 'utf-8')).toBe(content);
      } else {
        expect(outcome).toMatchObject({ code: 'EPERM' });
        expect(existsSync(cached('node'))).toBe(false);
      }
    });

    it.each(['EPERM', 'EBUSY', 'EACCES'])('should not retry %s off Windows', async (code) => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      busy(NAME('node'), [code], 'linux');

      await expect(resolve('node', VERSION, TARGET)).rejects.toMatchObject({ code });

      expect(tried(NAME('node'))).toBe(1);
      expect(waited).toEqual([]);
    });

    it('should not retry a code that is not busy', async () => {
      const bytes = archive('node', 'REAL');
      origin({ bytes, digest: sha256(bytes) });
      busy(NAME('node'), ['ENOSPC'], 'win32');

      await expect(resolve('node', VERSION, TARGET)).rejects.toMatchObject({ code: 'ENOSPC' });

      expect(tried(NAME('node'))).toBe(1);
      expect(waited).toEqual([]);
    });
  });
});
