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
  SIGIL_ASYNC_EFFECT: 'An effect body may not be async.',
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
} as const;

/** A key of `DIAGNOSTICS`: the only thing `diagnostic()` accepts as a code. */
export type DiagnosticCode = keyof typeof DIAGNOSTICS;
