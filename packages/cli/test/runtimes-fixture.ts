import { tgz } from '../../sigil/test/tar.ts';
import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { vi } from 'vitest';

/**
 * The archive, the stand-in origin and the read seam the runtime-cache tests share (SIG-1186).
 *
 * `runtimes-integrity.test.ts` had them first. The files around it copied them so the branches
 * that wrote them would not edit one module, and a path or a digest spelled in one copy was
 * already a second spelling. `vi.mock` stays in the test file: it is hoisted and module-wide,
 * and each file wraps a different set of `node:fs` calls. What is shared is the hook those
 * wrappers call, and the bytes they arrange.
 *
 * The fixture imports `node:fs`, so a test file's mock factory runs while this module is still
 * being evaluated and the test file's import bindings are not initialized yet. A wrapper calls
 * `hookedRead` when a read returns, not while the factory is running.
 */

/** A version no machine has, so a download never answers from `PATH`. */
export const VERSION = '9.9.9';

/** The target the download tests ask for. It is not this machine's, on purpose. */
export const LINUX = { arch: 'x64', platform: 'linux' } as const;

/**
 * Runs after every `readFileSync` has read its file and before it returns.
 *
 * An imported binding cannot be assigned, so a test sets `afterRead.current`. The moment is
 * where a build hashing an executable has read the bytes it will judge and not yet answered
 * (SIG-1148).
 */
export const afterRead: { current: ((path: string) => void) | undefined } = {
  current: undefined,
};

/**
 * `node.exe` on Windows and `node` everywhere else, which is how the archive and the cache agree.
 *
 * Read once, when this module loads. A test spoofs `process.platform` for the duration of a
 * rename (`runtimes-integrity.test.ts`), and the name the archive was built with is the one the
 * assertion still has to use. Reading it again would call the file `node.exe` on a machine that
 * is not Windows.
 */
const windows = process.platform === 'win32';

export const runtimeName = (runtime: string): string => (windows ? `${runtime}.exe` : runtime);

export const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

export const sha512 = (bytes: Buffer): string =>
  createHash('sha512').update(bytes).digest('base64');

/**
 * A real `.tar.gz` holding one executable where the runtime's archive puts it.
 *
 * Built in this process (SIG-1083): the tests used to spawn `tar -czf` over a directory they
 * had written. What the code under test spawns is still the real `tar`, over these bytes. A tar
 * name is spelled with `/` whatever the platform, so these are not file system paths. `extra`
 * adds further executables beside the one the test is about.
 */
export function archive(runtime: 'bun' | 'node', content: string, extra: string[] = []): Buffer {
  const inside = runtime === 'node' ? `node-v${VERSION}-x/bin` : 'package/bin';

  return tgz([
    { data: content, path: `./${inside}/${runtimeName(runtime)}` },
    ...extra.map((name, at) => ({
      data: `EXTRA-${at}`,
      path: `./extra-${at}/${runtimeName(name)}`,
    })),
  ]);
}

/**
 * A real `.tgz` holding one file at `package/bin/<name>`.
 *
 * `archive('bun')` names the executable the way the cache does, so on Windows it is `bun.exe`.
 * A test that names the file itself -- a Windows package's `bun.exe`, or `bun` on every
 * platform -- says the name, because guessing it would be a different archive.
 */
export function packageBin(name: string, content: string): Buffer {
  return tgz([{ data: content, path: `./package/bin/${name}` }]);
}

/** Every file name Node could publish this version's archive under, with one digest. */
export function shasums(digest: string, version: string = VERSION): string {
  const names = ['darwin', 'linux', 'win'].flatMap((os) =>
    ['x64', 'arm64'].flatMap((arch) =>
      ['tar.gz', 'zip'].map((ext) => `node-v${version}-${os}-${arch}.${ext}`)
    )
  );

  return `${names.map((name) => `${digest}  ${name}`).join('\n')}\n`;
}

/** The name Node publishes this host's archive under, as `downloadUrl()` spells it. */
export function hostFile(version: string = VERSION): string {
  const os =
    process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux';
  const arch = process.arch === 'x64' ? 'x64' : 'arm64';

  return `node-v${version}-${os}-${arch}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`;
}

/** What one `fetch` was given. `init` is how a test sees `redirect: 'error'`. */
export interface FetchCall {
  readonly init: RequestInit | undefined;
  readonly url: string;
}

/**
 * What `origin()` serves.
 *
 * `digest` is the line `SHASUMS256.txt` lists and, when `integrity` is omitted, what the npm
 * document publishes. A stub that serves Node and a Bun package at once passes `integrity` for
 * the document -- a sha512 of the package, not Node's sha256 -- and `other` for the package bytes. Omitting
 * both is the single-runtime stub.
 */
