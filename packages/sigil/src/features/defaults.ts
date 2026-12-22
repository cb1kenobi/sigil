import type { Schema } from '../types.js';
import { envValue } from '../util/env-value.js';
import { parseFeatureList } from './list.js';
import { declaredFeatures, featuresVariable } from './resolve.js';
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

/**
 * The features of a schema as the declared defaults and the environment leave them, for a
 * command line read with no `main()` behind it.
 *
 * A line a REPL runs is a `main()` of its own, and that reads the list variable; so a
 * completer that read the defaults alone would offer a different program from the one the
 * line then ran. Config and the app's function are not here: with no host there are none to
 * ask.
 *
 * @param schema - The schema.
 * @param env - The environment, `process.env` by default.
 * @returns A store holding the defaults, with the list variable's entries pinned over them.
 */
export function environmentFeatures(
  schema: Schema,
  env: Record<string, string | undefined> = process.env
): FeatureReader {
  if (schema?.features === undefined) {
    return NO_FEATURES;
  }
  const declared = declaredFeatures(schema);
  const store = new FeatureStore(declared);
  const variable = featuresVariable(schema, schema.settings?.featuresEnv);
  const list = variable === undefined ? undefined : envValue(env, [variable]);
  if (list !== undefined) {
    for (const [name, value] of parseFeatureList(list)) {
      if (declared.has(name)) {
        store.pin(name, value);
      }
    }
  }
  return store;
}

/**
 * Whether a store answers for every feature a schema declares: the one a host holds does when
 * it is this schema's own, and a store of another schema's, or of none, cannot be asked about
 * a gate it has never heard of.
 *
 * @param held - The store in force, if any.
 * @param schema - The schema.
 * @returns `held`, when it declares every name the schema does.
 */
export function holdsAll(
  held: FeatureReader | undefined,
  schema: Schema
): FeatureReader | undefined {
  return held && Object.keys(schema?.features ?? {}).every((name) => held.declared.has(name))
    ? held
    : undefined;
}
