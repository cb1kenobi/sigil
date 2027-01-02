import { t as Element$1 } from "./index-3696d4eb.mjs";
import { s as Measurement } from "./index-a4a06212.mjs";
import { t as ComponentRef } from "./ir-2c0fd2b4.mjs";
import { Ct as Style, Mt as Length, at as AliasName, o as ShorthandName } from "./index-bff6fc29.mjs";
/** A prop may be a value or a thunk, and a thunk is what makes it reactive. */
type Reactive<T> = T | (() => T);
/**
 * `camelCase` to `kebab-case`, in the type system.
 *
 * The mirror of `kebab()` in `style/properties.ts`, and the other direction of
 * what `src/infer.ts` does with `Capitalize`. Recursive over the characters,
 * which is what a template literal type can do.
 */
type Kebab<S extends string> = S extends `${infer Head}${infer Tail}` ? Head extends Uppercase<Head> ? Head extends Lowercase<Head> ? `${Head}${Kebab<Tail>}` : `-${Lowercase<Head>}${Kebab<Tail>}` : `${Head}${Kebab<Tail>}` : S;
/**
 * The properties whose value is a colour.
 *
 * Written out, and it is the one list here that is: `Color` is `number`, so a
 * conditional type cannot tell a colour from a padding -- `T extends Color`
 * matched every numeric property and made `paddingTop={1}` a type error while
 * `color={39}` stayed legal, which is both answers backwards. A colour is
 * spelled, never counted: `parseColor()` refuses `"39"` and wants `red`,
 * `#ff8800` or `palette(39)`. `test/template/props.test.ts` asserts this
 * against `COLOR_PROPERTIES`, which is what keeps it from drifting.
 */
declare const COLOR_PROP_NAMES: readonly ["backgroundColor", "borderColor", "color"];
type ColorPropertyName = (typeof COLOR_PROP_NAMES)[number];
/**
 * `kebab-case` to `camelCase`, the inverse of `Kebab<>`.
 *
 * The shorthand and alias tables are keyed in CSS spelling, and the runtime
 * takes either -- `isKnownProperty('flexFlow')` is true, and
 * `declare({ fontWeight: 'bold' })` works -- so offering only the kebab key
 * made `<box flexFlow="column" />` a type error and a runtime success.
 */
type Camel<S extends string> = S extends `${infer Head}-${infer Tail}` ? `${Head}${Capitalize<Camel<Tail>>}` : S;
/**
 * What an author may write for property `K`.
 *
 * A keyword union stays itself, so `display="grid"` is an error and completion
 * offers `flex` and `none`. A colour is a string. Everything else widens to the
 * spellings a parser takes, which for a length or a count means a number as
 * well -- `padding={1}` is what everybody writes.
 */
type Authored<K extends keyof Style> = K extends ColorPropertyName ? string : Style[K] extends string ? Style[K] : Style[K] extends Length ? number | string : Style[K] extends number ? number | string : Style[K] extends boolean ? boolean | string : never;
/** Every longhand, camelCase, as an author may write it. */
type LonghandProps = { [K in keyof Style]?: Reactive<Authored<K>>; };
/** Every longhand again, kebab-case, which is the stylesheet spelling. */
type KebabProps = { [K in keyof Style as Kebab<K & string>]?: Reactive<Authored<K>>; };
/**
 * The shorthands and the aliases.
 *
 * Both take source text a longhand parser then reads -- `padding="0 1"` is two
 * values for four longhands -- so there is no narrower type to give them than
 * the string the expander is handed. A number is allowed because `padding={1}`
 * is what everyone writes.
 */
type ShorthandProps = { [K in AliasName | Camel<AliasName | ShorthandName> | ShorthandName]?: Reactive<number | string>; };
/**
 * The props that are not style properties.
 *
 * The names `Element`'s `RESERVED` set holds, which `setProp()` routes to
 * `#apply()` instead of the cascade -- the same list rather than one more of
 * them, and `test/template/props.test.ts` asserts it name by name. The seven
 * hooks are on it, typed as the `Element` fields they set
 * (`Element['onKey']`) rather than listed by hand, so a handler with the wrong
 * signature is a type error and a hook the class gains is one line here. Not
 * `Reactive<>`: a handler is assigned once, and a function under one of these
 * names is the handler and never a thunk -- swapping one through a signal is not
 * supported, so a handler reads the state it needs when it runs.
 */
