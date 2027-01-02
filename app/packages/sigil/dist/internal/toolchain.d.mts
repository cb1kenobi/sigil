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
import { r as findPackage } from "../manifest-858fb565.mjs";
import { d as inEnglish } from "../index-abf271b4.mjs";
import { At as isProperty, a as readDeclarations, bt as PROPERTY_NAMES, f as getQuiet, jt as kebab, yt as PROPERTIES } from "../index-bff6fc29.mjs";
import { C as textPart, S as templateError, T as trackedFlag, _ as refuseHandlerName, a as IRProp, b as splitRefs, g as rawParts, i as IRNode, m as emit, n as Expr, o as IRSlot, p as componentChildren, r as IRElement, s as IRText, t as ComponentRef, v as refuseUnknownProps, w as textValue, x as templateDiagnostic } from "../ir-2c0fd2b4.mjs";
import { t as parse } from "../tag-082cc180.mjs";
import { o as BakedUpdateConfig } from "../index-b5876553.mjs";
/**
 * The two things a build reads about a feature that carry no state: what a name is, and how
 * a list of them is written.
 *
 * A module of its own, importing nothing, because the toolchain reads both (`sigil build
 * --features` is written in the list variable's syntax, and a name in `sigil.json` is held to the
 * rule a name in a schema is) and its entry point has no use for the rest of `features/`.
 */
/** A feature name: an identifier, which keeps `,`, `-` and whitespace out of a list. */
export declare const FEATURE_NAME: RegExp;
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
export declare function parseFeatureList(list: string): Map<string, boolean>;
/**
 * The features a build settled, as the built runtime reads them back (SIG-1367).
 *
 * `sigil build` writes `"features": { "newDeploy": false }` of `sigil.json`, merged with
 * `--features`, into the bundle as a `define`, for the reason the update check's configuration is:
 * the runtime has no file of the app's to read, and a `define` is the one thing that reaches a
 * module the bundle inlined. It is the source of truth for a settled name -- the list variable,
 * the config and the app's function are not asked, and `setFeature()` refuses -- so a read the
 * build did not recognise still gets the settled value, which is what makes recognising one an
 * optimisation and never a change in behaviour.
 *
 * Unbuilt, nothing replaces the identifier, `typeof` is the one operator that is legal on a name
 * nothing declared, and no feature is settled: an app run from source never is.
 */
/** The identifier the build replaces, which the toolchain writes and the runtime reads. */
export declare const FEATURES_DEFINE = "__SIGIL_FEATURES__";
/**
 * Whether a usage line writes its command slot as `[command]` rather than
 * `<command>` (SIG-1108).
 *
 * Leaving the command out is not an error when something answers without it: a
 * `default` child is dispatched when argv names none, and a command with a `run`
 * of its own -- the schema's, for the root -- is what runs when argv stops at it.
 * **One definition**, because the help screen, the markdown reference and the
 * REPL's usage hint each wrote the first half of that and none the second, so a
 * single-command app printed `<command>` three times over for a program that does
 * its work bare.
 *
 * Leaf module, so the completion entry can ask it without pulling the help
 * screen's element tree and theme into its graph -- and so can
 * `@ttylabs/sigil/internal/toolchain`, which publishes both rules here to the
 * toolchain and nothing else (SIG-1222). `usageTakesOptions()` lives beside it for
 * that reason: it is the other half of the usage line and has no more need of the
 * screen than this has.
 *
 * @param parts - What answers without a command.
 * @param parts.defaultChild - Whether one of its subcommands is the `default`.
 * @param parts.runnable - Whether the command itself has a `run`.
 * @returns Whether the slot is optional.
 */
export declare function commandSlotIsOptional(parts: {
  defaultChild: boolean;
  runnable: boolean;
}): boolean;
/**
 * Whether a usage line says `[options]`.
 *
 * A command's own options always do. What it inherits, and what a `help` hook
 * contributes, do not under a command that claims the rest of argv: nothing after
 * its name is read as an option of the app's, so the line would promise what the
 * parser will not read (SIG-1003, SIG-1054). **One definition** of that rule,
 * because help and the markdown reference each decided it and a hook section was
 * the part they decided differently. The reference and the REPL footer have no
 * hook to ask, so they pass `contributed: false`.
 *
 * @param parts - What the command could put on the line.
 * @param parts.contributed - Whether a `help` hook section has an option in it.
 * @param parts.inherited - Whether an ancestor declares an option a reader can see.
 * @param parts.own - Whether the command declares a visible option itself.
 * @param parts.passthrough - Whether the command claims the rest of argv.
 * @returns Whether to print `[options]`.
 */
