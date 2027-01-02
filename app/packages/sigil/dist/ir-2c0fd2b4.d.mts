import { n as ElementProps, t as Element } from "./index-3696d4eb.mjs";
/**
 * The codes a developer error carries, each with its title.
 *
 * A developer error is one raised for misusing sigil's own model -- an `async`
 * effect, a write inside a computed, `useApp()` outside an app -- and it is read
 * by whoever is building the app, or by an agent doing it for them. Its message
 * leads with one of these codes and says where the guide is. A user error, the
 * kind a `CLIError` or a `UsageError` is, never has one: see "Coded diagnostics
 * for developer errors" in `src/signals/AGENTS.md`.
 *
 * **This table is the one definition of which codes exist, and `docs/errors.md`
 * is the one definition of what each means.** `test/diagnostics.test.ts` holds
 * the two to each other: every code here has a section there that opens with
 * its title, every section there is a code here, and every code is raised
 * somewhere in `src`. A title is a short sentence naming the mistake, and the
 * guide's first paragraph starts with it word for word.
 *
 * A module of its own, apart from the helper that raises one, so that what the
 * helper's callers import is the helper and not this: `diagnostic()` reads a key
 * of it as a *type* only, and a table nothing imports at run time is a table no
 * entry ships.
 */
declare const DIAGNOSTICS: {
  readonly SIGIL_APP_CASCADE_UNAVAILABLE: "App.cascade was read before the app built one, or in an app that never started.";
  readonly SIGIL_APP_VIEW_UNAVAILABLE: "App.view was read when no renderer exists.";
  readonly SIGIL_APP_WITHOUT_INPUT: "useApp() found an app that has no input router.";
  readonly SIGIL_ASYNC_EFFECT: "An effect body may not be async.";
  readonly SIGIL_BARE_EFFECT_IN_COMPONENT: "A bare effect() or resource() was made in a component body.";
  readonly SIGIL_COMPUTED_CYCLE: "A computed read itself.";
  readonly SIGIL_COMPUTED_TOO_DEEP: "A chain of computeds was too deep to read in one go.";
  readonly SIGIL_COMPUTED_WRITE: "A computed wrote to a signal.";
  readonly SIGIL_EFFECTS_UNSETTLED: "Effects kept re-running and did not settle.";
  readonly SIGIL_NOTIFY_READ: "A watcher notify callback read a signal.";
  readonly SIGIL_NOTIFY_WRITE: "A watcher notify callback wrote a signal.";
  readonly SIGIL_SHEET_TWO_ROLES: "One stylesheet was given as both the theme and an app sheet.";
  readonly SIGIL_THEME_CASCADE_OPTION: "setTheme() cannot swap the theme of a cascade the app was handed.";
  readonly SIGIL_THEME_ORIGIN: "A theme must be a stylesheet at origin \"theme\".";
  readonly SIGIL_USE_APP_OUTSIDE_APP: "useApp() was called outside runApp().";
  readonly SIGIL_ARGUMENT_INVALID: "An argument declaration was malformed.";
  readonly SIGIL_COMMANDS_MANIFEST_INVALID: "A commands.json was malformed.";
  readonly SIGIL_COMMAND_MODULE_UNUSABLE: "A command module could not be found, loaded or read as a command.";
  readonly SIGIL_COMMAND_NAME_INVALID: "A command name or alias was empty, malformed or one a route cannot have.";
  readonly SIGIL_COMMAND_NAME_TAKEN: "Two commands, or two files for one command, claimed the same name.";
  readonly SIGIL_CONTRADICTORY_DECLARATION: "A declaration combined properties that contradict each other.";
  readonly SIGIL_DATA_TYPE_UNSUPPORTED: "A declaration named a data type sigil does not have.";
  readonly SIGIL_DECLARATION_LOCKED: "A property of an initialized declaration was assigned.";
  readonly SIGIL_DECLARATION_TYPE: "A declaration property had a value of the wrong kind.";
  readonly SIGIL_DEFAULT_COMMAND_CONFLICT: "Two sibling commands were both the default.";
  readonly SIGIL_DEFAULT_COMMAND_CYCLE: "Default commands led back to themselves.";
  readonly SIGIL_DEFAULT_INVALID: "A default was a value its own declaration refuses.";
  readonly SIGIL_FEATURE_INVALID: "A feature was declared, named or answered with something that is not one.";
  readonly SIGIL_FEATURE_SETTLED: "A feature this build settled was set at run time.";
  readonly SIGIL_FEATURE_UNKNOWN: "A declaration or a call named a feature the schema does not declare.";
  readonly SIGIL_FOREIGN_INTERNAL: "An object built by another copy of sigil was handed to this one.";
  readonly SIGIL_HELP_HOOK_RECURSION: "A help hook asked for the help it was contributing to.";
  readonly SIGIL_OPTION_FORMAT_INVALID: "An option's format, name or alias was malformed.";
  readonly SIGIL_OPTION_SPELLING_TAKEN: "Two options in one command declared the same spelling.";
  readonly SIGIL_OUTPUT_FORMAT_INVALID: "An output format was declared or written wrongly.";
  readonly SIGIL_OUTPUT_LOSSY: "A command returned a value that JSON cannot write faithfully.";
  readonly SIGIL_OUTPUT_NO_DATA: "A command that declares a format returned nothing to present.";
  readonly SIGIL_REGISTRY_ENTRY_INVALID: "A registry was handed something that is not a declaration.";
  readonly SIGIL_SETTINGS_INVALID: "A settings value was not one sigil accepts.";
  readonly SIGIL_CASCADE_SHEET_MISSING: "A stylesheet that is not in the cascade was replaced.";
  readonly SIGIL_ELEMENT_TREE: "An element was put where the tree does not allow it.";
  readonly SIGIL_FOCUS_MOVES_UNSETTLED: "onMove listeners kept moving the focus and did not settle.";
  readonly SIGIL_FOCUS_UNSETTLED: "Focus kept moving and did not settle.";
  readonly SIGIL_NO_CHILDREN: "A child was put inside an element that cannot hold one.";
  readonly SIGIL_OWNED_HOOK: "A component was given a hook that it sets itself.";
  readonly SIGIL_PROP_HANDLER: "A handler prop is not one of the seven.";
  readonly SIGIL_PROP_UNKNOWN: "An element was given a prop it does not take.";
  readonly SIGIL_PROP_VALUE: "A prop was given a value it cannot take.";
  readonly SIGIL_SELECTOR_SYNTAX: "A selector did not parse.";
  readonly SIGIL_SET_STATE_FOCUS: "setState() was asked to set a focus state that is not its to set.";
  readonly SIGIL_STYLE_UNKNOWN_PROPERTY: "A style property does not exist.";
  readonly SIGIL_STYLE_VALUE: "A style value could not be read.";
  readonly SIGIL_STYLESHEET_SYNTAX: "A stylesheet did not parse.";
  readonly SIGIL_TEMPLATE_ROOT: "A template did not have exactly one element at its root.";
  readonly SIGIL_TEMPLATE_SYNTAX: "A ui template did not parse.";
  readonly SIGIL_TEMPLATE_UNKNOWN_ELEMENT: "A template named an element type that does not exist.";
  readonly SIGIL_LAYOUT_SIZE: "A layout was given a size that is not a whole number of cells.";
};
/** A key of `DIAGNOSTICS`: the only thing `diagnostic()` accepts as a code. */
type DiagnosticCode = keyof typeof DIAGNOSTICS;
/**
 * Where in the source a node was written.
 *
 * Carried so that an error about a template points at the template rather than
 * at the line inside `emit()` that noticed. What `file` holds differs by
 * frontend and the difference is worth knowing: the `ui` tag has no file to
 * name -- a tagged template is an expression inside a module somebody is
 * already looking at -- while JSX has one, and only in a development build.
 * The production transform passes no position at all, which is why `loc` is
 * optional rather than required: a node that cannot say where it came from is
 * the ordinary case on the compiled path.
 */
