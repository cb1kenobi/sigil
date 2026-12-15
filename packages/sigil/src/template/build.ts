/**
 * What the two JSX runtimes share: building one element from what the transform passed.
 *
 * Its own module, and not exported by `jsx-runtime`, because `build()` is not part of
 * the automatic runtime's contract -- the transform calls `jsx`, `jsxs` and `jsxDEV`,
 * and nothing else -- while `jsx-runtime` and `jsx-dev-runtime` both need it. A
 * function two entries share and neither exports is a function in a module of its
 * own (SIG-1225).
 */

import type { Element as SigilElement } from '../element/index.js';
import { type ComponentRef, emit, type IRNode, type IRProp, type SourceLocation } from './ir.js';

/**
 * Builds the element, knowing whether `children` is a list or a single child.
 *
 * @param type - A host name, or the component itself.
 * @param props - Its props, with `children` among them.
 * @param key - The `key` prop, which the transform lifts out.
 * @param many - True when the transform passed a list of children.
 * @param loc - Where it was written, which only the dev transform passes.
 * @returns The element.
 */
export function build(
  type: ComponentRef | string,
  props: Record<string, unknown>,
  key: number | string | undefined,
  many: boolean,
  loc?: SourceLocation
): SigilElement {
  const { children, ...rest } = props;
  const irProps: IRProp[] = Object.entries(rest).map(([name, value]) => ({ name, value }));

  if (key !== undefined) {
    irProps.push({ name: 'key', value: key });
  }

  const list = many && Array.isArray(children) ? children : [children];
  const kids = children === undefined ? [] : list.flatMap((child) => toChildren(child, loc));

  return emit({ children: kids, kind: 'element', loc, props: irProps, type });
}

/**
 * Normalizes the transform's `children` into IR nodes.
 *
 * @param child - One child, which may itself be an array the author wrote.
 * @param loc - The parent's position, which is the nearest one a child has.
 * @returns The children as IR.
 */
function toChildren(child: unknown, loc: SourceLocation | undefined): IRNode[] {
  if (child === undefined) {
    return [];
  }

  // an array is *one* child here: `jsxs` has already spread the list it was
  // given, so anything still an array is a value the author wrote, and
  // `appendValue()` flattens it the same way the tag's `${[a, b]}` is flattened
  if (typeof child === 'string') {
    return [{ kind: 'text', loc, value: child }];
  }

  return [{ kind: 'slot', loc, value: child }];
}
