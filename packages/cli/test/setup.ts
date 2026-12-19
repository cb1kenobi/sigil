import { unsafeCache } from './cache-guard.js';
import { REMOVAL_TIMEOUT, removeTempDirs } from './temp.js';
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach } from 'vitest';

// a setup file runs before every test file, so this hook is registered on each
// of them and removes what that file made once it has finished, with a budget
// that fits a Windows runner rather than vitest's default
afterAll(removeTempDirs, REMOVAL_TIMEOUT);

// A test file's runtime cache is a directory of its own, and it is set here rather than by each
// test that spawns something, because the ones that spawn are the ones that forget (SIG-1298).
// `sigil package` reads `<XDG_CACHE_HOME>/sigil/runtimes`, or without the variable the platform's
// own directory -- `~/Library/Caches` -- which is the developer's. Handing a child
// `{ ...process.env }`, which is what nearly every spawn here does, used to hand it that:
// `package-prompt-tty.test.ts` moved the mtime of the Bun the machine had cached, and a Bun the
// machine did not have was fetched into it. Set unconditionally, because a developer who has the
// variable set has it pointing at the real cache. A test that wants a cache of its own still
// stubs it, and `vi.unstubAllEnvs()` hands this one back.
//
// A path and not a directory: `tempDir()` would make it now, and vitest runs no hook of a file whose
// tests are all skipped, so the three files skipped where Bun is missing each left one behind
// (`pnpm test:leaks`, which is what failed CI on this change). Whatever writes there makes the
// directory, and the `afterAll` below removes it if it exists.
//
// read once, here: `package-addon.test.ts` points `TMPDIR` at a directory of its own for a while, and
// a guard asking `tmpdir()` on every test would then measure against that one
const TMP = tmpdir();
const CACHE = join(TMP, `sigil-xdg-cache-${randomBytes(6).toString('hex')}`);

process.env.XDG_CACHE_HOME = CACHE;
afterAll(() => rm(CACHE, { force: true, maxRetries: 5, recursive: true }), REMOVAL_TIMEOUT);

// and a test that takes it away, or leaves it pointing somewhere real, fails the next test in the
// file rather than letting that one write there. It is checked before each test and not after
// the one that did it, so the last test of a file is not covered: `vi.unstubAllEnvs()` hands back
// the value above, which is what a test that stubs and restores leaves behind
beforeEach(() => {
  const why = unsafeCache(process.env, TMP);

  if (why) {
    throw new Error(
      `${why}\n  A test may not use the real runtime cache. Stub XDG_CACHE_HOME to a tempDir(), or leave it as test/setup.ts set it.`
    );
  }
});

/** The hosts a test may reach, which are this machine's own. */
const LOOPBACK = new Set(['127.0.0.1', '[::1]', 'localhost']);

// No test reaches the network, and this is what makes that a rule rather than a
// hope. A branch written for `sigil package` refusing a missing Bun went on
// passing once the refusal became a fetch -- 85 MB of Bun, compiled into a
// binary, on every CI job -- and the runner it starved timed out three tests
// that had nothing to do with it (SIG-303). Nothing said a download had
// happened, because a test that passes says nothing at all. A test that needs a
// response stubs `fetch`, as `runtimes-cache.test.ts` does; `vi.stubGlobal`
// hands this back afterwards, since this is what it found.
//
// Refusing the request is not enough on its own, and was measured not to be:
// the refusal is an error that mentions Bun, which is all that branch asked of
// its stderr, so the test went on passing -- faster. So the attempt is recorded
// and the test that made it fails afterwards, whatever it did with the error
const realFetch = globalThis.fetch;
const reached: string[] = [];
globalThis.fetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!LOOPBACK.has(url.hostname)) {
    reached.push(url.href);
    return Promise.reject(new Error(`A test reached for the network: ${url.href}`));
  }
  return realFetch(input, init);
}) as typeof fetch;

afterEach(() => {
  if (reached.length > 0) {
    throw new Error(
      `This test reached for the network: ${reached.splice(0).join(', ')}\n  Stub fetch, or skip the test where what it needs is not installed.`
    );
  }
});