interface SourceLocation {
  /** 1-based, and counted in UTF-16 code units the way an editor reports it. */
  readonly column: number;
  /** The module the template was written in, where the frontend knows it. */
  readonly file?: string;
  /** 1-based. */
  readonly line: number;
}
/**
 * An expression whose source the build path knows and whose value it does not.
 *
 * The one thing the IR has to carry that a running program never produces. A
 * compiler reads a template out of a file, so every `${...}` in it is text: the
 * shape of the tree is knowable and what was interpolated is not. `Expr` is
 * that hole, and it is here rather than in `@ttylabs/cli` for the reason the IR
 * exists at all -- `parse()` is what turns a template into nodes, and a parser
 * that refused the build path's values would force the toolchain to carry a
 * second copy of it. Two parsers is the one thing this design cannot afford.
 *
 * Nothing in the runtime ever makes one, and every runtime helper refuses one
 * by name rather than letting it through: an `Expr` handed to `setProp()` is a
 * prop object the cascade rejects several layers away from the mistake.
 */
declare class Expr {
  /** The expression, exactly as it was written. */
  readonly source: string;
  constructor(source: string);
}
/** A component: a function of props that produces one element. */
type ComponentRef = (props: Record<string, unknown>) => Element;
/** One prop, before anything has decided whether it is static or reactive. */
interface IRProp {
  readonly name: string;
  readonly value: unknown;
}
/** A host element or a component, with its props and children. */
interface IRElement {
  readonly children: readonly IRNode[];
  readonly kind: "element";
  /** Where it was written, where the frontend could say. */
  readonly loc?: SourceLocation;
  readonly props: readonly IRProp[];
  /**
   * A host name, the component itself, or -- on the build path -- the
   * expression the component was interpolated as. Never a name to look up.
   */
  readonly type: ComponentRef | Expr | string;
}
/** Literal text the template carried. */
interface IRText {
  readonly kind: "text";
  /** Where it was written, where the frontend could say. */
  readonly loc?: SourceLocation;
  readonly value: string;
}
/** A value a frontend interpolated: static unless it is a function. */
interface IRSlot {
  readonly kind: "slot";
  /** Where it was written, where the frontend could say. */
  readonly loc?: SourceLocation;
  readonly value: unknown;
}
/** One node of a template: an element, a slot for a dynamic value, or a run of text. */
type IRNode = IRElement | IRSlot | IRText;
/**
 * An error about a template, pointed at the template.
 *
 * @param message - What is wrong.
 * @param loc - Where it was written, if the frontend carried it.
 * @returns The error to throw.
 */
