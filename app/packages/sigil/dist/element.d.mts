/**
 * The element tree: the thing selectors match against, layout measures, paint
 * walks, and input will dispatch through.
 *
 * Not a DOM. A purpose-built tree carrying only what the layers above actually
 * ask of it, which is why an element satisfies `StyleTarget` and `LayoutNode`
 * rather than the other way round -- those two interfaces were written to be
 * satisfiable by a literal in a test, and this is the other implementation of
 * them.
 *
 * ```js
 * import { box, text, createTree } from '@ttylabs/sigil/element';
 *
 * const root = box({ class: 'panel' }, text('hello'));
 * const tree = createTree(root);
 *
 * root.append(text('world'));
 * tree.marks.children.has(root); // true -- and nothing else was marked
 * ```
 *
 * ## Three host types
 *
 * `box` lays its children out, `text` measures a string, and `raw` paints cells
 * itself. Everything else is a component that resolves to these, which is what
 * keeps the layout engine small and matches what a terminal can actually draw.
 *
 * `raw` is the deliberate trapdoor the ticket asked for: a sparkline, an image,
 * anything the layout engine cannot express. It measures like a text and paints
 * like nothing else. Designed in rather than discovered later, because the
 * alternative is somebody reaching for the canvas behind the tree's back and the
 * tree then being wrong about what is on screen.
 *
 * ## What is deliberately not here
 *
 * **No fragment.** A component produces exactly one node. A transparent node
 * would have to be transparent to layout, to `:nth-child()`, and to paint order,
 * which is three different definitions of "not there" and the sort of thing
 * found to be wrong in the third one months later. If the renderer cannot live
 * without it, it can add it knowing what it costs.
 *
 * **No reconciliation.** `key` is read and kept, and matching on it is the
 * renderer's. It is here now because a keyed list diff needs stable identity
 * across renders and retrofitting keys is worse than carrying an unused prop.
 */
import { A as text, B as resolveStyles, C as finiteSize, D as paragraph, E as noSize, F as renderToString, H as scrollBy, I as Placed, L as arrange, M as toDisplayText, N as RenderStringOptions, O as printable, P as renderToLines, R as cellStyle, S as createTree, T as isReservedProp, U as scrollIntoView, V as ScrollIntoViewOptions, W as scrollRange, _ as ScrollHandler, a as FocusChangeHandler, b as WrappedText, c as HandlerProps, d as Marks, f as PropValue, g as ResizeHandler, h as RawPainter, i as ElementType, j as toDisplayLine, k as raw, l as HandlerValue, m as RawPaint, n as ElementProps, o as HANDLER_PROPS, p as RawOptions, r as ElementPropsWithout, s as HandlerProp, t as Element, u as LayoutHandler, v as TextRun, w as isHandlerProp, x as box, y as Tree, z as paint } from "./index-3696d4eb.mjs";
export { Element, ElementProps, ElementPropsWithout, ElementType, FocusChangeHandler, HANDLER_PROPS, HandlerProp, HandlerProps, HandlerValue, LayoutHandler, Marks, type Placed, PropValue, RawOptions, RawPaint, RawPainter, type RenderStringOptions, ResizeHandler, ScrollHandler, type ScrollIntoViewOptions, TextRun, Tree, WrappedText, arrange, box, cellStyle, createTree, finiteSize, isHandlerProp, isReservedProp, noSize, paint, paragraph, printable, raw, renderToLines, renderToString, resolveStyles, scrollBy, scrollIntoView, scrollRange, text, toDisplayLine, toDisplayText };