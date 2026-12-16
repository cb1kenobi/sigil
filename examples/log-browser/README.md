# Log browser

A full-screen browser in the shape of k9s and lnav. It has a live table of
resources that you filter and drill into, and a live stream of log lines that
you follow, filter and search. The cluster is simulated, so nothing has to be
running. It can read and follow a local log file instead.

```console
$ pnpm build
$ pnpm start                     # the JSX twin, built by sigil build
$ pnpm start:ui                  # the ui-tag twin, run by plain node
$ pnpm start /var/log/app.log    # a log file, read and followed
$ pnpm start --mouse             # the wheel scrolls and a click picks a row
```

Run these from this directory. `q` exits with 0 and Ctrl-C with 130. Without a
terminal on both ends, `runApp()` refuses: one line on stderr, and exit 1. A
file that cannot be read is refused before the screen is taken.

The mouse is off unless you pass `--mouse`. While a terminal reports the mouse
to an app, it stops doing its own text selection, and copying a line out of a
log is half of why you open one.

## Keys

Everywhere:

| Key    | Does                                                                   |
| ------ | ---------------------------------------------------------------------- |
| `:`    | The command bar. `pods`, `svc`, `deploy`, `logs`, `quit`, or near them |
| Tab    | In the command bar, complete to what the hint says                     |
| Escape | Close the bar, clear a filter or a search, then go back a view         |
| `q`    | Quit, with 0                                                           |
| Ctrl-C | Quit, with 130                                                         |

A table (pods, services, deployments):

| Key                    | Does                                                          |
| ---------------------- | ------------------------------------------------------------- |
| ↑ ↓ PgUp PgDn Home End | Move                                                          |
| `1`-`9`                | Sort by that column, then the other way, then back as it came |
| Enter                  | Describe the row, in a pager. `/` searches it, Escape returns |
| `/`                    | Filter by namespace and name, fuzzily, as you type            |
| `l`                    | The current pod's logs                                        |

The log is a pager, so these are the pager's keys:

| Key                | Does                                                                            |
| ------------------ | ------------------------------------------------------------------------------- |
| ↑ ↓, `k` `j`       | Move the cursor a line, which stops following when it leaves the newest line    |
| PgUp PgDn, `b` `f` | Move the window a page, and the cursor stays on screen                          |
| Home, `g`          | The first line                                                                  |
| End, `G`           | Back to the newest line, following again                                        |
| `y`                | Copy the line under the cursor, through OSC 52                                  |
| `F`                | Stop following, or start again                                                  |
| `/`                | Search. Enter goes to the first match below the window. An empty search repeats |
| `n` `N`            | The next and the previous match, wrapping at the ends                           |
| `&`                | Show only the lines that match. `&!text` hides them. An empty filter shows all  |
| `m` then a letter  | Mark the line under the cursor. `'` then the letter comes back to it            |
| `L`                | Show only this level and worse: debug, info, warn, error, then all again        |

A query is read the way the pager reads one. It is literal, so `.` and `(` are
themselves. It is smart case, so `error` matches either case and `Error`
matches only that. Both the log and the describe view are pagers, so they
agree without sharing anything. Escape clears a search, then a filter, then goes
back a view.

## What it shows

- **A table that changes under you and keeps its place.** The pods get a new
  reading every second, and a pod crashes now and then. Each table is a
  `DataTable` keyed by namespace and name and built with `follow`, so the
  cursor stays on its pod through every reading, as k9s keeps it. Sorted by
  CPU, the pods change places every second and the cursor goes with its pod.
  A pod that goes, as one does in a rollout, hands the cursor to the row that
  took its place.
  A table's own default is htop's, which holds the cursor's place on screen and
  lets the rows move under it. A pod in trouble is drawn in the error or
  warning role across its whole row, as k9s draws one, through the table's
  `rowClass`.
- **A command bar with fuzzy matching.** `:dpl` finds `deployments`. Commands
  are matched with `rankBy()`, the ranking the command palette uses.
- **A drill-in.** Enter on a row opens `kubectl describe` for it in a pager,
  built for that row and disposed when you leave.
- **A log with a cursor.** The pager's `cursor` option: one line, drawn reversed,
  that the arrows and `j` and `k` move and the window follows. The status line
  under the log says `line 40 of 500`, and `y` copies the line under it through
  `pager.lineAt(pager.cursor)`. While the log follows, the cursor is the newest
  line, so it rides with the log; move it up and the follow pauses, and `j` back
  onto the newest line resumes it. Enter is left alone, for a caller that wants
  to open the line. `n` and a mark put the cursor on the line they land on.
