/**
 * The automatic JSX runtime: `@ttylabs/sigil/jsx-runtime`.
 *
 * Set `"jsx": "react-jsx"` and `"jsxImportSource":
 * "@ttylabs/sigil"` and any TypeScript-aware toolchain -- tsc, oxc, esbuild,
 * vite, tsdown -- compiles a `.tsx` against this. There is no sigil-specific
 * compiler in that path and deliberately so: `sigil build` becomes an optimizer
 * an app may skip rather than a transform it depends on.
 *
 * The cost this pays for is written down in `ir.ts`: a thunk is the reactive
 * thing, in every frontend, so `{count}` is reactive and `{count()}` is a
 * snapshot. Solid gets `{count() * 2}` by compiling it into a getter, and pays
 * for it by having JSX mean different things compiled and uncompiled.
 *
 * ## Why JSX is worth having beside the tag
 *
 * Node's type stripping does not handle JSX and will not -- stripping is
 * erasure and JSX is a transform -- so a `.tsx` command module cannot run
 * under the rule AGENTS.md already records, that a command module may be
 * TypeScript and nothing compiles it. That is what the `x` tag in `tag.ts` is
 * for. What JSX buys in exchange is the thing a tagged template cannot: type
 * checking of props, completion, go-to-definition and rename, in every editor,
 * with no extension installed.
 */
import { a as JsxFactory, c as jsxs, i as JSX, l as Reactive, n as Fragment, o as jsx, r as HostProps, s as jsxDEV, t as Children, u as RefProps } from "./runtime-b26a1826.mjs";
export { Children, Fragment, HostProps, JSX, JsxFactory, type Reactive, type RefProps, jsx, jsxDEV, jsxs };