declare function templateError(message: string, loc: SourceLocation | undefined): Error;
/**
 * A coded error about a template, pointed at the template.
 *
 * What `templateError()` is for a mistake with a guide in `docs/errors.md`: the
 * same sentence and the same `(at ...)`, led by the code. The toolchain asks it
 * for the refusals it shares with the run, so `sigil build` and an app that ran
 * unbuilt say the same words with the same code.
 *
 * @param code - A key of the table.
 * @param message - What is wrong.
 * @param loc - Where it was written, if the frontend carried it.
 * @returns The error to throw.
 */
declare function templateDiagnostic(code: DiagnosticCode, message: string, loc: SourceLocation | undefined): Error;
/**
 * Builds the element an IR node describes.
 *
 * @param node - The node.
 * @returns The element.
 */
declare function emit(node: IRNode): Element;
/**
 * The element a template's root slot has to have produced.
 *
 * @param value - What was interpolated.
 * @param loc - Where it was written.
 * @returns The element.
 */
declare function rootElement(value: unknown, loc?: SourceLocation): Element;
/**
 * Writes one prop, which is where the thunk rule bites for a prop.
 *
 * One effect per reactive prop rather than one for all of them: a signal change
 * should run the write it feeds and no others, which is the whole reason the
 * renderer has no re-render.
 *
 * **Except for the seven hooks.** A function under `onKey` and its six siblings
 * is the handler and never a thunk: the thunk rule would call it with no
 * arguments while the template builds and set what it returned, so a handler is
 * assigned once, as written. Swapping one through a signal is not supported --
 * a handler reads the state it needs when it runs. A value that is not a
 * function is a template error, since `onKey="x"` could only ever have been a
 * mistake.
 *
 * @param element - What to write to.
 * @param name - The prop.
 * @param value - Its value: a thunk is reactive, anything else is static.
 * @param loc - Where it was written, for the error a handler can raise.
 */
declare function applyProp(element: Element, name: string, value: unknown, loc?: SourceLocation): void;
/**
 * Refuses a name that is a near miss for a handler, or an event no element has.
 *
 * The thunk rule is what makes this necessary: `on-key=${fn}`, `onkey=${fn}` and
 * `onClick=${fn}` are not handler names, so they fall to the rule that calls a
 * function with no arguments while the template builds -- the exact failure the
 * hooks-as-props change exists to end, left standing for every spelling but one.
 * No style property starts with `on` (`test/template/props.test.ts` pins it), so
 * nothing legitimate is lost.
 *
 * - **A spelling of one of the seven** -- kebab or lower case -- is refused
 *   whatever its value, pointing at the right name. There is one spelling.
 * - **Any other `on`-prefixed name given a function** is refused as an event this
 *   element does not have. Given anything else it is `refuseUnknownProps()`'s,
 *   which says the same sentence for it (SIG-614) -- a function is the only
 *   value that would have been called instead, and the only one this function
 *   can tell is one.
 *
 * Both emitters ask it: the interpreter at build time of the element, the
 * compiler with no value (an interpolation's type is not known until it runs),
 * so the first half is a compile error and the second is the interpreter's own.
 *
 * @param name - The prop.
 * @param value - Its value, or `undefined` where the caller cannot know it.
 * @param loc - Where it was written.
 * @throws If the name is one of those.
 */