- **A log that follows.** The pager's `tail`: while the view is at the newest
  line, new lines keep it there. Move up and it stops, and the status line under
  the log says `paused`. End or `F` starts it again. With `--mouse`, a wheel
  scroll up stops it too, rather than the next line pulling you back down. The
  app holds the `State` it hands as `tail`, and `F` is the pager's.
- **Levels in colour.** A line is drawn in its level's role (`sigil-error`,
  `sigil-warn`, `sigil-muted`), so a theme recolours it. That is the pager's
  `lineClass`, asked once for each line as it arrives. What a search matched is
  drawn reversed.
- **A filter you type and a filter the app owns.** `&` is the pager's: the lines
  that match. `L` and the pod that `l` opens are the
  app's, through `accept()`, since a level and a pod are not a query. Both apply.
- **Tens of thousands of lines.** The simulated log opens with 50,000 lines of
  history and holds up to 200,000, which is the pager's `maxLines`. Only the
  lines on screen are built.

## How much a line costs

`scripts/measure.ts` times what a reader does to the log at four sizes of
history: a batch of new lines arriving, a page up, a search and the `n` after
it, and a filter. Each figure is the work and the frame that draws it, by wall
clock, at 120 by 40. Run it with `node scripts/measure.ts` after `pnpm build`.

As of SIG-387, when the log became a pager, on node 26.10.0 on an Apple M5 Pro,
the quietest of three runs printed this. Other agents were running suites on
the machine, so later runs were up to twice as slow at every size.

| lines   | open ms | append ms | page up ms | search ms | n ms | & ms  | elements |
| ------- | ------- | --------- | ---------- | --------- | ---- | ----- | -------- |
| 500     | 37      | 2.11      | 1.02       | 1.58      | 1.13 | 1.59  | 495      |
| 5,000   | 20      | 1.95      | 1.02       | 2.86      | 1.03 | 1.70  | 495      |
| 50,000  | 118     | 1.40      | 0.83       | 5.18      | 0.95 | 3.73  | 495      |
| 200,000 | 409     | 4.01      | 0.88       | 17.51     | 0.89 | 14.14 | 495      |

Before it, as a `ListView` (SIG-295 and SIG-386), a batch was 2 to 3.5 ms at
every size, a search about 20 ms and a filter about 20 to 30 ms. The pager does
less per batch because it holds strings and not rows, and its search and filter
run over those strings and not over a list of line objects. At 200,000 lines the
log is at its cap, so every batch drops lines off the front as well as adding
them; the pager shifts the rows it keeps rather than folding them again, which
is the 4 ms.

`fifty thousand lines` in `test/app.test.ts` asserts the part that does not
depend on the machine: the tree holds fewer than 2,000 elements with 50,000
lines in the log.

## Layout

| File                 | What it is                                                         |
| -------------------- | ------------------------------------------------------------------ |
| `src/index.ts`       | The schema `sigil build` compiles, over the JSX root               |
| `src/ui.ts`          | The same schema over the `ui`-tag root, which Node runs unbuilt    |
| `src/root.tsx`       | `App` in JSX: the markup, and nothing else                         |
| `src/root.ui.ts`     | `App` in the `ui` tag, the same elements in the same order         |
| `src/browser.ts`     | `useBrowser()`: the state, the keys and the clock both roots share |
| `src/cluster.ts`     | The simulated cluster: seeded, on its own clock                    |
| `src/logs.ts`        | Log lines: levels, the level and pod filter, and following a file  |
| `src/common.ts`      | The stylesheet                                                     |
| `scripts/measure.ts` | The figures above                                                  |
| `test/`              | The pure parts, and both roots over a test terminal                |

`App` takes no props. It reaches the world through `EnvironmentContext`: the
clock, the history size, the cap, the seed and the file. A test provides one
with a clock it turns by hand. The simulated cluster has its own time, starting
at 09:00 UTC on the day this was written, and every choice comes from a seeded
generator. Two runs are the same run, line for line, which is what lets the
smoke test compare the two syntaxes' first screens.

## Not yet

- A real cluster. The resource and log shapes are `kubectl`'s, and that is as
  far as it goes.
- More than one action on a line. `y` is the one, to show what the cursor is for:
  a real log browser would open the line's pod or its trace.
- A click to place the cursor. The wheel moves the window and the cursor stays on
  screen, but a click does nothing in the log.
