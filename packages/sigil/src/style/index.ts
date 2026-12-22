/**
 * Style: what an app writes to style itself, and the cascade that reads it.
 *
 * `@ttylabs/sigil/style` is the stylesheet (`parseStylesheet()`), the cascade that
 * resolves it (`Cascade`) and the restyler that keeps the answer current
 * (`Restyler`), colours and how they degrade for the terminal, gradients, the quiet
 * switch, and light and dark. It is **not** the stylesheet engine's own parts --
 * `parseSelector()`, `parseDeclaration()`, `compareSpecificity()`, `expandShorthand()`, the
 * value readers, `ORIGINS` and the rest. Nothing outside `packages/sigil/src` imported
 * those, so SIG-1272 unexported them: in-repo code reads the module that defines each,
 * and `@ttylabs/sigil/internal/toolchain` has the few the toolchain reads
 * (`PROPERTIES`, `PROPERTY_NAMES`, `isProperty()`, `kebab()`, `readDeclarations()` and
 * `getQuiet()`). A name is exported from here because a component, an example, a demo,
 * another package or an app imports it, which is a fact about the repository and is
 * re-read from the imports whenever the question comes up.
 *
 * `properties.ts` is the table everything else reads -- every property a
 * terminal can express, what it starts as, and whether it inherits. The layout
 * engine, invalidation, and animation all ask it rather than carrying lists of
 * their own, so a property is added in one place. `selector.ts`,
 * `stylesheet.ts`, and `cascade.ts` are the rest: what a rule matches, where it
 * sits, and which declaration wins.
 *
 * `easing.ts`, `interpolate.ts` and `animate.ts` are the animation: a timing
 * function, what a value is part way between two of itself, and what is on
 * screen between two styles. The first two are pure and the third takes a clock,
 * which is why the frame loop passes one in.
 *
 * ```js
 * import { Cascade, parseStylesheet } from '@ttylabs/sigil/style';
 *
 * const cascade = new Cascade([parseStylesheet('.panel:focus > text { color: cyan }')]);
 * cascade.resolve(node, { parent: parentStyle, props: { padding: '1' } });
 * ```
 */

export {
  type AliasName,
  type AlignContent,
  type AnimationDirection,
  type AnimationFillMode,
  type AlignItems,
  type AlignSelf,
  type BoxSizing,
  type BorderStyle,
  type Display,
  type FlexDirection,
  type FlexWrap,
  type Interpolation,
  type JustifyContent,
  type Overflow,
  type Position,
  type PropertyName,
  type Style,
  type TextAlign,
  type TextOverflow,
  type TextTransform,
  type TransitionProperty,
  type Visibility,
  type WhiteSpace,
} from './properties.js';
export {
  Cascade,
  type CascadeResult,
  type Matched,
  type PropValues,
  type ResolveOptions,
  applyProps,
} from './cascade.js';
export { colorRgb, paletteRgb, quantizeColor } from './degrade.js';
export { type Easing, type StepPosition } from './easing.js';
export {
  type GradientBorder,
  type GradientBoxOptions,
  type GradientOptions,
  type GradientStop,
  gradient,
  gradientBox,
  gradientColors,
} from './gradient.js';
export { type ReducedMotion } from './motion.js';
export { type OutputLevel, setQuiet, resolveOutput } from './output.js';
export { type ColorScheme, forcedScheme, schemeFromEnv, schemeFromTerminalEnv } from './scheme.js';
export { type Dirty, type StyleTarget, type Update, Restyler } from './invalidate.js';
export {
  type Combinator,
  type Compound,
  type Selector,
  type Simple,
  type Specificity,
  type Step,
  type StyleNode,
  type StyleState,
} from './selector.js';
export { type ShorthandName } from './shorthand.js';
export {
  type Keyframe,
  type Keyframes,
  type Layer,
  type MediaCondition,
  type MediaContext,
  type MediaFeature,
  type MediaQuery,
  type MediaQueryList,
  type Origin,
  type Rule,
  type RuleDeclaration,
  type Stylesheet,
  type StylesheetOptions,
  DEFAULT_MEDIA,
  parseStylesheet,
} from './stylesheet.js';
export { type Length, StyleError } from './value.js';
export { declare, type Declarations } from './declare.js';
export { UTILITY_CSS } from './utilities.js';
import { parseStylesheet, type Stylesheet } from './stylesheet.js';
import { UTILITY_CSS } from './utilities.js';

/** Parsed on the first ask and kept, the way `frameworkSheet()` keeps its own. */
let utility: Stylesheet | undefined;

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
export function utilitySheet(): Stylesheet {
  utility ??= parseStylesheet(UTILITY_CSS);
  return utility;
}
