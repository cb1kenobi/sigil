/** How many times each node has been put into a parent, for the nodes something told (SIG-771). */
const attaches = new WeakMap<object, number>();

/**
 * Records that a node was put into a parent (SIG-771).
 *
 * What an incremental layout kept of a node is only true while the node stayed where it was
 * placed, and what is done to an element out of a tree is marked nowhere. A node taken out,
 * changed and put back at the same index before the next layout looks, from its parent's
 * record, as if it never left -- so the count is what tells them apart. The restyler reads
 * it for the same reason (SIG-1339). Kept here rather than on the node, so that it is no
 * member of an element's API, and below both layers that read it.
 *
 * @param node - The node that was attached.
 */
export function noteAttached(node: object): void {
  attaches.set(node, (attaches.get(node) ?? 0) + 1);
}

/**
 * How many times a node has been put into a parent, as `noteAttached()` was told.
 *
 * @param node - The node.
 * @returns The count, or `undefined` for a node nothing told, which is judged by its place alone.
 */
export function attachCount(node: object): number | undefined {
  return attaches.get(node);
}
