import { t as ColorLevel } from "./color-support-fec34f01.mjs";
import { n as Color } from "./style-54b198e0.mjs";
/** Where a step function jumps, in CSS Easing 1's vocabulary. */
type StepPosition = "jump-both" | "jump-end" | "jump-none" | "jump-start";
/**
 * A timing function.
 *
 * Three kinds rather than one function, because a descriptor compares and prints
 * and a closure does neither -- `difference()` asks whether two resolved styles
 * disagree about a property, and two closures built from one source string are
 * never equal. Frozen and interned by source for the same reason, which is why
 * that comparison needs no branch for this type at all.
 */
type Easing = {
  readonly kind: "cubic";
  readonly points: readonly [number, number, number, number];
  readonly source: string;
} | {
  readonly kind: "linear";
  readonly source: string;
} | {
  readonly kind: "steps";
  readonly count: number;
  readonly position: StepPosition;
  readonly source: string;
};
/**
 * The value types a declaration can hold, and how each is read from source.
 *
 * There is exactly one unit, and it is a cell. A terminal has no other: the cell
 * size is the user's, set in their terminal's preferences, and not ours to ask
 * about. Anything sub-cell -- a fractional length, a radius, a shadow -- cannot
 * be drawn, so it is not a value this system can hold.
 */
/**
 * A length: whole cells, a share of the parent, "work it out", or "no limit".
 *
 * `auto` and `none` are different questions and need different answers.
 * `width: auto` means size to content; `max-width: none` means unbounded. Using
 * one sentinel for both makes `max-width: none` -- an ordinary declaration --
 * inexpressible.
 */
type Length = {
  readonly type: "auto";
} | {
  readonly type: "cells";
  readonly value: number;
} | {
  readonly type: "none";
} | {
  readonly type: "percent";
  readonly value: number;
};
/**
 * Thrown when a declaration cannot be read. Carries what was wrong, for help.
 *
 * One this package raised has a `code` and a guide line in its `message`, and
 * `sentence` is what it said without them -- which is what a parser that says
 * where the fault was (the stylesheet's "line N") puts its own words around, so a
 * code and a link are not nested inside another sentence. An error an app throws
 * itself has no code, and its `sentence` is its message.
 */
declare class StyleError extends Error {
  /** What went wrong, without the code and the guide line of a coded error. */
  readonly sentence: string;
  constructor(message: string);
}
/**
 * The property set: every property, what it means, what it starts as, and
 * whether it inherits.
 *
 * "Watered down" means dropping what a grid of character cells cannot express.
 * It does not mean dropping the model. Out permanently, because there is no way
 * to draw them: `font-family` and `font-size` (the cell size is the user's),
 * `border-radius`, `box-shadow`, transforms, and any fractional length.
 *
 * The nearest analogues survive under their own names -- weight is `bold`, and
 * its opposite is `dim`, which is a terminal attribute rather than a point on a
 * weight axis. VT100 double-width and double-height lines are the one real font
 * size a terminal has, and almost nothing implements them; noted and skipped.
 *
 * This table is the single source of truth. Everything downstream in Phase 3 --
 * the cascade, inheritance, invalidation, animation -- reads it rather than
 * carrying its own list, so a property is added in one place.
 */
type Display = "flex" | "none";
/**
 * Which way a flex container lays its children out: along a row or down a column, either one
 * reversed.
 */
type FlexDirection = "row" | "row-reverse" | "column" | "column-reverse";
/** Whether a flex container keeps its children on one line or wraps them onto more. */
type FlexWrap = "nowrap" | "wrap" | "wrap-reverse";
/** How a flex container distributes its children along the main axis. */
type JustifyContent = "flex-start" | "flex-end" | "center" | "space-between" | "space-around" | "space-evenly";
/** How a flex container places its children on the cross axis. */
type AlignItems = "flex-start" | "flex-end" | "center" | "stretch";
/** How a wrapping flex container distributes its lines along the cross axis. */
type AlignContent = "flex-start" | "flex-end" | "center" | "stretch" | "space-between" | "space-around";
/**
 * Whether `width` and `height` count the padding and border (`border-box`, the default here) or
 * only the content.
 */
type BoxSizing = "border-box" | "content-box";
/** Whether an element is drawn; a hidden one still takes up its space. */
type Visibility = "visible" | "hidden";
/** One child's own `align-items`, or `auto` to take its container's. */
type AlignSelf = AlignItems | "auto";
/**
 * How an element is placed, where `static` stays in the flow, `relative` is offset from where the
 * flow put it, and `absolute` and `fixed` leave the flow.
 */
type Position = "absolute" | "fixed" | "relative" | "static";
/**
 * Whether a box clips what its children draw, and so may be scrolled, which every value but
 * `visible` does.
 */
type Overflow = "visible" | "hidden" | "scroll" | "auto";
/** Where a text's lines sit inside the box that holds it. */
type TextAlign = "left" | "center" | "right";
/** A change of case applied to a text as it is drawn. */
type TextTransform = "none" | "uppercase" | "lowercase" | "capitalize";
/**
 * Whether a text wraps, where `normal` does and `pre` and `nowrap` keep every space and break only
 * at a newline.
 */
type WhiteSpace = "normal" | "pre" | "nowrap";
/**
 * How a line too wide for its box is cut: clipped, or marked with an ellipsis at its end, start or
 * middle.
 */
type TextOverflow = "clip" | "ellipsis" | "ellipsis-start" | "ellipsis-middle";
/**
 * Which way an animation plays through its keyframes, and whether it turns around on each
 * iteration.
 */
type AnimationDirection = "alternate" | "alternate-reverse" | "normal" | "reverse";
/** Whether an animation's first or last keyframe applies outside the time it runs. */
type AnimationFillMode = "backwards" | "both" | "forwards" | "none";
/**
 * Which properties a transition watches: a list, or every animatable one.
 *
 * `'all'` is a keyword rather than the full list because the two mean different
 * things the day a property is added -- `all` picks it up and a list written out
 * at parse time would not -- and because what a style reports back should be
 * what the author wrote. `none` is the empty list, which needs no keyword: a
 * transition that watches nothing is a transition over no properties.
 */
type TransitionProperty = readonly PropertyName[] | "all";
/**
 * A border's character set, rather than a rendering mode.
 *
 * This is the one place the property set is terminal-shaped rather than
 * CSS-shaped: `solid` and `dashed` mean nothing here, and which box-drawing
 * characters to use means everything. `ascii` is the fallback for a terminal
 * that cannot be trusted with anything else.
 */
