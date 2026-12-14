/**
 * One build, as a process of its own, for `runtimes-two-process.test.ts` (SIG-1147).
 *
 * It resolves the one runtime the stand-in origin serves, with the cache and the home directory
 * pointed at a scratch directory, and reports what it saw. Two of these run at once against one
 * cache, which is the thing the one-process tests in `runtimes-integrity.test.ts` cannot be.
 *
 * The code under test is untouched. What this file adds is what a test needs to choose an
 * interleaving between **real** processes, and it adds it from outside:
 *
 * - `fetch` sends the origin's addresses to the stand-in server, because the only way to reach a
 *   download from another process is the global the download already calls.
 * - `PAUSE` stops this build at one named step and waits for the test to say go. The step is a
 *   patch on `node:fs` (`syncBuiltinESMExports()` is what lets a module that imported a name
 *   see it), and the call it wraps still goes to the kernel: what the other process then does to
 *   the same files is the file system's answer, not a stand-in's.
 *
 * Control is by empty files in `CTL`, so it is the same on every platform: `<role>.<event>` is
 * this process saying it reached a step, `<role>.go.<event>` is the test saying carry on.
 *
 * Not a test: nothing in vitest's `include` matches it. It is type-checked with the rest.
 */

import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname, join } from 'node:path';

const env = process.env;
const role = env.TWO_ROLE!;
const ctl = env.TWO_CTL!;
const scratch = env.TWO_SCRATCH!;
const port = env.TWO_PORT!;
const pause = env.TWO_PAUSE ?? '';
const park = env.TWO_PARK === '1';
// the use goes through `holding()`, as `sigil package`'s compile does (SIG-1156)
const hold = env.TWO_HOLD === '1';
const VERSION = '9.9.9';

// the originals, before anything is patched: the waiting below must not pause itself
const { existsSync, readdirSync, readFileSync, rmSync, rmdirSync, unlinkSync, writeFileSync } = fs;
const clock = new Int32Array(new SharedArrayBuffer(4));

/** Says this process reached a step. */
function signal(event: string, text = ''): void {
  // written beside and renamed in: a reader polling for the file must never find it empty
  const file = join(ctl, `${role}.${event}`);

  writeFileSync(`${file}.tmp`, text);
  fs.renameSync(`${file}.tmp`, file);
}

/** Blocks, without a turn of the event loop, until the test says go. */
function waitFor(event: string): void {
  const go = join(ctl, `${role}.go.${event}`);
  const give = Date.now() + 60_000;

  while (!existsSync(go)) {
    if (Date.now() > give) {
      throw new Error(`${role}: nobody said go to ${event}`);
    }

    Atomics.wait(clock, 0, 0, 2);
  }
}

/** What the paused step observed, reported with the result. */
const seen: Record<string, string> = {};
let paused = false;

/** Whether a path is a file of the cache entry itself and not of a scratch directory beside it. */
const inEntry = (path: unknown): boolean =>
  typeof path === 'string' && !path.includes('.partial-') && dirname(path).endsWith(VERSION);

const exeName = process.platform === 'win32' ? 'node.exe' : 'node';

Object.assign(fs, {
  readFileSync: (path: unknown, ...rest: unknown[]) => {
    const data = (readFileSync as (...all: unknown[]) => unknown)(path, ...rest);

    // the build has read the record and the executable, and has not yet decided what they say
    if (pause === 'read' && !paused && inEntry(path) && basename(String(path)) === exeName) {
      paused = true;
      signal('read');
      waitFor('read');
    }

    return data;
  },
  rmSync: (path: string, options?: fs.RmOptions) => {
    // the removal about to start, after the build has judged the entry and looked at it again
    if (pause === 'remove' && !paused && inEntry(join(path, exeName))) {
      paused = true;
      signal('remove');
      waitFor('remove');
    }

    // the removal of the entry, written out one step at a time: every file is unlinked, then
    // this stops, then the directory is removed. The files and the directory are the real ones,
    // and so is what another process does to them while it waits
    if (pause === 'unlinked' && !paused && inEntry(join(path, exeName))) {
      paused = true;

      for (const name of readdirSync(path)) {
        unlinkSync(join(path, name));
      }

      signal('unlinked');
      waitFor('unlinked');

      try {
        rmdirSync(path);
      } catch (error) {
        seen.rmdir = (error as NodeJS.ErrnoException).code ?? String(error);
      }
    }

    return rmSync(path, options);
  },
});

syncBuiltinESMExports();

const realFetch = globalThis.fetch;

globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
  realFetch(
    String(input).replace(
      /^https:\/\/(nodejs\.org|registry\.npmjs\.org)\//,
      `http://127.0.0.1:${port}/`
    ),
    init
  )) as typeof fetch;

const { cache, isInside } = await import('@ttylabs/sigil/paths');
const root = cache('sigil', 'runtimes', 'node');

// the one thing a stray run must never do is touch the real cache
if (!root || !isInside(scratch, root)) {
  process.stderr.write(`${role}: the cache is ${root}, which is not under ${scratch}\n`);
  process.exit(3);
}

const entry = join(root, VERSION);
const { holding, resolve } = await import('../src/build/runtimes.ts');
const said: { left: boolean | 'replaced' | undefined; why: string | undefined }[] = [];
const target = { arch: 'x64', platform: 'linux' } as const;
let path: string | undefined;
let error: { message: string; name: string } | undefined;

try {
  path = await resolve('node', VERSION, target, (_version, why, left) => said.push({ left, why }));
} catch (failure) {
  error = { message: (failure as Error).message, name: (failure as Error).name };
}

/** What the file the build was handed is, looked at. */
function look(at: string | undefined = path): { content: string | undefined; exists: boolean } {
  const exists = at !== undefined && existsSync(at);

  return { content: exists ? readFileSync(at!, 'utf-8') : undefined, exists };
}

const atReturn = look();

signal('returned', JSON.stringify({ atReturn, entry, error, path, said, seen }));

// a build that has its runtime and has not used it yet, which is what a build is for as long as
// it takes to bundle the app: the test decides when it looks
let use: ReturnType<typeof look> | undefined;

if (park) {
  signal('parked');
  waitFor('use');

  if (hold && path !== undefined) {
    // the same resolution again, which downloads when another build removed the entry
    const lease = {
      again: () => resolve('node', VERSION, target),
      name: `node ${VERSION}`,
      path,
    };

    try {
      use = await holding([lease], () => {
        const seen = look(lease.path);

        if (!seen.exists) {
          throw Object.assign(new Error(`ENOENT: no such file, open '${lease.path}'`), {
            code: 'ENOENT',
          });
        }

        return seen;
      });
    } catch (failure) {
      error = { message: (failure as Error).message, name: (failure as Error).name };
    }
  } else {
    use = look();
  }
}

process.stdout.write(`${JSON.stringify({ atReturn, entry, error, path, said, seen, use })}\n`);
