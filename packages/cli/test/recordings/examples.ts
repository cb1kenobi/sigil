import type { Element } from '@ttylabs/sigil/element';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The repository's `examples/` directory. */
export const EXAMPLES: string = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../examples'
);

/**
 * Whether an example is a command-line program that takes no screen, from its manifest (SIG-1246).
 * Read there so that the examples test, the recordings test and the website's gallery test leave
 * out the same ones -- `"sigil": { "screen": false }`.
 */
export function hasNoScreen(name: string): boolean {
  const manifest = JSON.parse(readFileSync(join(EXAMPLES, name, 'package.json'), 'utf-8')) as {
    sigil?: { screen?: boolean };
  };

  return manifest.sigil?.screen === false;
}

/** A path inside one example. */
export function examplePath(name: string, ...rest: string[]): string {
  return join(EXAMPLES, name, ...rest);
}

/** What a root module exports. */
export interface Root {
  App: () => Element;
  stylesheet: string;
}

/**
 * An example's module, imported by path.
 *
 * Dynamic and typed by the caller: an example is its own package with its own
 * tsconfig, and the JSX in its roots is typed there rather than from here.
 */
export function load<T = Root>(name: string, file: string): Promise<T> {
  return import(pathToFileURL(examplePath(name, 'src', file)).href) as Promise<T>;
}