type BorderStyle = "none" | "single" | "double" | "round" | "bold" | "ascii";
/** Every property, in the order they are documented. */
interface Style {
  display: Display;
  flexDirection: FlexDirection;
  flexGrow: number;
  flexShrink: number;
  flexBasis: Length;
  flexWrap: FlexWrap;
  justifyContent: JustifyContent;
  alignItems: AlignItems;
  alignSelf: AlignSelf;
  alignContent: AlignContent;
  order: number;
  rowGap: number;
  columnGap: number;
  boxSizing: BoxSizing;
  width: Length;
  height: Length;
  minWidth: Length;
  minHeight: Length;
  maxWidth: Length;
  maxHeight: Length;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  marginTop: Length;
  marginRight: Length;
  marginBottom: Length;
  marginLeft: Length;
  borderStyle: BorderStyle;
  borderColor: Color;
  position: Position;
  top: Length;
  right: Length;
  bottom: Length;
  left: Length;
  zIndex: number;
  overflow: Overflow;
  visibility: Visibility;
  color: Color;
  backgroundColor: Color;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  overline: boolean;
  inverse: boolean;
  textAlign: TextAlign;
  textTransform: TextTransform;
  textOverflow: TextOverflow;
  whiteSpace: WhiteSpace;
  transitionProperty: TransitionProperty;
  transitionDuration: number;
  transitionTimingFunction: Easing;
  transitionDelay: number;
  animationName: string;
  animationDuration: number;
  animationTimingFunction: Easing;
  animationDelay: number;
  animationIterationCount: number;
  animationDirection: AnimationDirection;
  animationFillMode: AnimationFillMode;
}
/** The name of any style property, as the `Style` interface spells it. */
type PropertyName = keyof Style;
interface Definition<K extends PropertyName = PropertyName> {
  /**
   * Whether a child gets this from its parent when nothing else says
   * otherwise. Follows CSS: text properties inherit, box and layout properties
   * do not. It is the rule people already know, and it is most of why a cascade
   * beats props -- setting `color` on a container and having the text inside
   * pick it up is the single most common thing anyone wants.
   */
  readonly inherits: boolean;
  readonly initial: Style[K];
  /**
   * Every value this property accepts, where that is a fixed set.
   *
   * Absent for a property whose values are open -- a length, a colour, a plain
   * number. Present for the sixteen that take keywords, so the table can answer
   * what a property accepts rather than only whether a given string is one.
   */
  readonly keywords?: readonly string[];
  /** Reads the property's value from source. Throws `StyleError` on nonsense. */
  readonly parse: (input: string) => Style[K];
}
/** The table. */
declare const PROPERTIES: { readonly [K in PropertyName]: Definition<K>; };
/** Every property name, for anything that has to walk the whole set. */
declare const PROPERTY_NAMES: readonly PropertyName[];
/**
 * How a property's value is interpolated between two of itself.
 *
 * `none` is CSS's "not animatable" and `discrete` is CSS's "flips at the
 * midpoint" -- two different things, and collapsing them would make
 * `transition-duration` animate by snapping half way through its own transition.
 * `integer` and `number` differ only in the rounding, and the rounding is the
 * whole of the terminal constraint: a padding of 1.4 cells is not a thing that
 * can be drawn.
 */
type Interpolation = "color" | "discrete" | "integer" | "length" | "none" | "number";
/**
 * Properties whose CSS name is not a simple kebab-case of the property, or that
 * are spelled differently here because the terminal version is a different idea.
 */
/**
 * Every alias name.
 *
 * Written out rather than read off the table with `keyof`, for the reason
 * `ShorthandName` records: the declaration emitter widens the table, so a
 * `keyof` of it is a union inside the package and `string` in the published
 * types -- and a mapped type over `string` is an index signature, which is what
 * let every misspelled JSX prop through. The table is checked against this
 * union by its own `satisfies`, so the two cannot drift.
 */
type AliasName = "font-style" | "font-weight" | "text-decoration";
/**
 * Whether a name is a property this table holds, in either spelling and in any
 * case.
 *
 * @param name - The property name.
 * @returns Whether it is known.
 */
declare function isProperty(name: string): boolean;
/**
 * `backgroundColor` -> `background-color`, for messages and for the reverse map.
 *
 * Takes any name rather than a `PropertyName`, because the two callers that
 * matter cannot supply one: a message names whatever it was handed, and
 * `isProperty()` is true of the aliases as well as the longhands, so it narrows
 * to nothing. The body never needed one -- it lowercases capitals, so a name
 * already written in kebab passes through as itself.
 */
declare function kebab(name: string): string;
/**
 * The states an element can report being in, as pseudo-classes.
 *
 * `:focus` is the one that earns the whole feature. `:hover` is set by the input
 * layer as the pointer moves, on the element under it and every ancestor, and only
 * where the app asked for motion reports (`mouse: { motion: true }`); without them
 * nothing reports it, and it matches nothing, which is the correct answer rather
 * than a missing one.
 *
 * `focus-within` is the one an element is never *given*: the element tree reports
 * it on the focused element and on every ancestor of it, which is CSS's
 * `:focus-within`. To this engine it is a state like the others -- a node says it
 * is in it and the selector matches -- which keeps the engine from knowing what a
 * descendant is for, and keeps a literal in a test able to say it.
 */
type StyleState = "checked" | "disabled" | "focus" | "focus-within" | "hover";
/**
 * What the selector engine needs from an element, and nothing more.
 *
 * Deliberately not the element tree, for the reason `LayoutNode` is not: this is
 * the layer that can be tested with no terminal, no renderer, and no
 * reactivity, and it keeps that only by not knowing what an element is. The
 * element tree will satisfy this interface; so will a literal in a test.
 *
 * There is no bag of attributes here, and that is the point. Attribute selectors
 * were in the original sketch and are deliberately out: if a rule can match on a
 * prop, then writing a prop can change some *other* element's resolved style,
 * and the prop fast path the cascade is built around disappears. State that
 * would have been `[disabled]` goes through `states` or a class instead.
 */
interface StyleNode {
  /** In document order. `:nth-child()` and the sibling combinators read it. */
  readonly children?: readonly StyleNode[];
  readonly classes?: readonly string[];
  readonly id?: string;
  readonly parent?: StyleNode;
  readonly states?: readonly StyleState[];
  /** What kind of element this is -- `text`, `box`. Matched by a type selector. */
  readonly type: string;
}
/** The usual triple: ids, then classes, then types. Compared left to right. */
type Specificity = readonly [ids: number, classes: number, types: number];
/** One simple selector, the pieces a compound selector is built from. */
type Simple = {
  readonly kind: "universal";
} | {
  readonly kind: "type";
  readonly name: string;
} | {
  readonly kind: "id";
  readonly name: string;
} | {
  readonly kind: "class";
  readonly name: string;
} | {
  readonly kind: "state";
  readonly name: StyleState;
} | {
  readonly kind: "first-child";
} | {
  readonly kind: "last-child";
} | {
  readonly kind: "nth-child";
  readonly a: number;
  readonly b: number;
} | {
  readonly kind: "not";
  readonly selectors: readonly Compound[];
};
/** Simple selectors with no combinator between them: all must match one element. */
interface Compound {
  readonly simples: readonly Simple[];
}
/**
 * How one compound selector relates to the one on its left: child, descendant, or one of the two
 * sibling combinators.
 */
type Combinator = "child" | "descendant" | "later-sibling" | "next-sibling";
/** One compound, and how it relates to the compound on its left. */
interface Step {
  /** `undefined` on the leftmost step, which has nothing to its left. */
  readonly combinator: Combinator | undefined;
  readonly compound: Compound;
}
/** A parsed selector: its steps, its specificity, and the bucket it is filed under. */
interface Selector {
  /**
   * The bucket this selector is filed under, taken from its rightmost compound:
   * an id, else a class, else a type, else `*`. An element only tests rules that
   * could possibly match it.
   */
  readonly key: string;
  /** The selector as written, for messages. */
  readonly source: string;
  readonly specificity: Specificity;
  /** Left to right, as written. Matching walks it backwards. */
  readonly steps: readonly Step[];
}
/**
 * The keywords that mean something to the cascade and nothing to a value parser.
 *
 * `value.ts` already notes that `inherit` is not a colour; the same is true of
 * every other property, so they are recognised once, here, rather than added to
 * fourteen grammars. `currentcolor` is deliberately not among them: it needs a
 * resolution order of its own -- a value that depends on another property of the
 * same element, resolved after the cascade has picked winners -- and nothing
 * needs it yet.
 */