declare function refuseHandlerName(name: string, value: unknown, loc?: SourceLocation): void;
/**
 * Calls a template's `ref` with the element it was written on.
 *
 * Called once, after the element's props and children are built and before it
 * is attached to its parent -- so the element has no box yet, and a ref that
 * wants a size asks for `onLayout`. Not called again on removal: cleanup goes
 * through the owner (`onCleanup()`), which is where everything else the template
 * made is torn down. A function under `ref` is never a thunk, for the reason a
 * handler is not: it is called *with* the element rather than to produce a value.
 *
 * Untracked, because the template can be built inside an effect (a `For` row
 * is) and a ref that reads a signal would otherwise subscribe that effect to
 * it -- a ref is not reactive and must not become so by where it was called.
 *
 * @param element - The element the ref was written on.
 * @param value - What the template gave `ref`.
 * @param loc - Where it was written.
 * @throws If the value is not a function.
 */
declare function applyRef(element: Element, value: unknown, loc?: SourceLocation): void;
/**
 * Splits a host element's `ref` props from the rest.
 *
 * Both emitters ask it, for the reason `rawParts()` exists: a ref is the one
 * prop that runs *after* the children, so which props are refs is a fact about
 * the ordering and is not to be written twice.
 *
 * @param props - Every prop the element was written with.
 * @returns The props to write before the children, and the refs to call after.
 */
declare function splitRefs(props: readonly IRProp[]): {
  readonly props: readonly IRProp[];
  readonly refs: readonly IRProp[];
};
/**
 * Sets a `text` element's content from the pieces the template wrote.
 *
 * Reactive if any piece is a thunk, and static otherwise -- which is one
 * question about the whole content rather than one per piece, because a `text`
 * holds one string.
 *
 * @param element - The text element.
 * @param parts - Its content, in order.
 * @param loc - Where the element was written.
 */
declare function applyText(element: Element, parts: readonly unknown[], loc?: SourceLocation): void;
/**
 * Builds a `raw`, which paints its own cells.
 *
 * `measure` and `paint` are construction options rather than props, so neither
 * is ever reactive: they are what the element *is*, and a `raw` that changed
 * how it measures would have to invalidate a layout nobody asked to run. `tracked`
 * is the same kind of thing, and for the same reason: whether an element listens
 * to what its paint reads is how it is built, and a flag that flipped later
 * would have to build or release the listening from outside the frame.
 *
 * @param measure - How wide and tall it wants to be.
 * @param paint - What it draws.
 * @param loc - Where it was written.
 * @param props - Its style props.
 * @param tracked - Whether to build it with `trackedRaw()`, so a signal its paint or
 * its measure read repaints or relays it out. A plain `raw` is the default.
 * @returns The raw element.
 */
declare function rawElement(measure: unknown, paint: unknown, loc?: SourceLocation, props?: ElementProps, tracked?: unknown): Element;
/**
 * What a `<raw>`'s `tracked` says, refusing anything that is not a flag.
 *
 * Both emitters ask it, so a `tracked` that is not `true` or `false` is the same
 * error on a build as on a run. A bare `tracked` is `true`; `tracked=${false}` is
 * how a template says plain while a variable decides. A string is refused rather
 * than read -- `tracked="false"` is truthy to anything that tests it and false to
 * anyone who reads it -- and so is a function, which a template would otherwise
 * call a thunk and expect to follow a signal: the flag is how the element is
 * built, and is read once.
 *
 * @param value - What the template gave, or `undefined` for none.
 * @param loc - Where it was written.
 * @returns Whether to build a tracked raw, or the expression the build emitter
 * prints for the run to decide.
 * @throws If the value is neither a boolean nor an expression.
 */
declare function trackedFlag(value: unknown, loc?: SourceLocation): boolean | Expr;
/**
 * Appends whatever a slot produced, which is where the thunk rule bites for a
 * child.
 *
 * @param parent - The box.
 * @param value - The interpolated value.
 */
