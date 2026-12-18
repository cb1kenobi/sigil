import { readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `examples/xxhash`, whose installed addon is the one real `.node` file the tests have. */
export const EXAMPLE: string = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'examples',
  'xxhash'
);

/**
 * The `.node` file of `@node-rs/xxhash`'s platform package that is installed, which is this
 * machine's, or `undefined` when the example is not installed.
 *
 * A stand-in is no use to a test about `dlopen()`, so tests that need an addon that loads read the
 * example's.
 */
export function exampleAddon(): string | undefined {
  try {
    const scope = dirname(realpathSync(join(EXAMPLE, 'node_modules', '@node-rs', 'xxhash')));

    for (const name of readdirSync(scope)) {
      if (name.startsWith('xxhash-')) {
        const file = readdirSync(join(scope, name)).find((one) => one.endsWith('.node'));

        if (file !== undefined) {
          return join(scope, name, file);
        }
      }
    }
  } catch {
    // not installed
  }

  return undefined;
}