type WideKeyword = "inherit" | "initial" | "unset";
/**
 * One longhand a declaration sets: a parsed value, or a keyword the cascade
 * resolves later.
 */
interface Setting {
  readonly keyword?: WideKeyword;
  readonly property: PropertyName;
  readonly value?: unknown;
}
/**
 * Whether anything should move.
 *
 * `prefers-reduced-motion` has a real analogue in a terminal, and it is sharper
 * than the web's: a pipe, a file and a CI log have no frames at all, so an
 * animation that ticks into one writes a line per tick into something nobody
 * will ever watch play. That is the same distinction the live region already
 * makes for a spinner, generalized -- and the renderer is what knows whether
 * there is a terminal, so what lives here is the type and the override.
 *
 * ```js
 * import { forcedMotion } from './motion.js';
 *
 * forcedMotion();  // 'reduce' with SIGIL_REDUCED_MOTION=1, else undefined
 * ```
 */
/** Whether animations run, in `prefers-reduced-motion`'s own vocabulary. */
type ReducedMotion = "no-preference" | "reduce";
/**
 * Whether the user is on a light background or a dark one.
 *
 * Every default colour sigil ships is a bet on dark, and there was nothing an
 * author or a theme could write to make one conditional. This is the input that
 * fixes that, and the whole of the feature is: get the value, put it on the media
 * context, and let the cascade do what it already does -- `@media
 * (prefers-color-scheme: light)` drops straight into the existing query grammar
 * beside `min-width` and `color-level`, with no new resolution path and nothing
 * added to the matching engine.
 *
 * Nothing here reads a stream or waits for anything: this module is the
 * *synchronous* half, which is an environment variable and some arithmetic. The
 * truthful half is an OSC 11 round trip through `@ttylabs/sigil/input`, and it
 * refines what this answers rather than replacing it.
 *
 * ```js
 * import { schemeFromEnv, schemeForBackground } from './scheme.js';
 *
 * schemeFromEnv(); // 'light', 'dark', or undefined when nothing said
 * schemeForBackground(255, 255, 255); // 'light'
 * ```
 */
/** A light background or a dark one. The two values `prefers-color-scheme` takes. */
type ColorScheme = "dark" | "light";
/**
 * What the *user* said, which is the one answer nothing else may overrule.
 *
 * `SIGIL_COLOR_SCHEME` is namespaced on purpose. There is no cross-tool convention
 * for forcing a colour scheme in a terminal the way `NO_COLOR` is one for colour,
 * so an unnamespaced name would be claiming a standard that does not exist. It is
 * the recourse for the combination that really happens -- a terminal that sets no
 * `COLORFGBG` and answers no OSC 11 -- and it is a separate function from
 * `schemeFromEnv()` because it sits at a different place in the chain: a reply from
 * the terminal beats `COLORFGBG` and must not beat this. Reading both through one
 * function is what put a reply above the override for one commit.
 *
 * A value that is neither `light` nor `dark` falls through rather than deciding,
 * because a variable somebody exported wrong should not be a decision.
 *
 * @param env - The environment to read. Defaults to `process.env`.
 * @returns The forced scheme, or `undefined` when nothing forced one.
 */
declare function forcedScheme(env?: Record<string, string | undefined>): ColorScheme | undefined;
/**
 * What the terminal put in the environment, which is a hint and not an answer.
 *
 * `COLORFGBG` is what rxvt, Konsole and several others set, and it is **frequently
 * stale or absent, and notoriously wrong under tmux** -- a multiplexer passes
 * through whatever was in its own environment when the *server* started, which is
 * whichever terminal happened to launch it rather than the one attached now. That
 * is exactly why it is the floor and not the answer: an OSC 11 reply refines it a
 * frame or two later, and being wrong until then is the price of having a
 * synchronous answer at all.
 *
 * The background is the **last** field rather than the second, because the variable
 * has two shapes in the wild: `15;0` and `15;default;0`. A field that is not a
 * palette index -- `default`, or anything unparseable -- is no answer rather than a
 * guess, which is the same rule an empty environment variable already follows in
 * the parser.
 *
 * @param env - The environment to read. Defaults to `process.env`.
 * @returns The scheme the background index implies, or `undefined`.
 */
declare function schemeFromTerminalEnv(env?: Record<string, string | undefined>): ColorScheme | undefined;
/**
 * The whole synchronous answer: what the user said, else what the terminal said.
 *
 * The one call for a caller with nothing else to order against --
 * `themedCascade()` and `renderToString()`, neither of which has a terminal reply
 * in play. A renderer does have one, so it reads the two halves separately and puts
 * the reply between them.
 *
 * @param env - The environment to read. Defaults to `process.env`.
 * @returns The scheme, or `undefined` when nothing said.
 */
declare function schemeFromEnv(env?: Record<string, string | undefined>): ColorScheme | undefined;
/**
 * Where a rule came from.
 *
 * Three of them, and the order is the familiar one: the framework's own sheet is
 * the user-agent stylesheet, the theme sits over it, and the app's own sheet
 * wins. `!important` inverts this, so an app sheet can reach past a component's
 * own props -- see the cascade.
 */
type Origin = "app" | "framework" | "theme";
/**
 * Which layer a rule sits in, within its origin.
 *
 * Origin, specificity, and source order are not enough, and the utility layer is
 * what proves it: `.button { padding: 4 }` and `.p-2 { padding: 2 }` are both
 * `(0,1,0)`, so which wins is whichever sheet happened to be concatenated last.
 * That is the problem cascade layers exist for, and it is why `@apply` works at
 * all in Tailwind -- a utility has to beat a component rule regardless of
 * specificity or order, or it cannot be used to override anything.
 *
 * The three are fixed and an author cannot declare more. Fixed is smaller, and
 * the case for a fourth has not turned up; the ordering axis itself is here now
 * rather than later because retrofitting one into a shipped cascade changes the
 * meaning of every stylesheet written against it.
 */
type Layer = "base" | "components" | "utilities";
/**
 * A media feature, of which there are three.
 *
 * Width and height are the terminal's, in cells. `color-level` is how much
 * colour the destination can render, on the same 0-3 scale `ColorLevel` uses --
 * rather than CSS's `color`, which counts bits per component. A second, narrower
 * spelling of a scale the library already has is how two parts of one library
 * come to disagree about what `2` means.
 */
type MediaFeature = "color-level" | "height" | "prefers-color-scheme" | "prefers-reduced-motion" | "width";
/**
 * One feature test.
 *
 * `boolean` is the bare `(color-level)` form: not zero. `keyword` is what a
 * keyword feature carries instead of `value`, and it is a separate field rather
 * than a widened `value` so that nothing downstream has to ask which of the two a
 * `number | string` is.
 */
