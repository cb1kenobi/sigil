import { type Color, DEFAULT_COLOR } from '../canvas/style.js';
import { escapeControls } from '../util/escape-controls.js';
import { type Easing, LINEAR, parseEasing } from './easing.js';
import {
  AUTO,
  cells,
  type Length,
  NONE,
  parseBoolean,
  parseColor,
  parseCount,
  parseFactor,
  parseInteger,
  parseIterations,
  parseKeyword,
  parseLength,
  parseTime,
  StyleError,
} from './value.js';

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

export type Display = 'flex' | 'none';
/**
 * Which way a flex container lays its children out: along a row or down a column, either one
 * reversed.
 */
export type FlexDirection = 'row' | 'row-reverse' | 'column' | 'column-reverse';
/** Whether a flex container keeps its children on one line or wraps them onto more. */
export type FlexWrap = 'nowrap' | 'wrap' | 'wrap-reverse';
/** How a flex container distributes its children along the main axis. */
export type JustifyContent =
  | 'flex-start'
  | 'flex-end'
  | 'center'
  | 'space-between'
  | 'space-around'
  | 'space-evenly';
/** How a flex container places its children on the cross axis. */
export type AlignItems = 'flex-start' | 'flex-end' | 'center' | 'stretch';
/** How a wrapping flex container distributes its lines along the cross axis. */
export type AlignContent =
  | 'flex-start'
  | 'flex-end'
  | 'center'
  | 'stretch'
  | 'space-between'
  | 'space-around';
/**
 * Whether `width` and `height` count the padding and border (`border-box`, the default here) or
 * only the content.
 */
export type BoxSizing = 'border-box' | 'content-box';
/** Whether an element is drawn; a hidden one still takes up its space. */
export type Visibility = 'visible' | 'hidden';
/** One child's own `align-items`, or `auto` to take its container's. */
export type AlignSelf = AlignItems | 'auto';
/**
 * How an element is placed, where `static` stays in the flow, `relative` is offset from where the
 * flow put it, and `absolute` and `fixed` leave the flow.
 */
export type Position = 'absolute' | 'fixed' | 'relative' | 'static';
/**
 * Whether a box clips what its children draw, and so may be scrolled, which every value but
 * `visible` does.
 */
export type Overflow = 'visible' | 'hidden' | 'scroll' | 'auto';
/** Where a text's lines sit inside the box that holds it. */
export type TextAlign = 'left' | 'center' | 'right';
/** A change of case applied to a text as it is drawn. */
export type TextTransform = 'none' | 'uppercase' | 'lowercase' | 'capitalize';
/**
 * Whether a text wraps, where `normal` does and `pre` and `nowrap` keep every space and break only
 * at a newline.
 */
export type WhiteSpace = 'normal' | 'pre' | 'nowrap';
/**
 * How a line too wide for its box is cut: clipped, or marked with an ellipsis at its end, start or
 * middle.
 */
export type TextOverflow = 'clip' | 'ellipsis' | 'ellipsis-start' | 'ellipsis-middle';
/**
 * Which way an animation plays through its keyframes, and whether it turns around on each
 * iteration.
 */
export type AnimationDirection = 'alternate' | 'alternate-reverse' | 'normal' | 'reverse';
/** Whether an animation's first or last keyframe applies outside the time it runs. */
export type AnimationFillMode = 'backwards' | 'both' | 'forwards' | 'none';

/**
 * Which properties a transition watches: a list, or every animatable one.
 *
 * `'all'` is a keyword rather than the full list because the two mean different
 * things the day a property is added -- `all` picks it up and a list written out
 * at parse time would not -- and because what a style reports back should be
 * what the author wrote. `none` is the empty list, which needs no keyword: a
 * transition that watches nothing is a transition over no properties.
 */
export type TransitionProperty = readonly PropertyName[] | 'all';

/**
 * A border's character set, rather than a rendering mode.
 *
 * This is the one place the property set is terminal-shaped rather than
 * CSS-shaped: `solid` and `dashed` mean nothing here, and which box-drawing
 * characters to use means everything. `ascii` is the fallback for a terminal
 * that cannot be trusted with anything else.
 */
export type BorderStyle = 'none' | 'single' | 'double' | 'round' | 'bold' | 'ascii';

/** Every property, in the order they are documented. */
export interface Style {
  // layout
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

  // box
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

  // position
  position: Position;
  top: Length;
  right: Length;
  bottom: Length;
  left: Length;
  zIndex: number;
  overflow: Overflow;
  visibility: Visibility;

  // text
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

