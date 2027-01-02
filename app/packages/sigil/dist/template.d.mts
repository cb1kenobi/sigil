/**
 * Templates: the zero-build frontend, and what compiled output imports.
 *
 * `@ttylabs/sigil/template` is the `ui` tag. The JSX frontend is the sibling entry
 * `@ttylabs/sigil/jsx-runtime`, which is a module name rather than a choice: it is
 * what `jsxImportSource` resolves.
 *
 * What is also here, and reads oddly until you know why, is the seven functions that
 * `sigil build` writes calls to: `applyProp()`, `applyRef()`, `applyText()`,
 * `appendValue()`, `rawElement()`, `rootElement()` and `runComponent()`. Generated code
 * is a call to each of them wherever the compiler could not settle the answer at build
 * time, so they are the protocol between a toolchain and the runtime an app installs and
 * semver covers them (SIG-1114). An app never calls one.
 *
 * Everything else the build emitter in `@ttylabs/cli` needs -- `parse()`, the IR types,
 * `Expr`, the runtime emitter `emit()`, the helpers that build and message a template
 * error, and the leaf rules `splitRefs()`, `refuseHandlerName()`, `rawParts()`,
 * `refuseUnknownProps()`, `trackedFlag()`, `textPart()` and `componentChildren()` -- is the
 * toolchain's alone, shared by the two emitters so they cannot disagree about a prop, a
 * child or a `<raw>` (SIG-72), and is exported from `@ttylabs/sigil/internal/toolchain`
 * and not from here (SIG-1229, SIG-1272).
 */
import { c as SourceLocation, d as applyRef, f as applyText, h as rawElement, l as appendValue, u as applyProp, y as rootElement } from "./ir-2c0fd2b4.mjs";
import { p as runComponent } from "./owner-f8a0d44c.mjs";
import { n as ui } from "./tag-082cc180.mjs";
export { type SourceLocation, appendValue, applyProp, applyRef, applyText, rawElement, rootElement, runComponent, ui };