interface MediaCondition {
  readonly feature: MediaFeature;
  readonly keyword?: string;
  readonly kind: "boolean" | "exact" | "max" | "min";
  readonly value: number;
}
/** One `@keyframes` stop: how far through, and what it sets there. */
interface Keyframe {
  /** The declarations, already read into longhands. A cascade keyword is refused. */
  readonly declarations: readonly (readonly [PropertyName, unknown])[];
  /** 0 to 1. `from` is 0 and `to` is 1. */
  readonly offset: number;
}
/**
 * A named animation: its stops, in offset order.
 *
 * Parsed eagerly into longhands rather than kept as source, because an unknown
 * property in a stylesheet is an error reported where it was written -- which is
 * the rule this parser already follows and would be given up by deferring the
 * read to the first frame that needed it.
 *
 * `!important` has no meaning inside a keyframe and neither does a cascade
 * keyword: there is no cascade here to resolve one against and no parent to
 * inherit from, which is exactly the argument `readDeclarations()` already makes
 * for refusing them. Both are refused where they are written.
 */
type Keyframes = readonly Keyframe[];
/** Conditions joined by `and`: all must hold. */
type MediaQuery = readonly MediaCondition[];
/** Queries separated by a comma: any may hold. */
type MediaQueryList = readonly MediaQuery[];
/** What the media queries are asked about. */
interface MediaContext {
  /** How much colour the destination can render, on `ColorLevel`'s 0-3 scale. */
  readonly colorLevel: number;
  /** Whether the destination has a light background or a dark one. */
  readonly colorScheme: ColorScheme;
  readonly height: number;
  /**
   * Whether anything should move.
   *
   * Required rather than optional, for the reason `colorScheme` is: an optional
   * field means `holds()` carries a default that then disagrees with
   * `DEFAULT_MEDIA`'s, and a context that does not say is a context that has not
   * decided. The type error at every literal in the suite is the change being
   * visible.
   */
  readonly reducedMotion: ReducedMotion;
  readonly width: number;
}
/**
 * What a query is asked about when nobody said.
 *
 * 80 by 24 because it is the terminal's own historical default, so a query
 * written against it means something a reader recognises. A renderer replaces
 * this with the real terminal on the first frame and on every resize.
 */
declare const DEFAULT_MEDIA: MediaContext;
/** One longhand a rule sets, and whether it was marked `!important`. */
interface RuleDeclaration extends Setting {
  readonly important: boolean;
}
/** One style rule: what it matches, what it sets, and where it sits. */
interface Rule {
  readonly declarations: readonly RuleDeclaration[];
  readonly layer: Layer;
  /**
   * Every media query list enclosing the rule, outermost first. All must match,
   * which is what nesting `@media` inside `@media` means; each list is itself a
   * comma-separated set of alternatives.
   */
  readonly media: readonly MediaQueryList[];
  /** Where the rule sits in its own sheet. Ties within a sheet break on it. */
  readonly order: number;
  readonly selectors: readonly Selector[];
}
/** A parsed stylesheet: its rules, its `@keyframes`, and the origin it cascades from. */
interface Stylesheet {
  /**
   * The `@keyframes` this sheet declares, by name.
   *
   * Keyed by name and not by anything else, because that is how CSS resolves
   * one: `animation-name` names it, and the last declaration of a name replaces
   * the earlier one outright rather than merging with it. Which sheet's wins
   * when two declare a name is the cascade's, by origin and then by order.
   */
  readonly keyframes: ReadonlyMap<string, Keyframes>;
  readonly origin: Origin;
  readonly rules: readonly Rule[];
}
/**
 * What `parseStylesheet()` takes: the origin a sheet cascades from, and the layer its unlayered
 * rules go in.
 */
interface StylesheetOptions {
  /**
   * The layer for rules that are not inside an `@layer` block.
   *
   * `components` by default, which is where a hand-written app or component
   * sheet belongs: it is what the utilities layer has to be able to beat. The
   * framework's own sheet passes `base`, and the utility generator passes
   * `utilities`.
   */
  readonly layer?: Layer;
  /** Where the sheet came from. `app` by default. */
  readonly origin?: Origin;
}
/**
 * Reads a stylesheet.
 *
 * @param source - The stylesheet text.
 * @param opts - The sheet's origin and its default layer.
 * @returns The parsed sheet.
 */
declare function parseStylesheet(source: string, opts?: StylesheetOptions): Stylesheet;
/**
 * Props, as a component writes them.
 *
 * Read as source text, because that is what every other way into this system
 * takes -- `width={10}` and `width="10"` are the same declaration. A prop set to
 * `undefined` is one the template did not set, so it is skipped rather than read
 * as the word.
 */
type PropValues = Record<string, boolean | number | string | undefined>;
/**
 * A style resolved from the sheets alone, and what a prop may not overwrite.
 *
 * This is the shape the prop fast path is built on. A sheet supplies defaults
 * and props override them per property, which is where `style=""` sits in a
 * browser -- so a prop write cannot change any *other* element's resolved style,
 * and re-applying props over a result the cascade already produced needs no
 * selector matching at all. The one thing props do not beat is an `!important`
 * declaration, which is the whole point of retaining `!important`; `locked` is
 * how that survives the fast path.
 */
interface CascadeResult {
  /**
   * The colour depth this was resolved at.
   *
   * Carried on the result rather than passed to `applyProps()` separately: a
   * prop can name a colour, so the fast path has to degrade too, and a `level`
   * argument defaulting to truecolor is a fast path that silently disagrees
   * with `resolve()` on exactly the terminals degradation exists for.
   */
  readonly colorLevel: ColorLevel;
  /**
   * The properties an `!important` declaration won. One empty set is shared by
   * every result that has none, so it is read and never written.
   */
  readonly locked: ReadonlySet<PropertyName>;
  readonly style: Style;
}
/** What `Cascade.resolve()` takes: the parent's resolved style to inherit from, and the element's own props. */
interface ResolveOptions {
  /** The parent element's resolved style, for inheritance. */
  readonly parent?: Style;
  readonly props?: PropValues;
}
/** A rule that matched, with the specificity of the selector that did it. */
interface Matched {
  readonly order: number;
  readonly origin: Origin;
  readonly rule: Rule;
  readonly specificity: Specificity;
}
/**
 * The cascade: a set of stylesheets, and the answer for any one element.
 *
 * Matching is right-to-left and rules are bucketed by their rightmost simple
 * selector, so an element only tests rules that could possibly match it. Worth
 * keeping in proportion: browsers optimize this hard because they have ten
 * thousand elements and ten thousand rules, and a terminal UI has a couple of
 * hundred of each. Naive may simply be the permanent answer.
 */
