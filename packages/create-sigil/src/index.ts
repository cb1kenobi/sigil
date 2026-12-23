#!/usr/bin/env node
/**
 * `npm create @ttylabs/sigil`, which is `sigil new` under another name.
 *
 * The toolchain's bin is found through the dependency, never on `PATH`, and is
 * imported into this process, so the terminal, signals and exit code are
 * `sigil new`'s own with nothing to forward.
 */
import { detectCreate } from './command.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

// `engines` only warns, and an older Node fails somewhere inside the toolchain
const [major, minor] = process.versions.node.split('.').map(Number) as [number, number];

if (major < 22 || (major === 22 && minor < 19)) {
  process.stderr.write(
    `@ttylabs/create-sigil needs Node.js 22.19.0 or later, and this is ${process.versions.node}.\n`
  );
  process.exitCode = 1;
} else {
  // what `sigil new` calls itself, and its default package manager. A global and
  // not an environment variable, so that nothing it starts can inherit it
  (globalThis as Record<symbol, unknown>)[Symbol.for('@ttylabs/cli.create')] = detectCreate(
    process.env
  );

  const manifest = createRequire(import.meta.url).resolve('@ttylabs/cli/package.json');
  const { bin } = JSON.parse(readFileSync(manifest, 'utf-8')) as { bin: { sigil: string } };

  process.argv.splice(2, 0, 'new');
  await import(pathToFileURL(join(dirname(manifest), bin.sigil)).href);
}
