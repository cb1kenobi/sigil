import { AsyncLocalStorage } from 'node:async_hooks';

// What the parser asks of an extension on every run, and nothing else: these three are read
// for every command a tree builds, extensions or none, while what mounts one -- `extension.ts`,
// the manifest reader and what it reads -- is imported only when a declaration lists
// `extensions` (SIG-1349). So this module imports nothing but `node:async_hooks`.

/**
 * The extensions a mount is already inside, as real paths, outermost first.
 *
 * Carried on the declaration a sigil extension's schema becomes, under a symbol, so
 * that the `extensions` that declaration lists are asked whether they would mount
 * something already above them. That is the whole of the cycle guard: a link or a
 * hand-written `extensions` can make `a` mount `b` mount `a`, and every walk of the
 * tree -- help, completion, a surface -- would follow it for ever, because each
 * load builds new placeholders and nothing is ever *seen* twice. Refusing the mount
 * where it is made bounds all of them at once.
 */
export const MOUNT_CHAIN: unique symbol = Symbol('sigil.extensionChain');

/**
 * The chain of the extension whose commands are being built, for every `initCommand()`
 * under it: a subcommand of a mounted schema is a declaration of its own and carries
 * nothing, but its `extensions` are inside the same extension as the schema's.
 * `initCommand()` runs the build of a declaration that carries a `MOUNT_CHAIN` inside
 * this, and a command keeps the chain it was built under, so that a subcommand loaded
 * later -- by argv or by a walk -- is built under it again.
 */
export const mountChains: AsyncLocalStorage<readonly string[]> = new AsyncLocalStorage<
  readonly string[]
>();

/**
 * What marks a declaration as a mounted extension: `mountExtension()` sets it and
 * `initCommand()` reads it into `Internal.extension`.
 */
export const MOUNTED: unique symbol = Symbol('sigil.mounted');