declare class Cascade {
  #private;
  /** What the media queries are asked about. A renderer sets it on resize. */
  media: MediaContext;
  constructor(sheets?: Iterable<Stylesheet>, media?: MediaContext);
  get sheets(): readonly Stylesheet[];
  /**
   * Adds a stylesheet. Sheets are in source order, so a sheet added later
   * breaks ties against one added earlier -- within one origin and layer.
   *
   * @param sheet - The sheet.
   * @returns This cascade, for chaining.
   */
  add(sheet: Stylesheet): this;
  /**
   * Takes a stylesheet out, so that a theme can be swapped for another or for
   * nothing.
   *
   * Every occurrence goes: `add()` does not refuse a sheet it already holds, and
   * a cascade that still held the sheet after being told to forget it would be
   * the one answer to "is it in there" nobody could act on.
   *
   * @param sheet - The sheet, by identity.
   * @returns Whether it was there.
   */
  remove(sheet: Stylesheet): boolean;
  /**
   * Puts a stylesheet where another one was.
   *
   * In place rather than a `remove()` and an `add()`, because the order sheets
   * were added in is what breaks a tie within one origin and layer: a sheet that
   * swapped itself in by being added last would beat an earlier sibling the old
   * one lost to. The new sheet takes the old one's turn, in every position the
   * old one held.
   *
   * It is the *origin* that places a sheet between the framework's and the app's,
   * not where it was added, so a theme replaced by a theme stays where a theme
   * is -- and a sheet parsed at another origin is placed by that one.
   *
   * @param old - The sheet to replace, by identity.
   * @param next - The sheet that takes its place.
   * @returns This cascade, for chaining.
   * @throws If `old` is not in this cascade. Quietly adding `next` instead would
   *   hide a caller that has lost track of which sheet it put in.
   */
  replace(old: Stylesheet, next: Stylesheet): this;
  /**
   * Calls `listener` whenever the set of sheets changes.
   *
   * What lets a change to the cascade restyle on its own: a renderer subscribes
   * when it mounts, so a caller that swaps a theme never reaches into the
   * restyler to say that every rule is stale. Told *that* it changed and not
   * what, because the answer to what is a full re-match either way.
   *
   * Not told about `media`, which is a field a renderer writes on a resize and
   * which it follows with a restyle of its own.
   *
   * Called over a copy and with a membership check, as every listener set in the
   * renderer is: one that unsubscribes another, or itself, mid-dispatch is not
   * called afterwards, and one that subscribes another is not called for the
   * change that added it.
   *
   * @param listener - What to call.
   * @returns Unsubscribes it.
   */
  onChange(listener: () => void): () => void;
  /**
   * The animation a name refers to, or `undefined` if nothing declares one.
   *
   * Resolved by origin and then by the order sheets were added, with the last
   * one winning -- which is the cascade's own ordering with the two axes it has
   * nothing to say about left out. Layers do not apply: a `@keyframes` is not a
   * declaration and has no property for a layer to break a tie over, so
   * `@layer utilities { @keyframes spin { ... } }` is the same animation as one
   * written outside. Specificity has nothing to apply to either, since a name
   * is matched rather than selected.
   *
   * Built on the first ask and thrown away when a sheet is added, removed or
   * replaced, as the facts about the sheets are -- a theme swapped at runtime is one of
   * the three, and a keyframes map kept across that would answer for a sheet
   * nobody has.
   *
   * @param name - What `animation-name` said.
   * @returns The stops, or `undefined`.
   */
  keyframes(name: string): Keyframes | undefined;
  /**
   * Whether any rule asks about `state` on an element other than the one it
   * styles -- left of a combinator, as in `.panel:focus-within .title`.
   *
   * What a restyler reads to decide how far a change to that state reaches. When
   * no rule does, the state is only ever a question about the element it is on,
   * and a change to it restyles that element alone; when one does, it restyles
   * what a class change would. Every sheet is read, a rule inside a media query
   * that does not apply included, so the answer cannot go stale on a resize.
   * Built on the first ask, kept with the facts about the sheets (`SheetFacts`).
   *
   * @param state - The state.
   * @returns Whether a combinator can carry a change to it to another element.
   */
  reaches(state: StyleState): boolean;
  /**
   * Whether any rule relates an element to a sibling, with `+` or `~` (SIG-817).
   *
   * What a restyler reads to decide whether a class or state change on an element
   * can change what its siblings match. Only a sibling combinator can carry it
   * there: a class on `a` is read from `b` as `.a + .b` or `.a ~ .b` and no
   * other way, since `:first-child`, `:last-child` and `:nth-child()` count where
   * an element sits and never what its neighbours are. Where in the list it sits
   * is an insertion or a removal, which marks the parent's children and not this.
   * Every sheet is read, a rule inside a media query that does not apply
   * included, so a resize cannot make it stale. Built on the first ask and thrown
   * away with the bucket index, so a sheet added, removed or replaced -- a theme
   * swapped at runtime -- is read again.
   *
   * @returns Whether a sibling combinator is in any sheet.
   */
  readsSiblings(): boolean;
  /**
   * Whether any rule reads where an element sits among its siblings (SIG-1339).
   *
   * What a restyler asks to decide whether a child added to or removed from an
   * element can change what any *other* child matches: `:first-child`,
   * `:last-child` and `:nth-child()` count the position, and `+` and `~` read the
   * neighbours. Without one, an insertion changes nothing but the child it put
   * there, and the element's other children keep the style they have. A `:not()`
   * is read through, as `statesBeyondSubject()` reads it. Every sheet is read, a
   * rule inside a media query that does not apply included, and the answer is
   * kept with the facts about the sheets, for the reason `readsSiblings()` says.
   *
   * @returns Whether a rule is positional or relates siblings.
   */
  readsPosition(): boolean;
  /**
   * What an `!important` declaration says a property is on an element, if one
   * wins it: the one property's answer, with no style resolved (SIG-384).
   *
   * Props sit below `!important` and above everything else, so this is the one
   * thing that can outrank a prop, and it is what a reader that has to know
   * whether a prop's value is the value -- before a frame has resolved it --
   * asks. The element is matched now, against the classes and states it has now,
   * which is the point: the answer a resolve would give, for one property and
   * without the rest. Where no sheet declares the property `!important` at all
   * it answers `undefined` without matching anything, which is nearly always.
   *
   * Which declaration wins is the cascade's own order inside the important band
   * (`outranks()`, read backwards), and a wide keyword is read against `parent`
   * as `resolve()` reads it.
   *
   * @param node - The element.
   * @param property - The property.
   * @param parent - The parent's resolved style, for `inherit`.
   * @returns The value, or `undefined` where nothing important declares it.
   */
  important(node: StyleNode, property: PropertyName, parent?: Style): unknown;
  /**
   * Every rule that matches an element, once per rule however many of its
   * selectors matched.
   *
   * A rule's selector list behaves as though the rule were written once per
   * selector, so the specificity reported is the highest among the selectors
   * that actually matched.
   *
   * The array is the caller's; the objects in it are the cascade's, the same
   * ones on every call until the sheet set changes, and frozen.
   *
   * `resolveSheets()` does not call this -- it matches into an array it reuses --
   * so a subclass that overrides it changes what `match()` answers and not what
   * an element resolves to.
   *
   * @param node - The element.
   * @returns The matched rules, in no particular order.
   */
  match(node: StyleNode): Matched[];
  /**
   * Resolves an element's style from the stylesheets alone.
   *
   * @param node - The element.
   * @param parent - The parent's resolved style, for inheritance.
   * @returns The style, and the properties props may not overwrite.
   */
  resolveSheets(node: StyleNode, parent?: Style): CascadeResult;
  /**
   * Resolves an element's style: the sheets, then its props over the top.
   *
   * @param node - The element.
   * @param opts - The parent's style, and the element's props.
   * @returns The resolved style.
   */
  resolve(node: StyleNode, opts?: ResolveOptions): Style;
}
/**
 * Applies an element's props over a style the cascade already resolved.
 *
 * This is the fast path: a prop write affects nothing but the element it was
 * written on, so re-running this over a kept `CascadeResult` is the whole of the
 * work, with no selector matched and no other element touched.
 *
 * @param result - What the sheets resolved to. It is not modified, so one kept
 * result answers for any number of prop writes.
 * @param props - The element's props.
 * @param parent - The parent's style, which `inherit` in a prop reads.
 * @returns The style, props applied.
 */
