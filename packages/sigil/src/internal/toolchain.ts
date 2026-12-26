/**
 * `@ttylabs/sigil/internal/toolchain`: what `@ttylabs/cli` imports and an app does not
 * (SIG-1222).
 *
 * Each name here is a rule the runtime and the toolchain have to state **once**, so
 * the toolchain reads the runtime's rather than keeping a copy of it -- and none is
 * something an app wants. The `internal/` segment is what says so: this subpath is
 * outside the semver `@ttylabs/sigil` promises an app, it has no README entry, and
 * no component copied by `sigil add` may import it, because copied code is the
 * app's own and an app is not promised this. `@ttylabs/cli` pins the exact version
 * of `@ttylabs/sigil` it was built against, which is what makes that safe for it.
 *
 * What belongs here is a name that was on a public subpath **only** because the
 * toolchain imports it. A name a copied component imports stays public and gets
 * documented instead; `byCodeUnit()` and `escapeRegExp()` on `./reference` are the
 * two the toolchain also uses, and stay.
 *
 * `sleepSync()` is the one name here that was never public: the toolchain's runtime cache
 * waits out a Windows removal in progress and has no way to block without it, and a fourth
 * `Atomics.wait` of its own is what SIG-741 removed three of (SIG-1197).
 *
 * A name added here is not public until it is added to this file, and a new one
 * argues for itself in the ticket that adds it.
 *
 * The template names (`Expr`, `emit()`, `templateError()`, `templateDiagnostic()` and
 * `textValue()`, SIG-1229, and `parse()`, the IR types and the leaf rules the build emitter shares,
 * SIG-1272) bring the renderer's graph with them, which the lighter names
 * above do not, and the ceiling for this entry in `dist.test.ts` says why that was accepted.
 */

// how a package is found on disk, without asking its `exports`: a mount's walk, which
// `sigil add` finds a registry by (SIG-1528)
export { findPackage } from '../extensions/manifest.js';
export { inEnglish } from '../i18n/engine.js';
// what a build reads and writes about a settled feature (SIG-1367): the one definition of a name, of the
// list `--features` is written in, and of the identifier the settled values reach the runtime through
export { FEATURE_NAME, parseFeatureList } from '../features/list.js';
export { FEATURES_DEFINE } from '../features/settled.js';
// what the utility generator and the report read of the style layer, and nothing an app does
// (SIG-1272): the property table, and the quiet switch's getter
export { isProperty, kebab, PROPERTIES, PROPERTY_NAMES } from '../style/properties.js';
export { readDeclarations } from '../style/declare.js';
export { getQuiet } from '../style/output.js';
export { commandSlotIsOptional, usageTakesOptions } from '../help/command-slot.js';
export { descriptionLine } from '../util/description-line.js';
export { type DiagnosticParts, splitDiagnostic } from '../util/diagnostic.js';
// the template emitter and what the build emitter shares with it (SIG-1229, SIG-1272)
export {
  type ComponentRef,
  componentChildren,
  emit,
  Expr,
  type IRElement,
  type IRNode,
  type IRProp,
  type IRSlot,
  type IRText,
  rawParts,
  refuseHandlerName,
  refuseUnknownProps,
  splitRefs,
  templateDiagnostic,
  templateError,
  textPart,
  textValue,
  trackedFlag,
} from '../template/ir.js';
export { parse } from '../template/tag.js';
// what the build bakes for the update check to read back (SIG-1240); a type, so no graph
export type { BakedUpdateConfig } from '../updates/host.js';
export { sleepSync } from '../util/sleep-sync.js';
