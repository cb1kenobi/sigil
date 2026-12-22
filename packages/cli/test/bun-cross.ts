import { writeExecutable } from '../../sigil/test/executable.ts';
import { tgz } from '../../sigil/test/tar.ts';
import { tempDir } from './temp.js';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';

/**
 * What a test needs to package for a Bun target that is not this machine's
 * without reaching the network or owning a runtime for another platform
 * (SIG-442).
 *
 * `sigil package` fetches that platform's runtime from npm, verifies it and
 * hands it to `bun` to embed. Two stand-ins cover the two halves: `serveRuntimes()`
 * is npm, serving a small archive per platform whose digest it publishes, and
 * `stubBun()` is the `bun` that embeds it, which writes the runtime it was handed
 * as the binary. What the real `Bun.build()` does with a real runtime is
 * `compile-embed.test.ts`'s, and a measurement.
 *
 * POSIX only: the stub is a shell script.
 */

const box = tempDir('sigil-bun-cross-');

/** The file in a stub's directory that has a line for every `--revision` it was asked. */
export const REVISIONS = 'revisions';

/** The platform a `@oven/bun-<triple>` request is for, when it is one. */
const triple = (url: string): string | undefined =>
  /@oven(?:%2f|\/)(bun-[a-z]+-[a-z0-9]+)/.exec(url)?.[1];

/** What the fake runtime for a platform holds, so a test can tell one from another. */
export const runtimeFor = (name: string): string => `FAKE-RUNTIME-${name}`;

/**
 * A real `.tgz` holding one executable where Bun's npm package puts it.
 *
 * Built in this process by `tgz()` (SIG-1094), which writes every header's mtime
 * as 0 and a gzip header with none, so two calls in one process give the same bytes and the
 * digest the stub publishes is the digest of what it serves, with no cache to hold them
 * still. It used to spawn `tar -czf` over a directory it rewrote on each call, so two calls
 * differed, and it had to be made once per platform.
 */
const archive = (name: string): Buffer =>
  tgz([
    {
      data: runtimeFor(name),
      path: `./package/bin/${name.includes('windows') ? 'bun.exe' : 'bun'}`,
    },
  ]);

/**
 * Stubs `fetch` as npm, serving a runtime for any platform at any version.
 *
 * @param options - `lying` makes the published integrity belong to some other
 *   file, which is what a mirror serving a modified archive looks like.
 * @returns Every URL requested, in order.
 */
export function serveRuntimes(options: { readonly lying?: boolean } = {}): string[] {
  const calls: string[] = [];

  vi.stubGlobal('fetch', (url: string) => {
    calls.push(url);

    const name = triple(url) ?? 'unknown';
    const bytes = archive(name);

    if (url.startsWith('https://registry.npmjs.org/@oven%2f')) {
      const of = options.lying ? Buffer.from('some other file') : bytes;

      return Promise.resolve(
        Response.json({
          dist: { integrity: `sha512-${createHash('sha512').update(of).digest('base64')}` },
        })
      );
    }

    return Promise.resolve(new Response(new Uint8Array(bytes)));
  });

  return calls;
}

/**
 * A directory holding a `bun` that embeds the runtime it is handed.
 *
 * Asked for its version it says `9.9.9`, and `9.9.9+abcdef123` for its revision
 * -- or defers to `real` when there is one -- and writes a line to `REVISIONS`
 * for each revision either way. Run as `bun build --compile` -- the form for the host's own target -- it
 * defers to `real`, or writes a placeholder binary where `--outfile` said. Run
 * as `sigil package` runs it for another platform, it copies the runtime it was
 * handed to where the binary goes.
 *
 * @param real - The real `bun` to defer to, for a test that needs one.
 * @returns The directory to put first on `PATH`.
 */
export function stubBun(real?: string): string {
  const dir = join(box, `bin-${real ? 'real' : 'fake'}`);
  const file = join(dir, 'bun');
  const fallback = real
    ? `exec '${real}' "$@"`
    : `[ "$1" = "--version" ] && { echo 9.9.9; exit 0; }
[ "$1" = "--revision" ] && { echo 9.9.9+abcdef123; exit 0; }
if [ "$1" = "build" ]; then
  for a in "$@"; do [ "$prev" = "--outfile" ] && out="$a"; prev="$a"; done
  echo PLACEHOLDER > "$out"; exit 0
fi
exit 1`;

  mkdirSync(dir, { recursive: true });
  // every `--revision` is counted: the bundler's version is read once for a run
  writeExecutable(
    file,
    `#!/bin/sh\n[ "$1" = "--revision" ] && echo asked >> '${join(dir, REVISIONS)}'\n[ "$1" = "--no-install" ] && { cp "$7" "$5"; exit 0; }\n${fallback}\n`
  );

  return dir;
}

let recordings = 0;

/** The file in a recording stub's directory that has a line for every compile it was asked for. */
export const COMPILES = 'compiles';

/**
 * A directory holding a `bun` that says which release it is, and writes down how it was asked to
 * compile (SIG-1388).
 *
 * One line per compile in `COMPILES`: every argument, joined by spaces with the script's own
 * newlines folded -- the form that embeds a runtime is handed one. It writes what `stubBun()`'s
 * fake does, a placeholder where `--outfile` says and the runtime it was handed otherwise, so a
 * run goes as far as signing.
 *
 * @param version - What `--revision` answers, before the `+` and a build id.
 * @returns The directory to put first on `PATH`.
 */
export function recordingBun(version: string): string {
  // its own directory each time: the record is a file in it, and a test reads its own
  const dir = join(box, `bin-recording-${++recordings}-${version}`);
  const file = join(dir, 'bun');

  mkdirSync(dir, { recursive: true });
  writeExecutable(
    file,
    `#!/bin/sh
[ "$1" = "--revision" ] && { echo ${version}+abcdef123; exit 0; }
[ "$1" = "--version" ] && { echo ${version}; exit 0; }
printf '%s\\n' "$*" | tr '\\n' ' ' >> '${join(dir, COMPILES)}'
echo >> '${join(dir, COMPILES)}'
[ "$1" = "--no-install" ] && { cp "$7" "$5"; exit 0; }
if [ "$1" = "build" ]; then
  for a in "$@"; do [ "$prev" = "--outfile" ] && out="$a"; prev="$a"; done
  echo PLACEHOLDER > "$out"; exit 0
fi
exit 1
`
  );

  return dir;
}
