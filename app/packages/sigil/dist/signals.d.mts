/**
 * Signals: the reactive core the component runtime is built on.
 *
 * Shaped like the TC39 Signals proposal (stage 1), not invented here. See
 * `graph.ts` for why, and for what each piece does.
 *
 * ```js
 * import { Signal, effect } from '@ttylabs/sigil/signals';
 *
 * const count = new Signal.State(0);
 * const doubled = new Signal.Computed(() => count.get() * 2);
 *
 * const stop = effect(() => console.log(doubled.get()));  // logs 0
 * count.set(21);                                          // logs 42, next microtask
 * stop();
 * ```
 */
import { A as sinkCount, C as State, D as hasSources, E as hasSinks, M as unwatched, N as watched, O as introspectSinks, S as SignalOptions, T as currentComputed, a as Resource, b as unowned, c as EffectErrorHandler, d as Flush, f as Scheduler, g as flush, h as effect, i as MakeEffect, j as untrack, k as introspectSources, l as EffectOptions, m as createEffects, n as SignalNamespace, o as ResourceOptions, r as SignalSubtle, s as resource, t as Signal, u as Effects, v as setErrorHandler, w as Watcher, x as Computed, y as setScheduler } from "./index-309d18b2.mjs";
export { Computed, type EffectErrorHandler, type EffectOptions, type Effects, type Flush, type MakeEffect, type Resource, type ResourceOptions, type Scheduler, Signal, SignalNamespace, type SignalOptions, SignalSubtle, State, Watcher, createEffects, currentComputed, effect, flush, hasSinks, hasSources, introspectSinks, introspectSources, resource, setErrorHandler, setScheduler, sinkCount, unowned, untrack, unwatched, watched };