export declare function usageTakesOptions(parts: {
  contributed: boolean;
  inherited: boolean;
  own: boolean;
  passthrough: boolean;
}): boolean;
/**
 * A description as one line, with nothing a terminal would act on in it.
 *
 * Every run of whitespace becomes one space and then every control character
 * and every format character goes (SIG-610): the class `escapeControls()` names,
 * so that U+202E -- which reverses the line a menu draws it on -- and the
 * zero-width characters, which are not drawn at all, are not in a description a
 * shell prints on every tab. A joined emoji loses its joiner and a heart its
 * variation selector, which is what that class costs a description.
 *
 * The order matters: `\s+` collapses first so that a newline is replaced
 * by a space rather than removed, which is what joins two wrapped words rather
 * than running them together. A description is one line wherever it is printed
 * -- a shell's completion menu, a table row, a paragraph, a front-matter value --
 * and a raw escape in a file something is about to print is a sequence waiting
 * to be executed.
 *
 * Collapsing is not a substitute for quoting and is not treated as one: a quote
 * or a backtick survives this untouched, and each printer escapes its own.
 *
 * One function for the completion spec and the toolchain's markdown reference,
 * which each wrote it out; published to the toolchain by
 * `@ttylabs/sigil/internal/toolchain` for the second (SIG-1222).
 *
 * @param text - The description.
 * @returns It on one line, which may be empty.
 */
export declare function descriptionLine(text: string): string;
/** The parts of a coded error's message, as `diagnostic()` wrote them. */
interface DiagnosticParts {
  /** The code, without its brackets: `SIGIL_ASYNC_EFFECT`. */
  readonly code: string;
  /** What the site wrote, which may be several lines. */
  readonly sentence: string;
  /** The `in <App> > <Item> > effect` line, where the error was raised under a component. */
  readonly owner: string | undefined;
  /** The guide's path and anchor, without `See `. */
  readonly guide: string;
}
/**
 * The one reader of the layout `diagnostic()` writes: `[CODE] sentence`, then an
 * optional owner path line, then `See <guide>#<anchor>` (SIG-913).
 *
 * Every place that takes a coded message apart again asks this and not a pattern
 * of its own -- `sigil check` and `sigil build` folding a message into a sentence
 * of theirs, the tests that compare the sentence alone -- so a change to the
 * layout is a change to this function and the writer above it, and a reader that
 * knew only the guide line cannot be left behind (SIG-902 added the owner line
 * and had four to find).
 *
 * Read from the end and by shape: the guide is a path and an anchor with nothing
 * in them a terminal runs, and the owner line begins `in <`, `in effect` or
 * `in ... >` and **ends in `>` or `effect`**, which is every shape the owner tree
 * writes -- so a sentence whose own last line begins `in ` is left whole (`in the
 * directory`, `in <box> at line 3`). The limit is a last line that is itself
 * `in <...>` or `in effect` and nothing more, which is read as the owner path; no
 * sentence is written that way. A message that has been through `escapeControls()`
 * has no newline left to find, so ask before.
 *
 * @param message - An error's `message`.
 * @returns The parts, or `undefined` for a message that is not a coded one.
 */
export declare function splitDiagnostic(message: string): DiagnosticParts | undefined;
/**
 * Sleeps the calling thread for `ms` milliseconds, without spinning.
 *
 * `Atomics.wait()` on a private buffer nobody will ever notify is a timed block with
 * no dependency and no busy loop, which is what a caller that cannot `await` needs:
 * the synchronous exit path in `renderer/app.ts`, the rename backoff in
 * `config/atomic.ts` and the history lock in `components/repl-history.ts` each had
 * it written out (SIG-741). A leaf that imports nothing, so a module that waits
 * loads nothing more to do it.
 *
 * Asked for a millisecond it may sleep a whole timer tick on some Windows machines,
 * about fifteen, so a caller that retries bounds the retries by the clock and not by a
 * count of calls.
 *
 * A test observes the delays without sleeping by stubbing `Atomics.wait`, which this
 * calls and which reaches it through a built bundle, or by mocking this module where it
 * imports the source.
 *
 * @param ms - How long to wait.
 */
export declare function sleepSync(ms: number): void;
export { type BakedUpdateConfig, type ComponentRef, type DiagnosticParts, Expr, type IRElement, type IRNode, type IRProp, type IRSlot, type IRText, PROPERTIES, PROPERTY_NAMES, componentChildren, emit, findPackage, getQuiet, inEnglish, isProperty, kebab, parse, rawParts, readDeclarations, refuseHandlerName, refuseUnknownProps, splitRefs, templateDiagnostic, templateError, textPart, textValue, trackedFlag };