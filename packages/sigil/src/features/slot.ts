import debug from '../debug/index.js';
import { mountChains } from '../extensions/chain.js';
import { diagnostic } from '../util/diagnostic.js';
import { escapeControls } from '../util/escape-controls.js';
import { builtWithSettledOff } from './built.js';
import { FEATURE_NAME } from './list.js';
import type { FeatureInfo, FeatureName } from './types.js';
import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * What one `main()` call knows about its features: which are declared, what each one
 * came to, and who is following.
 *
 * Per call, in a slot opened by `main()` and filled by the parse, rather than a global,
 * for the reason `importModule` is: two calls at once -- a test, a nested `main()` -- each
 * read their own answer. A reader that has lost the slot to an event listener created
 * before the call falls back to the latest store a call installed and has not yet
 * released, which is the app that is running.
 *
 * This file imports no signal and no parser, because the root entry reads it: `getFeature()`
 * is on the package's main export, and a reactive cell is `useFeature()`'s, in the renderer.
 */

/** What a feature is declared as, once read. */
export interface DeclaredFeature {
  readonly default: boolean;
  readonly desc?: string;
}

/** A name an environment variable may have, which is what `featuresEnv` is checked against. */
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/**
 * Whether a `featuresEnv` is one the setting accepts: `false`, or a variable's name.
 *
 * @param value - What was written.
 * @returns Whether it is acceptable.
 */
export function validFeaturesEnv(value: unknown): boolean {
  return value === false || (typeof value === 'string' && ENV_NAME.test(value));
}

const { log } = debug('sigil:features');

type Listener = (value: boolean) => void;

/**
 * What the rest of the package asks of a call's features, which is all that the root entry
 * has to carry: the class that settles them is `FeatureStore`, in a module only a schema
 * that declares `features` loads.
 */
export interface FeatureReader {
  readonly declared: ReadonlyMap<string, DeclaredFeature>;
  dispose(): void;
  get(name: string): boolean;
  list(): FeatureInfo[];
  override(name: string, value: boolean): void;
  subscribe(name: string, listener: Listener): () => void;
}

/** Nothing declared: what a call with no `features` holds, and shared because nothing in it moves. */
export const NO_FEATURES: FeatureReader = {
  declared: new Map(),
  dispose() {},
  get: () => false,
  list: () => [],
  override() {},
  subscribe: () => () => {},
};

interface Slot {
  store?: FeatureReader;
}

const slots = new AsyncLocalStorage<Slot>();
/**
 * Every store installed and not yet released, oldest first, for a reader that lost its slot:
 * the newest is the app that is running. A list rather than one variable, because calls end in
 * any order and a store that left has to come out of it wherever it stands.
 */
const live: FeatureReader[] = [];

/**
 * Runs one `main()` call in a slot of its own, and lets go of its store when it ends.
 *
 * @param body - The call.
 * @returns What the call resolved with.
 */
export async function withFeatures<T>(body: () => Promise<T>): Promise<T> {
  const slot: Slot = {};
  try {
    return await slots.run(slot, body);
  } finally {
    if (slot.store) {
      slot.store.dispose();
      const at = live.lastIndexOf(slot.store);
      if (at >= 0) {
        live.splice(at, 1);
      }
    }
  }
}

/** Whether a call's slot is open here. */
export function inFeatureSlot(): boolean {
  return slots.getStore() !== undefined;
}

/**
 * Puts the store the parse resolved where every reader of this call finds it.
 *
 * @param store - What the call's features came to.
 */
export function installFeatures(store: FeatureReader): void {
  const slot = slots.getStore();
  if (!slot) {
    return;
  }
  // one store per call: a second install replaces the first, which leaves the list
  const was = slot.store === undefined ? -1 : live.lastIndexOf(slot.store);
  if (was >= 0) {
    live.splice(was, 1);
  }
  slot.store = store;
  live.push(store);
}

/** Whether the call this runs in has a store, which is whether anything it builds is gated. */
export function hasFeatureStore(): boolean {
  return slots.getStore()?.store !== undefined;
}

/**
 * Runs a body with a store in force, for what builds a tree outside any call's own slot --
 * a command line a REPL reads against, which loads a command when a word asks for it.
 *
 * @param store - What gates the declarations the body builds.
 * @param body - The work.
 * @returns What it returns.
 */
export function runInFeatures<T>(store: FeatureReader, body: () => T): T {
  return slots.run({ store }, body);
}

/** The store of the call this runs in, or of the latest that is still running. */
export function currentFeatures(): FeatureReader | undefined {
  return slots.getStore()?.store ?? live.at(-1);
}

