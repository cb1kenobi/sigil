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
import { $ as Selector, A as applyProps, B as Origin, C as quantizeColor, Ct as Style, D as Matched, Dt as TransitionProperty, E as CascadeResult, Et as TextTransform, F as MediaCondition, Ft as StepPosition, G as parseStylesheet, H as RuleDeclaration, I as MediaContext, J as schemeFromEnv, K as ColorScheme, L as MediaFeature, M as Keyframe, Mt as Length, N as Keyframes, Nt as StyleError, O as PropValues, Ot as Visibility, P as Layer, Pt as Easing, Q as Compound, R as MediaQuery, S as colorRgb, St as PropertyName, T as Cascade, Tt as TextOverflow, U as Stylesheet, V as Rule, W as StylesheetOptions, X as ReducedMotion, Y as schemeFromTerminalEnv, Z as Combinator, _ as GradientOptions, _t as JustifyContent, at as AliasName, b as gradientBox, c as Restyler, ct as AlignSelf, d as OutputLevel, dt as BorderStyle, et as Simple, ft as BoxSizing, g as GradientBoxOptions, gt as Interpolation, h as GradientBorder, ht as FlexWrap, i as declare, it as StyleState, j as DEFAULT_MEDIA, k as ResolveOptions, kt as WhiteSpace, l as StyleTarget, lt as AnimationDirection, m as setQuiet, mt as FlexDirection, n as UTILITY_CSS, nt as Step, o as ShorthandName, ot as AlignContent, p as resolveOutput, pt as Display, q as forcedScheme, r as Declarations, rt as StyleNode, s as Dirty, st as AlignItems, t as utilitySheet, tt as Specificity, u as Update, ut as AnimationFillMode, v as GradientStop, vt as Overflow, w as paletteRgb, wt as TextAlign, x as gradientColors, xt as Position, y as gradient, z as MediaQueryList } from "./index-bff6fc29.mjs";
export { type AliasName, type AlignContent, type AlignItems, type AlignSelf, type AnimationDirection, type AnimationFillMode, type BorderStyle, type BoxSizing, Cascade, type CascadeResult, type ColorScheme, type Combinator, type Compound, DEFAULT_MEDIA, type Declarations, type Dirty, type Display, type Easing, type FlexDirection, type FlexWrap, type GradientBorder, type GradientBoxOptions, type GradientOptions, type GradientStop, type Interpolation, type JustifyContent, type Keyframe, type Keyframes, type Layer, type Length, type Matched, type MediaCondition, type MediaContext, type MediaFeature, type MediaQuery, type MediaQueryList, type Origin, type OutputLevel, type Overflow, type Position, type PropValues, type PropertyName, type ReducedMotion, type ResolveOptions, Restyler, type Rule, type RuleDeclaration, type Selector, type ShorthandName, type Simple, type Specificity, type Step, type StepPosition, type Style, StyleError, type StyleNode, type StyleState, type StyleTarget, type Stylesheet, type StylesheetOptions, type TextAlign, type TextOverflow, type TextTransform, type TransitionProperty, UTILITY_CSS, type Update, type Visibility, type WhiteSpace, applyProps, colorRgb, declare, forcedScheme, gradient, gradientBox, gradientColors, paletteRgb, parseStylesheet, quantizeColor, resolveOutput, schemeFromEnv, schemeFromTerminalEnv, setQuiet, utilitySheet };