export interface Served {
  /** What an archive URL serves. */
  readonly bytes: Buffer;
  /** `undefined` publishes an npm document with no integrity, and an empty digest line. */
  readonly digest?: string | undefined;
  /** The npm document's sha512, when it is not `digest`. */
  readonly integrity?: string | undefined;
  /** Replaces the whole Node digest document. */
  readonly sums?: string;
  /** What a non-Node archive URL serves. Absent, every archive URL serves `bytes`. */
  readonly other?: Buffer;
}

/** Stubs `fetch` as an origin and records every request. The array grows as requests arrive. */
export function origin(served: Served): FetchCall[] {
  const calls: FetchCall[] = [];
  // present and `undefined` is "no integrity"; omitted means the document publishes `digest`
  const published = 'integrity' in served ? served.integrity : served.digest;

  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ init, url });

    if (url.endsWith('/SHASUMS256.txt')) {
      return Promise.resolve(new Response(served.sums ?? shasums(served.digest ?? '')));
    }

    if (url.startsWith('https://registry.npmjs.org/@oven%2f')) {
      const dist = published === undefined ? {} : { integrity: `sha512-${published}` };

      return Promise.resolve(Response.json({ dist }));
    }

    const bytes =
      served.other !== undefined && !url.includes('nodejs.org') ? served.other : served.bytes;

    return Promise.resolve(new Response(new Uint8Array(bytes)));
  });

  return calls;
}

/** Serves a Node archive of `content` whose digest document matches it. */
export function nodeOrigin(content = 'REAL'): FetchCall[] {
  const bytes = archive('node', content);

  return origin({ bytes, digest: sha256(bytes) });
}

/** Serves a Bun npm package whose document matches the archive. `name` is the file inside it. */
export function bunOrigin(name = 'bun', content = 'REAL'): FetchCall[] {
  const bytes = packageBin(name, content);

  return origin({ bytes, digest: sha512(bytes) });
}

/**
 * Serves Node's archive and a Bun package from one stub, which is what a download of either
 * host asks. The two digests are of different bytes, so they cannot share `digest`.
 */
export function hostsOrigin(bunName: string): FetchCall[] {
  const node = archive('node', 'REAL');
  const bun = packageBin(bunName, 'REAL');

  return origin({ bytes: node, digest: sha256(node), integrity: sha512(bun), other: bun });
}

/** How many archives an origin served: every request but the digest document. */
export function archivesServed(calls: readonly FetchCall[]): number {
  return calls.filter((one) => !one.url.endsWith('/SHASUMS256.txt')).length;
}

/**
 * What another build's download does to the entry: a record and an executable each written
 * beside it and renamed in. The record is the **same text** the entry holds, as it is when two
 * builds fetch one version, so only the file's own identity says it was replaced.
 */
export function land(path: string, content = 'REAL'): void {
  const record = join(dirname(path), 'sigil-verified.json');
  const text = readFileSync(record, 'utf-8');

  writeFileSync(join(dirname(path), 'record.other'), text);
  renameSync(join(dirname(path), 'record.other'), record);
  writeFileSync(join(dirname(path), 'exe.other'), content);
  renameSync(join(dirname(path), 'exe.other'), path);
}

/**
 * A cached runtime that fails its check: the executable is not what its record says.
 *
 * `fetched` is the download, so a Node resolve and a Bun target share it. `downloads` is how
 * many requests that download made; later requests land on the same `urls` array.
 */
export async function failing(
  runtime: 'bun' | 'node',
  fetched: () => Promise<string>
): Promise<{ downloads: number; path: string; urls: FetchCall[] }> {
  const bytes = archive(runtime, 'REAL');
  const urls = origin({
    bytes,
    digest: runtime === 'bun' ? sha512(bytes) : sha256(bytes),
  });
  const path = await fetched();

  writeFileSync(path, 'TAMPERED');

  return { downloads: urls.length, path, urls };
}

/**
 * The `readFileSync` a test file's `node:fs` mock returns.
 *
 * Called when a read returns, never from the mock factory: the factory runs while this module
 * is still loading. The real read happens first, then `afterRead.current`, which is the window
 * the replacement tests land in.
 */
export function hookedRead(
  actual: typeof import('node:fs'),
  args: Parameters<typeof actual.readFileSync>
): unknown {
  const read = (actual.readFileSync as (...every: unknown[]) => unknown)(...args);

  afterRead.current?.(String(args[0]));

  return read;
}
