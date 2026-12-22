/**
 * Whether a build settled a feature off, which is all the slot asks of it (SIG-1368).
 *
 * Its own file because the root entry carries the slot and nothing that settles a feature: this is
 * one `typeof` and one `includes`, where `settled.ts` parses the whole map. The identifier is the
 * one `settled.ts` declares and the build replaces.
 */

declare const __SIGIL_FEATURES__: string | undefined;
/**
 * Whether this app was built with a feature settled **off**.
 *
 * A name settled off is in no byte of the build, so what a built app knows of it is that it is not
 * declared -- and a gate that names it, in a module the build did not rewrite, reads that as
 * closed (SIG-1368). The build writes an empty name beside the settled ones, which no feature can
 * have, for this and for nothing else.
 *
 * @returns Whether the build settled anything off.
 */
export function builtWithSettledOff(): boolean {
  return typeof __SIGIL_FEATURES__ === 'string' && __SIGIL_FEATURES__.includes('"":');
}
