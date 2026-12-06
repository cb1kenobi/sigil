/**
 * The template IR, and the two emitters both frontends converge on.
 *
 * Two syntaxes, one IR, one emitter: `jsx()` and the `ui` tag both build these
 * nodes and both hand them to `emit()`, so there is exactly one implementation
 * of what a template *means*. That is SIG-69's central claim, and the reason it
 * is worth the indirection -- build-time and runtime must never parse
 * separately, because a template that behaves differently after `sigil build`
 * than it did in development is close to undebuggable.
 *
 * ## A thunk is the reactive thing
 *
 * The rule, in every frontend: **a function-valued prop or child is reactive; a
 * value is static.** `count` is reactive, `count()` is a static snapshot, and
 * `() => count() * 2` is reactive.
 *
 * That is not a new rule -- it is the one `renderer/control.ts` already follows,
 * where `ShowProps.when` is `() => T` and `ForProps.each` is `() => readonly
 * T[]`. JSX adopting it is consistency rather than another thing to learn.
 *
 * What it buys is that a build step can never change semantics. Solid reaches
 * fine-grained JSX by compiling `{count() * 2}` into a getter, which means the
 * same source means different things compiled and uncompiled -- exactly the
 * divergence SIG-72 exists to prevent. Here the compiler is a *pure optimizer*:
 * it may hoist, fold constants, resolve class names and pre-measure, and it may
 * not touch what anything evaluates to. So the differential test SIG-72 asks
 * for is a tight invariant rather than a hope.
 *
 * The price is `{() => count() * 2}` where Solid writes `{count() * 2}`. For
 * CLI-sized templates that is cheap, and `{count}` for the bare accessor is
 * shorter than Solid's `{count()}`.
 *
 * ## The leaves are shared, and that is SIG-72's half of the claim
 *
 * `emit()` decides the *shape* of a tree and then hands every leaf decision --
 * is this prop reactive, what does this text come to, what does a slot append
 * -- to `applyProp()`, `applyText()`, `appendValue()`, `rawElement()` and
 * `rootElement()`, and to `applyRef()` for the one prop that runs after the
 * children. The code the build emitter in `@ttylabs/cli` *generates* calls those
 * same six and nothing else from this module. The compiler itself also reads
 * `componentChildren()`, `rawParts()`, `trackedFlag()`, `splitRefs()`,
 * `textPart()`, `refuseHandlerName()`, `refuseUnknownProps()` and `templateError()` while it prints -- the rules about
 * which children, props and names exist, which are not to be written twice and
 * which never reach an app's bundle. So the two emitters cannot
 * come to disagree about what a prop or a child *means*; they can only disagree
 * about which of them was decided ahead of time, and that is exactly what the
 * differential test is pointed at.
 *
 * Where the build emitter knows statically what one of those helpers would
 * decide -- a prop the template wrote as a literal is not a thunk, a `<text>`
 * with nothing interpolated into it cannot change -- it prints the decision
 * instead of the call. That is the definition of a pure optimizer, and every
 * such shortcut is one line of this file read at build time rather than at run
 * time.
 */

import {
  box,
  Element,
  type ElementProps,
  HANDLER_PROPS,
  isHandlerProp,
  isReservedProp,
  type PropValue,
  raw,
  type RawOptions,
  text,
} from '../element/index.js';
import { createEffect, trackedRaw } from '../renderer/index.js';
import { runComponent } from '../renderer/owner.js';
import { untrack } from '../signals/index.js';
import { isKnownProperty } from '../style/index.js';
import type { DiagnosticCode } from '../util/diagnostic-codes.js';
import { diagnostic } from '../util/diagnostic.js';
import { escapeControls } from '../util/escape-controls.js';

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
export interface SourceLocation {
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
export class Expr {
  /** The expression, exactly as it was written. */
  readonly source: string;