  // animation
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
export type PropertyName = keyof Style;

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

/**
 * A boolean property, read with the same vocabulary the parser's `bool` type
 * uses -- `yes`, `on`, `1`, and an empty string all mean what they mean there.
 * A second, narrower spelling of the same idea is how two parts of one library
 * come to disagree about what `on` means.
 */
/**
 * The properties `flag()` built, collected as the table is built.
 *
 * Derived rather than listed, for the reason `COLOR_PROPERTIES` is: a hand-
 * written list is a second list to keep in agreement, and an eighth attribute
 * that it missed would parse and cascade and then quietly skip degradation.
 * `flag()` is used for the terminal's attributes and for nothing else, so what
 * it was asked to build is the answer.
 */
const ATTRIBUTE_NAMES = new Set<string>();

const flag = (name: string) => {
  ATTRIBUTE_NAMES.add(name);
  return (input: string) => parseBoolean(input, name);
};

/**
 * A property whose value is one of a fixed set of keywords.
 *
 * The set lives on the definition rather than only inside the parser's closure.
 * In the closure it was unreachable, so the table could say whether a string is
 * accepted but not what the property accepts -- and anything needing to
 * enumerate them, the utility generator above all, had to carry a second copy of
 * all sixteen lists and go quietly out of date. One list, read by the parser and
 * by everything else.
 *
 * @param keywords - What the property accepts.
 * @param initial - What it starts as.
 * @param name - The CSS spelling, for the message.
 * @param inherits - Whether a child takes it from its parent.
 * @returns The definition.
 */
function fromKeywords<T extends string>(
  keywords: readonly T[],
  initial: T,
  name: string,
  inherits = false
): { inherits: boolean; initial: T; keywords: readonly T[]; parse: (input: string) => T } {
  // frozen, for the reason the table's own entry gives about initial values:
  // `Object.freeze` on the definition freezes the slot, not the array in it, and
  // `parseKeyword` closes over this same array -- so a push onto it would make
  // `display: grid` parse
  const frozen = Object.freeze([...keywords]);
  return {
    inherits,
    initial,
    keywords: frozen,
    parse: (input) => parseKeyword(input, frozen, name),
  };
}

/**
 * What `position` accepts, named because two readers share it: `parse()` closes
 * over it and the utility generator reads it off the table. Frozen for the
 * reason `fromKeywords()` freezes its own -- a push onto it would make a
 * keyword parse that the engine cannot honour.
 */
const POSITIONS = Object.freeze(['static', 'relative', 'absolute', 'fixed'] as const);

/** A transition that watches nothing, which is what `transition-property: none` is. */
const NO_PROPERTIES: readonly PropertyName[] = Object.freeze([]);

/**
 * Every property list ever parsed, by the resolved names it came to.
 *
 * Interned for the reason `easing.ts` interns its curves: `difference()` asks
 * whether two resolved styles disagree about a property and does it with `===`
 * plus one branch for `Length`, so a value type that is neither a primitive nor
 * a `Length` has to compare by identity or that function grows a third branch
 * and a list to keep in agreement. Two rules writing `transition-property:
 * width` get the same array.
 */
const PROPERTY_LISTS = new Map<string, readonly PropertyName[]>([['', NO_PROPERTIES]]);

/**
 * Reads which properties a transition watches.
 *
 * A property that cannot animate is **refused** rather than accepted and
 * skipped, which is the rule a keyword the engine ignores already follows: a
 * `transition-property: transition-duration` that parsed and did nothing is a
 * declaration whose author has no way to find out it was wrong.
 *
 * @param input - The source text.
 * @returns The list, interned, or `'all'`.
 */
function parseTransitionProperty(input: string): TransitionProperty {
  const text = input.trim();
  if (text.toLowerCase() === 'all') {
    return 'all';
  }
  if (text.toLowerCase() === 'none') {
    return NO_PROPERTIES;
  }

  const names: PropertyName[] = [];
  for (const piece of text.split(',')) {
    const part = piece.trim();
    if (part === '') {
      throw new StyleError(
        `Invalid transition-property "${escapeControls(input)}": an empty name in the list`
      );
    }
    // every longhand the name covers, so `transition-property: padding` watches
    // all four edges and `font-weight` watches `bold` and `dim`. A shorthand is
    // the spelling an author reaches for and expanding it here is the only place
    // that can know what it covers
    const longhands = propertyLonghands(part) ?? shorthandLonghandsOf(part);
    if (!longhands) {
      throw new StyleError(
        `Invalid transition-property "${escapeControls(part)}": no such property`
      );
    }
    for (const name of longhands) {
      if (INTERPOLATION.get(name) === 'none') {
        throw new StyleError(
          `Invalid transition-property "${escapeControls(part)}": "${kebab(name)}" is not a property that animates`
        );
      }
      if (!names.includes(name)) {
        names.push(name);
      }
    }
  }

  const key = names.join(',');
  const already = PROPERTY_LISTS.get(key);
  if (already) {
    return already;
  }
  const frozen = Object.freeze(names);
  PROPERTY_LISTS.set(key, frozen);
  return frozen;
}

/**
 * The longhands a shorthand covers, asked without importing `shorthand.ts`.
 *
 * That module imports this one -- it reads `PROPERTIES[property].parse` to do the
 * expanding -- so the dependency has to go the other way, and a lazy `import()`
 * is not available to a synchronous parser. The hook is filled in by
 * `shorthand.ts` at load, which is the one place that knows the answer.
 */
let shorthandLonghandsOf: (name: string) => readonly PropertyName[] | undefined = () => undefined;

/**
 * Tells this module how to expand a shorthand name.
 *
 * @param lookup - What `shorthand.ts` knows.
 */
export function registerShorthandLookup(
  lookup: (name: string) => readonly PropertyName[] | undefined
): void {
  shorthandLonghandsOf = lookup;
}

/** A keyframes name: an identifier, or the keyword that means there is no animation. */
const NAME_RE = /^[A-Za-z_][\w-]*$/;

/**
 * Reads an animation name.
 *
 * Case-sensitive, which is the rule this grammar already follows for a class and
 * an id: a keyframes name is a name somebody chose rather than a CSS keyword. So
 * `none` is the keyword and `None` is a name, and `@keyframes None` is findable.
 *
 * @param input - The source text.
 * @returns The name, or `'none'`.
 */
function parseAnimationName(input: string): string {
  const text = input.trim();
  if (text === 'none') {
    return 'none';
  }
  if (!NAME_RE.test(text)) {
    throw new StyleError(
      `Invalid animation-name "${escapeControls(input)}": expected an identifier, or none for no animation`
    );
  }
  return text;
}

/** The table. */
export const PROPERTIES: { readonly [K in PropertyName]: Definition<K> } = {
  display: fromKeywords(['flex', 'none'] as const, 'flex', 'display', false),
  flexDirection: fromKeywords(
    ['row', 'row-reverse', 'column', 'column-reverse'] as const,
    'row',
    'flex-direction',
    false
  ),
  flexGrow: { inherits: false, initial: 0, parse: (v) => parseFactor(v, 'flex-grow') },
  flexShrink: { inherits: false, initial: 1, parse: (v) => parseFactor(v, 'flex-shrink') },
  flexBasis: { inherits: false, initial: AUTO, parse: parseLength },
  flexWrap: fromKeywords(['nowrap', 'wrap', 'wrap-reverse'] as const, 'nowrap', 'flex-wrap', false),
  justifyContent: fromKeywords(
    ['flex-start', 'flex-end', 'center', 'space-between', 'space-around', 'space-evenly'] as const,
    'flex-start',
    'justify-content',
    false
  ),
  alignItems: fromKeywords(
    ['flex-start', 'flex-end', 'center', 'stretch'] as const,
    'stretch',
    'align-items',
    false
  ),
  alignSelf: fromKeywords(
    ['auto', 'flex-start', 'flex-end', 'center', 'stretch'] as const,
    'auto',
    'align-self',
    false
  ),
  alignContent: fromKeywords(
    ['flex-start', 'flex-end', 'center', 'stretch', 'space-between', 'space-around'] as const,
    'stretch',
    'align-content',
    false
  ),
  order: { inherits: false, initial: 0, parse: (v) => parseInteger(v, 'order') },
  rowGap: { inherits: false, initial: 0, parse: (v) => parseCount(v, 'row-gap') },
  columnGap: { inherits: false, initial: 0, parse: (v) => parseCount(v, 'column-gap') },

  // `border-box` rather than CSS's `content-box`. In a terminal, `width: 20`
  // meaning "twenty columns on screen" is what everybody means; having a border
  // silently make the box twenty-two wide is the surprise, not the convenience
  boxSizing: fromKeywords(
    ['border-box', 'content-box'] as const,
    'border-box',
    'box-sizing',
    false
  ),
  width: { inherits: false, initial: AUTO, parse: parseLength },
  height: { inherits: false, initial: AUTO, parse: parseLength },
  // `auto` rather than CSS 2.1's `0`, matching CSS Sizing 3: a flex item's
  // automatic minimum size is its min-content size, which is what stops text
  // shrinking past its longest word
  minWidth: { inherits: false, initial: AUTO, parse: parseLength },
  minHeight: { inherits: false, initial: AUTO, parse: parseLength },
  // `none`, not `auto`. "No maximum" and "size to content" are different
  // questions, and one sentinel for both makes `max-width: none` unwritable
  maxWidth: { inherits: false, initial: NONE, parse: (v) => parseLength(v, { none: true }) },
  maxHeight: { inherits: false, initial: NONE, parse: (v) => parseLength(v, { none: true }) },
  paddingTop: { inherits: false, initial: 0, parse: (v) => parseCount(v, 'padding-top') },
  paddingRight: { inherits: false, initial: 0, parse: (v) => parseCount(v, 'padding-right') },
  paddingBottom: { inherits: false, initial: 0, parse: (v) => parseCount(v, 'padding-bottom') },
  paddingLeft: { inherits: false, initial: 0, parse: (v) => parseCount(v, 'padding-left') },
  // margins take a length rather than a count, because `auto` is how a box is
  // centered and how it is pushed to one end -- the one place a negative or
  // automatic value earns itself
  marginTop: { inherits: false, initial: cells(0), parse: parseLength },
  marginRight: { inherits: false, initial: cells(0), parse: parseLength },
  marginBottom: { inherits: false, initial: cells(0), parse: parseLength },
  marginLeft: { inherits: false, initial: cells(0), parse: parseLength },
  borderStyle: fromKeywords(
    ['none', 'single', 'double', 'round', 'bold', 'ascii'] as const,
    'none',
    'border-style',
    false
  ),
  borderColor: { inherits: false, initial: DEFAULT_COLOR, parse: parseColor },

  // `static` rather than `relative`, and the difference is not cosmetic twice
  // over. Only a positioned ancestor is a containing block, so defaulting to
  // `relative` would make every box in the tree an anchor an `absolute`
  // descendant stops at -- and the insets are read only on a positioned box, so
  // it would also make every stray `top` in a stylesheet move something.
  //
  // `absolute` used to be refused here, and the reason was that a keyword which
  // parses and does nothing is worse than one that does not exist. That was
  // true for as long as there was no out-of-flow engine; there is one now, so
  // the keyword is back -- along with `fixed`, whose containing block is the
  // canvas rather than an ancestor. The rule it was refused under is the same
  // rule that admits it: what the engine honours is what the table offers,
  // which is also what the utility generator builds a rule per entry from
  position: fromKeywords(POSITIONS, 'static', 'position', false),
  // read only where `position` is not `static`, which is CSS and cannot be
  // checked here: `position` may be set by a different rule in a different
  // sheet, and a declaration is parsed on its own
  top: { inherits: false, initial: AUTO, parse: parseLength },
  right: { inherits: false, initial: AUTO, parse: parseLength },
  bottom: { inherits: false, initial: AUTO, parse: parseLength },
  left: { inherits: false, initial: AUTO, parse: parseLength },
  zIndex: {
    inherits: false,
    initial: 0,
    // `0` rather than CSS's `auto`. `auto` means "do not establish a stacking
    // context", which matters when contexts nest; the paint order here is flat
    // enough that the distinction has nothing to bite on yet
    parse: (v) => parseInteger(v, 'z-index'),
  },
  overflow: fromKeywords(
    ['visible', 'hidden', 'scroll', 'auto'] as const,
    'visible',
    'overflow',
    false
  ),
  // different from `display: none`: this one still takes its space
  visibility: fromKeywords(['visible', 'hidden'] as const, 'visible', 'visibility', true),

  color: { inherits: true, initial: DEFAULT_COLOR, parse: parseColor },
  // not inherited, as in CSS. A container's background showing through its
  // children is paint order, not the cascade -- pushing the value down would make
  // every descendant *own* that colour, which is a different thing entirely
  backgroundColor: { inherits: false, initial: DEFAULT_COLOR, parse: parseColor },
  bold: { inherits: true, initial: false, parse: flag('bold') },
  dim: { inherits: true, initial: false, parse: flag('dim') },
  italic: { inherits: true, initial: false, parse: flag('italic') },
  underline: { inherits: true, initial: false, parse: flag('underline') },
  strikethrough: { inherits: true, initial: false, parse: flag('strikethrough') },
  overline: { inherits: true, initial: false, parse: flag('overline') },
  inverse: { inherits: true, initial: false, parse: flag('inverse') },
  textAlign: fromKeywords(['left', 'center', 'right'] as const, 'left', 'text-align', true),
  textTransform: fromKeywords(
    ['none', 'uppercase', 'lowercase', 'capitalize'] as const,
    'none',
    'text-transform',
    true
  ),
  // not inherited, as in CSS: it only means anything on the box doing the
  // clipping, which for a line of text is the text's own box. A container
  // setting it would otherwise silently cut every descendant
  textOverflow: fromKeywords(
    ['clip', 'ellipsis', 'ellipsis-start', 'ellipsis-middle'] as const,
    'clip',
    'text-overflow',
    false
  ),
  whiteSpace: fromKeywords(['normal', 'pre', 'nowrap'] as const, 'normal', 'white-space', true),

  // the animation properties do not inherit, as in CSS. The temptation is to
  // make them inherit so that `.panel { transition: color 200ms }` covers the
  // text inside it -- which matters more here than in a browser, because an
  // animated value is presented on the element that animates and is not
  // inherited (see `animate.ts`). It is refused anyway: a surprise transition on
  // every descendant is still a surprise, and a divergence from CSS costs
  // everyone's intuition. The spelling for a subtree is a selector that covers
  // it, and because the *base* value still inherits, every element covered
  // starts at the same moment and stays in lockstep
  transitionProperty: {
    inherits: false,
    initial: NO_PROPERTIES,
    parse: parseTransitionProperty,
  },
  transitionDuration: {
    inherits: false,
    initial: 0,
    parse: (v) => parseTime(v, 'transition-duration'),
  },
  transitionTimingFunction: { inherits: false, initial: LINEAR, parse: parseEasing },
  // a negative delay is meaningful on a transition the way it is on an
  // animation: it starts the clock partway in, so the first frame is already
  // underway. CSS allows it on both and refuses a negative *duration* on either
  transitionDelay: {
    inherits: false,
    initial: 0,
    parse: (v) => parseTime(v, 'transition-delay', { negative: true }),
  },
  animationName: { inherits: false, initial: 'none', parse: parseAnimationName },
  animationDuration: {
    inherits: false,
    initial: 0,
    parse: (v) => parseTime(v, 'animation-duration'),
  },
  animationTimingFunction: { inherits: false, initial: LINEAR, parse: parseEasing },
  animationDelay: {
    inherits: false,
    initial: 0,
    parse: (v) => parseTime(v, 'animation-delay', { negative: true }),
  },
  animationIterationCount: {
    inherits: false,
    initial: 1,
    parse: (v) => parseIterations(v, 'animation-iteration-count'),
  },
  animationDirection: fromKeywords(
    ['normal', 'reverse', 'alternate', 'alternate-reverse'] as const,
    'normal',
    'animation-direction',
    false
  ),
  animationFillMode: fromKeywords(
    ['none', 'forwards', 'backwards', 'both'] as const,
    'none',
    'animation-fill-mode',
    false
  ),
};

// the definitions and the table are frozen too. The initial values already were,
// and leaving the slots holding them writable is the same TypeScript fiction one
// level up: `PROPERTIES.width.initial = cells(7)` changed what `declare()`
// returns for every style in the process
for (const definition of Object.values(PROPERTIES)) {
  Object.freeze(definition);
}
Object.freeze(PROPERTIES);

/** Every property name, for anything that has to walk the whole set. */
export const PROPERTY_NAMES: readonly PropertyName[] = Object.keys(PROPERTIES) as PropertyName[];

/** The properties a child takes from its parent when nothing else says otherwise. */
export const INHERITED: readonly PropertyName[] = PROPERTY_NAMES.filter(
  (name) => PROPERTIES[name].inherits
);

/**
 * The properties a change to which can move a box.
 *
 * The one piece of knowledge about the property set that cannot be derived from
 * the definitions: the table knows what `white-space` accepts and cannot know
 * that changing it re-wraps text. It sits here rather than in the invalidator so
 * that it is next to the table a property is added to, and
 * `properties.test.ts` checks that every property is classified one way or the
 * other -- a property nobody classified would default to paint-only and move a
 * box without anything re-laying it out, which is a frame that is simply wrong.
 *
 * Three that surprise people, and why each is here:
 *
 * - `borderStyle`, because a border takes a cell on each edge. The *colour* does
 *   not, so `borderColor` is paint.
 * - `textTransform` and `whiteSpace`, because both change how wide a text
 *   measures -- uppercasing is not width-preserving outside ASCII, and wrapping
 *   is the whole question `measure()` answers.
 *
 * And one that surprises people the other way: `visibility` is paint-only,
 * because hidden content still takes its space. That is the layout engine's own
 * recorded decision, not a shortcut taken here.
 */
export const LAYOUT_PROPERTIES: ReadonlySet<PropertyName> = new Set([
  'display',
  'flexDirection',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'flexWrap',
  'justifyContent',
  'alignItems',
  'alignSelf',
  'alignContent',
  'order',
  'rowGap',
  'columnGap',
  'boxSizing',
  'width',
  'height',
  'minWidth',
  'minHeight',
  'maxWidth',
  'maxHeight',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'borderStyle',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'textTransform',
  'whiteSpace',
]);

/**
 * The properties that hold a colour, read off the table the way `INHERITED` is.
 *
 * Degradation walks these, and a hand-written list of them would be a second
 * list to keep in agreement: a fourth colour property would parse and cascade
 * and then quietly skip degradation, which is a wrong colour on screen with
 * nothing to point at. `properties.test.ts` checks the derivation against the
 * initial value, since `DEFAULT_COLOR` is a value no other numeric property has.
 */
export const COLOR_PROPERTIES: readonly PropertyName[] = PROPERTY_NAMES.filter(
  (name) => PROPERTIES[name].parse === parseColor
);

/**
 * The properties that hold one of the terminal's own attributes.
 *
 * `bold`, `dim`, `italic`, `underline`, `strikethrough`, `overline`, `inverse`
 * -- the seven a cell can wear. Read off the table the way `COLOR_PROPERTIES`
 * is, and for the same reason.
 */
export const ATTRIBUTE_PROPERTIES: readonly PropertyName[] = PROPERTY_NAMES.filter((name) =>
  ATTRIBUTE_NAMES.has(name)
);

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
export type Interpolation = 'color' | 'discrete' | 'integer' | 'length' | 'none' | 'number';

/**
 * The properties whose numbers are allowed to be fractional, and the ones whose
 * numbers are not a value to interpolate at all.
 *
 * Everything else is derived, which is the rule `COLOR_PROPERTIES` and
 * `ATTRIBUTE_PROPERTIES` already follow: a hand-written classification of
 * fifty-five properties is a second list to keep in agreement, and the one it
 * would disagree with is the table. So the shape of the *initial value* answers
 * it -- a `Length` interpolates as a length, a colour as a colour, a number as a
 * whole number, and a keyword or a flag snaps -- and the exceptions are named
 * here because nothing about the value says them.
 *
 * `properties.test.ts` checks the derivation both ways: a property classified
 * `integer` has to refuse `0.5` and one classified `number` has to accept it,
 * which is a fact about the parsers rather than about this table, so a
 * fractional property added without being named here fails rather than being
 * silently rounded on every frame.
 */
const INTERPOLATION_EXCEPTIONS: Partial<Record<PropertyName, Interpolation>> = {
  // ratios rather than lengths: the cells they resolve to are whole even when
  // the ratio is not
  flexGrow: 'number',
  flexShrink: 'number',
  // the animation properties are not animatable, which is CSS and is also the
  // only answer that terminates: a transition whose own duration was in flight
  // would be asking what the duration is in order to find out what it is
  animationDelay: 'none',
  animationDirection: 'none',
  animationDuration: 'none',
  animationFillMode: 'none',
  animationIterationCount: 'none',
  animationName: 'none',
  animationTimingFunction: 'none',
  transitionDelay: 'none',
  transitionDuration: 'none',
  transitionProperty: 'none',
  transitionTimingFunction: 'none',
};

/** How each property interpolates, for every property there is. */
export const INTERPOLATION: ReadonlyMap<PropertyName, Interpolation> = new Map(
  PROPERTY_NAMES.map((name): [PropertyName, Interpolation] => {
    const named = INTERPOLATION_EXCEPTIONS[name];
    if (named) {
      return [name, named];
    }
    if ((COLOR_PROPERTIES as readonly string[]).includes(name)) {
      return [name, 'color'];
    }
    const initial = PROPERTIES[name].initial as unknown;
    if (typeof initial === 'object' && initial !== null && 'type' in initial) {
      return [name, 'length'];
    }
    return [name, typeof initial === 'number' ? 'integer' : 'discrete'];
  })
);

/** Every property a `transition-property: all` watches. */
export const ANIMATABLE_PROPERTIES: readonly PropertyName[] = PROPERTY_NAMES.filter(
  (name) => INTERPOLATION.get(name) !== 'none'
);

/**
 * `font-weight: bold` is the spelling people reach for, and `bold: true` is the
 * property. Rather than refuse the familiar one, these map onto it.
 */
const WEIGHT_TO_FLAG: Record<string, PropertyName> = {
  __proto__: null,
  bold: 'bold',
  dim: 'dim',
} as unknown as Record<string, PropertyName>;

/**
 * An alias: the longhands it sets, and how it reads a value into them. A plain
 * string is the ordinary case, where one CSS name is one property.
 *
 * The longhand list travels with the reader for the reason the shorthand table
 * gives -- `font-weight: inherit` has to reach `bold` and `dim` with no value
 * for either parser to read.
 */
type Alias =
  | PropertyName
  | {
      readonly expand: (value: string) => [PropertyName, string][];
      readonly longhands: readonly PropertyName[];
    };

/** Builds one multi-longhand alias entry. */
function alias(
  longhands: readonly PropertyName[],
  expand: (value: string) => [PropertyName, string][]
): Alias {
  return { expand, longhands };
}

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
export type AliasName = 'font-style' | 'font-weight' | 'text-decoration';

const ALIASES = {
  'font-weight': alias(['bold', 'dim'], (value: string) => {
    const key = value.trim().toLowerCase();
    if (key === 'normal') {
      return [
        ['bold', 'false'],
        ['dim', 'false'],
      ];
    }
    const flagName = Object.hasOwn(WEIGHT_TO_FLAG, key) ? WEIGHT_TO_FLAG[key] : undefined;
    if (!flagName) {
      throw new StyleError(
        `Invalid font-weight "${escapeControls(value)}": a terminal has bold, dim, and normal, and no axis between them`
      );
    }
    // one CSS property over two longhands, so it has to reset the other -- the
    // same rule `border` and `flex-flow` follow. `font-weight: normal` did and
    // `font-weight: bold` did not
    return flagName === 'bold'
      ? [
          ['bold', 'true'],
          ['dim', 'false'],
        ]
      : [
          ['bold', 'false'],
          ['dim', 'true'],
        ];
  }),
  'font-style': alias(['italic'], (value: string) => {
    const key = value.trim().toLowerCase();
    if (key === 'normal') {
      return [['italic', 'false']];
    }
    if (key === 'italic' || key === 'oblique') {
      return [['italic', 'true']];
    }
    throw new StyleError(
      `Invalid font-style "${escapeControls(value)}": expected normal or italic`
    );
  }),
  'text-decoration': alias(['underline', 'strikethrough', 'overline'], (value: string) => {
    const wanted = new Set(value.trim().toLowerCase().split(/\s+/));
    const known: [PropertyName, string][] = [
      ['underline', String(wanted.has('underline'))],
      ['strikethrough', String(wanted.has('line-through') || wanted.has('strikethrough'))],
      ['overline', String(wanted.has('overline'))],
    ];
    for (const word of wanted) {
      if (!['none', 'underline', 'line-through', 'strikethrough', 'overline'].includes(word)) {
        throw new StyleError(`Invalid text-decoration "${escapeControls(value)}"`);
      }
    }
    return known;
  }),
} satisfies { readonly [K in AliasName]: Alias };

// null-prototype, for the reason AGENTS.md gives under Conventions: on a plain
// object `constructor` and `toString` read back truthy and answer a lookup
// nothing declared, so `isKnownProperty('constructor')` was true and
// `declare({ constructor: 'red' })` was a TypeError rather than an error
// anybody could act on. Set here rather than as a `__proto__` key in the
// literal, because that key costs the literal its keys -- which is what checks
// `AliasName`
Object.setPrototypeOf(ALIASES, null);

/**
 * Whether a name is a property this table holds, in either spelling and in any
 * case.
 *
 * @param name - The property name.
 * @returns Whether it is known.
 */
export function isProperty(name: string): boolean {
  return aliasFor(name) !== undefined || resolveName(name) !== undefined;
}

/**
 * The alias entry for a name, in either spelling.
 *
 * `fontWeight` is how a props object spells it and `font-weight` is how a
 * stylesheet does; both are written, so both resolve. `Object.hasOwn` rather
 * than `in`, for the reason the registries give.
 *
 * @param name - The property name.
 * @returns The alias, if there is one.
 */
function aliasFor(name: string): Alias | undefined {
  const trimmed = name.trim();
  for (const candidate of [trimmed.toLowerCase(), kebab(trimmed).toLowerCase()]) {
    if (Object.hasOwn(ALIASES, candidate)) {
      return ALIASES[candidate];
    }
  }
  return undefined;
}

/**
 * The property a name refers to, in either spelling and any case.
 *
 * Both spellings, because both are written: `background-color` in a stylesheet
 * and `backgroundColor` in a props object. Lowercasing first is what a
 * case-insensitive kebab lookup needs and is exactly what destroys the camelCase
 * one, so the two are tried separately rather than funnelled through one
 * normalization that cannot serve both.
 *
 * @param name - The property name.
 * @returns The property, or `undefined` if there is no such thing.
 */
function resolveName(name: string): PropertyName | undefined {
  // `has()` as well as `get()`, because "no such property" is an answer worth
  // remembering and it is spelled `undefined`
  const memo = RESOLVED_NAMES.get(name);
  if (memo !== undefined || RESOLVED_NAMES.has(name)) {
    return memo;
  }
  const answer = resolveNameUncached(name);
  RESOLVED_NAMES.set(name, answer);
  return answer;
}

/**
 * What `resolveName()` has already been asked.
 *
 * The lookup is two regex replaces, a lowercase and an array, and it is made
 * once per declaration per element -- so a table asks it several thousand times
 * for a few dozen distinct strings. Memoising it took a two-hundred-row table
 * from 5.4ms to 4.7ms.
 *
 * Never evicted, for the reason `degrade.ts`'s colour memo is not: what reaches
 * it is a property name somebody *declared*, of which an app has a few dozen,
 * and one that names nothing is an error rather than an entry that keeps being
 * added. Keyed on the string as written rather than trimmed, so that the memo
 * cannot disagree with the function about what it was asked.
 */
const RESOLVED_NAMES = new Map<string, PropertyName | undefined>();

function resolveNameUncached(name: string): PropertyName | undefined {
  const trimmed = name.trim();

  // as written first, which is what keeps `backgroundColor` working; then
  // lowercased, which is what a case-insensitive kebab lookup needs and exactly
  // what would destroy the camelCase one. `Object.hasOwn` rather than `in`,
  // because `constructor` and `toString` are truthy on a plain object
  for (const candidate of [camel(trimmed), camel(trimmed.toLowerCase())] as PropertyName[]) {
    if (Object.hasOwn(PROPERTIES, candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/** `background-color` -> `backgroundColor`. */
function camel(name: string): string {
  return name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/**
 * `backgroundColor` -> `background-color`, for messages and for the reverse map.
 *
 * Takes any name rather than a `PropertyName`, because the two callers that
 * matter cannot supply one: a message names whatever it was handed, and
 * `isProperty()` is true of the aliases as well as the longhands, so it narrows
 * to nothing. The body never needed one -- it lowercases capitals, so a name
 * already written in kebab passes through as itself.
 */
export function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/**
 * Turns one declaration into the longhand properties it sets.
 *
 * Shorthands are expanded by `expandShorthand()` before this is reached; what
 * arrives here is either a longhand or one of the aliases above.
 *
 * @param name - The property, in CSS spelling or camelCase.
 * @param value - The value, as written.
 * @returns The longhand properties and their parsed values.
 */
export function parseDeclaration(name: string, value: string): [PropertyName, unknown][] {
  const entry = aliasFor(name);
  if (entry) {
    const pairs: [PropertyName, string][] =
      typeof entry === 'string' ? [[entry, value]] : entry.expand(value);
    return pairs.map(([prop, raw]) => [prop, PROPERTIES[prop].parse(raw)]);
  }

  // case-insensitive like every other lookup here. This was the one path that
  // was not, so `Color` was an unknown property while `Padding` and
  // `Font-Weight` were both fine
  const key = resolveName(name);
  if (!key) {
    throw new StyleError(`Unknown property "${escapeControls(name)}"`);
  }

  return [[key, PROPERTIES[key].parse(value)]];
}

/**
 * Every property at its initial value, built once and only ever copied.
 *
 * Written by computed key onto `{}`, as it is here, an object of this many
 * properties is in V8's dictionary mode: past a dozen or so keyed additions the
 * engine stops giving it a shape and makes it a hash table. Built that way per
 * call, every resolved style was one -- about 5.4 KB allocated to produce it,
 * against about 560 bytes for a spread of this template, which V8 copies shape
 * and all (SIG-381). It is never handed out, so nothing can write to it.
 */
let template: Style | undefined;

/**
 * A style with every property at its initial value.
 *
 * @returns The style, a new object every call.
 */
export function initialStyle(): Style {
  if (template === undefined) {
    const style = {} as Record<PropertyName, unknown>;
    for (const name of PROPERTY_NAMES) {
      style[name] = PROPERTIES[name].initial;
    }
    // the spread is what gives it a shape: `style` itself is a dictionary, and
    // copying a dictionary is slower than building one -- which is how this
    // change was once tried and measured as a loss
    template = { ...style } as Style;
  }
  return { ...template };
}

/**
 * A style for a child, given its parent's: inherited properties carried down,
 * everything else at its initial value.
 *
 * @param parent - The parent's resolved style.
 * @returns The starting point for the child, before anything is cascaded onto it.
 */
export function inheritFrom(parent: Style): Style {
  const style = initialStyle() as Record<PropertyName, unknown>;
  for (const name of INHERITED) {
    style[name] = parent[name];
  }
  return style as Style;
}

/**
 * The longhands a property name sets, whatever value it is given.
 *
 * One for an ordinary property, more for an alias that maps onto several --
 * `font-weight` is `bold` and `dim`. Asked by the cascade, which has to expand
 * `font-weight: inherit` without a value for any parser to read.
 *
 * @param name - The property, in either spelling and any case.
 * @returns The longhands, or `undefined` if there is no such property.
 */
export function propertyLonghands(name: string): readonly PropertyName[] | undefined {
  const entry = aliasFor(name);
  if (entry !== undefined) {
    return typeof entry === 'string' ? [entry] : entry.longhands;
  }
  const key = resolveName(name);
  return key === undefined ? undefined : [key];
}