declare function applyProps(result: CascadeResult, props: PropValues, parent?: Style): Style;
/**
 * The RGB an xterm palette index stands for.
 *
 * `16`-`231` are a 6x6x6 cube and `232`-`255` a 24-step grey ramp, both fixed by
 * the spec. `0`-`15` are the user's, and are answered from the xterm defaults
 * above for want of anything better.
 *
 * @param index - The palette index.
 * @returns The channels.
 */
declare function paletteRgb(index: number): readonly [number, number, number];
/**
 * The RGB a colour stands for, whichever kind it is.
 *
 * A 24-bit colour is its own channels and a palette index is `paletteRgb()`'s
 * answer, with the basic sixteen read off the xterm defaults for the reason that
 * function gives. Exported for anything mixing a colour it was handed with one
 * of its own -- an image over a box's background is the case -- so the mix and
 * the degrader read a palette index the same way.
 *
 * @param color - The colour. Not `DEFAULT_COLOR`, which stands for no RGB at all.
 * @returns The channels.
 */
declare function colorRgb(color: Color): readonly [number, number, number];
/**
 * `degradeColor()`'s answer, worked out every time rather than remembered.
 *
 * The memo is right for what a stylesheet declares and wrong for a picture: a
 * photograph resampled into a box is a few thousand colours nobody declared, a
 * different few thousand at every size it is drawn at, and a memo that is never
 * evicted would keep every one of them for the life of the process. So a caller
 * painting colours it computed -- an image is the one in this package -- asks
 * this, and remembers what it likes for as long as it likes. One function behind
 * both, so the two cannot come to disagree about a colour.
 *
 * @param color - The colour.
 * @param level - How much colour the destination can render.
 * @returns A colour the destination can emit.
 */
declare function quantizeColor(color: Color, level: ColorLevel): Color;
/**
 * One stop of a ramp: a hex or `rgb()` colour as the stylesheet reads it, or a
 * colour already built with `rgb()`.
 */
type GradientStop = Color | string;
/** What the gradient helpers take: the colour level to render for. */
interface GradientOptions {
  /**
   * How much colour the destination can render. Defaults to the level detected
   * for `process.stdout`, which is what `ansi.level` answers; pass one to render
   * for another stream, or to make a test deterministic.
   */
  level?: ColorLevel;
}
/** The character sets a box may be drawn with, as `border-style` spells them. */
type GradientBorder = "ascii" | "bold" | "double" | "round" | "single";
/** What `gradientBox()` takes besides the gradient options: the border set and the padding. */
interface GradientBoxOptions extends GradientOptions {
  /** The border's character set. Defaults to `round`. */
  border?: GradientBorder;
  /** Columns of space between the border and the text, each side. Defaults to 1. */
  padding?: number;
}
/**
 * The colours of a ramp across some cells.
 *
 * The pure half: what `gradient()` and `gradientBox()` colour with, exposed for
 * a caller painting its own cells (a canvas, a table column).
 *
 * @param stops - Two or more colours; one is a solid colour.
 * @param count - How many cells. The first is the first stop and the last is the
 * last, and a single cell is the first.
 * @param opts - The colour level.
 * @returns One colour per cell, each one the destination can emit.
 */
declare function gradientColors(stops: readonly GradientStop[], count: number, opts?: GradientOptions): Color[];
/**
 * Colours a string along a ramp, one grapheme cluster at a time.
 *
 * A cluster is the unit, so a flag, a family or a combining accent is never
 * split between two colours, and it is coloured by the **column** it starts in
 * rather than by its index -- a wide character takes two columns of the ramp, so
 * `日本語` and `abc` of the same width end at the same stop. The first column is
 * the first stop and the last is the last.
 *
 * A string of several lines is ramped by column across its widest line, so the
 * same column is the same colour on every row and a block of text reads as one
 * surface.
 *
 * **The ramp owns the foreground** of what it covers. Text that already holds
 * escape sequences keeps them -- bold stays bold, a hyperlink stays a link, and
 * none of them takes a column -- but a foreground colour inside is overridden by
 * the ramp, which is the thing that was asked for.
 *
 * At level 0 the string comes back unchanged, which is what a pipe and
 * `NO_COLOR` both arrive at. At level 1 the whole string is the first stop's
 * nearest basic colour. Neither reads the quiet axis: this returns a string and
 * the caller does the writing, which puts it on `table()`'s side of the line.
 *
 * @param text - The string.
 * @param stops - Two or more colours; one is a solid colour.
 * @param opts - The colour level.
 * @returns The coloured string.
 */
declare function gradient(text: string, stops: readonly GradientStop[], opts?: GradientOptions): string;
/**
 * Draws a border around some text with the border coloured along a ramp.
 *
 * The narrowest cut at "gradient borders" that needs no style property: the
 * same glyph sets `border-style` draws, each cell of the border coloured by its
 * **column** across the full width of the box. The top and bottom edges ramp
 * from the first stop to the last, the left edge is the first stop all the way
 * down and the right edge the last. The text inside is left exactly as it came.
 *
 * The box is as wide as the widest line plus the padding and the border; it does
 * not wrap, so wrap to the width wanted first. At level 0 it is a plain box.
 *
 * @param text - The content, one or more lines.
 * @param stops - Two or more colours; one is a solid colour.
 * @param opts - The border set, the padding and the colour level.
 * @returns The lines of the box, joined with newlines.
 */
declare function gradientBox(text: string, stops: readonly GradientStop[], opts?: GradientBoxOptions): string;
/** How much of what a built-in draws reaches the screen. */
type OutputLevel = "live" | "quiet" | "reduce";
/**
 * Records that this process was asked to be quiet, or that it was not.
 *
 * `main()` is what calls this, once, with what the parse found -- rather than
 * `parse()`, which is a parser and owes its caller no process-wide side effect.
 * `main()` already owns `process.exitCode` and the error handler, so one more
 * fact about the process is in character there.
 *
 * `undefined` puts it back to nobody having said, which is what a test wants on
 * the way out: the flag is process-wide, so a run that set it would otherwise
 * decide the answer for every test after it in the same worker.
 *
 * A statement made **inside** a `main()` outlives that run, and deliberately:
 * this is a statement about the process, so `main()` puts back only what it
 * attached and only where nobody has written since -- which is what the
 * generation below is for. The consequence worth knowing is that a nested run
 * can countermand the outer one's flag for the rest of it, because there is one
 * slot and the inner statement is the more recent. One process, one intent.
 *
 * @param on - Whether to be quiet, or `undefined` for nobody having said.
 */
declare function setQuiet(on: boolean | undefined): void;
/**
 * What `setQuiet()` last recorded.
 *
 * @returns Whether quiet was asked for, or `undefined` where nobody said.
 */
declare function getQuiet(): boolean | undefined;
/**
 * The level, from the most specific source that has an answer.
 *
 * The one fold, and the order is "more specific knowledge about the same
 * question" the way the scheme's and the motion preference's are:
 *
 * 1. `quiet` -- this mount's own statement. `false` is how a built-in says it is
 *    not progress at all, which is what a prompt does: it is a dialogue, and a
 *    silenced one waits forever for an answer to a question nobody was shown.
 * 2. The process-wide request, which is `--quiet`.
 * 3. The motion preference, which is its own three-source fold.
 * 4. Whether there is a screen.
 *
 * The screen is a **ceiling** rather than one more opinion, which is why the
 * last two are an `||` rather than a chain: `live` means frames get repainted in
 * place, and a pipe has nowhere to repaint -- so nothing can ask for animation
 * into one. That is the same asymmetry `refineColorLevel()` is written down for,
 * where a reply may raise a level and never lower it off the floor a pipe
 * produced, and it is what keeps a forced `reducedMotion: 'no-preference'` from
 * writing a line per reveal step into a log file.
 *
 * @param input - This mount's own statement, the app's motion preference,
 *   whether there is a screen, and the environment to read overrides from.
 * @returns What may be drawn.
 */