interface ReservedProps {
  class?: Reactive<readonly string[] | string>;
  /**
   * Whether the element can hold the focus, and a Tab stops here. A `tabindex`
   * implies it; a negative one keeps it focusable and out of the ring.
   */
  focusable?: Reactive<boolean>;
  /**
   * Where a `<text>` links to, as an OSC 8 hyperlink over the cells it draws. A
   * function is reactive, and `undefined`, `false`, `null` and `''` take the link off, so
   * `href={cond && url}` toggles one. Not inherited,
   * and refused on a `<box>` and a `<raw>` -- the type says so there, and the
   * template says so when it is built -- because they draw no words of their
   * own for a link to cover. A URL holding a control character throws.
   */
  href?: Reactive<false | string | null | undefined>;
  id?: Reactive<string>;
  /** Identity across renders, which is what a keyed list diff matches on. */
  key?: number | string;
  /** What this element does with a key that reaches it. */
  onKey?: Element$1["onKey"];
  /** What this element does with a mouse event that reaches it. */
  onMouse?: Element$1["onMouse"];
  /** What this element does with pasted text that reaches it. */
  onPaste?: Element$1["onPaste"];
  /** Told when this element gains or loses the focus. */
  onFocusChange?: Element$1["onFocusChange"];
  /** Told when this element's scroll offset moved. */
  onScroll?: Element$1["onScroll"];
  /** Told when the layout gave this element a size it had not been told about. */
  onResize?: Element$1["onResize"];
  /** Called after a layout that reached this element. */
  onLayout?: Element$1["onLayout"];
  /** Whether this element's content may be selected and copied. Inherits. */
  selectable?: Reactive<boolean>;
  /**
   * Where in the ring, for an element that should not be in document order. Below
   * zero it is focusable and not in the ring a Tab walks.
   */
  tabindex?: Reactive<number>;
}
/**
 * The one prop that is the template's rather than the element's.
 *
 * A callback and nothing else -- `ref={(el) => node.set(el)}` is how a `State`
 * holds the element. Called once, after the element's props and children are
 * built and before it is attached to its parent, so layout has not run (the
 * element has no `box` yet; `onLayout` is the hook for sizes). Not called again
 * on removal: cleanup goes through the owner. Never a thunk, so the function is
 * called *with the element* rather than to produce a value.
 *
 * Not in `ReservedProps` because `Element.#apply()` does not branch on it: an
 * element has no `ref`, and only a template builds one.
 */
interface RefProps {
  ref?: (element: Element$1) => void;
}
/** The style half of what a host element takes, in both spellings. */
type StyleProps = KebabProps & LonghandProps & ShorthandProps;
/** Everything a host element accepts, and nothing else. */
type HostProps$1 = RefProps & ReservedProps & StyleProps;
/** What may appear as a child. A function child is reactive text. */
type Children = Children[] | Element$1 | boolean | null | number | string | undefined | (() => unknown);
/**
 * What a host element accepts: its children, and every style property.
 *
 * There is no index signature, which is the point -- `<box padddding="1" />` is
 * a type error rather than a declaration the cascade refuses at runtime. What
 * the names are is `props.ts`'s, derived from the property table rather than
 * listed, so this stays true as properties are added.
 */
type HostProps = HostProps$1 & {
  children?: Children;
};
/**
 * What a `<box>` and a `<raw>` take of `href`, which is nothing.
 *
 * `ReservedProps` names `href` for a `<text>`, whose words a link covers. The
 * other two host types intersect it with `undefined`, so `<box href="...">` is a
 * type error where it would otherwise be a prop nothing reads -- the failure
 * `refuseUnknownProps()` exists for, which refuses it at run time as well.
 */
type NoLink = {
  href?: undefined;
};
/**
 * Builds one element from what the JSX transform passed.
 *
 * @param type - A host name, or the component itself.
 * @param props - Its props, with `children` among them.
 * @param key - The `key` prop, which the transform lifts out.
 * @returns The element.
 */
declare function jsx(type: ComponentRef | string, props: Record<string, unknown>, key?: number | string): Element$1;
/** What the transform calls, whichever of the three names it picks. */
type JsxFactory = (type: ComponentRef | string, props: Record<string, unknown>, key?: number | string) => Element$1;
/**
 * The transform calls this where the element has more than one child.
 *
 * Which is the whole difference between the two, and it is load bearing:
 * `props.children` is a *list of children* here and a *single child* in
 * `jsx()`. Treating both as a list flattened `<Kind>{[a]}</Kind>` into one
 * child and handed the component `a`, where the `ui` tag handed it `[a]` -- the
 * same template, two trees, through the one invariant this design rests on. An
 * array that reaches `jsx()` is one child that happens to be an array, and it
 * stays one.
 */
declare const jsxs: JsxFactory;
/** The transform calls this in development builds; the extra arguments are ignored. */
declare const jsxDEV: JsxFactory;
/**
 * There is no fragment, and that is a recorded decision rather than a gap.
 *
 * A component produces exactly one node. A transparent node would have to be
 * transparent to layout, to `:nth-child()` and to paint order, which is three
 * different definitions of "not there". Use a `<box>` and give it the layout
 * the group would have had.
 *
 * @throws Always.
 */
declare function Fragment(): never;
/**
 * What TypeScript looks up to check a `.tsx` against.
 *
 * Type-only, so it erases to nothing.
 */
declare namespace JSX {
  /** What an expression in JSX position produces. */
  type Element = Element$1;
  /** The prop `children` arrives under. */
  interface ElementChildrenAttribute {
    children: Record<string, never>;
  }
  /** The host types, and nothing else -- a typo is an error rather than a guess. */
  interface IntrinsicElements {
    box: HostProps & NoLink;
    raw: HostProps & NoLink & {
      measure: (availableWidth: number) => Measurement;
      paint: (...args: never[]) => void;
      /**
       * Builds it with `trackedRaw()`, so a signal its paint or its measure read repaints
       * or relays it out. Read once, when the element is built.
       */
      tracked?: boolean;
    };
    text: HostProps;
  }
}
export { JsxFactory as a, jsxs as c, JSX as i, Reactive as l, Fragment as n, jsx as o, HostProps as r, jsxDEV as s, Children as t, RefProps as u };