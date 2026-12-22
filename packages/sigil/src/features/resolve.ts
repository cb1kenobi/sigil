import type { FeatureConfig, FeatureDecider, Schema, Settings } from '../types.js';
import { diagnostic } from '../util/diagnostic.js';
import { envValue } from '../util/env-value.js';
import { escapeControls } from '../util/escape-controls.js';
import {
  type DeclaredFeature,
  FEATURE_NAME,
  type FeatureReader,
  installFeatures,
  NO_FEATURES,
} from './slot.js';
import { FeatureStore } from './store.js';

/**
 * Settles every declared feature once, before argv is walked, and installs the answer for
 * the rest of the call.
 *
 * The sources, in the order they are asked and the order they outrank each other -- a
 * statement about one run beats a persistent one, which is the chain config already keeps:
 *
 * 1. the list variable, `MYCLI_FEATURES=newDeploy,-legacyAuth`;
 * 2. `features.<name>` in the config handed to `main()`;
 * 3. the function handed to `main()`, which is the app's own computed default;
 * 4. the declared `default`.
 *
 * Nothing here reads argv, and nothing ever will: a feature has no flag, because a flag is
 * how an end user would learn one exists.
 */

/** What resolving needs of a call. */
export interface FeatureInputs {
  config?: FeatureConfig;
  decide?: FeatureDecider;
  env: Record<string, string | undefined>;
  schema: Schema;
  settings?: Settings;
}

/**
 * The variable the list is read from.
 *
 * `<NAME>_FEATURES` from the schema's `name`, and `SIGIL_FEATURES` for a schema with none --
 * not from `programName()`, which is `index.mjs` under `node dist/index.mjs`: a variable
 * needs a name that holds still.
 *
 * @param schema - The schema.
 * @param featuresEnv - `settings.featuresEnv`.
 * @returns The variable's name, or `undefined` when none is read.
 */
export function featuresVariable(
  schema: Schema,
  featuresEnv: Settings['featuresEnv']
): string | undefined {
  if (featuresEnv === false) {
    return undefined;
  }
  if (featuresEnv !== undefined) {
    return featuresEnv;
  }
  return typeof schema.name === 'string' && schema.name
    ? `${schema.name.toUpperCase().replaceAll(/[^A-Z0-9_]/gu, '_')}_FEATURES`
    : 'SIGIL_FEATURES';
}

/**
 * Reads `Schema.features`, refusing what is not a declaration.
 *
 * @param schema - The schema.
 * @returns The declared features, in declaration order.
 * @throws A coded `TypeError` for a block that is not an object of declarations, a name that
 * is not an identifier, or a `default` that is not a boolean.
 */
export function declaredFeatures(schema: Schema): Map<string, DeclaredFeature> {
  const block = schema.features;
  const declared = new Map<string, DeclaredFeature>();

  if (block === undefined) {
    return declared;
  }

  if (block === null || typeof block !== 'object' || Array.isArray(block)) {
    throw diagnostic(
      TypeError,
      'SIGIL_FEATURE_INVALID',
      'Expected features to be an object of feature names and declarations'
    );
  }

  for (const [name, decl] of Object.entries(block)) {
    if (!FEATURE_NAME.test(name)) {
      throw diagnostic(
        TypeError,
        'SIGIL_FEATURE_INVALID',
        `Expected a feature name to be an identifier, which "${escapeControls(name)}" is not`
      );
    }
    if (decl === null || typeof decl !== 'object' || Array.isArray(decl)) {
      throw diagnostic(
        TypeError,
        'SIGIL_FEATURE_INVALID',
        `Expected the "${name}" feature to be declared as an object`
      );
    }
    const { default: isDefault, desc } = decl;
    if (isDefault !== undefined && typeof isDefault !== 'boolean') {
      throw diagnostic(
        TypeError,
        'SIGIL_FEATURE_INVALID',
        `Expected the default of the "${name}" feature to be true or false`
      );
    }
    if (desc !== undefined && typeof desc !== 'string') {
      throw diagnostic(
        TypeError,
        'SIGIL_FEATURE_INVALID',
        `Expected the desc of the "${name}" feature to be a string`
      );
    }
    declared.set(name, { default: isDefault ?? false, ...(desc === undefined ? {} : { desc }) });
  }

  return declared;
}

/**
 * Reads a list variable: names separated by commas, where `-name` is off.
 *
 * Whitespace around an entry is dropped and an empty entry is nothing. The last mention of a
 * name wins. A name the schema does not declare is ignored by the caller, because the variable
 * sits in shell profiles and outlives the version that declared the feature.
 *
 * @param list - What the variable held.
 * @returns Each name and whether it is on.
 */
export function parseFeatureList(list: string): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const raw of list.split(',')) {
    const entry = raw.trim();
    if (!entry) {
      continue;
    }
    const off = entry.startsWith('-');
    out.set(off ? entry.slice(1).trim() : entry, !off);
  }
  return out;
}

/**
 * Settles the features of a call and installs them.
 *
 * @param inputs - What the call has.
 * @returns The store.
 */
export async function resolveFeatures(inputs: FeatureInputs): Promise<FeatureReader> {
  const declared = declaredFeatures(inputs.schema);

  // nothing declared is the common app, and it reads nothing: no variable, no config, no call
  if (declared.size === 0) {
    installFeatures(NO_FEATURES);
    return NO_FEATURES;
  }

  const store = new FeatureStore(declared);

  const variable = featuresVariable(inputs.schema, inputs.settings?.featuresEnv);
  const list = variable === undefined ? undefined : envValue(inputs.env, [variable]);
  if (list !== undefined) {
    for (const [name, value] of parseFeatureList(list)) {
      if (declared.has(name)) {
        store.pin(name, value);
      }
    }
  }

  if (inputs.config !== undefined) {
    if (typeof inputs.config.get !== 'function') {
      throw new TypeError('Expected config to be an object with a get() method');
    }
    store.useConfig(inputs.config);
  }

  // asked only when something is left for it to say. It is the app's computed default, so
  // what the user already stated, in the variable or the config, makes its answer moot, and a
  // flag service that is slow or down is not the user's to wait for when every feature is
  // already decided
  if (inputs.decide !== undefined) {
    if (typeof inputs.decide !== 'function') {
      throw new TypeError('Expected decideFeatures to be a function');
    }
    const open = store
      .list()
      .filter((info) => info.source === 'default')
      .map((info) => info.name);
    if (open.length > 0) {
      const answer = await inputs.decide(Object.fromEntries(declared));
      if (answer === null || typeof answer !== 'object' || Array.isArray(answer)) {
        throw diagnostic(
          TypeError,
          'SIGIL_FEATURE_INVALID',
          'Expected decideFeatures to answer an object of feature names and booleans'
        );
      }
      for (const name of open) {
        const value = (answer as Record<string, unknown>)[name];
        if (value === undefined) {
          continue;
        }
        if (typeof value !== 'boolean') {
          throw diagnostic(
            TypeError,
            'SIGIL_FEATURE_INVALID',
            `Expected decideFeatures to answer true or false for "${name}"`
          );
        }
        store.decide(name, value);
      }
    }
  }

  installFeatures(store);
  return store;
}
