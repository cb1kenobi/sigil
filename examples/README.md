# Examples

Complete full-screen apps built with sigil: the terminal's counterpart of a
component gallery. `demos/` shows one idea per file; this shows what the ideas
add up to when somebody writes an app.

Each one is a workspace member, so it imports `@ttylabs/sigil` by name exactly
as an app outside this repository would. Build once from the repository root,
then run whichever you like:

```console
$ pnpm build
$ pnpm --filter @ttylabs/example-hello start       # the JSX twin, built
$ pnpm --filter @ttylabs/example-hello start:ui    # the ui-tag twin, unbuilt
```

Or from inside an example's directory, `pnpm start`, and `pnpm start:ui` for one
written twice.

Every full-screen example quits on Ctrl-C, and on `q` when nothing open takes the
letter first: a text field, a dialog or a menu keeps it, and the editor asks before
it leaves unsaved work. Without a terminal on both sides, piped into `cat` for
example, a full-screen example refuses: it draws nothing, writes one line to stderr,
and exits `1`. `ts-repl` is the one that is not full-screen: it leaves with Ctrl-D or
`.exit`, and piped it reads lines and runs them.

| Example                            | What it shows                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [chat](./chat)                     | A chat in the shape of ChatGPT, written twice like `hello`: message bubbles, yours on the right and the assistant's on the left, over a prompt with history, multiline input and slash commands that complete from a popup. The assistant is simulated and streams Markdown, with highlighted code, into a bubble that grows while a transcript that follows the end keeps up.                          |
| [cloud-shell](./cloud-shell)       | An interactive shell in the shape of gcloud interactive, written twice like `hello`: a transcript over a prompt whose completion menu opens upward from the word, and a help pane that follows the line -- the usage, what the option takes, its choices -- with the full help behind F1. The commands are a simulated cloud, and a `list` is drawn as a table.                                         |
| [dashboard](./dashboard)           | A dashboard in the shape of shadcn's dashboard-01, in JSX, built (`pnpm start`): a sidebar that collapses, a search and an account menu, cards with trend badges, a chart over 7, 30 or 90 days, and a table that sorts, pages, keeps ticks across pages and has a row menu -- in the terminal's colours, light or dark.                                                                                |
| [disk-usage](./disk-usage)         | A disk space visualizer in the shape of DiskSpace, in JSX, built (`pnpm start`): everything under a directory as a tree with its total, largest first, beside a squarified treemap of the same files in half blocks, coloured by kind. One selection between the two, a click on the map, a rescan, a delete behind a confirm that starts on No, and a move to the trash.                               |
| [editor](./editor)                 | A text editor with a Markdown preview, in JSX, built (`pnpm start`): a file tree, tabs over a text area with line numbers and syntax highlighting, the Markdown drawn beside its source as it is typed, save, a mark on the tab of an unsaved file, a dialog before closing or quitting over one, and a command palette ranked by a fuzzy match.                                                        |
| [file-manager](./file-manager)     | A yazi- and ranger-shaped file manager in Miller columns, written twice like `hello`: the directory above, the one you are in and a preview -- text highlighted, Markdown rendered, a PNG in half blocks, a directory's listing. Copy, move, rename, delete and trash behind confirms, a filter, and dot files shown or hidden.                                                                         |
| [git-client](./git-client)         | A lazygit-shaped git client, written twice like `hello`: the files that changed, the branches and the log in panels beside a diff of whatever is selected. Stage and unstage files and single hunks, switch, create and delete branches, and write a commit message in a text area; destructive actions ask first, results are toasts, and the footer lists the focused pane's keys.                    |
| [hello](./hello)                   | The smallest full-screen app, written twice: in JSX, compiled by `sigil build`, and in the `ui` tag, run by plain `node`. The two draw the same screen, and a test checks that they do.                                                                                                                                                                                                                 |
| [log-browser](./log-browser)       | A k9s- and lnav-shaped browser, written twice like `hello`: live pod, service and deployment tables with a `:` command bar, a fuzzy filter and a describe pager, and a log of 50,000 simulated lines, or a file, that follows, filters and searches.                                                                                                                                                    |
| [settings](./settings)             | A settings screen and a login form, in JSX, built (`pnpm start`): sections in a sidebar, a radio set, a slider, a switch, checkboxes and text fields, Save and Cancel that wait for unsaved changes, an error line under each field, and a login dialog whose Sign in stays disabled until the form is valid. The mouse works throughout.                                                               |
| [system-monitor](./system-monitor) | A btop-shaped monitor in the `ui` tag, run by plain `node` (`pnpm start`): per-core sparklines, memory and network charts, and a process table that refreshes every second under a selection that keeps its row, with sort, filter, kill behind a confirm dialog, and theme switching. The charts and table are still stand-ins, until sigil's own are as cheap (SIG-383).                              |
| [ts-repl](./ts-repl)               | The Node REPL, but TypeScript, and **inline** (`pnpm start`): the prompt, popup and footer are the only live region, and what a line prints goes into the scrollback as it does in `node`. The line is highlighted as it is typed, a `.` completes the properties of what is before it, and the footer says what the name under the caret is from the running program. Types are stripped, not checked. |

## Recordings

Each example has a recording, played on the website's examples page: a scripted
session on the testing terminal, committed as asciicast v2 under
`website/public/recordings/`. Running them again with `pnpm record` after a change
to an example writes the recordings again, and the suite fails on one that is out of
date. The scripts, and why they look the way they do, are in
[AGENTS.md](./AGENTS.md).

## Two syntaxes, one app

The template frontends are equals, and the examples show both:

- **JSX**, compiled by a build. An editor type-checks every prop, so a
  misspelt one is an error before anything runs. Node strips types but does not
  compile JSX, so a `.tsx` module only ever runs as `sigil build` wrote it.
- **The `ui` tag**, run as it is. Node strips the types, and there is no other
  step. A misspelt prop inside a template is refused at runtime instead.

Both produce the same element tree, because both compile to the same IR.

## Writing one

[Building a full-screen app](../packages/sigil/docs/full-screen-apps.md) walks
through `hello` from an empty directory. The shape every example follows, and
what the smoke test in `packages/cli/test/examples.test.ts` reads, is in
[AGENTS.md](./AGENTS.md).
