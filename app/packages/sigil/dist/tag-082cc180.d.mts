import { t as Element } from "./index-3696d4eb.mjs";
import { i as IRNode } from "./ir-2c0fd2b4.mjs";
/**
 * Builds an element tree from a template literal.
 *
 * @param strings - The literal's static parts.
 * @param values - What was interpolated between them.
 * @returns The one element the template describes.
 */
declare function ui(strings: TemplateStringsArray, ...values: unknown[]): Element;
/**
 * Reads a template into IR without building anything.
 *
 * The half of `ui` a compiler wants, and the reason it is separable: the build
 * emitter has to read a template out of a file, where every `${...}` is text
 * rather than a value, and it reads it *with this parser* -- an `Expr` per
 * interpolation. A toolchain that parsed the syntax itself would be the second
 * parser this design cannot afford, and the day the two disagreed about
 * whitespace or about a closing tag would be the day a template meant
 * different things before and after `sigil build`.
 *
 * Taken as two arrays rather than as a tag's arguments, because a compiler has
 * no template literal to spread: what it has is the quasis it read and the
 * expressions between them.
 *
 * @param strings - The literal's static parts.
 * @param values - What sits between them: a value at runtime, an `Expr` at
 *   build time.
 * @returns The one node the template describes.
 */
declare function parse(strings: readonly string[], values: readonly unknown[]): IRNode;
export { ui as n, parse as t };