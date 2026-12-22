import type { Schema } from '../types.js';
import { declaredFeatures } from './resolve.js';
import { type FeatureReader, NO_FEATURES } from './slot.js';
import { FeatureStore } from './store.js';

/**
 * The features of a schema as its declared defaults leave them, with no environment, config
 * or function asked.
 *
 * For what is built with no `main()` call behind it, which has to be gated the way an end user
 * would find the program rather than left open: a page, and a command line a REPL reads
 * against. A schema with no `features` holds none, so a gate it names is refused as it is
 * under `main()`.
 *
 * @param schema - The schema.
 * @returns A store that answers each declared feature's default.
 */
export function defaultFeatures(schema: Schema): FeatureReader {
  return schema?.features === undefined ? NO_FEATURES : new FeatureStore(declaredFeatures(schema));
}
