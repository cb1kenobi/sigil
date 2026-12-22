/**
 * The codes a developer error carries, each with its title.
 *
 * A developer error is one raised for misusing sigil's own model -- an `async`
 * effect, a write inside a computed, `useApp()` outside an app -- and it is read
 * by whoever is building the app, or by an agent doing it for them. Its message
 * leads with one of these codes and says where the guide is. A user error, the
 * kind a `CLIError` or a `UsageError` is, never has one: see "Coded diagnostics
 * for developer errors" in `src/signals/AGENTS.md`.
 *
 * **This table is the one definition of which codes exist, and `docs/errors.md`
 * is the one definition of what each means.** `test/diagnostics.test.ts` holds
 * the two to each other: every code here has a section there that opens with
 * its title, every section there is a code here, and every code is raised
 * somewhere in `src`. A title is a short sentence naming the mistake, and the
 * guide's first paragraph starts with it word for word.
 *
 * A module of its own, apart from the helper that raises one, so that what the
 * helper's callers import is the helper and not this: `diagnostic()` reads a key
 * of it as a *type* only, and a table nothing imports at run time is a table no
 * entry ships.
 */
export const DIAGNOSTICS = {
  SIGIL_APP_CASCADE_UNAVAILABLE:
    'App.cascade was read before the app built one, or in an app that never started.',
  SIGIL_APP_VIEW_UNAVAILABLE: 'App.view was read when no renderer exists.',
  SIGIL_APP_WITHOUT_INPUT: 'useApp() found an app that has no input router.',
  SIGIL_ASYNC_EFFECT: 'An effect body may not be async.',
  SIGIL_BARE_EFFECT_IN_COMPONENT: 'A bare effect() or resource() was made in a component body.',
  SIGIL_COMPUTED_CYCLE: 'A computed read itself.',
  SIGIL_COMPUTED_TOO_DEEP: 'A chain of computeds was too deep to read in one go.',
  SIGIL_COMPUTED_WRITE: 'A computed wrote to a signal.',
  SIGIL_EFFECTS_UNSETTLED: 'Effects kept re-running and did not settle.',
  SIGIL_NOTIFY_READ: 'A watcher notify callback read a signal.',
  SIGIL_NOTIFY_WRITE: 'A watcher notify callback wrote a signal.',
  SIGIL_SHEET_TWO_ROLES: 'One stylesheet was given as both the theme and an app sheet.',
  SIGIL_THEME_CASCADE_OPTION: 'setTheme() cannot swap the theme of a cascade the app was handed.',
  SIGIL_THEME_ORIGIN: 'A theme must be a stylesheet at origin "theme".',
  SIGIL_USE_APP_OUTSIDE_APP: 'useApp() was called outside runApp().',

  // the parser: invalid declarations found while a schema is built, see
  // "Coded diagnostics for the schema" in `src/parser/AGENTS.md`
  SIGIL_ARGUMENT_INVALID: 'An argument declaration was malformed.',
  SIGIL_COMMANDS_MANIFEST_INVALID: 'A commands.json was malformed.',
  SIGIL_COMMAND_MODULE_UNUSABLE:
    'A command module could not be found, loaded or read as a command.',
  SIGIL_COMMAND_NAME_INVALID:
    'A command name or alias was empty, malformed or one a route cannot have.',
  SIGIL_COMMAND_NAME_TAKEN: 'Two commands, or two files for one command, claimed the same name.',
  SIGIL_CONTRADICTORY_DECLARATION: 'A declaration combined properties that contradict each other.',
  SIGIL_DATA_TYPE_UNSUPPORTED: 'A declaration named a data type sigil does not have.',
  SIGIL_DECLARATION_LOCKED: 'A property of an initialized declaration was assigned.',
  SIGIL_DECLARATION_TYPE: 'A declaration property had a value of the wrong kind.',
  SIGIL_DEFAULT_COMMAND_CONFLICT: 'Two sibling commands were both the default.',
  SIGIL_DEFAULT_COMMAND_CYCLE: 'Default commands led back to themselves.',
  SIGIL_DEFAULT_INVALID: 'A default was a value its own declaration refuses.',
  SIGIL_FEATURE_INVALID:
    'A feature was declared, named or answered with something that is not one.',
  SIGIL_FEATURE_SETTLED: 'A feature this build settled was set at run time.',
  SIGIL_FEATURE_UNKNOWN: 'A declaration or a call named a feature the schema does not declare.',
  SIGIL_FOREIGN_INTERNAL: 'An object built by another copy of sigil was handed to this one.',
  SIGIL_HELP_HOOK_RECURSION: 'A help hook asked for the help it was contributing to.',
  SIGIL_OPTION_FORMAT_INVALID: "An option's format, name or alias was malformed.",
  SIGIL_OPTION_SPELLING_TAKEN: 'Two options in one command declared the same spelling.',
  SIGIL_OUTPUT_FORMAT_INVALID: 'An output format was declared or written wrongly.',
  SIGIL_OUTPUT_LOSSY: 'A command returned a value that JSON cannot write faithfully.',
  SIGIL_OUTPUT_NO_DATA: 'A command that declares a format returned nothing to present.',
  SIGIL_REGISTRY_ENTRY_INVALID: 'A registry was handed something that is not a declaration.',
  SIGIL_SETTINGS_INVALID: 'A settings value was not one sigil accepts.',

  // templates, elements and styles (SIG-904): see "Coded diagnostics for
  // templates, elements and styles" in `src/template/AGENTS.md`
  SIGIL_CASCADE_SHEET_MISSING: 'A stylesheet that is not in the cascade was replaced.',
  SIGIL_ELEMENT_TREE: 'An element was put where the tree does not allow it.',
  SIGIL_FOCUS_MOVES_UNSETTLED: 'onMove listeners kept moving the focus and did not settle.',
  SIGIL_FOCUS_UNSETTLED: 'Focus kept moving and did not settle.',
  SIGIL_NO_CHILDREN: 'A child was put inside an element that cannot hold one.',
  SIGIL_OWNED_HOOK: 'A component was given a hook that it sets itself.',
  SIGIL_PROP_HANDLER: 'A handler prop is not one of the seven.',
  SIGIL_PROP_UNKNOWN: 'An element was given a prop it does not take.',
  SIGIL_PROP_VALUE: 'A prop was given a value it cannot take.',
  SIGIL_SELECTOR_SYNTAX: 'A selector did not parse.',
  SIGIL_SET_STATE_FOCUS: 'setState() was asked to set a focus state that is not its to set.',
  SIGIL_STYLE_UNKNOWN_PROPERTY: 'A style property does not exist.',
  SIGIL_STYLE_VALUE: 'A style value could not be read.',
  SIGIL_STYLESHEET_SYNTAX: 'A stylesheet did not parse.',
  SIGIL_TEMPLATE_ROOT: 'A template did not have exactly one element at its root.',
  SIGIL_TEMPLATE_SYNTAX: 'A ui template did not parse.',
  SIGIL_TEMPLATE_UNKNOWN_ELEMENT: 'A template named an element type that does not exist.',

  // layout (SIG-981): see "A size is a whole number of cells" in `src/layout/AGENTS.md`
  SIGIL_LAYOUT_SIZE: 'A layout was given a size that is not a whole number of cells.',
} as const;

/** A key of `DIAGNOSTICS`: the only thing `diagnostic()` accepts as a code. */
export type DiagnosticCode = keyof typeof DIAGNOSTICS;