  constructor(source: string) {
    this.source = source;
  }
}

/** A component: a function of props that produces one element. */
export type ComponentRef = (props: Record<string, unknown>) => Element;

/** One prop, before anything has decided whether it is static or reactive. */
export interface IRProp {
  readonly name: string;
  readonly value: unknown;
}

/** A host element or a component, with its props and children. */
export interface IRElement {
  readonly children: readonly IRNode[];
  readonly kind: 'element';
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
export interface IRText {
  readonly kind: 'text';
  /** Where it was written, where the frontend could say. */
  readonly loc?: SourceLocation;
  readonly value: string;
}

/** A value a frontend interpolated: static unless it is a function. */
export interface IRSlot {
  readonly kind: 'slot';
  /** Where it was written, where the frontend could say. */
  readonly loc?: SourceLocation;
  readonly value: unknown;
}

/** One node of a template: an element, a slot for a dynamic value, or a run of text. */
export type IRNode = IRElement | IRSlot | IRText;

/** The three host types. Everything else is a component. */
const HOSTS = new Set(['box', 'raw', 'text']);

/**
 * Whether a name is one of the three host types.
 *
 * @param name - The tag name.
 * @returns True for `box`, `raw` and `text`.
 */
export function isHost(name: string): boolean {
  return HOSTS.has(name);
}

/**
 * An error about a template, pointed at the template.
 *
 * @param message - What is wrong.
 * @param loc - Where it was written, if the frontend carried it.
 * @returns The error to throw.
 */
export function templateError(message: string, loc: SourceLocation | undefined): Error {
  return new Error(located(message, loc));
}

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
export function templateDiagnostic(
  code: DiagnosticCode,
  message: string,
  loc: SourceLocation | undefined
): Error {
  return diagnostic(Error, code, located(message, loc));
}

/** A message with where the template was written, when the frontend carried it. */
function located(message: string, loc: SourceLocation | undefined): string {
  if (!loc) {
    return message;
  }
  const where = loc.file ? `${loc.file}:${loc.line}:${loc.column}` : `line ${loc.line}`;
  return `${message} (at ${where})`;
}

/**
 * Refuses an expression the build path put in the IR.
 *
 * @param value - Whatever reached a runtime helper.
 * @param loc - Where it was written, if the frontend carried it.
 */
function refuseExpr(value: unknown, loc: SourceLocation | undefined): void {
  if (value instanceof Expr) {
    throw templateError(
      `\`${value.source}\` is source text rather than a value: this IR was parsed for the ` +
        'build emitter and cannot be built at runtime',
      loc
    );
  }
}

/**
 * Builds the element an IR node describes.
 *
 * @param node - The node.
 * @returns The element.
 */
export function emit(node: IRNode): Element {
  if (node.kind === 'text') {
    return text(node.value);
  }

  if (node.kind === 'slot') {
    return rootElement(node.value, node.loc);
  }

  refuseExpr(node.type, node.loc);

  if (typeof node.type === 'function') {
    return emitComponent(node, node.type);
  }

  switch (node.type) {
    case 'box':
      return emitBox(node);
    case 'raw':
      return emitRaw(node);
    case 'text':
      return emitText(node);
    default:
      throw templateDiagnostic(
        'SIGIL_TEMPLATE_UNKNOWN_ELEMENT',
        `Unknown element <${String(node.type)}>. The host types are <box>, <text> and <raw>; ` +
          'a component is interpolated rather than named.',
        node.loc
      );
  }
}

/**
 * The element a template's root slot has to have produced.
 *
 * @param value - What was interpolated.
 * @param loc - Where it was written.
 * @returns The element.
 */
export function rootElement(value: unknown, loc?: SourceLocation): Element {
  refuseExpr(value, loc);
  if (value instanceof Element) {
    return value;
  }
  throw templateDiagnostic('SIGIL_TEMPLATE_ROOT', 'A template root must be an element', loc);
}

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
export function applyProp(
  element: Element,
  name: string,
  value: unknown,
  loc?: SourceLocation
): void {
  refuseExpr(value, loc);

  if (name === 'ref') {
    // a ref is called after the children are built, which only the emitter
    // that holds the children can arrange -- applying it here would run it
    // early and say nothing
    throw templateError('A ref is applied by applyRef(), after the element is built', loc);
  }

  refuseHandlerName(name, value, loc);

  if (isHandlerProp(name)) {
    if (value !== undefined && typeof value !== 'function') {
      throw templateDiagnostic(
        'SIGIL_PROP_VALUE',
        `\`${name}\` takes a function, and was given ${describe(value)}`,
        loc
      );
    }
    element.setProp(name, value as PropValue);
    return;
  }

  if (typeof value === 'function') {
    const read = value as () => PropValue;
    createEffect(() => {
      element.setProp(name, read());
    });
    return;
  }

  // `undefined` is a prop nobody set rather than one set to nothing, which is
  // what the JSX transform passes for an omitted attribute
  if (value !== undefined) {
    element.setProp(name, value as PropValue);
  }
}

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
export function refuseHandlerName(name: string, value: unknown, loc?: SourceLocation): void {
  if (isHandlerProp(name)) {
    return;
  }
  const folded = name.replaceAll('-', '').toLowerCase();
  const right = HANDLER_PROPS.find((hook) => hook.toLowerCase() === folded);
  if (right !== undefined) {
    throw templateDiagnostic(
      'SIGIL_PROP_HANDLER',
      `\`${name}\` is not a handler name: write \`${right}\`. There is one spelling, ` +
        'and it is the camelCase one in both frontends',
      loc
    );
  }
  if (typeof value === 'function' && name.startsWith('on')) {
    throw refusedEvent(name, loc);
  }
}

/** The refusal of an `on*` name that is none of the seven handlers. */
function refusedEvent(name: string, loc?: SourceLocation): Error {
  return templateDiagnostic(
    'SIGIL_PROP_HANDLER',
    `\`${escapeControls(name)}\` is not an event this element has. The handlers are ` +
      `${HANDLER_PROPS.join(', ')}`,
    loc
  );
}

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
export function applyRef(element: Element, value: unknown, loc?: SourceLocation): void {
  refuseExpr(value, loc);

  if (value === undefined) {
    return;
  }
  if (typeof value !== 'function') {
    throw templateDiagnostic(
      'SIGIL_PROP_VALUE',
      `\`ref\` takes a function, and was given ${describe(value)}`,
      loc
    );
  }
  untrack(() => (value as (element: Element) => void)(element));
}

/** Calls each ref in the order it was written. */
function applyRefs(element: Element, refs: readonly IRProp[], loc?: SourceLocation): void {
  for (const { value } of refs) {
    applyRef(element, value, loc);
  }
}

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
export function splitRefs(props: readonly IRProp[]): {
  readonly props: readonly IRProp[];
  readonly refs: readonly IRProp[];
} {
  return {
    props: props.filter((prop) => prop.name !== 'ref'),
    refs: props.filter((prop) => prop.name === 'ref'),
  };
}

/** What a value that was refused reads as in the message. */
function describe(value: unknown): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  // `String()` throws for an object with no prototype, and for one whose
  // `toString` does -- and this is the message for a value that is already wrong,
  // which must not be replaced by a different error about printing it
  try {
    return String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

/**
 * Writes every prop of one element, in the order they were written.
 *
 * @param element - What to write to.
 * @param props - The props the frontend read.
 * @param loc - Where the element was written.
 */
export function applyProps(element: Element, props: readonly IRProp[], loc?: SourceLocation): void {
  for (const { name, value } of props) {
    applyProp(element, name, value, loc);
  }
}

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
export function applyText(element: Element, parts: readonly unknown[], loc?: SourceLocation): void {
  // checked here rather than inside the effect, because an effect's throw is
  // reported rather than raised -- so `<text>${() => x}${box()}</text>` handed
  // back an empty text node and a log where the static spelling of it threw
  for (const part of parts) {
    refuseExpr(part, loc);
    if (part instanceof Element) {
      throw templateDiagnostic(
        'SIGIL_NO_CHILDREN',
        'An element cannot go inside <text>; there is no inline layout',
        loc
      );
    }
  }

  if (!parts.some((part) => typeof part === 'function')) {
    element.setText(parts.map((part) => textValue(part)).join(''));
    return;
  }

  createEffect(() => {
    element.setText(
      parts
        .map((part) =>
          typeof part === 'function' ? textValue((part as () => unknown)()) : textValue(part)
        )
        .join('')
    );
  });
}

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
export function rawElement(
  measure: unknown,
  paint: unknown,
  loc?: SourceLocation,
  props: ElementProps = {},
  tracked: unknown = false
): Element {
  refuseExpr(measure, loc);
  refuseExpr(paint, loc);
  refuseExpr(tracked, loc);

  if (typeof measure !== 'function' || typeof paint !== 'function') {
    throw templateDiagnostic('SIGIL_PROP_VALUE', '<raw> needs a measure and a paint', loc);
  }

  const options = { measure, paint } as RawOptions;
  return trackedFlag(tracked, loc) ? trackedRaw(options, props) : raw(options, props);
}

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
export function trackedFlag(value: unknown, loc?: SourceLocation): boolean | Expr {
  if (value === undefined) {
    return false;
  }
  if (typeof value === 'boolean' || value instanceof Expr) {
    return value;
  }
  throw templateDiagnostic(
    'SIGIL_PROP_VALUE',
    '<raw tracked> is a flag, written bare or as true or false: it is read once, when the ' +
      'element is built, so a function or a string cannot follow a signal',
    loc
  );
}

/**
 * Appends whatever a slot produced, which is where the thunk rule bites for a
 * child.
 *
 * @param parent - The box.
 * @param value - The interpolated value.
 */
export function appendValue(parent: Element, value: unknown): void {
  refuseExpr(value, undefined);

  if (value === null || value === undefined || typeof value === 'boolean') {
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      appendValue(parent, item);
    }
    return;
  }

  if (value instanceof Element) {
    parent.append(value);
    return;
  }

  if (typeof value === 'function') {
    const node = text('');
    parent.append(node);
    const read = value as () => unknown;
    createEffect(() => {
      node.setText(textValue(read()));
    });
    return;
  }

  parent.append(text(textValue(value)));
}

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
export function textValue(value: unknown): string {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return '';
  }
  if (value instanceof Element) {
    // `String(element)` is `[object Object]`, which is what got painted. The
    // check in `applyText()` cannot see this one: a thunk's value is not known
    // until the effect runs, and by then the element is whatever it produced
    throw diagnostic(
      Error,
      'SIGIL_NO_CHILDREN',
      'An element cannot go inside <text>; there is no inline layout'
    );
  }
  return String(value);
}

/**
 * Builds a `box` and everything under it.
 *
 * @param node - The element node.
 * @returns The box.
 */
function emitBox(node: IRElement): Element {
  refuseUnknownProps(node);
  const element = box();
  const { props, refs } = splitRefs(node.props);
  applyProps(element, props, node.loc);

  for (const child of node.children) {
    appendChild(element, child);
  }

  applyRefs(element, refs, node.loc);
  return element;
}

/**
 * Builds a `text`, whose children are its content rather than its nodes.
 *
 * @param node - The element node.
 * @returns The text.
 */
function emitText(node: IRElement): Element {
  refuseUnknownProps(node);
  const element = text('');
  const { props, refs } = splitRefs(node.props);
  applyProps(element, props, node.loc);

  if (node.children.length > 0) {
    applyText(element, node.children.map(textPart), node.loc);
  }

  applyRefs(element, refs, node.loc);
  return element;
}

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
export function textPart(child: IRNode): unknown {
  if (child.kind === 'text') {
    return child.value;
  }
  if (child.kind === 'element') {
    throw templateDiagnostic(
      'SIGIL_NO_CHILDREN',
      'An element cannot go inside <text>; there is no inline layout',
      child.loc
    );
  }
  return child.value;
}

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
export function rawParts(node: IRElement): {
  readonly measure: unknown;
  readonly paint: unknown;
  readonly props: readonly IRProp[];
  readonly tracked: unknown;
} {
  if (node.children.length > 0) {
    throw templateDiagnostic(
      'SIGIL_NO_CHILDREN',
      '<raw> paints its own cells, so it cannot have children',
      node.loc
    );
  }

  refuseUnknownProps(node);

  return {
    measure: node.props.find((prop) => prop.name === 'measure')?.value,
    paint: node.props.find((prop) => prop.name === 'paint')?.value,
    props: node.props.filter(
      (prop) => prop.name !== 'measure' && prop.name !== 'paint' && prop.name !== 'tracked'
    ),
    tracked: node.props.find((prop) => prop.name === 'tracked')?.value,
  };
}

/**
 * What a `<raw>` takes: its three construction options, `ref`, and what any
 * element takes.
 *
 * `measure`, `paint` and `tracked` are what a `raw` is built with and are read
 * by `rawParts()`; the rest is a reserved prop, a handler or a style property.
 */
const RAW_OPTIONS = ['measure', 'paint', 'tracked'] as const;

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
export function refuseUnknownProps(node: IRElement): void {
  if (typeof node.type !== 'string' || !HOSTS.has(node.type)) {
    return;
  }
  for (const prop of node.props) {
    if (prop.value !== undefined) {
      refuseHostProp(node.type, prop.name, node.loc);
    }
  }
}

/**
 * Refuses one prop of a host element that nothing reads.
 *
 * @param type - `box`, `text` or `raw`.
 * @param name - The prop.
 * @param loc - Where the element was written.
 * @throws If nothing reads the prop.
 */
function refuseHostProp(type: string, name: string, loc?: SourceLocation): void {
  // a near miss for a handler has a better sentence than this one can write
  refuseHandlerName(name, undefined, loc);
  // a link covers the cells a text's own words draw, so on a box or a raw it
  // would be a prop nothing reads, which is what this function is for. `href`
  // is reserved for the text's sake (SIG-633) and the type says the same
  if (name === 'href' && type !== 'text') {
    throw templateDiagnostic(
      'SIGIL_PROP_UNKNOWN',
      `<${type}> has no prop \`href\`: a link goes on a <text>, the words it covers`,
      loc
    );
  }
  const options: readonly string[] = type === 'raw' ? RAW_OPTIONS : [];
  if (options.includes(name) || name === 'ref' || isReservedProp(name) || isKnownProperty(name)) {
    return;
  }
  // no style property starts with `on`, so `onClick` and `on-click` are events
  // spelled wrong, and say so whether or not they were given a function -- the
  // build cannot know that, and the answer is the same. Only the shapes of an
  // event name: `only` and `once` are props nothing reads and get that sentence
  if (/^on(?:$|[A-Z-])/.test(name)) {
    throw refusedEvent(name, loc);
  }
  const folded = name.replaceAll('-', '').toLowerCase();
  const option = options.find((candidate) => candidate === folded);
  const takes = [...options, '`ref`'];
  throw templateDiagnostic(
    'SIGIL_PROP_UNKNOWN',
    `<${type}> has no prop \`${escapeControls(name)}\`` +
      (option === undefined
        ? `. It takes ${takes.slice(0, -1).join(', ')}${takes.length > 1 ? ', ' : ''}${takes.at(-1)}, ` +
          'and what any element takes: ' +
          'a style property, `class`, `id`, `key`, the focus props and the handlers'
        : `: write \`${option}\`, which is spelled exactly that way`),
    loc
  );
}

/**
 * Builds a `raw`, which paints its own cells.
 *
 * @param node - The element node.
 * @returns The raw element.
 */
function emitRaw(node: IRElement): Element {
  const { measure, paint, props: all, tracked } = rawParts(node);
  const { props, refs } = splitRefs(all);
  const element = rawElement(measure, paint, node.loc, {}, tracked);
  applyProps(element, props, node.loc);
  applyRefs(element, refs, node.loc);
  return element;
}

/**
 * Calls a component with its props.
 *
 * A component's props are handed over *raw* -- a thunk stays a thunk, and a
 * function child stays a function. That is what makes `<Show>{(v) => ...}` work
 * without `Show` knowing a template was involved: only a host element
 * interprets a function as reactivity, because only a host element has a prop
 * to write it to.
 *
 * @param node - The element node.
 * @param component - What to call.
 * @returns Whatever the component built.
 */
function emitComponent(node: IRElement, component: ComponentRef): Element {
  const props: Record<string, unknown> = {};
  for (const { name, value } of node.props) {
    refuseExpr(value, node.loc);
    if (name === '__proto__') {
      // an assignment reaches `Object.prototype`'s setter, which sets the
      // prototype of a value that is an object or `null` and ignores the rest --
      // so the component was handed nothing under that name. The build emitter
      // writes a computed key for the same reason, and the two hand over an own
      // property (SIG-634)
      Object.defineProperty(props, name, {
        configurable: true,
        enumerable: true,
        value,
        writable: true,
      });
    } else {
      props[name] = value;
    }
  }

  // whitespace-only text between a component's tags is dropped, which a host
  // element's is not. A host's whitespace is content -- the space in
  // `<text>Enter your email: </text>` is the author's -- while a component's
  // children are data it interprets, and a stray space is never part of that.
  // Without this, one space before an expression made `props.children` the
  // array `[' ', fn]`, so `<${Show}> ${(v) => ...}</>` failed with
  // `props.children is not a function` while the same template written across
  // two lines worked, because the newline run was already gone
  const children = componentChildren(node).map(reify);
  if (children.length === 1) {
    props.children = children[0];
  } else if (children.length > 1) {
    props.children = children;
  }

  // under an owner that records the component's name, so a coded error raised
  // inside says `in <App> > <Item>` (SIG-902)
  return runComponent(component, props);
}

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
export function componentChildren(node: IRElement): readonly IRNode[] {
  return node.children.filter(isContent);
}

/**
 * Whether a node is anything but whitespace-only text.
 *
 * Asked of a component's children and of a template's roots, which are the two
 * places whitespace between tags is layout rather than content.
 *
 * @param node - The node.
 * @returns `false` only for text holding nothing but whitespace.
 */
export function isContent(node: IRNode): boolean {
  return node.kind !== 'text' || node.value.trim() !== '';
}

/**
 * What one child looks like to a component.
 *
 * @param child - The child node.
 * @returns An element, a string, or whatever was interpolated.
 */
function reify(child: IRNode): unknown {
  if (child.kind === 'text') {
    return child.value;
  }
  if (child.kind === 'element') {
    return emit(child);
  }
  refuseExpr(child.value, child.loc);
  return child.value;
}

/**
 * Appends one child to a box.
 *
 * @param parent - The box.
 * @param child - The child node.
 */
function appendChild(parent: Element, child: IRNode): void {
  if (child.kind === 'text') {
    parent.append(text(child.value));
    return;
  }
  if (child.kind === 'element') {
    parent.append(emit(child));
    return;
  }
  appendValue(parent, child.value);
}