/**
 * Whether a declaration's gate is closed, which is whether the declaration does not exist.
 *
 * Asked wherever a declaration is built into a registry. With no call in progress -- the
 * toolchain reading an app, a test building a tree -- nothing is closed, which is the
 * answer that keeps every declaration visible to what has to see them all.
 *
 * @param feature - The declaration's `feature`.
 * @param where - What it is, for the message of a refusal: `the "deploy2" command`.
 * @returns Whether the feature is off.
 * @throws If `feature` is not a string, or names a feature the schema does not declare.
 */
export function gatedOff(feature: unknown, where: () => string): boolean {
  if (feature === undefined) {
    return false;
  }

  // what a build leaves of a declaration it settled off and had to keep (SIG-1368): closed, with no
  // name to hold. An option is kept this way because deleting it would free its spelling, and a
  // spelling that nothing declares is read as an undeclared option -- `--turbo` would arrive as
  // `turbo: true`, which is the one way an end user could reach what the feature turned off. Asked
  // before the mount check below because it is the answer of a build and not a gate: an extension
  // that was built with a feature settled off is built without it wherever it is mounted
  if (feature === false) {
    return true;
  }

  // asked before the name is checked, so that what an extension wrote is not the host's to
  // refuse in words about a feature. A mounted extension declares features of its own, which the host's schema does not and
  // cannot be made to: its gates are not applied and not refused, since a working app must not
  // become unmountable, and its `features` are not read
  if (mountChains.getStore() !== undefined) {
    return false;
  }

  if (typeof feature !== 'string' || !FEATURE_NAME.test(feature)) {
    throw diagnostic(
      TypeError,
      'SIGIL_FEATURE_INVALID',
      `Expected the feature of ${where()} to be the name of a declared feature, not ${escapeControls(feature)}`
    );
  }

  const store = slots.getStore()?.store;
  if (!store) {
    return false;
  }

  if (!store.declared.has(feature)) {
    // a build that settled a feature deleted its entry from `features` when it settled it off, and
    // a declaration in a module the build did not rewrite may still name it: that is a gate that is
    // closed, which is what the build would have made it, and not a schema that forgot a name
    if (builtWithSettledOff()) {
      return true;
    }

    throw diagnostic(
      Error,
      'SIGIL_FEATURE_UNKNOWN',
      `${where()} names the feature "${escapeControls(feature)}", which the schema does not declare`
    );
  }

  return !store.get(feature);
}

/**
 * Reads a feature.
 *
 * Synchronous, because the answer was settled before argv was walked. A name nothing
 * declared reads `false`, without consulting the environment or the config, and is logged
 * under `DEBUG=sigil:features` -- the call is legal, since a built app may have removed the
 * feature, and answering `false` is what a feature that is gone would say.
 *
 * @param name - The feature.
 * @returns Whether it is on.
 */
export function getFeature(name: FeatureName): boolean {
  const store = currentFeatures();
  if (store?.declared.has(name)) {
    return store.get(name);
  }
  log(`Read of "${escapeControls(name)}", which is not a declared feature: false`);
  return false;
}

/**
 * Turns a feature on or off for the rest of the run, over every source.
 *
 * It moves what `getFeature()` answers and what a `useFeature()` cell follows. It does not
 * rebuild the command tree: a declaration was admitted or left out when it was built, so a
 * command gated off at the start stays absent until a tree is built again, which a REPL
 * does for every line it reads. An app that polls for changes calls this with what it learns.
 *
 * @param name - A declared feature.
 * @param value - On or off.
 * @throws If `value` is not a boolean, or the name is not declared.
 */
export function setFeature(name: FeatureName, value: boolean): void {
  if (typeof value !== 'boolean') {
    throw diagnostic(
      TypeError,
      'SIGIL_FEATURE_INVALID',
      `Expected setFeature("${escapeControls(name)}") to be given true or false`
    );
  }
  const store = currentFeatures();
  if (!store?.declared.has(name)) {
    throw diagnostic(
      Error,
      'SIGIL_FEATURE_UNKNOWN',
      `setFeature("${escapeControls(name)}") names a feature the schema does not declare`
    );
  }
  store.override(name, value);
}

/**
 * Every declared feature and what it is now. For the app's own code -- a debug screen, a
 * log line at startup -- and never for something an end user reads.
 *
 * @returns The features, in declaration order.
 */
export function listFeatures(): FeatureInfo[] {
  return currentFeatures()?.list() ?? [];
}
