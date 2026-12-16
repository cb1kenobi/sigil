import { xxh32, xxh3, xxh64 } from '@node-rs/xxhash';

/** The algorithms the command offers, by the name its `--algorithm` option takes. */
export const ALGORITHMS = ['xxh32', 'xxh64', 'xxh128'] as const;

/** One of {@link ALGORITHMS}. */
export type Algorithm = (typeof ALGORITHMS)[number];

/**
 * The hash of some bytes, as lower case hex of the algorithm's full width.
 *
 * The one place the addon is called, so a test of the app and the packaged binary
 * both run the same line.
 *
 * @param algorithm - Which hash.
 * @param input - What to hash.
 * @returns 8, 16 or 32 hex digits.
 */
export function hash(algorithm: Algorithm, input: Uint8Array): string {
  switch (algorithm) {
    case 'xxh32':
      return xxh32(input).toString(16).padStart(8, '0');
    case 'xxh64':
      return xxh64(input).toString(16).padStart(16, '0');
    case 'xxh128':
      return xxh3.xxh128(input).toString(16).padStart(32, '0');
  }
}
