import debug from '../debug/index.js';
import type { FeatureConfig, FeatureInfo, FeatureName, FeatureSource } from '../types.js';
import { diagnostic } from '../util/diagnostic.js';
import { escapeControls } from '../util/escape-controls.js';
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

/** A feature name: an identifier, which keeps `,`, `-` and whitespace out of a list. */
export const FEATURE_NAME: RegExp = /^[A-Za-z_$][\w$]*$/u;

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

/** The features of one call. */
export class FeatureStore {
  readonly declared: ReadonlyMap<string, DeclaredFeature>;
  /** Names the environment variable decided, which nothing below it can move. */
  readonly #pinned = new Map<string, boolean>();
  /** Names `setFeature()` wrote, which outrank everything. */
  readonly #set = new Map<string, boolean>();
  /** What `decideFeatures` answered, kept so a config change can fall through to it. */
  readonly #decided = new Map<string, boolean>();
  readonly #values = new Map<string, boolean>();
  readonly #sources = new Map<string, FeatureSource>();
  readonly #listeners = new Map<string, Set<Listener>>();
  #config: FeatureConfig | undefined;
  #unwatch: (() => void) | undefined;

  constructor(declared: ReadonlyMap<string, DeclaredFeature>) {
    this.declared = declared;
    for (const [name, decl] of declared) {
      this.#values.set(name, decl.default);
      this.#sources.set(name, 'default');
    }
  }

  /**
   * Records what the list variable said, which beats every other source.
   *
   * @param name - A declared feature.
   * @param value - On or off.
   */
  pin(name: string, value: boolean): void {
    this.#pinned.set(name, value);
    this.#settle(name);
  }

  /**
   * Records what `decideFeatures` answered.
   *
   * @param name - A declared feature.
   * @param value - On or off.
   */
  decide(name: string, value: boolean): void {
    this.#decided.set(name, value);
    this.#settle(name);
  }

  /**
   * Reads what the config says for a feature, and keeps the config to read again.
   *
   * @param config - What `main()` was handed.
   */
  useConfig(config: FeatureConfig): void {
    this.#config = config;
    for (const name of this.declared.keys()) {
      this.#settle(name);
    }
  }

  /** What a feature is now. `false` for a name nothing declared. */
  get(name: string): boolean {
    return this.#values.get(name) ?? false;
  }

  /** `setFeature()`: an override for the length of the run, which wins over every source. */
  override(name: string, value: boolean): void {
    this.#set.set(name, value);
    this.#settle(name);
  }

  /** Every feature, in declaration order. */
  list(): FeatureInfo[] {
    return [...this.declared].map(([name, decl]) => ({
      default: decl.default,
      ...(decl.desc === undefined ? {} : { desc: decl.desc }),
      name,
      source: this.#sources.get(name) ?? 'default',
      value: this.get(name),
    }));
  }

  /**
   * Follows a feature. The first follower starts watching the config, and the last stops.
   *
   * @param name - A feature.
   * @param listener - Called with the new value when it changes.
   * @returns The way to stop following, safe to call twice.
   */
  subscribe(name: string, listener: Listener): () => void {
    let set = this.#listeners.get(name);
    if (!set) {
      this.#listeners.set(name, (set = new Set()));
    }
    set.add(listener);

    if (this.#unwatch === undefined && typeof this.#config?.watch === 'function') {
      this.#unwatch = this.#config.watch('features', () => {
        for (const each of this.declared.keys()) {
          this.#settle(each);
        }
      });
    }

    return () => {
      if (!set.delete(listener)) {
        return;
      }
      if (set.size === 0) {
        this.#listeners.delete(name);
      }
      if (this.#listeners.size === 0) {
        this.#unwatch?.();
        this.#unwatch = undefined;
      }
    };
  }

  /** Stops watching the config. The call is over. */
  dispose(): void {
    this.#listeners.clear();
    this.#unwatch?.();
    this.#unwatch = undefined;
  }

  /** The value a feature has, from the source that outranks the others that spoke. */
  #settle(name: string): void {
    const decl = this.declared.get(name);
    if (!decl) {
      return;
    }

    let value: boolean;
    let source: FeatureSource;

    if (this.#set.has(name)) {
      value = this.#set.get(name)!;
      source = 'set';
    } else if (this.#pinned.has(name)) {
      value = this.#pinned.get(name)!;
      source = 'environment';
    } else {
      const configured = this.#configured(name);
      if (configured !== undefined) {
        value = configured;
        source = 'config';
      } else if (this.#decided.has(name)) {
        value = this.#decided.get(name)!;
        source = 'decided';
      } else {
        value = decl.default;
        source = 'default';
      }
    }

    this.#sources.set(name, source);
    if (this.#values.get(name) === value) {
      return;
    }
    this.#values.set(name, value);
    // a copy, since a listener may unsubscribe itself while it is being told
    const heard = this.#listeners.get(name);
    for (const listener of heard ? [...heard] : []) {
      listener(value);
    }
  }

  #configured(name: string): boolean | undefined {
    if (!this.#config) {
      return undefined;
    }
    const value = this.#config.get(`features.${name}`);
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value !== 'boolean') {
      // the person's own config, so a message for them rather than a developer error
      throw new TypeError(
        `Expected features.${escapeControls(name)} in the config to be true or false`
      );
    }
    return value;
  }
}

/** Nothing declared: what a call with no `features` holds, and shared because nothing in it moves. */
export const NO_FEATURES: FeatureStore = new FeatureStore(new Map());

interface Slot {
  store?: FeatureStore;
}

const slots = new AsyncLocalStorage<Slot>();
/** The latest store installed and not yet released, for a reader that lost its slot. */
let latest: FeatureStore | undefined;

/**
 * Runs one `main()` call in a slot of its own, and lets go of its store when it ends.
 *
 * @param body - The call.
 * @returns What the call resolved with.
 */
export async function withFeatures<T>(body: () => Promise<T>): Promise<T> {
  const slot: Slot = {};
  const before = latest;
  try {
    return await slots.run(slot, body);
  } finally {
    slot.store?.dispose();
    if (latest === slot.store) {
      latest = before;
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
export function installFeatures(store: FeatureStore): void {
  const slot = slots.getStore();
  if (slot) {
    slot.store = store;
  }
  latest = store;
}

/** The store of the call this runs in, or of the latest that is still running. */
export function currentFeatures(): FeatureStore | undefined {
  return slots.getStore()?.store ?? latest;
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