declare function resolveOutput(input: {
  env?: Record<string, string | undefined>;
  /** Whether there is a terminal to draw on: `isTTY && !closed`. */
  live: boolean;
  /** Whether this is progress at all. `false` opts a built-in out of quiet. */
  quiet?: boolean;
  reducedMotion?: ReducedMotion;
}): OutputLevel;
/**
 * An element, as the invalidator needs it: a `StyleNode` that also carries its
 * props and its children.
 *
 * Still not the element tree, for the reason the selector engine gives. The
 * element tree will satisfy this; so will a literal in a test.
 */
interface StyleTarget extends StyleNode {
  readonly children?: readonly StyleTarget[];
  readonly parent?: StyleTarget;
  /** What the component wrote directly, which overrides the sheet per property. */
  readonly props?: PropValues;
}
/**
 * The three dirty bits, each implying the ones after it.
 *
 * A style change can move a box, so it implies layout; a layout change moves
 * what is on screen, so it implies paint. The frame loop settles them in that
 * order: restyle, re-layout, repaint, diff, write.
 */
type Dirty = "layout" | "paint" | "style";
/** What one `update()` decided. */
interface Update {
  /** Elements whose box may have moved. */
  readonly layout: ReadonlySet<StyleTarget>;
  /** Elements whose cells may have changed. */
  readonly paint: ReadonlySet<StyleTarget>;
  /** How many elements were re-resolved. The number the naive claim is about. */
  readonly restyled: number;
  /**
   * Every element whose answer from `styleOf()` or `levelOf()` may have changed:
   * the ones re-resolved and the ones a prop write re-applied.
   *
   * Wider than `paint`, and the difference is the point. `paint` is the elements
   * whose *style* differed by value, and a re-resolved element whose style came
   * out equal is not in it -- while its colour depth may still have moved, which
   * a style with no colour in it cannot show. The writer that copies the answer
   * onto the element tree reads this, so that it touches what the restyler
   * touched and not the tree.
   */
  readonly settled: ReadonlySet<StyleTarget>;
}
/**
 * Holds each element's resolved style, and works out what a change implies.
 */
declare class Restyler {
  #private;
  /**
   * @param cascade - The sheets.
   * @param options - `incremental` says the caller reports **every** change with
   *   a `touch*()` call, so an update may trust the marks and visit only what they
   *   lead to (SIG-392). Left off, an update visits every element, which is what a
   *   caller that appends to the tree and calls `update()` again relies on: the
   *   element it never reported is still resolved, because nothing says it was not
   *   there. The renderer drains the tree's marks before every update, so it is the
   *   one caller that can promise it.
   */
  constructor(cascade: Cascade, options?: {
    incremental?: boolean;
  });
  /** Whether an update trusts the marks, and so visits only what they lead to. */
  get incremental(): boolean;
  /** The style an element last resolved to, if it has been through an update. */
  styleOf(node: StyleTarget): Style | undefined;
  /**
   * The colour depth an element's style was resolved at, if it has been.
   *
   * Read off the kept `CascadeResult`, which is where the cascade put it: the
   * prop fast path reuses that result, so it is the depth of the style
   * `styleOf()` answers whichever path produced it.
   */
  levelOf(node: StyleTarget): ColorLevel | undefined;
  /**
   * A prop was written.
   *
   * The common case, and it skips the cascade: props override the sheet per
   * property and there are no attribute selectors, so writing a prop cannot
   * change what any element *matches* -- there is no rule that could have
   * selected differently. Re-applying props over the kept `CascadeResult` is
   * the whole of the work, with no selector matched.
   *
   * What it does *not* skip is the two things that are not selector matching.
   * A prop can set a layout property, so the result is diffed and may mark
   * layout; and a prop can set an *inherited* property, in which case every
   * descendant's resolved style changed and they are re-resolved. "Cannot
   * change what another element matches" and "cannot change another element"
   * are different claims, and only the first one is true.
   *
   * @param node - The element whose props changed.
   */
  touchProps(node: StyleTarget): void;
  /**
   * A class, an id, or a state changed on an element.
   *
   * The case that is left, and the price of keeping combinators:
   * `.form.invalid .hint { color: red }` means toggling a class on an ancestor
   * restyles descendants that never changed. Naive is the answer -- the subtree
   * is restyled, because a combinator can only reach downwards or sideways from
   * here, never up.
   *
   * @param node - The element that changed.
   */
  touchClasses(node: StyleTarget): void;
  /**
   * A state changed on an element, and the cascade decides how far that reaches.
   *
   * What the element tree calls for `focus-within`, which moves on every
   * ancestor whose subtree the focus entered or left -- so a focus move from one
   * pane to another flips it on two whole chains, and `touchClasses()` on each
   * link would restyle each link's subtree and, where a sheet reads siblings, its
   * siblings, which near the root is the tree. That is the price of a selector that reads the state through a
   * combinator, and only such a selector makes it worth paying. When no rule
   * asks about `state` left of a combinator -- `Cascade.reaches()` -- the state
   * is a question about the element it is on and nothing else, so only that
   * element is re-matched, and its children are forced only if its style
   * changed, which is what carries an inherited `color` down. A sheet with
   * `.panel:focus-within .title` gets the class-change answer.
   *
   * @param node - The element whose state changed.
   * @param state - The state.
   */
  touchState(node: StyleTarget, state: StyleState): void;
  /**
   * A child was added to or removed from an element.
   *
   * This invalidates *sideways*, which is the case that is easy to forget and
   * visible immediately when wrong: `:nth-child()` and the sibling combinators
   * mean inserting a child changes what its siblings match, and none of those
   * siblings changed in any way an element-level check would see.
   *
   * Only when a sheet says so (SIG-1339). `Cascade.readsPosition()` is false for
   * every sheet the framework ships, and then a child going in or out changes
   * what no sibling matches: the children that have to be resolved are the ones
   * this restyler has not resolved under this parent -- a new one, or one moved
   * from another -- or one put into a parent again since, which is what an element
   * written to while it was out of every tree needs. The rest keep their styles. Scrolling a list one row
   * restyled every row of it before, which was the larger half of what a key cost
   * a prompt with a window of rows.
   *
   * @param parent - The element whose children changed.
   */
  touchChildren(parent: StyleTarget): void;
  /** The stylesheets changed. Everything is stale. */
  touchSheets(): void;
  /**
   * What the media queries are asked about changed.
   *
   * Everything is stale: a rule that was inside `@media (min-width: 100)` may now
   * apply or may now not, and which elements those are is exactly the question a
   * full re-match answers.
   *
   * Called `touchSize()` until a capability reply became a second thing that
   * moves the media context -- a colour level refined from what the terminal said
   * about itself. The body never changed and the rename is the point: a doc
   * reading "the media context changed" under a method called `touchSize` is a
   * correct comment turned false by what grew around it, which is the one failure
   * nothing in a build catches.
   */
  touchMedia(): void;
  /**
   * Settles everything marked since the last call.
   *
   * One walk, in document order, and the prop fast path is a branch inside it
   * rather than a pass after it. A pass afterwards cannot be right: a prop that
   * sets an inherited property changes every descendant, and by then the walk
   * that would have carried it down has already finished.
   *
   * @param root - The root of the tree.
   * @returns What needs laying out and what needs painting.
   */
  update(root: StyleTarget): Update;
  /**
   * Drops an element and its subtree from the cache.
   *
   * Called when an element is unmounted. Nothing can discover this on its own:
   * the caches are keyed by element identity, `touchChildren()` is handed the
   * parent, and by the time it is called the child is already gone from
   * `parent.children` -- so an unmounted subtree would stay reachable for the
   * life of the `Restyler`, which in a long-running TUI is a leak.
   *
   * It is also a correctness fix and not only a tidiness one: the "never
   * resolved" branch in `update()` is what catches an element with no cached
   * style, and it does not fire for an element object that was detached and
   * then reinserted somewhere else -- that one keeps the style it resolved to
   * under its old parent.
   *
   * @param node - The element that was removed.
   */
  forget(node: StyleTarget): void;
}
/**
 * Every shorthand name.
 *
 * Written out rather than read off the table with `keyof`, and that is not the
 * duplication it looks like: the declaration emitter cannot write the table's
 * literal type -- it widens to `Record<string, Shorthand>` -- so a `keyof` of
 * it is `string` in the *published* types while being a union inside the
 * package. The JSX prop types read this, so a mapped type over it would have
 * silently become an index signature and let every misspelled prop through,
 * which is the bug it was written to prevent, arriving through the build.
 *
 * The table is annotated with this union, so a shorthand added to one and not
 * the other does not compile: a missing key is an error and an extra one is an
 * error. One fact, checked, in two places that cannot drift apart.
 */
