/**
 * The names of the framework's own components, which a minifier must leave be
 * (SIG-902, SIG-940).
 *
 * An owner path in a coded error is `in <App> > <For> > effect`, and the `For` in
 * it is `Function.prototype.name`, which a minifier renames to `B`. `keepNames`
 * is the blunt answer and costs about ten percent on the renderer and template
 * entries, because it names every function in the bundle; what is wanted is the
 * names an app calls as `<Name>`, so a bundler is handed these as
 * `mangle.reserved`: a binding already carrying a reserved name keeps it, and a
 * declaration kept is a declaration whose `.name` is what the source says.
 *
 * It is one definition for two bundlers. `tsdown.config.ts` reads it for the
 * package as it ships, and `sigil build` reads it through
 * `@ttylabs/sigil/renderer` for the app it bundles `@ttylabs/sigil` into -- a
 * second list worked out in `@ttylabs/cli` would be a second decision about what
 * a component is.
 *
 * It is a list and not a scan of `src/` because a published package has no
 * `src/`. `test/component-names.test.ts` holds it to the source: a component is
 * an exported function whose name is capitalized, which is the convention
 * `<Name>` already relies on, and a component added without joining this list
 * fails there and says which. `Fragment` is in it though nothing calls it.
 *
 * It is not `Object.freeze()`d, because a call is a statement a bundler keeps: the
 * frozen form shipped as an expression of its own in every built app, `hello`
 * included, where an array literal nothing reads is dropped. `readonly` is the
 * type's word for it, and a consumer copies it (`[...COMPONENT_NAMES]`) to hand
 * it on.
 */
export const COMPONENT_NAMES: readonly string[] = [
  'Badge',
  'BarChart',
  'Button',
  'Checkbox',
  'Collapsible',
  'DataTable',
  'DiffView',
  'Dropdown',
  'For',
  'Fragment',
  'Gauge',
  'LineChart',
  'ListView',
  'Loading',
  'MarkdownViewer',
  'Menubar',
  'Pane',
  'Panel',
  'RadioSet',
  'Repl',
  'ScrollBox',
  'Show',
  'Slider',
  'Sparkline',
  'Switch',
  'Tabs',
  'TerminalView',
  'TextArea',
  'TextField',
  'TreeListView',
  'Treemap',
];