declare function appendValue(parent: Element, value: unknown): void;
/**
 * What a value reads as on screen.
 *
 * A boolean is absent rather than the word it spells, which is what `{cond &&
 * 'ready'}` needs and what JSX has always done. `appendValue()` already skipped
 * one and this did not, so the same expression was empty as a box's child and
 * the word `false` inside a `<text>` -- one rule, said twice, disagreeing.
 * `0` is still `"0"`: a number is a value somebody meant to show.
 *
 * Exported because the analysis pass folds a static piece of content into the
 * string it will draw, and a second implementation of this is a second answer.
 *
 * @param value - The value.
 * @returns Its string form, with nothing for absent.
 */
declare function textValue(value: unknown): string;
/**
 * One piece of a `text` element's content.
 *
 * An element child is refused here rather than in `applyText()` because this is
 * where the child -- and so the child's own position -- still is, and because
 * refusing it any later would mean building it first and leaving its effects on
 * the owner.
 *
 * The build emitter asks it too, before it prints the value, so the refusal is
 * one sentence thrown from one place on both paths.
 *
 * @param child - The child node.
 * @returns Its value, for `applyText()` to read.
 * @throws If the child is an element.
 */
declare function textPart(child: IRNode): unknown;
/**
 * A `raw`'s two callbacks and the props left over, refusing children.
 *
 * Both emitters ask it, which is the rule "the two emitters share every leaf"
 * met on the one element whose props split: they each wrote out the children
 * refusal and which two prop names are the raw's own, and two spellings of
 * that is how the build emitter comes to pass a `measure` to the constructor
 * that the interpreter handed to `rawElement()`.
 *
 * A `raw` paints its own cells, so a child has nowhere to go -- and it was
 * silently discarded, after JSX had already built it and left its effects on
 * the owner. Refused where `<text>` refuses an element, and for the reason
 * AGENTS.md gives against a property the engine ignores: parsing something and
 * doing nothing with it is worse than not accepting it. Asked before the
 * measure and the paint are read, because the build emitter can only answer
 * this one at build time, and two emitters reporting two different faults
 * about one element is the divergence they exist to avoid.
 *
 * @param node - The element node.
 * @returns The measure, the paint, the `tracked` flag, and every other prop in order.
 * @throws If the node has children, or a prop that nothing reads.
 */
declare function rawParts(node: IRElement): {
  readonly measure: unknown;
  readonly paint: unknown;
  readonly props: readonly IRProp[];
  readonly tracked: unknown;
};
/**
 * Refuses every prop of a host element that nothing reads.
 *
 * A prop that is none of the element's options, `ref`, a reserved name or a style
 * property goes to the cascade, which refuses an unknown one -- but on the first
 * frame and as a style error, when the app is already running. A `<raw Tracked>`
 * was worse: it built a plain `raw()` meanwhile, the option it was reaching for
 * silently not read, which is the failure `tracked` exists to remove (SIG-599).
 * `<box padddding>` and `<text colour>` are the same mistake with the same remedy,
 * so the same function asks about all three host types (SIG-614): the one place
 * where the name and the position are still known, asked by both emitters, so a
 * build and a run refuse the same set in the same words. The set is
 * `isReservedProp()` and `isKnownProperty()`, which are the runtime's own
 * definitions -- there is no list here to fall out of step with them.
 *
 * A prop whose value is `undefined` is not refused: it is one nobody set, what
 * the JSX transform passes for an omitted attribute and what `applyProp()`
 * already skips.
 *
 * @param node - A `box`, `text` or `raw` node. Anything else is left alone.
 * @throws If a prop given a value is one nothing reads.
 */
declare function refuseUnknownProps(node: IRElement): void;
/**
 * The children a component is handed, which is not every child it was written
 * with.
 *
 * Exported through `index.ts` because the build emitter has to drop exactly the
 * same ones, and a rule about which children exist is not a rule to write twice.
 *
 * @param node - The element node.
 * @returns The children that survive.
 */
declare function componentChildren(node: IRElement): readonly IRNode[];
export { textPart as C, templateError as S, trackedFlag as T, refuseHandlerName as _, IRProp as a, splitRefs as b, SourceLocation as c, applyRef as d, applyText as f, rawParts as g, rawElement as h, IRNode as i, appendValue as l, emit as m, Expr as n, IRSlot as o, componentChildren as p, IRElement as r, IRText as s, ComponentRef as t, applyProp as u, refuseUnknownProps as v, textValue as w, templateDiagnostic as x, rootElement as y };