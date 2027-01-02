import { s as HandlerProp } from "../index-3696d4eb.mjs";
/**
 * Throws if a component's `props` carry a hook the component owns.
 *
 * `undefined` is no handler and is let through, which is what an optional prop
 * a caller passed along looks like.
 *
 * @param who - The component, as the message names it.
 * @param props - What the caller gave as `props`.
 * @param owned - The hooks the component assigns on the element those go to.
 * @throws If one of the owned hooks is set to anything but `undefined`.
 */
export declare function refuseOwnedHooks(who: string, props: object | undefined, owned: readonly HandlerProp[]): void;