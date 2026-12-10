import { tempDir } from './temp.js';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Every address `sigil package` prints about a runtime download goes through
 * `redactUrl()` (SIG-1036), the one the download kernel's own errors use.
 *
 * The toolchain builds those addresses itself, so none holds a secret today and
 * a test that served one could not exist without a seam on production code. What
 * is mocked instead is `redactUrl()`: it wraps what it is given in a marker, so
 * a message that interpolated an address raw -- the defect -- lacks the marker,
 * and one that went through it has it. The rule itself is `download.test.ts`'s.
 *
 * A file of its own for the reason `runtimes-integrity.test.ts` gives: `vi.mock`
 * is module-wide.
 */

const box = tempDir('sigil-redact-');

vi.mock('@ttylabs/sigil/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/paths')>()),
  cache: (...paths: string[]) => join(box, 'cache', ...paths),
}));

vi.mock('@ttylabs/sigil/extensions/install', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@ttylabs/sigil/extensions/install')>()),
  redactUrl: (url: string) => `[redacted ${url}]`,
}));

const { bunTriple, resolve } = await import('../src/build/runtimes.ts');

const VERSION = '9.9.9';
const TARGET = { arch: 'x64', platform: 'linux' } as const;
const NODE = `https://nodejs.org/dist/v${VERSION}`;
const SUMS = `${NODE}/SHASUMS256.txt`;
/** The name Node publishes this host's archive under, as `downloadUrl()` spells it. */
const FILE = `node-v${VERSION}-${process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'darwin' : 'linux'}-${process.arch === 'x64' ? 'x64' : 'arm64'}.${process.platform === 'win32' ? 'zip' : 'tar.gz'}`;
const ARCHIVE = `${NODE}/${FILE}`;
/** Bun's version document for this host, which is the one `resolve()` asks for with no target. */
const DOC = `https://registry.npmjs.org/@oven%2f${bunTriple({
  arch: process.arch === 'x64' ? 'x64' : 'arm64',
  platform:
    process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'darwin' : 'linux',
})}/${VERSION}`;

/** The text of the error `resolve()` refuses with. */
async function refusal(runtime: 'bun' | 'node'): Promise<string> {
  const error = await resolve(runtime, VERSION, TARGET).catch((thrown: Error) => thrown);

  expect(error).toBeInstanceOf(Error);

  return (error as Error).message;
}

describe('the addresses a runtime download prints', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should redact the address of a request that could not be made', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.reject(new TypeError('fetch failed', { cause: new Error('ENOTFOUND') }))
    );

    expect(await refusal('node')).toContain(`[redacted ${SUMS}] could not be fetched`);
  });

  it('should redact the address of a redirect it refused to follow', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.reject(new TypeError('fetch failed', { cause: new Error('unexpected redirect') }))
    );

    expect(await refusal('node')).toContain(`[redacted ${SUMS}] answered with a redirect`);
  });

  it('should redact the address of a request that was not answered 200', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));

    expect(await refusal('node')).toContain(`[redacted ${SUMS}] answered 404`);
  });

  it('should redact the address of a digest document that names no digest', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('nothing useful\n')));

    expect(await refusal('node')).toContain(`[redacted ${SUMS}] has no line for ${FILE}]`);
  });

  it('should redact the address of an answer that is not JSON', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>sign in</html>')));

    expect(await refusal('bun')).toContain(`[redacted ${DOC}] did not answer with JSON`);
  });

  it('should redact the address of a document that publishes no integrity', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ dist: {} })));

    const message = await refusal('bun');

    expect(message).toContain(`[redacted ${DOC}] publishes no sha512 integrity`);
    // the file name is read off the redacted address, so it carries its marker's close
    expect(message).toMatch(/integrity for bun-[\w-]+-9\.9\.9\.tgz\]/);
  });

  it('should redact the archive and the document it was checked against', async () => {
    const sums = `${'0'.repeat(64)}  ${FILE}\n`;

    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(new Response(url === SUMS ? sums : 'not the archive'))
    );

    const message = await refusal('node');

    // the file name is read off the redacted address, so it carries its marker's close
    expect(message).toContain(`${FILE}] does not match`);
    expect(message).toContain(`digest [redacted ${SUMS}] publishes`);
    expect(message).not.toContain(ARCHIVE);
  });

  it('should redact the address of an archive that was not answered 200', async () => {
    const sums = `${'0'.repeat(64)}  ${FILE}\n`;

    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(url === SUMS ? new Response(sums) : new Response('', { status: 500 }))
    );

    expect(await refusal('node')).toContain(`[redacted ${ARCHIVE}] answered 500`);
  });
});