type ShorthandName = "animation" | "border" | "flex" | "flex-flow" | "gap" | "inset" | "margin" | "padding" | "transition";
/** One declaration, as written: a property or shorthand, and its value. */
type Declarations = Record<string, string>;
/**
 * Reads a set of declarations into the longhand properties they set.
 *
 * Shorthands are expanded first, and the longhand parsers do the reading -- so
 * a bad value inside `padding: 1 nonsense` is reported against `padding-right`,
 * which is the property that could not take it, rather than against the
 * shorthand, which could not say which part was wrong.
 *
 * A cascade keyword is refused here rather than guessed at: "what does this
 * declaration set" has no answer for `inherit` without a parent, and this
 * function has none. `declare()` does, and takes them.
 *
 * @param declarations - What was written.
 * @returns The properties and their parsed values.
 */
declare function readDeclarations(declarations: Declarations): Partial<Record<PropertyName, unknown>>;
/**
 * A complete style: every property at its initial value, with these
 * declarations applied over the top.
 *
 * This is not the cascade -- there is no origin, no specificity, and no source
 * order here, and there is no parent to inherit from. It is what a single block
 * of declarations means on its own, which is what the cascade will be built out
 * of and what a test wants to write.
 *
 * @param declarations - What was written.
 * @param parent - A parent to inherit from. The initial values, if omitted.
 * @returns The resolved style.
 */
declare function declare(declarations?: Declarations, parent?: Style): Style;
/**
 * The utility stylesheet: 383 single-purpose classes over the property set.
 *
 * ```js
 * import { utilitySheet } from '@ttylabs/sigil/style';
 *
 * render(tree, { sheets: [utilitySheet()] });
 * ```
 *
 * It is ordinary CSS in the `utilities` layer, which is the last of the three
 * and is why a `p-2` beats an app's own `.panel { padding: 4 }` without a
 * specificity contest. Nothing in the runtime knows these rules are generated:
 * `.p-2` is a class selector like any other, matched by the same engine at the
 * same specificity.
 *
 * Opt-in rather than always on. It is 13.4 KB and 0.63ms to
 * parse, which is small but not nothing for a CLI that answers `--version` and
 * exits -- so an app that writes its own sheet pays neither.
 *
 * Variants (`md:`, `focus:`) are not here; see the generator for why.
 */
declare const UTILITY_CSS: string;
/**
 * The utility stylesheet, parsed once.
 *
 * ```js
 * import { utilitySheet } from '@ttylabs/sigil/style';
 *
 * render(tree, { sheets: [utilitySheet()] });
 * ```
 *
 * Opt-in rather than always on, which is the one decision here worth stating.
 * `FRAMEWORK_CSS` is parsed for every app because every app draws a built-in
 * eventually and the sheet is the vocabulary a theme restyles; this one is 383
 * rules an app may never name a single one of, and a CLI that answers
 * `--version` and exits should not pay 0.63ms to find that out. An app that
 * wants utilities says so once.
 *
 * It is an ordinary sheet at the ordinary origin, so nothing about it is a
 * special case: the `@layer utilities` it is written in is what puts a `p-2`
 * above an app's own `.panel { padding: 4 }`, and an app beats either with
 * `!important` exactly as it always could.
 *
 * Being a call in an app's own source is also what makes it the one sheet
 * `sigil build` can shake: the toolchain rewrites this call to hold only the
 * rules the app's source could name, which is why `UTILITY_CSS` leaves a built
 * bundle entirely rather than being replaced in it. Nothing here knows about
 * that -- what the rewrite produces is an ordinary `parseStylesheet()` of a
 * shorter sheet.
 *
 * @returns The utility sheet.
 */
declare function utilitySheet(): Stylesheet;
export { Selector as $, applyProps as A, isProperty as At, Origin as B, quantizeColor as C, Style as Ct, Matched as D, TransitionProperty as Dt, CascadeResult as E, TextTransform as Et, MediaCondition as F, StepPosition as Ft, parseStylesheet as G, RuleDeclaration as H, MediaContext as I, schemeFromEnv as J, ColorScheme as K, MediaFeature as L, Keyframe as M, Length as Mt, Keyframes as N, StyleError as Nt, PropValues as O, Visibility as Ot, Layer as P, Easing as Pt, Compound as Q, MediaQuery as R, colorRgb as S, PropertyName as St, Cascade as T, TextOverflow as Tt, Stylesheet as U, Rule as V, StylesheetOptions as W, ReducedMotion as X, schemeFromTerminalEnv as Y, Combinator as Z, GradientOptions as _, JustifyContent as _t, readDeclarations as a, AliasName as at, gradientBox as b, PROPERTY_NAMES as bt, Restyler as c, AlignSelf as ct, OutputLevel as d, BorderStyle as dt, Simple as et, getQuiet as f, BoxSizing as ft, GradientBoxOptions as g, Interpolation as gt, GradientBorder as h, FlexWrap as ht, declare as i, StyleState as it, DEFAULT_MEDIA as j, kebab as jt, ResolveOptions as k, WhiteSpace as kt, StyleTarget as l, AnimationDirection as lt, setQuiet as m, FlexDirection as mt, UTILITY_CSS as n, Step as nt, ShorthandName as o, AlignContent as ot, resolveOutput as p, Display as pt, forcedScheme as q, Declarations as r, StyleNode as rt, Dirty as s, AlignItems as st, utilitySheet as t, Specificity as tt, Update as u, AnimationFillMode as ut, GradientStop as v, Overflow as vt, paletteRgb as w, TextAlign as wt, gradientColors as x, Position as xt, gradient as y, PROPERTIES as yt, MediaQueryList as z };